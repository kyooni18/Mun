// Joins styled Texts: `Text("a").bold() + Text("b")` and `Text("\(Text("a").bold()) b")` both become
// `joinedText(…)`, one Text whose runs keep their own font and colour. This runs on the authored source, so everything
// after it sees an ordinary call. Without it JavaScript's `+` and template literals print "[object Object]".
import { identifierAt, matching, skipString, skipTrivia, syntaxError } from "./scanner.js"
import { blankOpaqueSpans } from "./shorthand.js"
import { modifierNames } from "./pipeline-validation.js"

/** The modifiers SwiftUI declares on Text itself. Any other one returns a View, which cannot be joined. */
const textModifiers = new Set([
  "font", "fontWeight", "fontWidth", "fontDesign", "foregroundStyle", "foregroundColor", "bold", "italic", "underline", "strikethrough",
  "kerning", "tracking", "baselineOffset", "monospaced", "monospacedDigit", "textScale", "accessibilityLabel", "accessibilityHeading",
])

type Kind = "text" | "view" | "literal" | "other"
interface Operand {
  readonly start: number
  readonly end: number
  /** Where the `+` before this operand is. */
  readonly plus?: number
  readonly kind: Kind
  /** It is a Text because of its own syntax, not because of what a name was declared as. */
  readonly certain?: boolean
  readonly modifier?: { readonly name: string; readonly offset: number }
}
interface Sum { readonly operands: readonly Operand[]; readonly end: number }

class TextRuns {
  private readonly blank: string
  /** The source outside every struct. */
  private readonly module: string
  private readonly structs: { readonly start: number; readonly end: number }[] = []
  private readonly resolving = new Set<string>()

  constructor(private readonly source: string) {
    this.blank = blankOpaqueSpans(source)
    for (const match of this.blank.matchAll(/\bstruct\s+[A-Z][\w$]*[^{};]*\{/g)) {
      const open = match.index + match[0].length - 1
      this.structs.push({ start: match.index, end: matching(this.blank, open, "{", "}") })
    }
    this.module = this.structs.reduce((text, { start, end }) => text.slice(0, start) + " ".repeat(end - start) + text.slice(end), this.blank)
  }

  /** Whether every declaration of a name is a Text, or a function that returns one. Without `offset` the name is a member of any struct. */
  private declaredText(name: string, offset: number | undefined, call: boolean): boolean {
    const key = `${name} ${call}`
    if (this.resolving.has(key)) return false
    this.resolving.add(key)
    try {
      const owner = offset === undefined ? undefined : this.structs.filter(struct => struct.start <= offset && offset < struct.end).at(-1)
      const scopes = offset === undefined ? [this.blank] : owner ? [this.blank.slice(owner.start, owner.end), this.module] : [this.module]
      for (const [index, scope] of scopes.entries()) {
        const base = index === 0 && owner ? owner.start : 0
        const word = name.replaceAll("$", "\\$")
        const found: boolean[] = []
        if (call) {
          for (const match of scope.matchAll(new RegExp(`\\bfunc\\s+${word}\\s*\\(`, "g"))) {
            const close = matching(scope, match.index + match[0].length - 1, "(", ")")
            found.push(/^\s*->\s*Text\s*\{/.test(scope.slice(close + 1)))
          }
        } else {
          for (const match of scope.matchAll(new RegExp(`(?:\\b(?:let|var|const)\\s+|[(,]\\s*(?:[\\w$]+\\s+)?)${word}\\s*(:(?!:)|=(?![=>]))\\s*`, "g"))) {
            const value = base + match.index + match[0].length
            // `f(name: value)` is a labeled argument, not a declaration.
            if (match[1] === ":" && !/^(?:let|var|const)/.test(match[0]) && !/^[A-Z][\w$.]*\??\s*(?:[,)=]|$)/.test(this.blank.slice(value))) continue
            found.push(match[1] === ":" ? /^Text\s*(?:[,){=;\n]|$)/.test(this.blank.slice(value)) : this.sum(value)?.operands.some(operand => operand.kind === "text") ?? false)
          }
        }
        if (found.length > 0) return found.every(Boolean)
      }
      return false
    } finally { this.resolving.delete(key) }
  }

  /** One operand of `+`: a literal, or a name, call or parenthesized expression with its member chain. */
  private operand(at: number): Operand | undefined {
    const { source, blank } = this
    const start = skipTrivia(source, at)
    if (/["'`]/.test(source[start] ?? "")) return { start, end: skipString(source, start), kind: "literal" }
    const number = /^\d[\w.]*/.exec(blank.slice(start, start + 40))
    if (number) return { start, end: start + number[0].length, kind: "literal" }
    let end: number
    let kind: Kind = "other"
    let certain = false
    let modifier: Operand["modifier"]
    if (source[start] === "(") {
      end = matching(source, start, "(", ")") + 1
      const inner = this.sum(start + 1)
      if (inner && skipTrivia(source, inner.end) === end - 1) {
        kind = inner.operands.some(operand => operand.kind === "text") ? "text" : inner.operands.length === 1 ? inner.operands[0]!.kind : "other"
        certain = inner.operands.some(operand => operand.certain)
        modifier = inner.operands.length === 1 ? inner.operands[0]!.modifier : undefined
      } else if (this.choice(start + 1, end - 1).some(branch => branch.kind === "text")) {
        kind = "text"
        certain = true
      }
    } else {
      const head = identifierAt(source, start)
      if (!head) return undefined
      end = head.end
      const call = source[end] === "("
      if (call) end = matching(source, end, "(", ")") + 1
      if (head.name === "Text" ? call : this.declaredText(head.name, start, call)) {
        kind = "text"
        certain = head.name === "Text"
      } else if (call && (head.name === "Image" || head.name === "Icon" || head.name === "Label")) kind = "view"
    }
    while (true) {
      if (source[end] === "!" && source[end + 1] !== "=") { end += 1; continue }
      if (source[end] === "[") { end = matching(source, end, "[", "]") + 1; kind = "other"; continue }
      const dot = skipTrivia(source, end)
      if (source[dot] !== "." && !source.startsWith("?.", dot)) break
      const member = identifierAt(source, skipTrivia(source, dot + (source[dot] === "." ? 1 : 2)))
      if (!member) break
      end = member.end
      const open = skipTrivia(source, end)
      const closure = source[open] === "{" && (kind === "text" || kind === "view")
      const call = source[end] === "(" || closure
      if (source[end] === "(") end = matching(source, end, "(", ")") + 1
      if (kind === "text" || kind === "view") {
        const trailing = skipTrivia(source, end)
        if (source[trailing] === "{") end = matching(source, trailing, "{", "}") + 1
      }
      if (!call) {
        // `item.title`, where some struct in this file declares `title: Text`.
        kind = kind !== "text" && this.declaredText(member.name, undefined, false) ? "text" : "other"
      } else if (kind === "text") {
        if (textModifiers.has(member.name)) continue
        if (modifierNames.has(member.name)) { kind = "view"; modifier = { name: member.name, offset: dot } }
      } else if (kind === "other" && this.declaredText(member.name, undefined, true)) kind = "text"
    }
    return { start, end, kind, certain, ...(modifier ? { modifier } : {}) }
  }

  /** `a + b + c`, or just `a`. */
  private sum(at: number): Sum | undefined {
    const operands: Operand[] = []
    let end = at
    let plus: number | undefined
    while (true) {
      const operand = this.operand(end)
      if (!operand) return undefined
      operands.push({ ...operand, plus })
      end = operand.end
      plus = skipTrivia(this.source, end)
      if (this.source[plus] !== "+" || /[+=]/.test(this.source[plus + 1] ?? "")) return { operands, end }
      end = plus + 1
    }
  }

  /** The branches of `condition ? a : b` between two offsets, also when they are choices themselves. */
  private choice(start: number, end: number): readonly Operand[] {
    // The authored source: the choice may be inside a string's interpolation, which `blank` does not have.
    const { source } = this
    let question = -1
    let depth = 0
    for (let cursor = skipTrivia(source, start); cursor < end; cursor = skipTrivia(source, cursor + 1)) {
      const character = source[cursor]!
      if (/["'`]/.test(character)) cursor = skipString(source, cursor) - 1
      else if (/[([{]/.test(character)) cursor = matching(source, cursor, character, character === "(" ? ")" : character === "[" ? "]" : "}")
      else if (character === "?" && source[cursor + 1] === "?") cursor += 1
      else if (character === "?" && source[cursor + 1] !== ".") {
        depth += 1
        if (question < 0) question = cursor
      } else if (character === ":" && question >= 0) {
        depth -= 1
        if (depth === 0) return [...this.branch(question + 1, cursor), ...this.branch(cursor + 1, end)]
      }
    }
    return []
  }

  private branch(start: number, end: number): readonly Operand[] {
    const value = this.sum(start)
    return value && skipTrivia(this.source, value.end) >= end ? value.operands : this.choice(start, end)
  }

  private reject(operand: Operand): never {
    const message = operand.kind === "literal" ? "Text + takes a Text on both sides. Wrap the string: Text(\"…\")."
      : operand.modifier ? `.${operand.modifier.name} on a Text returns a View, which cannot be joined into another Text. Apply .${operand.modifier.name} to the whole: (Text("a") + Text("b")).${operand.modifier.name}(…).`
      : "Only Text can be joined into a Text on the web. Put the other View beside it in an HStack."
    throw syntaxError(message, operand.modifier?.offset ?? operand.start)
  }

  /** The runs of `"a \(Text("b").bold()) c"`, or undefined when it interpolates no Text. */
  private interpolated(start: number, end: number): string[] | undefined {
    const { source } = this
    const runs: string[] = []
    let literal = start + 1
    let found = false
    const close = (at: number): void => { if (at > literal) runs.push(`"${source.slice(literal, at)}"`) }
    for (let cursor = start + 1; cursor < end - 1; cursor += 1) {
      if (source[cursor] !== "\\") continue
      if (source[cursor + 1] !== "(") { cursor += 1; continue }
      const right = matching(source, cursor + 1, "(", ")")
      const values = this.branch(cursor + 2, right)
      const rejected = values.find(value => value.kind === "view")
      if (rejected) this.reject(rejected)
      if (values.some(value => value.kind === "text")) {
        close(cursor)
        runs.push(source.slice(cursor + 2, right))
        literal = right + 1
        found = true
      }
      cursor = right
    }
    if (!found) return undefined
    close(end - 1)
    return runs
  }

  /** The first join in the source at or after `from`. */
  next(from: number): { readonly start: number; readonly end: number; readonly runs: readonly string[] } | undefined {
    const { source, blank } = this
    const adds = /(?<!\+)\+(?![+=])/.test(blank)
    for (let cursor = from; cursor < source.length; cursor += 1) {
      const character = source[cursor]!
      if (blank[cursor] === " " && character !== " ") {
        if (character !== "\"") {
          if (character === "/") cursor = skipTrivia(source, cursor) - 1
          else if (/['`]/.test(character)) cursor = skipString(source, cursor) - 1
          continue
        }
        const end = skipString(source, cursor)
        const runs = source.slice(cursor, end).includes("\\(") ? this.interpolated(cursor, end) : undefined
        if (runs) {
          const open = /(?<![\w$.])Text\(\s*$/.exec(source.slice(Math.max(0, cursor - 200), cursor))
          const close = skipTrivia(source, end)
          if (!open || source[close] !== ")") throw syntaxError("A Text can be interpolated only in the string of a Text: Text(\"\\(Text(\"a\").bold()) b\").", cursor)
          return { start: cursor - open[0].length, end: close + 1, runs }
        }
        if (source[skipTrivia(source, end)] === "+") {
          const sum = this.sum(cursor)
          if (sum?.operands.some(operand => operand.certain)) this.reject(sum.operands[0]!)
        }
        cursor = end - 1
        continue
      }
      if (!adds || !/[A-Za-z_$(]/.test(character)) continue
      let before = cursor - 1
      while (before >= 0 && /\s/.test(blank[before]!)) before -= 1
      const previous = blank[before]
      const inWord = /[\w$]/.test(blank[cursor - 1] ?? "")
      if (!inWord && previous !== ".") {
        const sum = this.sum(cursor)
        // A name alone never outvotes a string: `title + " b"` can be a String that shares a Text's name.
        const literal = sum?.operands.some(operand => operand.kind === "literal")
        if (sum && sum.operands.length > 1 && sum.operands.some(operand => literal ? operand.certain : operand.kind === "text" || operand.modifier)) {
          const rejected = sum.operands.find(operand => operand.kind === "literal" || operand.kind === "view")
          if (rejected) this.reject(rejected)
          return {
            start: sum.operands[0]!.start,
            end: sum.end,
            runs: sum.operands.map(({ start, end, plus }, index) => plus === undefined ? source.slice(start, end) : source.slice(sum.operands[index - 1]!.end, plus) + source.slice(plus + 1, end)),
          }
        }
      }
      if (character !== "(") while (/[\w$]/.test(source[cursor + 1] ?? "")) cursor += 1
    }
    return undefined
  }
}

/** Lowers every joined Text. Line numbers stay as authored. */
export function lowerJoinedText(source: string): string {
  if (!/\bText\b/.test(source) || !/\+(?![+=])|\\\(/.test(source)) return source
  let output = source
  let from = 0
  while (true) {
    const join = new TextRuns(output).next(from)
    if (!join) return output
    output = `${output.slice(0, join.start)}joinedText(${join.runs.join(",")})${output.slice(join.end)}`
    // Runs can hold joins of their own.
    from = join.start + "joinedText(".length
  }
}
