import * as ts from "typescript"
import { Color, Font, swiftUIAnimationFactoryArgumentLabels } from "@mun-ui/core"
import { identifierAt, matching, skipComment, skipString, skipTrivia, splitTopLevel, syntaxError, topLevelColon } from "./scanner.js"

function isIdentifierDeclaration(node: ts.Identifier): boolean {
  const parent = node.parent
  if (ts.isVariableDeclaration(parent) && parent.name === node) return true
  if (ts.isParameter(parent) && parent.name === node) return true
  if (ts.isBindingElement(parent) && parent.name === node) return true
  if (ts.isFunctionDeclaration(parent) && parent.name === node) return true
  if (ts.isClassDeclaration(parent) && parent.name === node) return true
  if (ts.isImportClause(parent) && parent.name === node) return true
  // Both sides of `import { $remote as local }` are declaration syntax. The
  // imported property name is not a Mun Binding projection and must survive
  // shorthand lowering verbatim.
  if (ts.isImportSpecifier(parent) && (parent.name === node || parent.propertyName === node)) return true
  if (ts.isNamespaceImport(parent) && parent.name === node) return true
  if (ts.isExportSpecifier(parent) && (parent.name === node || parent.propertyName === node)) return true
  return false
}

function isBindingShorthandIdentifier(node: ts.Identifier): boolean {
  if (!node.text.startsWith("$") || node.text.length === 1) return false
  if (nonBindingDollarNames.has(node.text.slice(1)) || isIdentifierDeclaration(node)) return false
  const parent = node.parent
  if (ts.isPropertyAccessExpression(parent) && (parent.expression === node || parent.name === node)) return false
  if (ts.isElementAccessExpression(parent) && parent.expression === node) return false
  if (ts.isPropertyAssignment(parent) && parent.name === node) return false
  if (ts.isMethodDeclaration(parent) && parent.name === node) return false
  if (ts.isPropertyDeclaration(parent) && parent.name === node) return false
  if (ts.isMethodSignature(parent) && parent.name === node) return false
  if (ts.isPropertySignature(parent) && parent.name === node) return false
  if (ts.isShorthandPropertyAssignment(parent)) return false
  return true
}

const nonBindingDollarNames = new Set([
  "attrs", "data", "emit", "el", "forceUpdate", "nextTick", "options", "parent", "props", "refs", "root", "slots", "watch",
])

/**
 * Lower only actual identifier nodes. The source is intentionally edited by
 * span so the rest of Mun's syntax lowering keeps its original formatting.
 * This prevents member properties, declarations, strings, comments, regexes,
 * and identifiers containing `$` from being mistaken for projections.
 */
export function lowerShorthand(source: string): string {
  return lowerBindingShorthand(lowerRangeOperators(source))
}

/**
 * Swift range operators are not TypeScript. `a...b` / `a..<b` lower to an
 * integer sequence (`ForEach(0..<3)`); a closed range also carries `min`/`max`
 * for `Slider(value: $v, in: 0...1)`. Operands are literals or member chains,
 * which covers the SwiftUI spellings without a full parse.
 */
const rangeOperand = String.raw`-?(?:\d[\d_]*(?:\.\d+)?|[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)`
function lowerRangeOperators(source: string): string {
  if (!source.includes("..")) return source
  const pattern = new RegExp(`(${rangeOperand})(\\.\\.\\.|\\.\\.<)(${rangeOperand})(?![\\w$])`, "g")
  return replaceOutsideOpaqueSpans(source, pattern, match => {
    const [, lower, operator, upper] = match as unknown as [string, string, string, string]
    const closed = operator === "..."
    const sequence = `Array.from({ length: Math.max(0, (${upper}) - (${lower})${closed ? " + 1" : ""}) }, (_, __index) => (${lower}) + __index)`
    // Slider(value:in:) reads the bounds, not the elements.
    return closed ? `Object.assign(${sequence}, { min: ${lower}, max: ${upper} })` : sequence
  })
}

function lowerBindingShorthand(source: string): string {
  const file = ts.createSourceFile("mun-shorthand.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const edits: Array<{ start: number; end: number; replacement: string }> = []
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && isBindingShorthandIdentifier(node)) {
      edits.push({ start: node.getStart(file), end: node.end, replacement: `Binding(${node.text.slice(1)})` })
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  let result = source
  for (const edit of edits.sort((left, right) => right.start - left.start)) {
    result = result.slice(0, edit.start) + edit.replacement + result.slice(edit.end)
  }
  return result
}

/**
 * Ranges of strings, template literals, and comments. Implicit-member
 * lowering must never rewrite prose like `"Press return .red to confirm"`,
 * so replacements are suppressed inside these spans. Template-literal
 * interpolation contents are conservatively left untouched.
 */
function opaqueSpans(source: string): ReadonlyArray<readonly [number, number]> {
  const spans: Array<readonly [number, number]> = []
  let cursor = 0
  while (cursor < source.length) {
    const character = source[cursor]
    if (character === '"' || character === "'" || character === "`") {
      let end: number
      try { end = skipString(source, cursor) } catch { return spans }
      spans.push([cursor, end])
      cursor = end
      continue
    }
    if (character === "/" && (source[cursor + 1] === "/" || source[cursor + 1] === "*")) {
      let end: number
      try { end = skipComment(source, cursor) } catch { return spans }
      spans.push([cursor, end])
      cursor = end
      continue
    }
    cursor += 1
  }
  return spans
}

/** `[condition, then, else]` for a top-level `a ? b : c`; nested ternaries stay in the else branch. */
function splitTernary(source: string): readonly [string, string, string] | undefined {
  const blank = blankOpaqueSpans(source)
  let depth = 0, question = -1, nested = 0
  for (let index = 0; index < blank.length; index += 1) {
    const character = blank[index]
    if ("([{".includes(character)) depth += 1
    else if (")]}".includes(character)) depth -= 1
    else if (depth !== 0) continue
    else if (character === "?") {
      if (blank[index + 1] === "." || blank[index + 1] === "?" || blank[index - 1] === "?") continue
      if (question < 0) question = index
      else nested += 1
    } else if (character === ":" && question >= 0) {
      if (nested > 0) { nested -= 1; continue }
      return [source.slice(0, question), source.slice(question + 1, index).trim(), source.slice(index + 1).trim()]
    }
  }
  return undefined
}

/** The source with every string, template literal and comment blanked to spaces (same length), for shape tests that must not read prose. */
export function blankOpaqueSpans(source: string): string {
  let result = source
  for (const [from, to] of opaqueSpans(source)) result = result.slice(0, from) + " ".repeat(to - from) + result.slice(to)
  return result
}

function replaceOutsideOpaqueSpans(
  source: string,
  pattern: RegExp,
  replacer: (match: RegExpExecArray) => string,
): string {
  // Always drive the pass from matchAll so the replacer consistently receives
  // one match-array argument (String.replace would splat groups separately).
  const spans = opaqueSpans(source)
  let result = ""
  let lastIndex = 0
  const global = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : pattern.flags + "g")
  for (const match of source.matchAll(global)) {
    const start = match.index ?? 0
    const end = start + match[0].length
    const overlapped = spans.some(([from, to]) => start < to && from < end)
    result += source.slice(lastIndex, start) + (overlapped ? match[0] : replacer(match as unknown as RegExpExecArray))
    lastIndex = end
  }
  return result + source.slice(lastIndex)
}

/**
 * Lower Swift-style implicit member expressions used by the Mun authoring
 * language. Bare enum-like cases become inert string values, matching the
 * existing Alignment/Edge-style runtime representation. Animation factories
 * keep their value semantics and are qualified with Animation instead.
 */
export function lowerImplicitMemberShorthand(source: string, expectedType?: "ShapeStyle" | "Color" | "Font"): string {
  if (expectedType) {
    // `on ? .red : Color.blue`: each branch has the expected type, so each is
    // qualified like a lone argument (`Color.red`, not the CSS keyword "red").
    const ternary = splitTernary(source)
    if (ternary) return `${ternary[0]}? ${lowerImplicitMemberShorthand(ternary[1], expectedType)} : ${lowerImplicitMemberShorthand(ternary[2], expectedType)}`
    // Parse the isolated argument as a member chain, not a source substitution.
    const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, source)
    const tokens: { kind: ts.SyntaxKind; text: string }[] = []
    for (let kind = scanner.scan(); kind !== ts.SyntaxKind.EndOfFileToken; kind = scanner.scan()) tokens.push({ kind, text: scanner.getTokenText() })
    const implicit = tokens[0]?.kind === ts.SyntaxKind.DotToken
    const owner = expectedType === "Font" ? "Font" : "Color"
    const explicit = tokens[0]?.text === owner && tokens[1]?.kind === ts.SyntaxKind.DotToken
    if (implicit || explicit) {
      const member = tokens[implicit ? 1 : 2]?.text
      const type = owner === "Font" ? Font : Color
      const members = Object.keys(type)
      if (!member || !Object.hasOwn(type, member)) throw new SyntaxError(`Unknown ${owner} member '.${member ?? ""}'. Expected one of: ${members.join(", ")}`)
      const qualified = implicit ? `${owner}${source.trim()}` : source.trim()
      // `Font.system(size:weight:design:)` is the one Font member with Swift
      // labels; lower it to the positional JavaScript signature.
      if (owner === "Font" && member === "system") {
        const open = qualified.indexOf("(")
        if (open < 0 || !qualified.endsWith(")")) throw new SyntaxError("Font.system requires (size:weight:design:) arguments")
        const parts = splitTopLevel(qualified.slice(open + 1, -1))
        // Already positional (a second pass over lowered output): leave it.
        if (!parts.some(part => topLevelColon(part) >= 0)) return qualified
        const slots: Record<string, string> = {}
        for (const part of parts) {
          const colon = topLevelColon(part)
          const label = colon < 0 ? undefined : part.slice(0, colon).trim()
          if (!label || !["size", "weight", "design"].includes(label)) throw new SyntaxError(`Font.system(size:weight:design:) takes labeled arguments size:, weight: and design: — got ${part.trim()}`)
          slots[label] = part.slice(colon + 1).trim()
        }
        if (!slots.size) throw new SyntaxError("Font.system(size:weight:design:) requires size:")
        const literal = (value: string | undefined) => value === undefined ? "undefined" : JSON.stringify(value.replace(/^(?:Font\.)?(?:Weight|Design)?\./, ""))
        return `Font.system(${slots.size}, ${literal(slots.weight)}, ${literal(slots.design)})`
      }
      return qualified
    }
  }

  const animationFactories = new Set(["linear", "easeIn", "easeOut", "easeInOut", "spring", "interactiveSpring", "smooth", "snappy", "bouncy"])
  const animationProperties = new Set(["default"])
  // Implicit members appear in expression-start positions: after opening
  // punctuation (`(`, `,`, `:`, `=`), after a ternary `?` followed by
  // whitespace, and after expression keywords such as `return .red`. A `?`
  // immediately followed by the dot stays optional chaining (`a?.b`).
  const prefixPattern = "(^|[(:,=\\[]\\s*|\\?\\s+|\\b(?:return|case|throw|await|yield)\\s+)"
  let result = replaceOutsideOpaqueSpans(
    source,
    new RegExp(prefixPattern + "\\.([A-Za-z_$][A-Za-z0-9_$]*)\\s*(?=\\()", "g"),
    match => {
      const [matchText, prefix, name] = match as unknown as [string, string, string]
      if (animationFactories.has(name)) return `${prefix}Animation.${name}`
      // `.degrees(x)` / `.radians(x)` are lowered below; every other implicit-member
      // call is not valid TypeScript, so name the fix instead of failing in the parser.
      if (name === "degrees" || name === "radians" || expectedType) return matchText
      throw syntaxError(`Implicit member call .${name}(...) is not supported here. Write the owning type, for example Type.${name}(...).`, 0)
    },
  )
  result = lowerNamedAnimationFactoryCalls(result)
  result = lowerAngleMembers(result, prefixPattern)
  result = replaceOutsideOpaqueSpans(
    result,
    new RegExp(prefixPattern + "\\.([A-Za-z_$][A-Za-z0-9_$]*)(?!\\s*\\()", "g"),
    match => {
      const [matchText, prefix, name] = match as unknown as [string, string, string]
      if (animationProperties.has(name)) return `${prefix}Animation.${name}`
      // SwiftUI exposes common timing curves as static Animation values as
      // well as duration-taking factories. The JavaScript runtime keeps only
      // the factory form, so an implicit member value lowers to its zero-arg
      // equivalent without changing Mun authoring syntax.
      if (animationFactories.has(name)) return `${prefix}Animation.${name}()`
      return `${prefix}${JSON.stringify(name)}`
    },
  )
  return result
}

/**
 * `.degrees(x)` / `.radians(x)` (SwiftUI `Angle`) lower to the degrees number the
 * runtime's rotation modifiers take.
 */
function lowerAngleMembers(source: string, prefixPattern: string): string {
  const pattern = new RegExp(prefixPattern + "\\.(degrees|radians)\\s*\\(", "g")
  let output = source
  for (let guard = 0; guard <= source.length; guard += 1) {
    pattern.lastIndex = 0
    const spans = opaqueSpans(output)
    let found: RegExpExecArray | undefined
    for (let match = pattern.exec(output); match; match = pattern.exec(output)) {
      const start = match.index
      if (!spans.some(([from, to]) => start < to && from < start + match![0].length)) { found = match; break }
    }
    if (!found) return output
    const open = found.index + found[0].length - 1
    const close = matching(output, open, "(", ")")
    const inner = output.slice(open + 1, close)
    const value = found[2] === "degrees" ? `(${inner})` : `((${inner}) * 180 / Math.PI)`
    output = output.slice(0, found.index) + found[1] + value + output.slice(close + 1)
  }
  return output
}

export function lowerNamedAnimationFactoryCalls(source: string): string {
  let output = source
  let iterations = 0
  while (true) {
    if (++iterations > output.length + 1) throw syntaxError("Animation argument lowering did not advance", 0)
    let candidate: { readonly name: string; readonly open: number; readonly close: number; readonly labels: readonly string[] } | undefined
    for (let cursor = 0; cursor < output.length; cursor += 1) {
      const index = output.indexOf("Animation.", cursor)
      if (index < 0) break
      const name = identifierAt(output, index + "Animation.".length)
      if (!name) { cursor = index + 9; continue }
      const labels = swiftUIAnimationFactoryArgumentLabels(name.name)
      const open = skipTrivia(output, name.end)
      if (!labels || output[open] !== "(") { cursor = name.end; continue }
      const close = matching(output, open, "(", ")")
      const argumentsSource = output.slice(open + 1, close)
      if (splitTopLevel(argumentsSource).some(argument => topLevelColon(argument) >= 0)) candidate = { name: name.name, open, close, labels }
      cursor = close
    }
    if (!candidate) return lowerAnimationRepeatLabels(output)

    const entries = splitTopLevel(output.slice(candidate.open + 1, candidate.close)).map(value => {
      const colon = topLevelColon(value)
      const possibleLabel = colon < 0 ? undefined : value.slice(skipTrivia(value, 0), colon).trim()
      const label = possibleLabel && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(possibleLabel) ? possibleLabel : undefined
      return { label, value: (label ? value.slice(colon + 1) : value).trim() }
    })
    const slots: Array<string | undefined> = []
    let positionalIndex = 0
    for (const entry of entries) {
      if (!entry.label) {
        if (positionalIndex >= candidate.labels.length) throw syntaxError(`Too many arguments for Animation.${candidate.name}(...)`, candidate.open)
        slots[positionalIndex++] = entry.value
        continue
      }
      const index = candidate.labels.indexOf(entry.label)
      if (index < 0) throw syntaxError(`Unknown labeled argument ${entry.label}: in Animation.${candidate.name}(...)`, candidate.open)
      if (slots[index] !== undefined) throw syntaxError(`Duplicate argument ${entry.label}: in Animation.${candidate.name}(...)`, candidate.open)
      slots[index] = entry.value
    }
    let end = slots.length
    while (end > 0 && slots[end - 1] === undefined) end -= 1
    const lowered = Array.from({ length: end }, (_value, index) => slots[index] ?? "undefined").join(", ")
    output = output.slice(0, candidate.open + 1) + lowered + output.slice(candidate.close)
  }
}

// `.repeatForever(autoreverses: false)` / `.repeatCount(3, autoreverses: false)`:
// Animation's repeat methods take `autoreverses` positionally at runtime.
function lowerAnimationRepeatLabels(source: string): string {
  let output = source
  for (let cursor = 0; cursor < output.length; cursor += 1) {
    const match = /\.(repeatForever|repeatCount)\s*\(/.exec(output.slice(cursor))
    if (!match) break
    const open = cursor + match.index + match[0].length - 1
    const close = matching(output, open, "(", ")")
    const entries = splitTopLevel(output.slice(open + 1, close)).map(value => {
      const colon = topLevelColon(value)
      const label = colon < 0 ? undefined : value.slice(skipTrivia(value, 0), colon).trim()
      return label === "autoreverses" ? value.slice(colon + 1).trim() : value.trim()
    })
    const lowered = entries.join(", ")
    output = output.slice(0, open + 1) + lowered + output.slice(close)
    cursor = open + 1 + lowered.length
  }
  return output
}
