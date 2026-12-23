// Split from ui-ir.ts without behavior change.
import { horizontalAlignments, overlayAlignments, paddingEdges } from './native-member-contract.js'
import { munMotionPropertyBit, type MunMotionExecutionPlan, type MunMotionProperty, type MunUiAction, type MunUiAlignment, type MunUiExpression, type MunUiKeyPressPhase, type MunUiLayout, type MunUiNode, type MunUiOverlayAlignment, type MunUiPaint, type MunUiSelectionOption, type MunUiScalar, type MunUiShapeKind, type SemanticInitializerSymbol, type MunUiTypography } from "@mun-ui/core"
import { munExtension, swiftUIApiManifest, type SwiftUIViewSpec } from "@mun-ui/core/swiftui-manifest"
import { parseMunBuilder, type MunBuilderNode, type MunCallExpression, type MunClosureExpression, type MunStructDeclaration } from "./ast.js"
import { lowerPaint, lowerFontValue, lowerFontWeight, validateContentTransitionValue } from "./native-values.js"
import { splitTopLevel } from "./scanner.js"
import { type ModifierCall, type UiBindings, type ComponentSemanticArgument, UiLowerer } from "./ui-ir.js"
import { literal, keyPathFromSource, lowerValueExpression, numberValue, bindingState, actionFromClosure, lowerTransition } from "./ui-ir-expressions.js"


export function skipQuoted(source: string, index: number): number {
  const quote = source[index]
  for (let cursor = index + 1; cursor < source.length; cursor += 1) {
    if (source[cursor] === "\\") { cursor += 1; continue }
    if (source[cursor] === quote) return cursor + 1
  }
  throw new SyntaxError("Unclosed string while reading Mün view modifiers")
}

/** Comments may stand between modifiers. Same-length blanks keep every offset. */
function blankComments(source: string): string {
  if (!source.includes("//") && !source.includes("/*")) return source
  let result = ""
  let copied = 0
  for (let cursor = 0; cursor < source.length; cursor += 1) {
    const character = source[cursor]
    if (character === "\"" || character === "'" || character === "`") {
      cursor = skipQuoted(source, cursor) - 1
      continue
    }
    if (character !== "/") continue
    const block = source[cursor + 1] === "*"
    if (!block && source[cursor + 1] !== "/") continue
    const close = source.indexOf(block ? "*/" : "\n", cursor + 2)
    const end = close < 0 ? source.length : block ? close + 2 : close
    result += source.slice(copied, cursor) + source.slice(cursor, end).replace(/[^\n]/g, " ")
    copied = end
    cursor = end - 1
  }
  return result + source.slice(copied)
}

export function findMatchingParenthesis(source: string, openIndex: number, open = "(", close = ")"): number {
  let depth = 1
  for (let cursor = openIndex + 1; cursor < source.length; cursor += 1) {
    const character = source[cursor]
    if (character === "\"" || character === "'" || character === "`") {
      cursor = skipQuoted(source, cursor) - 1
      continue
    }
    if (character === open) depth += 1
    else if (character === close) {
      depth -= 1
      if (depth === 0) return cursor
    }
  }
  throw new SyntaxError(open === "(" ? "Unclosed modifier argument list in Mün source" : "Unclosed modifier closure in Mün source")
}

export function firstTopLevelModifier(source: string): number {
  const stack: string[] = []
  const closes: Record<string, string> = { "(": ")", "{": "}", "[": "]" }
  for (let cursor = 0; cursor < source.length; cursor += 1) {
    const character = source[cursor]
    if (character === "\"" || character === "'" || character === "`") {
      cursor = skipQuoted(source, cursor) - 1
      continue
    }
    if (character === "(" || character === "{" || character === "[") {
      stack.push(character)
      continue
    }
    if (character === ")" || character === "}" || character === "]") {
      const open = stack.at(-1)
      if (open && closes[open] === character) stack.pop()
      continue
    }
    if (character === "." && stack.length === 0 && /[A-Za-z_$]/.test(source[cursor + 1] ?? "")) return cursor
  }
  return -1
}

export function modifierArguments(source: string, trailing?: string): Pick<ModifierCall, "arguments" | "trailing"> {
  if (!source.trim() && trailing === undefined) return { arguments: [] }
  const program = parseMunBuilder(`M(${source})${trailing === undefined ? "" : ` ${trailing}`}`)
  const statement = program.statements[0]
  if (!statement || statement.kind !== "call") throw new SyntaxError(`Invalid Mün modifier arguments: ${source}`)
  return { arguments: statement.arguments, ...(statement.trailing ? { trailing: statement.trailing } : {}) }
}

export function splitViewChain(source: string): { readonly base: MunBuilderNode; readonly modifiers: readonly ModifierCall[] } {
  const trimmed = blankComments(source).trim()
  const firstDot = firstTopLevelModifier(trimmed)
  if (firstDot < 0) {
    const program = parseMunBuilder(trimmed)
    if (program.statements.length !== 1) throw new SyntaxError(`Expected one Mün view expression: ${trimmed}`)
    return { base: program.statements[0], modifiers: [] }
  }

  const baseSource = trimmed.slice(0, firstDot).trim()
  const program = parseMunBuilder(baseSource)
  if (program.statements.length !== 1) throw new SyntaxError(`Expected one Mün base view expression: ${baseSource}`)

  const modifiers: ModifierCall[] = []
  let cursor = firstDot
  while (cursor < trimmed.length) {
    while (/\s/.test(trimmed[cursor] ?? "")) cursor += 1
    if (trimmed[cursor] !== ".") throw new SyntaxError(`Expected Mün view modifier near: ${trimmed.slice(cursor)}`)
    cursor += 1
    while (/\s/.test(trimmed[cursor] ?? "")) cursor += 1
    const nameStart = cursor
    while (/[A-Za-z0-9_$]/.test(trimmed[cursor] ?? "")) cursor += 1
    const name = trimmed.slice(nameStart, cursor)
    while (/\s/.test(trimmed[cursor] ?? "")) cursor += 1
    // `.name(args)`, `.name(args) { … }` or `.name { … }` (trailing closure).
    let argumentSource = ""
    const hasArgumentList = trimmed[cursor] === "("
    if (hasArgumentList) {
      const close = findMatchingParenthesis(trimmed, cursor)
      argumentSource = trimmed.slice(cursor + 1, close)
      cursor = close + 1
    }
    let lookahead = cursor
    while (/\s/.test(trimmed[lookahead] ?? "")) lookahead += 1
    let trailing: string | undefined
    if (trimmed[lookahead] === "{") {
      const close = findMatchingParenthesis(trimmed, lookahead, "{", "}")
      trailing = trimmed.slice(lookahead, close + 1)
      cursor = close + 1
    } else if (!hasArgumentList) {
      throw new SyntaxError(`Modifier .${name} requires an argument list`)
    }
    modifiers.push({ name, ...modifierArguments(argumentSource, trailing) })
  }

  return { base: program.statements[0], modifiers }
}

export function expressionIsDynamic(value: MunUiExpression | undefined): value is MunUiExpression {
  return !!value && value.kind !== "literal"
}

export interface StructDeclarationIndex {
  readonly byQualifiedName: ReadonlyMap<string, MunStructDeclaration>
  readonly qualifiedNameByDeclaration: ReadonlyMap<MunStructDeclaration, string>
}

export function collectStructDeclarations(
  declarations: readonly MunStructDeclaration[],
  prefix = "",
  byQualifiedName = new Map<string, MunStructDeclaration>(),
  qualifiedNameByDeclaration = new Map<MunStructDeclaration, string>(),
): StructDeclarationIndex {
  for (const declaration of declarations) {
    const qualifiedName = prefix ? `${prefix}.${declaration.name}` : declaration.name
    byQualifiedName.set(qualifiedName, declaration)
    qualifiedNameByDeclaration.set(declaration, qualifiedName)
    collectStructDeclarations(
      declaration.nested ?? [],
      qualifiedName,
      byQualifiedName,
      qualifiedNameByDeclaration,
    )
  }
  return { byQualifiedName, qualifiedNameByDeclaration }
}

export type UiIdentitySegment = string | number
export type UiIdentityPath = readonly UiIdentitySegment[]
export type UiStateIdentityPath = UiIdentityPath | null

export function identityPathKey(path: UiIdentityPath): string {
  return path.map(segment => typeof segment === "number" ? `#${segment}` : segment).join("/")
}

export function childIdentityPath(path: UiStateIdentityPath, ...segments: UiIdentitySegment[]): UiStateIdentityPath {
  return path ? [...path, ...segments] : null
}

export function encodedIdentityKeySegment(key: string | number): string {
  return typeof key === "number"
    ? `n:${Object.is(key, -0) ? "0" : String(key)}`
    : `s:${encodeURIComponent(key)}`
}

export function keyedIdentityPath(path: UiIdentityPath, key: string | number): UiIdentityPath {
  const parent = path.at(-2) === "child" ? path.slice(0, -2) : path
  return [...parent, "key", encodedIdentityKeySegment(key)]
}

export function keyedStateIdentityPath(path: UiStateIdentityPath, key: string | number): UiStateIdentityPath {
  return path ? keyedIdentityPath(path, key) : null
}

export function nodeIdentityPathForModifiers(
  path: UiIdentityPath,
  modifiers: readonly ModifierCall[],
  bindings: UiBindings,
): UiIdentityPath {
  let current = path
  for (const modifier of modifiers) {
    if (modifier.name !== "id") continue
    const identityKey = semanticIdentityKey(idModifierSource(modifier), bindings)
    if (identityKey.kind !== "literal") continue
    if (typeof identityKey.value !== "string" && typeof identityKey.value !== "number") continue
    current = keyedIdentityPath(current, identityKey.value)
  }
  return current
}

export function stateIdentityPathForModifiers(
  path: UiStateIdentityPath,
  modifiers: readonly ModifierCall[],
  bindings: UiBindings,
): UiStateIdentityPath {
  let current = path
  for (const modifier of modifiers) {
    if (modifier.name !== "id") continue
    const identityKey = semanticIdentityKey(idModifierSource(modifier), bindings)
    if (identityKey.kind !== "literal") return null
    if (typeof identityKey.value !== "string" && typeof identityKey.value !== "number") return null
    current = keyedStateIdentityPath(current, identityKey.value)
  }
  return current
}

export interface NativeCallContext {
  readonly lowerer: UiLowerer
  readonly call: MunCallExpression
  readonly args: ReadonlyMap<string, ComponentSemanticArgument>
  readonly bindings: UiBindings
  readonly path: UiIdentityPath
  readonly statePath: UiStateIdentityPath
}

export function argumentSource(context: { readonly args: ReadonlyMap<string, ComponentSemanticArgument> }, name: string): string | undefined {
  const argument = context.args.get(name)?.sourceArgument
  return argument?.value.kind === "raw" ? argument.value.source.trim() : undefined
}

export function argumentClosure(context: { readonly args: ReadonlyMap<string, ComponentSemanticArgument> }, name: string): MunClosureExpression | undefined {
  const argument = context.args.get(name)
  if (argument?.trailingClosure) return argument.trailingClosure
  return argument?.sourceArgument?.value.kind === "closure" ? argument.sourceArgument.value : undefined
}

export function staticTitle(source: string | undefined, bindings: UiBindings, what: string): string {
  const value = source === undefined ? undefined : lowerValueExpression(source, bindings)
  if (value?.kind === "literal" && typeof value.value === "string") return value.value
  throw new SyntaxError(`${what} must be a string literal in native Mün: ${source}`)
}

/** `Text("literal")` as a prompt or label. */
export function staticTextView(source: string, what: string): string {
  const statement = parseMunBuilder(source.trim()).statements[0]
  const argument = statement?.kind === "call" && statement.callee === "Text" && !statement.trailing && statement.arguments.length === 1
    ? statement.arguments[0]
    : undefined
  const text = argument && argument.label === undefined && argument.value.kind === "raw" ? argument.value.source.trim() : undefined
  if (text && /^"(?:[^"\\]|\\.)*"$/.test(text)) return JSON.parse(text) as string
  throw new SyntaxError(`${what} must be Text with a string literal in native Mün: ${source.trim()}`)
}

export function closureLabel(closure: MunClosureExpression | undefined, what: string): string {
  if (!closure || closure.body.statements.length !== 1) throw new SyntaxError(`${what} must contain exactly one Text`)
  const statement = closure.body.statements[0]
  return staticTextView(statement.kind === "raw" || statement.kind === "call" ? closure.bodySource : "", what)
}

export function horizontalAlignment(source: string | undefined): MunUiAlignment | undefined {
  if (source === undefined) return undefined
  const value = source.trim().replace(/^(?:HorizontalAlignment)?\./, "")
  if ((horizontalAlignments as readonly string[]).includes(value)) return value as MunUiAlignment
  throw new SyntaxError(`VStack alignment must be .leading, .center or .trailing: ${source}`)
}

export function verticalAlignment(source: string | undefined): MunUiAlignment | undefined {
  if (source === undefined) return undefined
  const value = source.trim().replace(/^(?:VerticalAlignment)?\./, "")
  if (value === "top") return "leading"
  if (value === "bottom") return "trailing"
  if (value === "center") return "center"
  if (value === "firstTextBaseline" || value === "lastTextBaseline") {
    throw new SyntaxError(`HStack text-baseline alignment is not implemented by native Mün: ${source}`)
  }
  throw new SyntaxError(`HStack alignment must be .top, .center or .bottom: ${source}`)
}

export const alignments: readonly MunUiOverlayAlignment[] = overlayAlignments

export function alignment(source: string | undefined, what: string): MunUiOverlayAlignment | undefined {
  if (source === undefined) return undefined
  const value = source.trim().replace(/^(?:Alignment)?\./, "")
  if ((alignments as readonly string[]).includes(value)) return value as MunUiOverlayAlignment
  throw new SyntaxError(`${what} must be an Alignment such as .center or .topLeading: ${source}`)
}

/** System-default metrics (global divergence `defaultMetrics`). */
export const defaultStackSpacing = 8
export const defaultPadding = 16

export const flexibleBoth: MunUiLayout = { maxWidth: "infinity", maxHeight: "infinity" }

export function shapeNode(context: NativeCallContext, shape: MunUiShapeKind, cornerRadius?: number): MunUiNode {
  return {
    kind: "panel",
    id: context.lowerer.id("panel", context.path),
    shape,
    // Shapes fill the space they are offered, like SwiftUI shapes.
    layout: flexibleBoth,
    ...(cornerRadius !== undefined ? { visual: { cornerRadius } } : {}),
  }
}

export function cornerStyle(source: string | undefined): void {
  if (source === undefined) return
  const value = source.trim().replace(/^(?:RoundedCornerStyle)?\./, "")
  if (value !== "continuous" && value !== "circular") throw new SyntaxError(`Corner style must be .continuous or .circular: ${source}`)
}

/** Picker content: `Text("Label").tag(value)` rows, optionally `.disabled(true)`. */
export function pickerOptions(closure: MunClosureExpression | undefined): readonly MunUiSelectionOption[] {
  if (!closure) throw new SyntaxError("Picker requires content")
  const seen = new Set<string>()
  return closure.body.statements.map((statement, index) => {
    if (statement.kind === "conditional") throw new SyntaxError(`Picker content #${index + 1} must be Text(…).tag(…); conditionals are not supported`)
    const source = statement.kind === "raw"
      ? statement.source.trim()
      : closure.bodySource.slice(statement.range.start - closure.body.range.start, statement.range.end - closure.body.range.start).trim()
    const dot = firstTopLevelModifier(blankComments(source))
    const label = staticTextView(dot < 0 ? source : source.slice(0, dot), `Picker content #${index + 1}`)
    const modifiers = dot < 0 ? [] : splitViewChain(source).modifiers
    let value: MunUiScalar | undefined
    let disabled = false
    for (const modifier of modifiers) {
      const argument = modifier.arguments[0]
      const raw = argument?.value.kind === "raw" ? argument.value.source.trim() : undefined
      if (modifier.name === "tag" && modifier.arguments.length === 1 && argument.label === undefined && raw !== undefined) {
        const lowered = lowerValueExpression(raw)
        if (lowered.kind !== "literal" || (typeof lowered.value !== "string" && (typeof lowered.value !== "number" || !Number.isFinite(lowered.value)))) {
          throw new SyntaxError(`Picker tag must be a static string or number: ${raw}`)
        }
        value = lowered.value
      } else if (modifier.name === "disabled" && modifier.arguments.length === 1 && raw !== undefined) {
        if (raw !== "true" && raw !== "false") throw new SyntaxError(`Picker option .disabled(_:) must be a static Bool: ${raw}`)
        disabled = raw === "true"
      } else {
        throw new SyntaxError(`Picker content supports only .tag(_:) and .disabled(_:), found .${modifier.name}`)
      }
    }
    if (value === undefined) throw new SyntaxError(`Picker content #${index + 1} requires .tag(_:)`)
    const key = `${typeof value}:${String(value)}`
    if (seen.has(key)) throw new SyntaxError("Picker tags must be unique")
    seen.add(key)
    return { label, value, ...(disabled ? { disabled } : {}) }
  })
}

export function stackChildren(context: NativeCallContext): MunUiNode[] {
  return builderChildren(context, "content")
}

function builderChildren(context: NativeCallContext, name: "content" | "label"): MunUiNode[] {
  const closure = argumentClosure(context, name)
  return closure ? context.lowerer.lowerProgram(closure.body, context.bindings, [...context.path, name], childIdentityPath(context.statePath, name)) : []
}

/**
 * Native implementations of manifest View overloads, keyed `View.signature`.
 * Their keys are the compiler's implementation metadata (nativeLoweringMetadata).
 */
export const nativeViews: Readonly<Record<string, (context: NativeCallContext) => MunUiNode[]>> = {
  "Text.init(_:)": context => [textNode(context, argumentSource(context, "content"))],
  "Text.init(verbatim:)": context => [textNode(context, argumentSource(context, "verbatim"))],
  "Button.init(_:action:)": context => [actionNode(context, [
    textNode({ ...context, path: [...context.path, "label"] }, argumentSource(context, "title")),
  ])],
  "Button.init(action:label:)": context => [actionNode(context, builderChildren(context, "label"))],
  "TextField.init(_:text:)": context => [textFieldNode(context, staticTitle(argumentSource(context, "title"), context.bindings, "TextField title"))],
  "TextField.init(_:text:prompt:)": context => [textFieldNode(context, staticTitle(argumentSource(context, "title"), context.bindings, "TextField title"), staticTextView(argumentSource(context, "prompt") ?? "", "TextField prompt"))],
  "SecureField.init(_:text:)": context => [textFieldNode(context, staticTitle(argumentSource(context, "title"), context.bindings, "SecureField title"), undefined, true)],
  "SecureField.init(_:text:prompt:)": context => [textFieldNode(context, staticTitle(argumentSource(context, "title"), context.bindings, "SecureField title"), staticTextView(argumentSource(context, "prompt") ?? "", "SecureField prompt"), true)],
  "Toggle.init(_:isOn:)": context => [toggleNode(context, staticTitle(argumentSource(context, "title"), context.bindings, "Toggle title"))],
  "Toggle.init(isOn:label:)": context => [toggleNode(context, closureLabel(argumentClosure(context, "label"), "Toggle label"))],
  "ProgressView.init(value:total:)": context => [progressNode(context)],
  "ProgressView.init(_:value:total:)": context => [progressNode(context, staticTitle(argumentSource(context, "title"), context.bindings, "ProgressView title"))],
  "Spacer.init(minLength:)": context => {
    const minLength = numberValue(argumentSource(context, "minLength"), undefined, context.bindings)
    if (minLength !== undefined && minLength < 0) throw new SyntaxError(`Spacer minLength must not be negative: ${minLength}`)
    return [{ kind: "spacer", id: context.lowerer.id("spacer", context.path), ...(minLength !== undefined ? { minLength } : {}) }]
  },
  "Divider.init()": context => [{ kind: "divider", id: context.lowerer.id("divider", context.path) }],
  "Picker.init(_:selection:content:)": context => {
    const title = staticTitle(argumentSource(context, "title"), context.bindings, "Picker title")
    return [{
      kind: "radioGroup",
      id: context.lowerer.id("radioGroup", context.path),
      state: bindingState(argumentSource(context, "selection"), context.bindings, "Picker"),
      options: pickerOptions(argumentClosure(context, "content")),
      accessibility: { role: "radioGroup", label: title },
    }]
  },
  "VStack.init(alignment:spacing:content:)": context => {
    const spacing = numberValue(argumentSource(context, "spacing"), defaultStackSpacing, context.bindings)
    const align = horizontalAlignment(argumentSource(context, "alignment"))
    return [{ kind: "column", id: context.lowerer.id("column", context.path), layout: { spacing, ...(align ? { alignment: align } : {}) }, accessibility: { role: "group" }, children: stackChildren(context) }]
  },
  "HStack.init(alignment:spacing:content:)": context => {
    const spacing = numberValue(argumentSource(context, "spacing"), defaultStackSpacing, context.bindings)
    const align = verticalAlignment(argumentSource(context, "alignment"))
    return [{ kind: "row", id: context.lowerer.id("row", context.path), layout: { spacing, ...(align ? { alignment: align } : {}) }, accessibility: { role: "group" }, children: stackChildren(context) }]
  },
  "ZStack.init(alignment:content:)": context => {
    const align = alignment(argumentSource(context, "alignment"), "ZStack alignment")
    return [{ kind: "overlay", id: context.lowerer.id("overlay", context.path), ...(align ? { alignment: align } : {}), accessibility: { role: "group" }, children: stackChildren(context) }]
  },
  "ScrollView.init(_:content:)": context => {
    const raw = argumentSource(context, "axes")?.replace(/^(?:Axis\.Set)?\./, "")
    if (raw !== undefined && raw !== "vertical" && raw !== "horizontal") {
      throw new SyntaxError(`ScrollView axes must be .vertical or .horizontal in native Mün: ${argumentSource(context, "axes")}`)
    }
    return [{
      kind: "scroll",
      id: context.lowerer.id("scroll", context.path),
      axis: raw === "horizontal" ? "horizontal" : "vertical",
      // A ScrollView takes the space it is offered, like SwiftUI's.
      layout: flexibleBoth,
      accessibility: { role: "group" },
      children: stackChildren(context),
    }]
  },
  "ForEach.init(_:id:content:)": context => [context.lowerer.lowerForEach(context, keyPathFromSource(argumentSource(context, "id")))],
  "ForEach.init(_:content:)": context => [context.lowerer.lowerForEach(context, ["id"])],
  "Group.init(content:)": context => stackChildren(context),
  "Rectangle.init()": context => [shapeNode(context, "rectangle")],
  "RoundedRectangle.init(cornerRadius:style:)": context => {
    cornerStyle(argumentSource(context, "style"))
    const radius = numberValue(argumentSource(context, "cornerRadius"), undefined, context.bindings)
    return [shapeNode(context, "roundedRectangle", radius)]
  },
  "Circle.init()": context => [shapeNode(context, "circle")],
  "Capsule.init(style:)": context => {
    cornerStyle(argumentSource(context, "style"))
    return [shapeNode(context, "capsule")]
  },
}

export function textNode(context: NativeCallContext, source: string | undefined): MunUiNode {
  if (!source) throw new SyntaxError("Text requires content")
  const value = lowerValueExpression(source, context.bindings)
  return {
    kind: "text",
    id: context.lowerer.id("text", context.path),
    value,
    accessibility: {
      role: "text",
      ...(value.kind === "literal" && typeof value.value === "string" ? { label: value.value } : {}),
    },
  }
}

function actionNode(context: NativeCallContext, children: MunUiNode[]): MunUiNode {
  const closure = argumentClosure(context, "action")
  if (!closure) throw new SyntaxError("Button requires an action closure")
  return {
    kind: "action",
    id: context.lowerer.id("action", context.path),
    children,
    action: actionFromClosure(closure.bodySource, context.bindings),
    accessibility: { role: "button" },
  }
}

export function textFieldNode(context: NativeCallContext, title: string, prompt?: string, secure = false): MunUiNode {
  const placeholder = prompt ?? title
  return {
    kind: "textField",
    id: context.lowerer.id("textField", context.path),
    state: bindingState(argumentSource(context, "text"), context.bindings, secure ? "SecureField" : "TextField"),
    ...(placeholder ? { placeholder } : {}),
    ...(secure ? { secure } : {}),
    // A TextField takes the width it is offered, like SwiftUI's.
    layout: { maxWidth: "infinity" },
    accessibility: { role: "textField", ...(title ? { label: title } : {}) },
  }
}

export function toggleNode(context: NativeCallContext, label: string): MunUiNode {
  return {
    kind: "toggle",
    id: context.lowerer.id("toggle", context.path),
    state: bindingState(argumentSource(context, "isOn"), context.bindings, "Toggle"),
    label,
    accessibility: { role: "checkBox", label },
  }
}

export function progressNode(context: NativeCallContext, label?: string): MunUiNode {
  const total = argumentSource(context, "total")
  return {
    kind: "progress",
    id: context.lowerer.id("progress", context.path),
    value: lowerValueExpression(argumentSource(context, "value")!, context.bindings),
    ...(total !== undefined ? { total: lowerValueExpression(total, context.bindings) } : {}),
    ...(label ? { label } : {}),
    accessibility: { role: "progressIndicator", ...(label ? { label } : {}) },
  }
}

/** `Window(_:width:height:content:)` — the Mün desktop window extension. */
export const windowSymbols: readonly SemanticInitializerSymbol[] = [{
  kind: "initializer",
  index: 0,
  signature: "init(_:width:height:content:)",
  parameters: [
    { kind: "value", name: "title", labelRequired: false, required: true, type: "string" },
    { kind: "value", name: "width", label: "width", labelRequired: true, required: false, type: "number" },
    { kind: "value", name: "height", label: "height", labelRequired: true, required: false, type: "number" },
    { kind: "viewBuilder", name: "content", label: "content", labelRequired: true, required: true, trailing: true },
  ],
}]

export interface ModifierStep {
  readonly modifier: ModifierCall
  readonly signature: string
  readonly args: ReadonlyMap<string, ComponentSemanticArgument>
}

/**
 * Inside-out stages of Mün's native box model. A modifier applied after a
 * later-stage one wraps the View, so SwiftUI's modifier order is observable:
 * `.padding().background(c)` paints the padding, `.background(c).padding()`
 * does not.
 */
export const modifierStages: Readonly<Record<string, number>> = { padding: 1, frame: 2, background: 3, cornerRadius: 4, opacity: 5, offset: 5 }

export const controlKinds = new Set<MunUiNode["kind"]>(["action", "textField", "radioGroup", "toggle"])
export const foregroundKinds = new Set<MunUiNode["kind"]>(["text", "panel", "action", "textField", "toggle", "progress"])

export function flexibleOn(node: MunUiNode, horizontal: boolean): boolean {
  const layout = node.layout
  return horizontal
    ? layout?.width === undefined && layout?.maxWidth !== undefined
    : layout?.height === undefined && layout?.maxHeight !== undefined
}

export function childrenOf(node: MunUiNode): readonly MunUiNode[] {
  switch (node.kind) {
    case "column": case "row": case "overlay": case "scroll": case "forEach": return node.children
    case "action": return node.children ?? []
    case "conditional": return [...node.then, ...node.otherwise]
    case "window": return [node.child]
    default: return []
  }
}

export function withChildren(node: MunUiNode, map: (child: MunUiNode) => MunUiNode): MunUiNode {
  switch (node.kind) {
    case "column": case "row": case "overlay": case "scroll": case "forEach":
      return { ...node, children: node.children.map(map) } as MunUiNode
    case "action":
      return node.children ? { ...node, children: node.children.map(map) } : node
    case "conditional":
      return { ...node, then: node.then.map(map), otherwise: node.otherwise.map(map) }
    case "window":
      return { ...node, child: map(node.child) }
    default:
      return node
  }
}

/** The nearest buttonStyle modifier in the View tree wins. */
function inheritButtonStyle(node: MunUiNode, buttonStyle: "automatic" | "plain"): MunUiNode {
  const current = node.kind === "action" && node.buttonStyle === undefined ? { ...node, buttonStyle } : node
  return withChildren(current, child => inheritButtonStyle(child, buttonStyle))
}
/** Typography set by an outer modifier reaches every Text below that has not set the same field itself. */
export function inheritTypography(node: MunUiNode, font: MunUiTypography): MunUiNode {
  let current = node
  if (current.kind === "text") {
    const merged: Record<string, unknown> = { ...font }
    for (const [key, value] of Object.entries(current.font ?? {})) if (value !== undefined) merged[key] = value
    current = { ...current, font: merged as MunUiTypography }
  }
  return withChildren(current, child => inheritTypography(child, font))
}

export function inheritEnvironment(node: MunUiNode, environment: { readonly disabled?: MunUiExpression; readonly foreground?: MunUiPaint }): MunUiNode {
  let current = node
  if (environment.disabled && controlKinds.has(current.kind)) {
    const enabled: MunUiExpression = { kind: "not", value: environment.disabled }
    const existing = current.accessibility?.enabled
    current = {
      ...current,
      accessibility: {
        ...(current.accessibility ?? { role: "group" }),
        enabled: existing ? { kind: "binary", operator: "and", left: existing, right: enabled } : enabled,
      },
    } as MunUiNode
  }
  if (environment.foreground && foregroundKinds.has(current.kind) && !current.visual?.foreground) {
    current = { ...current, visual: { ...current.visual, foreground: environment.foreground } } as MunUiNode
  }
  return withChildren(current, child => inheritEnvironment(child, environment))
}

/** The innermost semantic node under compiler-made wrappers. */
export function semanticCore(node: MunUiNode, wrappers: ReadonlySet<MunUiNode>, update: (node: MunUiNode) => MunUiNode): MunUiNode {
  if (wrappers.has(node) && node.kind === "overlay" && node.children.length === 1) {
    return { ...node, children: [semanticCore(node.children[0], wrappers, update)] }
  }
  return update(node)
}

export class NodeComposer {
  node: MunUiNode
  #stage = 0
  #wrapperCount = 0
  readonly #wrappers = new Set<MunUiNode>()
  /** Modifier index at which each dynamic property was last written on the current level. */
  #setAt = new Map<MunMotionProperty, number>()

  constructor(node: MunUiNode, private readonly animations: readonly { readonly index: number; readonly plan: MunMotionExecutionPlan; readonly trigger?: MunUiExpression }[]) {
    this.node = node
  }

  get stage(): number { return this.#stage }

  isWrapper(node = this.node): boolean { return this.#wrappers.has(node) }

  /** Begin a new layer around the current node. */
  wrap(alignment?: MunUiOverlayAlignment): void {
    const inner = this.#finalize(this.node)
    const { identityKey, transition, ...rest } = inner
    this.#wrapperCount += 1
    const wrapper: MunUiNode = {
      kind: "overlay",
      id: `${inner.id}~${this.#wrapperCount}`,
      ...(identityKey ? { identityKey } : {}),
      ...(transition ? { transition } : {}),
      ...(alignment && alignment !== "center" ? { alignment } : {}),
      children: [rest as MunUiNode],
    }
    this.#wrappers.add(wrapper)
    this.node = wrapper
    this.#stage = 0
    this.#setAt = new Map()
  }

  enter(stage: number): void {
    if (this.#stage > stage) this.wrap()
    this.#stage = Math.max(this.#stage, stage)
  }

  layout(update: MunUiLayout, index: number): void {
    this.node = { ...this.node, layout: { ...this.node.layout, ...update } } as MunUiNode
    if (update.width !== undefined) this.#setAt.set("width", index)
    if (update.height !== undefined) this.#setAt.set("height", index)
  }

  visual(update: MunUiNode["visual"] & {}, index: number): void {
    this.node = { ...this.node, visual: { ...this.node.visual, ...update } } as MunUiNode
    if (update.opacity !== undefined) this.#setAt.set("opacity", index)
    if (update.translationX !== undefined) this.#setAt.set("translationX", index)
    if (update.translationY !== undefined) this.#setAt.set("translationY", index)
  }

  /** Apply to the innermost semantic node (labels, enabled state). */
  semantic(update: (node: MunUiNode) => MunUiNode): void {
    this.node = semanticCore(this.node, this.#wrappers, update)
  }

  meta(update: Partial<Pick<MunUiNode, "identityKey" | "transition" | "lifecycle" | "events">>): void {
    this.node = { ...this.node, ...update } as MunUiNode
  }

  /** Rewrite the current node in place (environment inheritance). */
  transform(update: (node: MunUiNode) => MunUiNode): void {
    const wrapper = this.#wrappers.has(this.node)
    this.node = update(this.node)
    if (wrapper) this.#wrappers.add(this.node)
  }

  /** Replace the current node with a new outer layer built from `finish()`. */
  layer(node: MunUiNode): void {
    this.node = node
    this.#wrappers.add(node)
    this.#stage = 0
    this.#setAt = new Map()
  }

  finish(): MunUiNode {
    return this.#finalize(this.node)
  }

  #finalize(node: MunUiNode): MunUiNode {
    const motion: Array<NonNullable<MunUiNode["motion"]>[number]> = [...(node.motion ?? [])]
    const candidates: readonly [MunMotionProperty, MunUiExpression | undefined][] = [
      ["width", node.layout?.width],
      ["height", node.layout?.height],
      ["opacity", node.visual?.opacity],
      ["translationX", node.visual?.translationX],
      ["translationY", node.visual?.translationY],
    ]
    for (const [property, value] of candidates) {
      if (!expressionIsDynamic(value) || motion.some(binding => binding.property === property)) continue
      // The innermost `.animation(_:value:)` after the write animates it.
      const writtenAt = this.#setAt.get(property) ?? -1
      const animation = this.animations.find(candidate => candidate.index > writtenAt)
      motion.push({
        property,
        propertyMask: munMotionPropertyBit(property),
        value,
        ...(animation?.trigger ? { trigger: animation.trigger } : {}),
        ...(animation ? { plan: animation.plan } : {}),
      })
    }
    return motion.length > 0 ? { ...node, motion } as MunUiNode : node
  }
}

export function frameBound(source: string | undefined, label: string, bindings: UiBindings, allowInfinity: boolean): number | "infinity" | undefined {
  if (source === undefined) return undefined
  if (/^(?:\.infinity|CGFloat\.infinity|Double\.infinity)$/.test(source)) {
    if (!allowInfinity) throw new SyntaxError(`.frame(${label}:) must be finite`)
    return "infinity"
  }
  const value = numberValue(source, undefined, bindings)
  if (value === undefined || value < 0) throw new SyntaxError(`.frame(${label}:) must be a static non-negative number${allowInfinity ? " or .infinity" : ""}: ${source}`)
  return value
}

export function edgeInsets(edges: string | undefined, length: number): MunUiLayout["padding"] {
  if (edges === undefined) return length
  const sets: Readonly<Record<string, readonly ("top" | "leading" | "bottom" | "trailing")[]>> = paddingEdges
  const names = edges.trim().startsWith("[")
    ? splitTopLevel(edges.trim().slice(1, -1)).map(item => item.trim())
    : [edges.trim()]
  const chosen = new Set<string>()
  for (const name of names) {
    const edge = sets[name.replace(/^(?:Edge\.Set)?\./, "")]
    if (!edge) throw new SyntaxError(`padding edges must be Edge.Set members such as .horizontal or [.top, .leading]: ${edges}`)
    for (const item of edge) chosen.add(item)
  }
  if (chosen.size === 4) return length
  return {
    top: chosen.has("top") ? length : 0,
    leading: chosen.has("leading") ? length : 0,
    bottom: chosen.has("bottom") ? length : 0,
    trailing: chosen.has("trailing") ? length : 0,
  }
}

export function addPadding(existing: MunUiLayout["padding"], added: MunUiLayout["padding"]): MunUiLayout["padding"] {
  if (existing === undefined) return added
  const edges = (value: MunUiLayout["padding"]) => typeof value === "number" || value === undefined
    ? { top: value ?? 0, leading: value ?? 0, bottom: value ?? 0, trailing: value ?? 0 }
    : value
  const left = edges(existing)
  const right = edges(added)
  const sum = { top: left.top + right.top, leading: left.leading + right.leading, bottom: left.bottom + right.bottom, trailing: left.trailing + right.trailing }
  return sum.top === sum.leading && sum.top === sum.bottom && sum.top === sum.trailing ? sum.top : sum
}

export interface NativeModifierContext {
  readonly lowerer: UiLowerer
  readonly composer: NodeComposer
  readonly args: ReadonlyMap<string, ComponentSemanticArgument>
  readonly bindings: UiBindings
  readonly index: number
  readonly modifier: ModifierCall
  readonly path: UiIdentityPath
}

export const isContainer = (node: MunUiNode): boolean => node.kind === "column" || node.kind === "row" || node.kind === "overlay" || node.kind === "scroll"

export function applyFrame(context: NativeModifierContext, update: MunUiLayout, align: MunUiOverlayAlignment | undefined): void {
  const { composer } = context
  const horizontal = update.width !== undefined || update.minWidth !== undefined || update.maxWidth !== undefined
  const vertical = update.height !== undefined || update.minHeight !== undefined || update.maxHeight !== undefined
  const node = composer.node
  const occupied = (axis: "width" | "height") => axis === "width"
    ? node.layout?.width !== undefined || node.layout?.minWidth !== undefined || (node.layout?.maxWidth !== undefined && !flexibleOn(node, true))
    : node.layout?.height !== undefined || node.layout?.minHeight !== undefined || (node.layout?.maxHeight !== undefined && !flexibleOn(node, false))
  // A frame merges into the View only where the result is identical: a
  // shape or color fills any frame; a View already flexible on an axis fills
  // it; a compiler wrapper is itself a frame. Everything else is wrapped so
  // the View is placed inside the frame by `alignment` (default .center).
  const fills = node.kind === "panel"
    || composer.isWrapper()
    || ((!horizontal || flexibleOn(node, true)) && (!vertical || flexibleOn(node, false)))
  const merge = fills
    && composer.stage <= 2
    && !(horizontal && occupied("width"))
    && !(vertical && occupied("height"))
    && (align === undefined || align === "center" || composer.isWrapper())
  if (!merge) composer.wrap(align)
  else if (align && align !== "center" && node.kind === "overlay" && composer.isWrapper()) {
    composer.transform(current => ({ ...current, alignment: align }) as MunUiNode)
  }
  composer.enter(2)
  composer.layout(update, context.index)
}

/**
 * Native implementations of manifest modifier overloads, keyed by signature.
 * Their keys are the compiler's implementation metadata (nativeLoweringMetadata).
 */
export const nativeModifiers: Readonly<Record<string, (context: NativeModifierContext) => void>> = {
  "buttonStyle(_:)": context => {
    const style = argumentSource(context, "style")
    if (style !== ".plain" && style !== ".automatic") {
      throw new SyntaxError(`.buttonStyle(_:) supports .plain and .automatic in native Mün: ${style}`)
    }
    context.composer.transform(node => inheritButtonStyle(node, style === ".plain" ? "plain" : "automatic"))
  },
  "frame(width:height:alignment:)": context => {
    const width = argumentSource(context, "width")
    const height = argumentSource(context, "height")
    const update: { width?: MunUiExpression; height?: MunUiExpression } = {}
    if (width !== undefined) update.width = lowerValueExpression(width, context.bindings)
    if (height !== undefined) update.height = lowerValueExpression(height, context.bindings)
    applyFrame(context, update, alignment(argumentSource(context, "alignment"), "frame alignment"))
  },
  "frame(minWidth:idealWidth:maxWidth:minHeight:idealHeight:maxHeight:alignment:)": context => {
    const update: { minWidth?: number; idealWidth?: number; maxWidth?: number | "infinity"; minHeight?: number; idealHeight?: number; maxHeight?: number | "infinity" } = {}
    const minWidth = frameBound(argumentSource(context, "minWidth"), "minWidth", context.bindings, false)
    const idealWidth = frameBound(argumentSource(context, "idealWidth"), "idealWidth", context.bindings, false)
    const maxWidth = frameBound(argumentSource(context, "maxWidth"), "maxWidth", context.bindings, true)
    const minHeight = frameBound(argumentSource(context, "minHeight"), "minHeight", context.bindings, false)
    const idealHeight = frameBound(argumentSource(context, "idealHeight"), "idealHeight", context.bindings, false)
    const maxHeight = frameBound(argumentSource(context, "maxHeight"), "maxHeight", context.bindings, true)
    if (typeof minWidth === "number") update.minWidth = minWidth
    if (typeof idealWidth === "number") update.idealWidth = idealWidth
    if (maxWidth !== undefined) update.maxWidth = maxWidth
    if (typeof minHeight === "number") update.minHeight = minHeight
    if (typeof idealHeight === "number") update.idealHeight = idealHeight
    if (maxHeight !== undefined) update.maxHeight = maxHeight
    applyFrame(context, update, alignment(argumentSource(context, "alignment"), "frame alignment"))
  },
  "layoutPriority(_:)": context => {
    const priority = numberValue(argumentSource(context, "value"), undefined, context.bindings)
    if (priority === undefined || !Number.isFinite(priority)) throw new SyntaxError(".layoutPriority(_:) needs a finite number")
    context.composer.layout({ layoutPriority: priority }, context.index)
  },
  "padding(_:)": context => padding(context, undefined, numberValue(argumentSource(context, "length"), undefined, context.bindings) ?? defaultPadding),
  "padding(_:_:)": context => padding(context, argumentSource(context, "edges"), numberValue(argumentSource(context, "length"), defaultPadding, context.bindings) ?? defaultPadding),
  "background(_:ignoresSafeAreaEdges:)": context => {
    const edges = argumentSource(context, "ignoresSafeAreaEdges")?.replace(/^(?:Edge\.Set)?\./, "")
    if (edges !== undefined && edges !== "all") throw new SyntaxError(`.background(_:ignoresSafeAreaEdges:) accepts only .all in native Mün (windows have no safe-area insets): ${argumentSource(context, "ignoresSafeAreaEdges")}`)
    const paint = lowerPaint(argumentSource(context, "style")!)
    // Text and containers paint their own box; anything else (shapes,
    // controls) gets the background as a separate layer behind it.
    const node = context.composer.node
    if (node.visual?.background || !(node.kind === "text" || isContainer(node))) context.composer.wrap()
    context.composer.enter(3)
    context.composer.visual({ background: paint }, context.index)
  },
  "background(alignment:content:)": context => layered(context, "background"),
  "overlay(alignment:content:)": context => layered(context, "overlay"),
  "font(_:)": context => {
    const source = argumentSource(context, "font")
    if (!source || source === "nil") throw new SyntaxError(".font(_:) needs a Font value such as .title or .system(size: 13)")
    context.composer.transform(node => inheritTypography(node, lowerFontValue(source)))
  },
  "fontWeight(_:)": context => {
    const source = argumentSource(context, "weight")
    if (source === undefined || source === "nil") throw new SyntaxError(".fontWeight(_:) needs a Font.Weight such as .semibold")
    context.composer.transform(node => inheritTypography(node, { weight: lowerFontWeight(source) }))
  },
  "bold(_:)": context => {
    const active = argumentSource(context, "isActive")
    if (active !== undefined && active !== "true" && active !== "false") throw new SyntaxError(".bold(_:) takes a static Bool")
    context.composer.transform(node => inheritTypography(node, { weight: active === "false" ? 400 : 700 }))
  },
  "italic(_:)": context => {
    const active = argumentSource(context, "isActive")
    if (active !== undefined && active !== "true" && active !== "false") throw new SyntaxError(".italic(_:) takes a static Bool")
    context.composer.transform(node => inheritTypography(node, { italic: active !== "false" }))
  },
  "lineLimit(_:)": context => {
    const source = argumentSource(context, "number")
    if (source === undefined || source === "nil") throw new SyntaxError(".lineLimit(_:) needs a static positive Int")
    const limit = numberValue(source, undefined, context.bindings)
    if (limit === undefined || !Number.isInteger(limit) || limit < 1) throw new SyntaxError(`.lineLimit(_:) needs a static positive Int: ${source}`)
    context.composer.transform(node => inheritTypography(node, { lineLimit: limit }))
  },
  "multilineTextAlignment(_:)": context => {
    const value = argumentSource(context, "alignment")?.replace(/^(?:TextAlignment)?\./, "")
    if (value !== "leading" && value !== "center" && value !== "trailing") throw new SyntaxError(`.multilineTextAlignment(_:) must be .leading, .center or .trailing: ${argumentSource(context, "alignment")}`)
    context.composer.transform(node => inheritTypography(node, { alignment: value }))
  },
  "foregroundStyle(_:)": context => {
    const foreground = lowerPaint(argumentSource(context, "style")!)
    context.composer.transform(node => inheritEnvironment(node, { foreground }))
  },
  "fill(_:style:)": context => {
    if (context.composer.node.kind !== "panel") throw new SyntaxError(".fill(_:style:) applies to a Shape")
    if (context.args.has("style")) throw new SyntaxError(".fill(_:style:) with a FillStyle is not implemented in native Mün")
    const foreground = lowerPaint(argumentSource(context, "content")!)
    context.composer.visual({ foreground }, context.index)
  },
  "cornerRadius(_:antialiased:)": context => {
    context.composer.enter(4)
    context.composer.visual({ cornerRadius: numberValue(argumentSource(context, "radius"), 0, context.bindings) }, context.index)
  },
  "opacity(_:)": context => {
    if (context.composer.node.visual?.opacity !== undefined) context.composer.wrap()
    context.composer.enter(5)
    context.composer.visual({ opacity: lowerValueExpression(argumentSource(context, "opacity")!, context.bindings) }, context.index)
  },
  "offset(x:y:)": context => {
    if (context.composer.node.visual?.translationX !== undefined) context.composer.wrap()
    context.composer.enter(5)
    const x = argumentSource(context, "x")
    const y = argumentSource(context, "y")
    context.composer.visual({
      translationX: x ? lowerValueExpression(x, context.bindings) : literal(0),
      translationY: y ? lowerValueExpression(y, context.bindings) : literal(0),
    }, context.index)
  },
  "onAppear(perform:)": context => lifecycle(context, "appear"),
  "onDisappear(perform:)": context => lifecycle(context, "disappear"),
  "onKeyPress(_:action:)": context => keyPress(context),
  "onKeyPress(_:phases:action:)": context => keyPress(context),
  "onContinuousHover(coordinateSpace:perform:)": context => {
    const space = argumentSource(context, "coordinateSpace")?.trim()
    if (space !== undefined && space !== ".local") throw new SyntaxError(".onContinuousHover supports only the .local coordinate space")
    const closure = argumentClosure(context, "perform")
    if (!closure) throw new SyntaxError(".onContinuousHover needs an action closure")
    const bindings = new Map(context.bindings)
    if (closure.parameter) bindings.set(closure.parameter, { kind: "event", path: [] })
    context.composer.meta({ events: { ...context.composer.node.events, hover: actionFromClosure(closure.bodySource, bindings) } })
  },
  "transition(_:)": context => context.composer.meta({ transition: lowerTransition(argumentSource(context, "transition")!) }),
  // Validated only: native content changes are not animated (manifest divergence).
  "contentTransition(_:)": context => validateContentTransitionValue(argumentSource(context, "transition")!),
  // Resolved up front; it annotates the motion of what precedes it.
  "animation(_:value:)": () => {},
  "id(_:)": context => context.composer.meta({ identityKey: semanticIdentityKey(argumentSource(context, "id"), context.bindings) }),
  "disabled(_:)": context => {
    const disabled = lowerValueExpression(argumentSource(context, "disabled")!, context.bindings)
    context.composer.transform(node => inheritEnvironment(node, { disabled }))
  },
  "allowsHitTesting(_:)": context => {
    const enabled = argumentSource(context, "enabled")?.trim()
    if (enabled !== "true" && enabled !== "false") throw new SyntaxError("Native allowsHitTesting needs a Boolean literal")
    // Only controls take native clicks, so decorative content never blocks what is behind it.
    if (enabled === "false" && /"kind":"(?:action|toggle|textField|radioGroup|scroll)"/.test(JSON.stringify(context.composer.node))) {
      throw new SyntaxError("Native allowsHitTesting(false) is not supported on content with controls; use .disabled(true)")
    }
  },
  "accessibilityLabel(_:)": context => {
    const label = staticTitle(argumentSource(context, "label"), context.bindings, "accessibilityLabel")
    context.composer.semantic(node => ({ ...node, accessibility: { ...(node.accessibility ?? { role: "group" }), label } }) as MunUiNode)
  },
  "pickerStyle(_:)": context => {
    const style = argumentSource(context, "style")?.replace(/^\./, "")
    if (context.composer.node.kind !== "radioGroup") throw new SyntaxError(".pickerStyle(_:) applies to a Picker")
    if (style !== "radioGroup" && style !== "RadioGroupPickerStyle()") {
      throw new SyntaxError(`Native Mün renders Picker as a radio group; .pickerStyle(.${style}) is not implemented. Use .pickerStyle(.radioGroup).`)
    }
  },
  "tag(_:includeOptional:)": () => {
    throw new SyntaxError(".tag(_:) is only meaningful on Picker content rows in native Mün")
  },
}

/**
 * `.onAppear` / `.onDisappear`: run when the View becomes / stops being
 * semantically present. Repeated modifiers all run, in source order.
 */
export function lifecycle(context: NativeModifierContext, phase: "appear" | "disappear"): void {
  const closure = argumentClosure(context, "perform")
  if (!closure) return
  const action = actionFromClosure(closure.bodySource, context.bindings)
  const existing = context.composer.node.lifecycle
  const previous = existing?.[phase]
  const combined: MunUiAction = previous ? { kind: "sequence", actions: [previous, action] } : action
  context.composer.meta({ lifecycle: { ...existing, [phase]: combined } })
}

/** SwiftUI `KeyEquivalent` names the runtime can report. */
const keyEquivalents = ["upArrow", "downArrow", "leftArrow", "rightArrow", "return", "space", "tab", "escape", "delete", "deleteForward", "home", "end", "pageUp", "pageDown"]
const keyPressPhases: readonly MunUiKeyPressPhase[] = ["down", "repeat", "up"]

/** `.onKeyPress(_:phases:action:)`: runs when no focused control uses the key. */
export function keyPress(context: NativeModifierContext): void {
  const closure = argumentClosure(context, "action")
  const keySource = argumentSource(context, "key")?.trim()
  if (!closure || !keySource) throw new SyntaxError(".onKeyPress needs a key and an action closure")
  const named = /^\.([A-Za-z][A-Za-z0-9]*)$/.exec(keySource)?.[1]
  const key = named ?? staticTitle(keySource, context.bindings, "onKeyPress key")
  if (named ? !keyEquivalents.includes(named) : [...key].length !== 1) {
    throw new SyntaxError(`.onKeyPress key must be one character or one of ${keyEquivalents.map(name => `.${name}`).join(", ")}: ${keySource}`)
  }
  const phasesSource = argumentSource(context, "phases")?.trim()
  const phases = phasesSource === undefined
    ? ["down", "repeat"]
    : (/^\[([\s\S]*)\]$/.exec(phasesSource)?.[1] ?? phasesSource).split(",").map(phase => phase.trim().replace(/^\./, "")).filter(Boolean)
  const known = phases.filter((phase): phase is MunUiKeyPressPhase => keyPressPhases.includes(phase as MunUiKeyPressPhase))
  if (known.length === 0 || known.length !== phases.length) throw new SyntaxError(`.onKeyPress phases are .down, .repeat and .up: ${phasesSource}`)
  const events = context.composer.node.events
  const handler = { key, phases: known, action: actionFromClosure(closure.bodySource, context.bindings) }
  context.composer.meta({ events: { ...events, keyPress: [...(events?.keyPress ?? []), handler] } })
}

export function padding(context: NativeModifierContext, edges: string | undefined, length: number): void {
  const { composer } = context
  const insets = edgeInsets(edges, length)
  // Containers inset their children; a leaf draws at its own origin, so its
  // padding is a wrapper.
  if (!isContainer(composer.node) || composer.stage > 1) composer.wrap()
  composer.enter(1)
  composer.layout({ padding: addPadding(composer.node.layout?.padding, insets) }, context.index)
}

export function layered(context: NativeModifierContext, layer: "background" | "overlay"): void {
  const closure = argumentClosure(context, "content")
  const align = alignment(argumentSource(context, "alignment"), `${layer} alignment`)
  const base = context.composer.finish()
  const content = closure
    ? context.lowerer.lowerProgram(closure.body, context.bindings, [...context.path, "modifier", context.index, layer], null)
    : []
  const layerNode: MunUiNode = content.length === 1
    ? content[0]
    : { kind: "overlay", id: context.lowerer.id(`${layer}Content`, [...context.path, "modifier", context.index]), children: content }
  const { identityKey, transition, ...inner } = base
  const node: MunUiNode = {
    kind: "overlay",
    id: context.lowerer.id(layer, [...context.path, "modifier", context.index]),
    ...(identityKey ? { identityKey } : {}),
    ...(transition ? { transition } : {}),
    ...(align && align !== "center" ? { alignment: align } : {}),
    children: layer === "background" ? [layerNode, inner as MunUiNode] : [inner as MunUiNode, layerNode],
  }
  context.composer.layer(node)
}

export function semanticIdentityKey(source: string | undefined, bindings: UiBindings): MunUiExpression {
  if (!source) throw new SyntaxError("id requires a semantic identity value")
  const identityKey = lowerValueExpression(source, bindings)
  if (
    identityKey.kind === "literal"
    && (
      (typeof identityKey.value !== "string" && typeof identityKey.value !== "number")
      || (typeof identityKey.value === "number" && !Number.isFinite(identityKey.value))
    )
  ) {
    throw new SyntaxError("Mün semantic identity keys must resolve to a string or finite number")
  }
  return identityKey
}

export function idModifierSource(modifier: ModifierCall): string | undefined {
  const argument = modifier.arguments[0]
  return argument?.value.kind === "raw" ? argument.value.source.trim() : undefined
}

export function unsupportedModifier(name: string): string {
  const spec = swiftUIApiManifest.modifiers.find(modifier => modifier.name === name)
  if (spec && spec.signatures.length > 0) {
    return `View modifier .${spec.signatures.map(signature => signature.signature).join(" / .")} is a SwiftUI modifier implemented only by the compatibility Web graph; native Semantic UI IR does not support it`
  }
  const extension = munExtension("modifier", name)
  if (extension) return `.${extension.signatures[0]} is a compatibility-only Mün spelling.${extension.replacement ? ` Use ${extension.replacement}.` : ""}`
  if (spec) return `.${name}(…) is a compatibility-only Mün modifier, not SwiftUI; canonical .mun does not accept it`
  const unsupported = swiftUIApiManifest.unsupported.modifiers.find(item => item.name === name)
  if (unsupported) return `.${name}(…) is a SwiftUI modifier Mün does not implement yet: ${unsupported.reason}`
  return `.${name}(…) is not a SwiftUI View modifier known to Mün`
}

export function unsupportedView(name: string): string | undefined {
  const spec = (swiftUIApiManifest.views as Readonly<Record<string, SwiftUIViewSpec>>)[name]
  if (spec) return `SwiftUI View '${name}' is implemented only by the compatibility Web graph; native Semantic UI IR does not support it`
  const extension = munExtension("view", name)
  if (extension?.status === "compatibility") return `'${name}' is a compatibility-only Mün View.${extension.replacement ? ` Use ${extension.replacement}.` : ""}`
  const unsupported = swiftUIApiManifest.unsupported.views.find(item => item.name === name)
  if (unsupported) return `SwiftUI View '${name}' is not implemented by Mün yet: ${unsupported.reason}`
  return undefined
}
