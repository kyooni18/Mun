// `struct Name: Layout { ... }` → `const Name = defineLayout("Name", props => ...)`.
//
// A Layout struct holds stored properties (the container's arguments) and
// functions. `sizeThatFits` and `placeSubviews` are required. Swift parameter
// labels (`in bounds:`) and type annotations are dropped: the runtime checks
// geometry values itself, and the result is ordinary TypeScript.
import { matching, skipComment, skipString, splitTopLevel, syntaxError, topLevelColon } from "./scanner.js"
import { lowerLabeledCalls, outsideLiterals } from "./observable.js"
import { lowerCollectionMembers, lowerSwiftInterpolation } from "./struct-state.js"

const identifier = "[A-Za-z_$][A-Za-z0-9_$]*"
const header = new RegExp(`(^|\\n)([ \\t]*)(export\\s+)?struct\\s+(${identifier})\\s*:\\s*Layout\\s*\\{`, "g")

export interface MunLayoutStruct {
  readonly name: string
  readonly start: number
  readonly end: number
}

/** Every `struct X: Layout` declaration (top level), for diagnostics on backends without custom layout. */
export function findLayoutStructs(source: string): MunLayoutStruct[] {
  const found: MunLayoutStruct[] = []
  for (const match of source.matchAll(header)) {
    const start = (match.index ?? 0) + match[1].length
    const brace = (match.index ?? 0) + match[0].length - 1
    found.push({ name: match[4], start, end: matching(source, brace, "{", "}") + 1 })
  }
  return found
}

export function hasLayoutStruct(source: string): boolean {
  header.lastIndex = 0
  const result = header.test(source)
  header.lastIndex = 0
  return result
}

interface Member {
  readonly kind: "property" | "function"
  readonly name: string
  readonly initializer?: string
  readonly parameters?: string
  readonly body?: string
}

function skipSpace(source: string, cursor: number): number {
  while (cursor < source.length) {
    if (/\s/.test(source[cursor])) { cursor += 1; continue }
    if (source[cursor] === "/" && (source[cursor + 1] === "/" || source[cursor + 1] === "*")) { cursor = skipComment(source, cursor); continue }
    break
  }
  return cursor
}

/** End of a property initializer: first newline or `;` outside brackets and literals. */
function initializerEnd(source: string, start: number): number {
  let depth = 0
  for (let cursor = start; cursor < source.length; cursor += 1) {
    const character = source[cursor]
    if (character === "\"" || character === "'" || character === "`") { cursor = skipString(source, cursor) - 1; continue }
    if ("([{".includes(character)) depth += 1
    else if (")]}".includes(character)) depth -= 1
    else if (depth === 0 && (character === "\n" || character === ";")) return cursor
  }
  return source.length
}

function parseMembers(name: string, body: string, offset: number): Member[] {
  const members: Member[] = []
  let cursor = skipSpace(body, 0)
  while (cursor < body.length) {
    const rest = body.slice(cursor)
    const property = new RegExp(`^(?:(?:private|fileprivate|public|internal)\\s+)?(?:var|let)\\s+(${identifier})\\s*(?::\\s*[^=\\n;]+)?(=)?`).exec(rest)
    const fn = new RegExp(`^(?:(?:private|fileprivate|public|internal|static)\\s+)*func\\s+(${identifier})\\s*\\(`).exec(rest)
    if (fn) {
      const open = cursor + fn[0].length - 1
      const close = matching(body, open, "(", ")")
      const brace = body.indexOf("{", close)
      if (brace < 0) throw syntaxError(`Layout '${name}': function '${fn[1]}' needs a body`, offset + cursor)
      const end = matching(body, brace, "{", "}")
      members.push({ kind: "function", name: fn[1], parameters: body.slice(open + 1, close), body: body.slice(brace + 1, end) })
      cursor = skipSpace(body, end + 1)
    } else if (property) {
      let next = cursor + property[0].length
      let initializer: string | undefined
      if (property[2]) {
        const end = initializerEnd(body, next)
        initializer = body.slice(next, end).trim()
        next = end
      }
      if (property[1] === "body") {
        throw syntaxError(`Layout '${name}' cannot declare 'body': a Layout arranges the views it is given`, offset + cursor)
      }
      members.push({ kind: "property", name: property[1], initializer })
      cursor = skipSpace(body, next + 1)
    } else if (body[cursor] === ";") {
      cursor = skipSpace(body, cursor + 1)
    } else {
      throw syntaxError(`Layout '${name}' supports only stored properties (var/let) and func members`, offset + cursor)
    }
  }
  return members
}

/** Swift parameters → JS names: `in bounds: CGRect` → `bounds`, `cache: inout ()` → `cache`. */
function lowerLayoutParameters(parameters: string): string {
  return splitTopLevel(parameters).map(parameter => {
    const match = new RegExp(`^\\s*(?:(?:_|${identifier})\\s+)?(${identifier})\\s*(?::[\\s\\S]*)?$`).exec(parameter)
    return match ? match[1] : parameter.trim()
  }).filter(Boolean).join(", ")
}

/** Implicit member values in layout code: `.center` → `"center"`, `.unspecified` → `"unspecified"`. */
function lowerImplicitMembers(source: string): string {
  return outsideLiterals(source, code => code.replace(
    new RegExp(`((?:[(,:=?\\[]|\\breturn)\\s*)\\.(${identifier})(?![\\w$(])`, "g"),
    (_, before: string, member: string) => `${before}${JSON.stringify(member)}`,
  ))
}

/** `subview.place(at: p, anchor: .center)` → `subview.place(namedArguments({ at: p, anchor: "center" }))`. */
function lowerLabeledMemberCalls(source: string): string {
  const call = /\.(place|replacingUnspecifiedDimensions)\s*\(/g
  let output = ""
  let cursor = 0
  for (const match of source.matchAll(call)) {
    const start = match.index ?? 0
    if (start < cursor) continue
    const open = start + match[0].length - 1
    const close = matching(source, open, "(", ")")
    const args = splitTopLevel(source.slice(open + 1, close)).map(argument => argument.trim()).filter(Boolean)
    const labeled = args.some(argument => topLevelColon(argument) >= 0)
    let lowered: string
    if (!labeled) lowered = args.join(", ")
    else if (match[1] === "place") {
      lowered = `namedArguments({ ${args.map(argument => {
        const colon = topLevelColon(argument)
        return colon < 0 ? `at: ${argument}` : `${argument.slice(0, colon).trim()}: ${argument.slice(colon + 1).trim()}`
      }).join(", ")} })`
    } else {
      lowered = args.map(argument => {
        const colon = topLevelColon(argument)
        return colon < 0 ? argument : argument.slice(colon + 1).trim()
      }).join(", ")
    }
    output += `${source.slice(cursor, start)}.${match[1]}(${lowered})`
    cursor = close + 1
  }
  return output + source.slice(cursor)
}

function lowerLayoutStruct(name: string, body: string, offset: number): string {
  const members = parseMembers(name, body, offset)
  const functions = members.filter(member => member.kind === "function")
  for (const required of ["sizeThatFits", "placeSubviews"]) {
    if (!functions.some(member => member.name === required)) throw syntaxError(`Layout '${name}' must implement ${required}(...)`, offset)
  }
  const methodNames = new Set(functions.map(member => member.name))
  const prepare = (code: string): string => lowerLabeledCalls(lowerLabeledMemberCalls(lowerImplicitMembers(lowerSwiftInterpolation(code))), methodNames)
  const props = "__munLayoutProps"
  const properties = members.filter(member => member.kind === "property").map(member => {
    const fallback = member.initializer === undefined ? "undefined" : `(${prepare(member.initializer)})`
    return `const ${member.name} = ${props}.${member.name} === undefined ? ${fallback} : ${props}.${member.name};`
  })
  const lowered = functions.map(member => {
    const source = `function ${member.name}(${lowerLayoutParameters(member.parameters ?? "")}) {${prepare(member.body ?? "")}}`
    return lowerCollectionMembers(source)
  })
  return `const ${name} = defineLayout(${JSON.stringify(name)}, (${props}) => { ${properties.join(" ")} ${lowered.join(" ")} return { sizeThatFits, placeSubviews } })`
}

/** Lower every top-level `struct X: Layout` in a `.mun` module. */
export function lowerLayoutStructs(source: string): string {
  const structs = findLayoutStructs(source)
  let output = source
  for (const item of structs.reverse()) {
    const text = source.slice(item.start, item.end)
    const brace = text.indexOf("{", text.indexOf(":"))
    const exported = /^\s*export\s/.test(text) ? "export " : ""
    const replacement = exported + lowerLayoutStruct(item.name, text.slice(brace + 1, -1), item.start + brace + 1)
    output = output.slice(0, item.start) + replacement + output.slice(item.end)
  }
  return output
}
