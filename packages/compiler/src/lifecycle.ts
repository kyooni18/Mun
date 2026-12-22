import { matching, skipComment, skipString, skipTrivia, splitTopLevel } from "./scanner.js"

const lifecycleModifier = /\.(onAppear|onDisappear|task|onChange|onKeyPress|onContinuousHover)\b/y

function labeled(argument: string): { readonly label?: string; readonly value: string } {
  const match = /^\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*:(?!:)\s*([\s\S]*)$/.exec(argument)
  return match ? { label: match[1], value: match[2].trim() } : { value: argument.trim() }
}

/** `{ old, new in ... }` → `(old, newValue) => { ... }`; `new` is reserved in JavaScript. */
function closure(body: string): string {
  const header = /^\s*([A-Za-z_$][A-Za-z0-9_$]*(?:\s*,\s*[A-Za-z_$][A-Za-z0-9_$]*)*)\s+in\b/.exec(body)
  let parameters = header ? header[1].split(",").map(name => name.trim()) : []
  let statements = header ? body.slice(header[0].length) : body
  if (parameters.includes("new")) {
    parameters = parameters.map(name => name === "new" ? "newValue" : name)
    statements = statements.replace(/\bnew\b(?!\s*[A-Za-z_$(])/g, "newValue")
  }
  return `${/\bawait\b/.test(statements) ? "async " : ""}(${parameters.join(", ")}) => {${statements}}`
}

/** Implicit members (`.leftArrow`, `[.down, .up]`) have no contextual type here, so they become strings. */
function implicitMembers(source: string | undefined): string | undefined {
  if (source === undefined) return undefined
  const member = (value: string): string => /^\.[A-Za-z]+$/.test(value.trim()) ? JSON.stringify(value.trim().slice(1)) : value.trim()
  const list = /^\[([\s\S]*)\]$/.exec(source.trim())
  return list ? `[${splitTopLevel(list[1]).filter(item => item.trim()).map(member).join(", ")}]` : member(source)
}

/**
 * SwiftUI lifecycle modifiers with trailing closures and labels become plain
 * positional calls the runtime understands:
 * `.onAppear { }` → `.onAppear(() => {})`, `.task(id: x) { }` → `.task(async () => {}, x)`,
 * `.onChange(of: x) { old, new in }` → `.onChange(x, (old, newValue) => {})`,
 * `.onKeyPress(.leftArrow, phases: .up) { }` → `.onKeyPress("leftArrow", () => {}, "up")`.
 */
export function lowerLifecycleModifiers(source: string): string {
  if (!/\.(?:onAppear|onDisappear|task|onChange|onKeyPress|onContinuousHover)\b/.test(source)) return source
  let output = ""
  let cursor = 0
  while (cursor < source.length) {
    const character = source[cursor]
    if (character === "/" && (source[cursor + 1] === "/" || source[cursor + 1] === "*")) {
      const end = skipComment(source, cursor)
      output += source.slice(cursor, end)
      cursor = end
      continue
    }
    if (character === "\"" || character === "'" || character === "`") {
      const end = skipString(source, cursor)
      output += source.slice(cursor, end)
      cursor = end
      continue
    }
    lifecycleModifier.lastIndex = cursor
    const match = lifecycleModifier.exec(source)
    if (!match) { output += character; cursor += 1; continue }
    const name = match[1]
    let next = skipTrivia(source, cursor + match[0].length)
    let args: { readonly label?: string; readonly value: string }[] = []
    if (source[next] === "(") {
      const close = matching(source, next, "(", ")")
      args = splitTopLevel(source.slice(next + 1, close)).filter(argument => argument.trim()).map(labeled)
      next = skipTrivia(source, close + 1)
    }
    let action = args.find(argument => argument.label === "perform" || argument.label === "action")?.value
    let end = next
    if (source[next] === "{") {
      const close = matching(source, next, "{", "}")
      action = closure(source.slice(next + 1, close))
      end = close + 1
    }
    if (action === undefined) { output += match[0]; cursor += match[0].length; continue }
    const value = (label: string): string | undefined => args.find(argument => argument.label === label)?.value
    const positional = args.find(argument => argument.label === undefined)?.value
    if (name === "onContinuousHover" && (value("coordinateSpace") ?? ".local") !== ".local") {
      throw new SyntaxError(".onContinuousHover supports only the .local coordinate space")
    }
    const call = name === "task"
      ? [action, value("id")]
      : name === "onChange"
        ? [value("of") ?? positional, action, value("initial")]
        : name === "onKeyPress"
          ? [implicitMembers(positional), action, implicitMembers(value("phases"))]
          : [action]
    while (call.length > 0 && call.at(-1) === undefined) call.pop()
    output += `.${name}(${call.map(item => item ?? "undefined").join(", ")})`
    cursor = end
  }
  return output
}

const bareClosureCall = /(?:\.(onTapGesture|onLongPressGesture|onHover|onSubmit|onExitCommand|overlay|background|mask)|(?<![.\w$])(withAnimation))(?=\s*\{)/y

/**
 * SwiftUI omits the empty argument list before a trailing closure:
 * `.onTapGesture { }`, `.overlay { }`, `withAnimation { }`. The builder scanner
 * only accepts that for capitalized View names, so these known closure-taking
 * calls gain the explicit `()` the rest of the pipeline already lowers.
 */
export function lowerBareClosureCalls(source: string): string {
  if (!/(?:onTapGesture|onLongPressGesture|onHover|onSubmit|onExitCommand|overlay|background|mask|withAnimation)\s*\{/.test(source)) return source
  let output = ""
  let cursor = 0
  while (cursor < source.length) {
    const character = source[cursor]
    if (character === "/" && (source[cursor + 1] === "/" || source[cursor + 1] === "*")) {
      const end = skipComment(source, cursor)
      output += source.slice(cursor, end)
      cursor = end
      continue
    }
    if (character === "\"" || character === "'" || character === "`") {
      const end = skipString(source, cursor)
      output += source.slice(cursor, end)
      cursor = end
      continue
    }
    bareClosureCall.lastIndex = cursor
    const match = bareClosureCall.exec(source)
    if (!match) { output += character; cursor += 1; continue }
    output += `${match[0]}()`
    cursor += match[0].length
  }
  return output
}

/**
 * Swift conditions need no parentheses. View builders already accept
 * `if ready { }`; inside an action or method the statement reaches TypeScript,
 * which does not, so every bare condition gains them here. Optional binding
 * (`if let`) and comma-separated conditions have no JavaScript equivalent and
 * keep their own diagnostics.
 */
export function lowerBareConditions(source: string): string {
  if (!/\bif\b/.test(source)) return source
  let output = ""
  let cursor = 0
  while (cursor < source.length) {
    const character = source[cursor]
    if (character === "/" && (source[cursor + 1] === "/" || source[cursor + 1] === "*")) {
      const end = skipComment(source, cursor)
      output += source.slice(cursor, end)
      cursor = end
      continue
    }
    if (character === "\"" || character === "'" || character === "`") {
      const end = skipString(source, cursor)
      output += source.slice(cursor, end)
      cursor = end
      continue
    }
    if (!source.startsWith("if", cursor) || /[\w$.]/.test(source[cursor - 1] ?? " ") || /[\w$]/.test(source[cursor + 2] ?? " ")) {
      output += character
      cursor += 1
      continue
    }
    const start = skipTrivia(source, cursor + 2)
    const block = bareConditionEnd(source, start)
    if (block === undefined) { output += "if"; cursor += 2; continue }
    const condition = source.slice(start, block)
    const trimmed = condition.trimEnd()
    output += `if (${trimmed})${condition.slice(trimmed.length)}`
    cursor = block
  }
  return output
}

/** Offset of the `{` that ends an unparenthesized condition, or undefined when it needs no change. */
function bareConditionEnd(source: string, start: number): number | undefined {
  if (/^(?:let|var|case)\b/.test(source.slice(start, start + 5))) return undefined
  let cursor = start
  if (source[cursor] === "(") {
    cursor = matching(source, cursor, "(", ")") + 1
    // `if (a) { }` and `if (a) statement` are complete; `if (a) && b { }` is not.
    if (!/^\s*(?:[&|=!<>+*%?.-]|\/(?![/*]))/.test(source.slice(cursor))) return undefined
  }
  while (cursor < source.length) {
    const character = source[cursor]
    if (character === "{") return cursor
    if (character === "," || character === ";" || character === "}" || character === ")" || character === "]") return undefined
    if (character === "/" && (source[cursor + 1] === "/" || source[cursor + 1] === "*")) return undefined
    if (character === "\"" || character === "'" || character === "`") cursor = skipString(source, cursor)
    else if (character === "(") cursor = matching(source, cursor, "(", ")") + 1
    else if (character === "[") cursor = matching(source, cursor, "[", "]") + 1
    else cursor += 1
  }
  return undefined
}
