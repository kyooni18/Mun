// Split from pipeline.ts without behavior change.
import * as ts from "typescript"
import { parseMunBuilder, type MunBuilderNode, type MunBuilderProgram, type MunCallExpression, type MunStructDeclaration } from "./ast.js"
import { matching, skipString, skipTrivia, splitTopLevel } from "./scanner.js"
import * as Core from "@mun-ui/core/compat"
import { blankOpaqueSpans } from "./shorthand.js"
import { webAccessibilityMembers } from "@mun-ui/core/swiftui-manifest"
import { resolveSemanticCall, type SemanticArgument, type SemanticCallResolution, type SemanticInitializerSymbol, type SemanticViewTypeSymbol } from "@mun-ui/core/compat"
import { canonicalViewSymbols } from "./semantic.js"
import { munBuiltinSymbols } from "./builtins.js"
import { compilerSemanticArgument } from "./pipeline-structs.js"


// Nested named calls are uncommon in ordinary argument expressions. Keep the
// recursive lowering path behind a cheap lexical hint so every positional
// argument does not rescan itself with the full balanced-call scanner.
export const nestedNamedMunCallHint = /\b(?:[A-Z][A-Za-z0-9_$]*\.)*[A-Z][A-Za-z0-9_$]*\s*\([^()\n]*:[^()\n]*\)/
export const validationSourceFileCache = new Map<string, ts.SourceFile>()
export const maximumValidationSourceFiles = 32

export function validationSourceFile(source: string): ts.SourceFile {
  const cached = validationSourceFileCache.get(source)
  if (cached) {
    validationSourceFileCache.delete(source)
    validationSourceFileCache.set(source, cached)
    return cached
  }
  const file = ts.createSourceFile("mun-call-validation.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  validationSourceFileCache.set(source, file)
  while (validationSourceFileCache.size > maximumValidationSourceFiles) {
    const oldest = validationSourceFileCache.keys().next().value as string | undefined
    if (oldest === undefined) break
    validationSourceFileCache.delete(oldest)
  }
  return file
}

/**
 * Compiler-facing view metadata starts with every runtime View so Mun-native
 * and compatibility APIs remain usable. Canonical SwiftUI Views are then
 * replaced by the SDK-audited manifest contract, preventing runtime-only
 * overloads from silently becoming SwiftUI source syntax.
 */
export const canonicalInitializerSymbols = new Map<string, readonly SemanticInitializerSymbol[]>()
for (const symbol of munBuiltinSymbols().values()) {
  if (symbol.kind === "view" && symbol.initializers) canonicalInitializerSymbols.set(symbol.name, symbol.initializers)
}
// Native-only canonical Views keep their contract for call validation; the
// built-in registry reports them as unavailable on the web.
for (const [name, symbol] of canonicalViewSymbols()) {
  if (!canonicalInitializerSymbols.has(name)) canonicalInitializerSymbols.set(name, symbol.initializers)
}
export type InitializerSymbolRegistry = ReadonlyMap<string, readonly SemanticInitializerSymbol[]>

export function symbolsForCall(call: MunCallExpression, registry: InitializerSymbolRegistry = canonicalInitializerSymbols): readonly SemanticInitializerSymbol[] | undefined {
  return registry.get(call.callee)
}

export class MunInitializerSyntaxError extends SyntaxError {
  readonly code = "MUN_INITIALIZER" as const
  readonly offset: number

  constructor(message: string, offset: number) {
    super(message)
    this.name = "MunInitializerSyntaxError"
    this.offset = offset
  }
}

export function buttonInitializerMessage(call: MunCallExpression): string {
  const labels = call.arguments.flatMap(argument => argument.label ? [argument.label] : [])
  if (labels.includes("role")) {
    return "Button with a role must be Button(\"Title\", role: .submit) { action } or Button(role: .destructive, action: { ... }) { label }; roles are .destructive, .cancel, .submit and .reset."
  }
  if (labels.includes("label") && labels.includes("action") && labels.indexOf("label") < labels.indexOf("action")) {
    return "Button arguments must follow declaration order: action:, label:."
  }
  return "Button must use either Button(\"Title\") { action } or Button(action: { ... }) { label }."
}

export function knownCallArguments(call: MunCallExpression): readonly SemanticArgument[] {
  const arguments_ = call.arguments.flatMap((argument, argumentIndex) => {
    if (argument.value.kind === "closure") return [{ label: argument.label, type: "function" }]
    if (call.callee === "ForEach" && argumentIndex === 1 && /^\{\s*(?:id|key)\s*:/.test(argument.value.source) && /=>/.test(argument.value.source)) {
      return [{ label: "key", type: "function" }]
    }
    const named = /^namedArguments\s*\(\s*\{([\s\S]*)\}\s*\)$/.exec(argument.value.source.trim())
    if (named) return splitTopLevel(named[1]).map(value => compilerSemanticArgument(value))
    return [compilerSemanticArgument(argument.label ? `${argument.label}: ${argument.value.source}` : argument.value.source)]
  })
  return call.trailing ? [...arguments_, { type: "function", trailing: true }] : arguments_
}

/**
 * Give arguments without a static type (`action: save`, `item.title`) the
 * loosest type the call allows. A label that names a closure parameter makes
 * the argument a function; anything else is only known at runtime.
 */
function looselyTypedArguments(arguments_: readonly SemanticArgument[], symbols: readonly SemanticInitializerSymbol[]): readonly SemanticArgument[] {
  const closureLabels = new Set(symbols.flatMap(symbol => symbol.parameters)
    .filter(parameter => parameter.kind === "action" || parameter.kind === "viewBuilder")
    .map(parameter => parameter.label))
  return arguments_.map(argument => argument.type !== "unknown" ? argument
    : { ...argument, type: argument.label !== undefined && closureLabels.has(argument.label) ? "function" : "dynamic" })
}

export function resolveKnownCall(call: MunCallExpression, registry: InitializerSymbolRegistry = canonicalInitializerSymbols): {
  readonly symbols: readonly SemanticInitializerSymbol[]
  readonly initializerIndex: number
  readonly resolution: SemanticCallResolution
} | undefined {
  const symbols = symbolsForCall(call, registry)
  if (!symbols) return undefined
  const viewType: SemanticViewTypeSymbol = {
    kind: "view",
    name: call.callee,
    qualifiedName: call.callee,
    initializers: symbols,
    fields: [],
  }
  const arguments_ = knownCallArguments(call)
  let result = resolveSemanticCall(viewType, arguments_)
  if (!result.resolvedInitializer && arguments_.some(argument => argument.type === "unknown")) {
    const loose = resolveSemanticCall(viewType, looselyTypedArguments(arguments_, symbols))
    if (loose.resolvedInitializer) result = loose
  }
  if (!result.resolvedInitializer) {
    if (call.callee === "Button") throw new MunInitializerSyntaxError(buttonInitializerMessage(call), call.range.start)
    if (call.trailing && canonicalInitializerSymbols.get(call.callee) !== symbols) {
      throw new MunInitializerSyntaxError(
        result.diagnostics[0]?.message ?? `No matching initializer for ${call.callee}.`,
        call.range.start,
      )
    }
    return undefined
  }
  return { symbols, initializerIndex: result.resolvedInitializer.index, resolution: result }
}

/**
 * SwiftUI spellings that compile as labeled arguments but cannot be realised on
 * the web: SF Symbols are Apple-licensed artwork Mün does not ship. Reject them
 * here with a clear diagnostic instead of failing when the View is created.
 */
export const webUnavailableLabels: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  Image: { systemName: "Image(systemName:) is not supported: SF Symbols are not available on the web. Use Image(\"url\") or a vector symbol." },
  Label: { systemImage: "Label(_:systemImage:) is not supported: SF Symbols are not available on the web. Use Label(title, icon) with an Image or vector symbol." },
}

export function rejectWebUnavailable(call: MunCallExpression): void {
  const rejected = webUnavailableLabels[call.callee]
  if (!rejected) return
  for (const argument of call.arguments) {
    const message = argument.label ? rejected[argument.label] : undefined
    if (message) throw new MunInitializerSyntaxError(message, call.range.start)
  }
}

/**
 * SwiftUI's `id:` is a key path. A closure there matches no initializer, which
 * without this is only found when the View renders.
 */
export function validateCollectionIdentity(source: string): void {
  if (!/\b(?:ForEach|List)\b/.test(source) || !/\bid\s*:/.test(source)) return
  const blanked = blankOpaqueSpans(source)
  for (const call of blanked.matchAll(/(?<![\w$.])(ForEach|List)\s*\(/g)) {
    const open = call.index + call[0].length - 1
    let offset = open + 1
    for (const argument of splitTopLevel(blanked.slice(offset, matching(blanked, open, "(", ")")))) {
      const closure = /^id\s*:\s*(?:\{|(?:async\s+)?(?:function\b|[A-Za-z_$][\w$]*\s*=>|\([\s\S]*?\)\s*(?::[^=]*)?=>))/
      offset = blanked.indexOf(argument, offset)
      if (closure.test(argument)) {
        throw new MunInitializerSyntaxError(`${call[1]} id: takes a key path, not a closure. Use id: \\.id or id: \\.self; to compute the identity, use ForEach(items, key: item => item.id).`, offset)
      }
      offset += argument.length
    }
  }
}

/**
 * Accessibility traits are a closed SwiftUI set; the web maps only some of
 * them. Name the rest at compile time instead of silently dropping them.
 */
export function validateAccessibilityTraits(source: string): void {
  if (!/\.accessibility(?:AddTraits|RemoveTraits|Container|LiveRegion|Heading)\b/.test(source)) return
  // Blank string contents so a "." inside text is never read as a member.
  let blanked = ""
  for (let cursor = 0; cursor < source.length;) {
    const character = source[cursor]!
    if (character === "\"" || character === "'" || character === "`") {
      const end = skipString(source, cursor)
      blanked += " ".repeat(end - cursor)
      cursor = end
      continue
    }
    blanked += character
    cursor += 1
  }
  for (const call of blanked.matchAll(/\.(accessibility(?:AddTraits|RemoveTraits|Container|LiveRegion|Heading))\s*\(/g)) {
    const open = call.index + call[0].length - 1
    const close = matching(blanked, open, "(", ")")
    const modifier = call[1] as keyof typeof webAccessibilityMembers
    const allowed: readonly string[] = webAccessibilityMembers[modifier]
    for (const member of blanked.slice(open + 1, close).matchAll(/\.([A-Za-z_$][\w$]*)/g)) {
      const dot = open + 1 + member.index
      const before = blanked.slice(0, dot).trimEnd().at(-1) ?? ""
      // `a.b`, `f().b`, `0.5` and `a?.b` are not implicit members; `on ? .b` is.
      if (/[\w$)\]]/.test(before) || blanked[dot - 1] === "?") continue
      const name = member[1]!
      if (allowed.includes(name)) continue
      const anchor = modifier.endsWith("Traits") ? "traits" : modifier === "accessibilityHeading" ? "headings" : modifier === "accessibilityContainer" ? "landmarks-and-semantic-tags" : "live-regions"
      throw new MunInitializerSyntaxError(`.${modifier}(.${name}) has no web mapping. The web supports ${allowed.map(trait => `.${trait}`).join(", ")}; see docs/ACCESSIBILITY.md#${anchor}.`, dot)
    }
  }
}

/** Every modifier a View has at runtime. */
export const modifierNames: ReadonlySet<string> = new Set([
  ...Core.swiftUIStaticModifierNames,
  ...Object.getOwnPropertyNames(Object.getPrototypeOf(Core.Text("")) as object),
])

/** Names from other vocabularies (CSS, UIKit, guesses) and the SwiftUI modifier that does the job. */
const modifierReplacements: Readonly<Record<string, string>> = {
  color: ".foregroundStyle(_:)",
  backgroundColor: ".background(_:)",
  borderRadius: ".clipShape(.rect(cornerRadius:))",
  boxShadow: ".shadow(color:radius:x:y:)",
  onClick: ".onTapGesture { }",
}

/** SwiftUI modifiers Mün does not implement, with what to write meanwhile. */
const missingModifiers: Readonly<Record<string, string>> = {
  safeAreaInset: "Put the bar beside the content in a VStack.",
  glassEffect: "Use a translucent .background(.white.opacity(0.2)).",
}

function editDistance(left: string, right: string): number {
  let row = Array.from({ length: right.length + 1 }, (_, index) => index)
  for (let i = 1; i <= left.length; i += 1) {
    const next = [i]
    for (let j = 1; j <= right.length; j += 1) next.push(Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + (left[i - 1] === right[j - 1] ? 0 : 1)))
    row = next
  }
  return row[right.length]!
}

function unknownModifierMessage(name: string, argument: string): string {
  if (Object.hasOwn(missingModifiers, name)) return `.${name} is a SwiftUI modifier Mün does not support yet. ${missingModifiers[name]}`
  const replacement = Object.hasOwn(modifierReplacements, name) ? modifierReplacements[name]! : undefined
  // One unlabeled argument carries over: `.color(.red)` → `.foregroundStyle(.red)`.
  if (replacement) return `.${name} is not a SwiftUI modifier. Use ${replacement.endsWith("(_:)") && argument && !/[,:\n]/.test(argument) ? replacement.replace(/\(_:\)$/, `(${argument})`) : replacement}.`
  const near = [...modifierNames].map(candidate => ({ candidate, distance: editDistance(name.toLowerCase(), candidate.toLowerCase()) }))
    .sort((a, b) => a.distance - b.distance)[0]!
  return `.${name} is not a modifier Mün knows.${near.distance <= Math.max(1, Math.floor(name.length / 4)) ? ` Did you mean .${near.candidate}?` : " See docs/SWIFTUI_PARITY.md for the supported ones."}`
}

/** Recover a modifier name when an implicit argument has no known owner. */
export function implicitModifierDiagnostic(source: string, offset: number): { message: string; offset: number } | undefined {
  // The parser points at the dot; scope analysis can point at the case name.
  const start = source[offset - 1] === "." ? offset - 1 : offset
  const member = /^\.[A-Za-z_$][\w$]*/.exec(source.slice(start))?.[0]
  const call = /\.\s*([A-Za-z_$][\w$]*)\s*\(\s*$/.exec(source.slice(0, start))
  if (!call || !member || modifierNames.has(call[1]!)) return undefined
  return { message: unknownModifierMessage(call[1]!, member), offset: call.index }
}

/** Offsets just after each read of a struct member declared as a View: `header`, `row(item)`. */
function viewMemberReads(text: string, declarations: readonly MunStructDeclaration[]): { readonly end: number; readonly method: boolean }[] {
  const isView = (type?: string): boolean => /^(?:(?:some|any)\s+)?View$/.test(type?.trim() ?? "")
  const reads: { end: number; method: boolean }[] = []
  for (const declaration of declarations) {
    const body = text.slice(declaration.range.start, declaration.range.end)
    const members = [
      ...[...declaration.fields, ...declaration.computed ?? []].filter(member => isView(member.type)).map(({ name }) => ({ name, method: false })),
      ...(declaration.methods ?? []).filter(member => isView(member.returnType)).map(({ name }) => ({ name, method: true })),
    ]
    for (const { name, method } of members) {
      const word = `(?<![\\w$.])${name.replaceAll("$", "\\$")}(?![\\w$])`
      // An inner binding of the same name can hold any value, so leave that name to it.
      const declared = body.match(new RegExp(`\\b(?:let|const|var|func|function)\\s+${word}`, "g"))?.length ?? 0
      if (declared > 1 || new RegExp(`${word}[^(){}]*?(?:\\)\\s*)?(?:=>|\\bin\\b)|[(,]\\s*(?:[\\w$]+\\s+)?${word}\\s*:`).test(body)) continue
      for (const read of body.matchAll(new RegExp(word + (method ? "(?=\\s*\\()" : "(?=\\s*\\.)"), "g"))) {
        if (/\b(?:func|function)\s+$/.test(body.slice(0, read.index))) continue
        reads.push({ end: declaration.range.start + read.index + name.length, method })
      }
    }
  }
  return reads
}

/**
 * Name a modifier that does not exist, before its arguments reach the TypeScript
 * parser. Only chains that start at a View call or at a struct member declared as
 * a View are read: what a method on any other value means is for that value to say.
 */
export function validateModifierNames(source: string, declarations: readonly MunStructDeclaration[]): void {
  const views = new Set([...canonicalInitializerSymbols.keys(), "Color", "Element", "joinedText", ...declarations.map(declaration => declaration.name)])
  const text = blankOpaqueSpans(source)
  let cursor = 0
  // The initializer's or the modifier's own `( … ) { … } label: { … }`.
  const skipCall = (): void => {
    const open = skipTrivia(text, cursor)
    if (text[open] === "(") cursor = matching(text, open, "(", ")") + 1
    while (true) {
      const label = /^\s*(?:[a-z][\w$]*\s*:\s*)?(?=\{)/.exec(text.slice(cursor))
      if (!label) return
      cursor = matching(text, cursor + label[0].length, "{", "}") + 1
    }
  }
  const checkChain = (color: boolean, circle = false): void => {
    let trimmed = false
    while (true) {
      const member = /^\s*\.\s*([A-Za-z_$][\w$]*)(?=\s*[({])/.exec(text.slice(cursor))
      if (!member) return
      const name = member[1]!
      const dot = cursor + member[0].indexOf(".")
      cursor += member[0].length
      const open = skipTrivia(text, cursor)
      if (name === "trim" || name === "stroke" || name === "fill") {
        const arguments_ = text[open] === "(" ? splitTopLevel(text.slice(open + 1, matching(text, open, "(", ")"))) : []
        const styledStroke = name === "stroke" && arguments_.some(argument => /^style\s*:/.test(argument))
        if (!circle && (name === "trim" || styledStroke)) {
          const spelling = name === "trim" ? ".trim(from:to:)" : ".stroke(_:style:)"
          throw new MunInitializerSyntaxError(`${spelling} is supported on Circle on the web`, dot)
        }
        const paint = arguments_[0] ?? ""
        if ((styledStroke || trimmed && name !== "trim")
          && /^(?:Color)?\.[a-z]\w*\.gradient\b|^(?:LinearGradient|\.linearGradient)\s*\(|^\.\w+Material$/.test(paint)) {
          throw new MunInitializerSyntaxError(`.${name} on a circle path requires a solid color on the web`, dot)
        }
        trimmed ||= name === "trim"
      }
      circle &&= name === "trim"
      trimmed &&= circle
      if (!modifierNames.has(name) && !(color && name === "toString")) {
        const argument = text[open] === "(" ? source.slice(open + 1, matching(text, open, "(", ")")).trim() : ""
        throw new MunInitializerSyntaxError(unknownModifierMessage(name, argument), dot)
      }
      skipCall()
    }
  }
  for (const call of text.matchAll(/(?<![\w$.])(?:(Color)\s*\.\s*([A-Za-z_$][\w$]*)|([A-Z][\w$]*|joinedText)(?=\s*[({]))/g)) {
    const [, color, colorName, constructor] = call
    if (colorName ? !Object.hasOwn(Core.Color, colorName) : !views.has(constructor!)) continue
    if (constructor && /\b(?:struct|class|function|func|new|interface|extends|enum|extension)\s+$/.test(text.slice(Math.max(0, call.index - 24), call.index))) continue
    cursor = call.index + call[0].length
    const initializerStart = skipTrivia(text, cursor)
    if (!color) skipCall()
    if (constructor && text[initializerStart] === "(" && /^\s*\./.test(text.slice(cursor)) && Object.hasOwn(webUnavailableLabels, constructor)) {
      const close = matching(text, initializerStart, "(", ")")
      const initializer = parseMunBuilder(source.slice(call.index, close + 1), call.index).statements[0]
      if (initializer?.kind === "call") rejectWebUnavailable(initializer)
    }
    checkChain(color !== undefined, constructor === "Circle")
  }
  for (const read of viewMemberReads(text, declarations)) {
    cursor = read.end
    if (read.method) cursor = matching(text, skipTrivia(text, cursor), "(", ")") + 1
    checkChain(false)
  }
}

export function validateKnownCalls(program: MunBuilderProgram, registry: InitializerSymbolRegistry = canonicalInitializerSymbols): void {
  const visit = (node: MunBuilderNode): void => {
    if (node.kind === "call") {
      rejectWebUnavailable(node)
      if (node.callee === "Button" || node.trailing) resolveKnownCall(node, registry)
      for (const argument of node.arguments) if (argument.value.kind === "closure") validateKnownCalls(argument.value.body, registry)
      if (node.trailing) validateKnownCalls(node.trailing.body, registry)
      return
    }
    if (node.kind === "conditional") {
      validateKnownCalls(node.then, registry)
      if (node.otherwise) {
        if (node.otherwise.kind === "conditional") validateKnownCalls({ ...node.then, statements: [node.otherwise] }, registry)
        else validateKnownCalls(node.otherwise, registry)
      }
    }
  }
  for (const node of program.statements) visit(node)
}

export function validateKnownTypeScriptCalls(
  source: string,
  registry: InitializerSymbolRegistry = canonicalInitializerSymbols,
  parsedSource?: ts.SourceFile,
): void {
  // SwiftUI-style labels/trailing closures are scanner-owned. Plain positional
  // JS/TS calls deliberately remain the compatibility surface; only Button's
  // constrained positional form needs this AST-side validation.
  if (!/\bButton\s*\(/.test(source)) return
  const file = parsedSource ?? validationSourceFile(source)
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "Button" && registry.has("Button")) {
      // The Mun scanner owns trailing closures. TypeScript sees the call
      // prefix as a complete call, so leave that shape to validateKnownCalls.
      const callText = source.slice(node.expression.end, node.end)
      const hasMunLabels = /(?:^\(|,)\s*[A-Za-z_$][A-Za-z0-9_$]*\s*:/.test(callText)
      if (!hasMunLabels && source[skipTrivia(source, node.end)] !== "{") {
        const callSource = `Button(${node.arguments.map(argument => argument.getText(file)).join(", ")})`
        const parsed = parseMunBuilder(callSource, node.expression.getStart(file)).statements[0]
        if (parsed?.kind === "call") resolveKnownCall(parsed, registry)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
}

const presentationModifiers: ReadonlySet<string> = new Set(["sheet", "alert", "confirmationDialog", "contextMenu"])

export function closureRoleForKnownCall(
  call: MunCallExpression,
  context: { readonly position: "argument" | "trailing"; readonly argumentIndex?: number; readonly label?: string },
  registry: InitializerSymbolRegistry = canonicalInitializerSymbols,
): "value" | "viewBuilder" | "action" | undefined {
  if ((call.callee === "withAnimation" || call.callee === "withTransaction") && context.position === "trailing") return "action"
  // Element has no initializer symbols, but its trailing closure is always its
  // children: lower it as a ViewBuilder so Swift `if cond { }` works there too.
  if (call.callee === "Element" && context.position === "trailing") return "viewBuilder"
  // Presentation modifiers take view content, `if` included.
  if (presentationModifiers.has(call.callee) && context.position === "trailing") return "viewBuilder"
  // This helper is also called while lowering the argument list of a call
  // whose trailing closure has already been split off by the scanner. Such a
  // synthetic prefix can be incomplete (notably Button(action:) before its
  // trailing label), so role inference must fall back to manifest metadata
  // rather than re-diagnosing the partial call.
  let resolved: ReturnType<typeof resolveKnownCall>
  try { resolved = resolveKnownCall(call, registry) } catch (error) {
    if (!(error instanceof MunInitializerSyntaxError)) throw error
    resolved = undefined
  }
  const resolvedArgumentIndex = context.position === "trailing"
    ? Math.max(0, knownCallArguments(call).length - 1)
    : context.label
      ? call.arguments.findIndex(argument => argument.label === context.label)
      : context.argumentIndex ?? 0
  const sharedRole = resolved?.resolution.closureRoles[resolvedArgumentIndex]
  if (sharedRole) return sharedRole === "binding" ? undefined : sharedRole
  const symbols = resolved?.symbols ?? symbolsForCall(call, registry) ?? []
  const parameters = resolved?.symbols[resolved.initializerIndex]?.parameters
    ?? (context.position === "trailing"
      ? symbols.find(symbol => symbol.parameters.at(-1)?.trailing)?.parameters
      : context.label
        ? symbols.find(symbol => symbol.parameters.some(parameter => parameter.label === context.label))?.parameters
        : undefined)
    ?? []
  const role = (kind: SemanticInitializerSymbol["parameters"][number]["kind"] | undefined): "value" | "viewBuilder" | "action" | undefined => kind === "binding" ? undefined : kind
  if (context.position === "trailing") return role(parameters.at(-1)?.kind)
  if (context.label) return role(parameters.find(parameter => parameter.label === context.label)?.kind)
  const index = context.argumentIndex ?? 0
  let positional = 0
  for (const argument of call.arguments.slice(0, index)) if (!argument.label) positional += 1
  return role(parameters[positional]?.kind)
}

/** Classify this closure, not actions/helpers nested inside its View content. */
export function closureEffects(source: string): { asynchronous: boolean; statements: boolean } {
  // The caller supplies lowered TypeScript, so nested Mun actions are ordinary
  // function nodes and TypeScript owns the lexical function boundaries.
  if (!/\b(?:await|const|let|var|return|throw)\b/.test(source)) return { asynchronous: false, statements: false }
  const file = ts.createSourceFile("mun-closure.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  let asynchronous = false
  let statements = false
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return
    if (ts.isAwaitExpression(node) || (ts.isForOfStatement(node) && node.awaitModifier)) asynchronous = true
    if (ts.isVariableStatement(node) || ts.isReturnStatement(node) || ts.isThrowStatement(node)) statements = true
    ts.forEachChild(node, visit)
  }
  visit(file)
  return { asynchronous, statements }
}
