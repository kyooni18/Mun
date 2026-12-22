// Split from pipeline.ts without behavior change.
import * as ts from "typescript"
import { parseMunBuilder, parseMunStructs } from "./ast.js"
import { matching, skipComment, skipString, skipTrivia, splitTopLevel, syntaxError, topLevelColon } from "./scanner.js"
import { resolveSemanticCall, type SemanticArgument, type SemanticInitializerSymbol, type SemanticViewTypeSymbol } from "@mun-ui/core/compat"
import { lowerBoolToggle, lowerCollectionMembers, lowerStructStateAccess, lowerSwiftInterpolation } from "./struct-state.js"
import { lowerLabeledCalls, lowerParameters, lowerSwiftKeyPaths } from "./observable.js"
import { lowerLifecycleModifiers } from "./lifecycle.js"
import { bindingNames, unwrapTsExpression, directBlockBindings, importedMunValueBindings, hasCompleteStaticStateDependencies } from "./pipeline-analysis.js"
import { blankOpaqueSpans } from "./shorthand.js"
import { validationSourceFile, canonicalInitializerSymbols, type InitializerSymbolRegistry, MunInitializerSyntaxError } from "./pipeline-validation.js"
import { lowerRange, type StructParameter, type StructField, lowerNamedMunCalls } from "./pipeline.js"


export function structParameter(source: string): StructParameter {
  const kind = source.includes("@ViewBuilder") ? "viewBuilder" : source.includes("@Action") ? "action" : source.includes("@Binding") ? "binding" : "value"
  const clean = source.replace(/@(?:ViewBuilder|Action|Binding)\s*/g, "").trim()
  const defaultIndex = topLevelEquals(clean)
  const declaration = defaultIndex < 0 ? clean : clean.slice(0, defaultIndex).trim()
  const defaultValue = defaultIndex < 0 ? undefined : clean.slice(defaultIndex + 1).trim()
  const colon = topLevelColon(declaration)
  const head = (colon < 0 ? declaration : declaration.slice(0, colon)).trim()
  const words = head.split(/\s+/).filter(Boolean)
  const name = words[words.length - 1]?.replace(/^_+/, "")
  if (!name) throw new SyntaxError(`Invalid struct initializer parameter: ${source}`)
  return {
    name,
    label: words[0] === "_" ? undefined : words[0],
    kind,
    required: defaultIndex < 0,
    defaultValue,
    type: colon < 0 ? undefined : declaration.slice(colon + 1).trim(),
  }
}

export function topLevelEquals(source: string): number {
  let parens = 0
  let brackets = 0
  let braces = 0
  for (let cursor = 0; cursor < source.length; cursor += 1) {
    const character = source[cursor]
    if (character === "\"" || character === "'" || character === "`") { cursor = skipString(source, cursor) - 1; continue }
    if (character === "(") parens += 1
    else if (character === ")") parens -= 1
    else if (character === "[") brackets += 1
    else if (character === "]") brackets -= 1
    else if (character === "{") braces += 1
    else if (character === "}") braces -= 1
    else if (character === "=" && parens === 0 && brackets === 0 && braces === 0 && source[cursor + 1] !== ">") return cursor
  }
  return -1
}

export interface StructInitializerPlan {
  readonly parameters: readonly StructParameter[]
  readonly assignments: ReadonlyMap<string, string>
  readonly delegation?: readonly string[]
}

export type MunStruct = ReturnType<typeof parseMunStructs>[number]

export function structInitializerPlans(declaration: MunStruct): readonly StructInitializerPlan[] {
  const fields = declaration.fields.map(field => ({
    name: field.name,
    kind: field.kind === "state" ? "state" : field.kind === "binding" ? "binding" : "value",
    type: field.type,
    defaultValue: field.initializer,
  }))
  return declaration.initializers.length > 0
    ? declaration.initializers.map(item => structInitializerPlan(item.parametersSource, item.bodySource))
    : [structInitializerPlan(fields.filter(field => field.kind !== "state").map(field => `${field.kind === "binding" ? "@Binding " : ""}${field.name}: unknown${field.defaultValue === undefined ? "" : ` = ${field.defaultValue}`}`).join(", "), "")]
}

export function structInitializerPlan(parameterSource: string, bodySource: string): StructInitializerPlan {
  const parsedParameters = splitTopLevel(parameterSource).filter(Boolean).map(structParameter)
  const parameters = parsedParameters.map((parameter, index) => ({
    ...parameter,
    trailing: index === parsedParameters.length - 1 && (parameter.kind === "viewBuilder" || parameter.kind === "action"),
    labelRequired: parameter.label !== undefined && !(index === parsedParameters.length - 1 && (parameter.kind === "viewBuilder" || parameter.kind === "action")),
  }))
  const assignments = structFieldAssignments(bodySource)
  const delegationMatch = /\bself\.init\s*\(/.exec(bodySource)
  if (!delegationMatch) return { parameters, assignments }
  const open = bodySource.indexOf("(", delegationMatch.index)
  const close = matching(bodySource, open, "(", ")")
  return { parameters, assignments, delegation: splitTopLevel(bodySource.slice(open + 1, close)).filter(Boolean) }
}

/**
 * Collect `self.<field> = <value>` assignments from an initializer body with
 * quote-, comment-, and nesting-aware value boundaries. A naive
 * line-oriented capture corrupts single-line bodies such as
 * `{ if (v < 0) { self.v = 0 } else { self.v = v } }` by swallowing the
 * closing braces into the field expression.
 */
export function structFieldAssignments(bodySource: string): ReadonlyMap<string, string> {
  const assignments = new Map<string, string>()
  let cursor = 0
  while (cursor < bodySource.length) {
    const character = bodySource[cursor]
    if (character === '"' || character === "'" || character === "`") { cursor = skipString(bodySource, cursor); continue }
    if (character === "/" && (bodySource[cursor + 1] === "/" || bodySource[cursor + 1] === "*")) { cursor = skipComment(bodySource, cursor); continue }
    if (character !== "s") { cursor += 1; continue }
    const header = /^self\.[A-Za-z_$][A-Za-z0-9_$]*\s*=(?![=>])/.exec(bodySource.slice(cursor))
    if (!header || (cursor > 0 && /[\w$.]/.test(bodySource[cursor - 1]))) { cursor += 1; continue }
    const name = /^self\.([A-Za-z_$][A-Za-z0-9_$]*)/.exec(header.input)?.[1]
    if (!name) { cursor += 1; continue }
    let valueStart = cursor + header[0].length
    while (valueStart < bodySource.length && /\s/.test(bodySource[valueStart])) valueStart += 1
    let parens = 0
    let brackets = 0
    let braces = 0
    let end = valueStart
    while (end < bodySource.length) {
      const valueCharacter = bodySource[end]
      if (valueCharacter === '"' || valueCharacter === "'" || valueCharacter === "`") { end = skipString(bodySource, end); continue }
      if (valueCharacter === "/" && (bodySource[end + 1] === "/" || bodySource[end + 1] === "*")) { end = skipComment(bodySource, end); continue }
      if (valueCharacter === "(") { parens += 1 }
      else if (valueCharacter === "[") { brackets += 1 }
      else if (valueCharacter === "{") { braces += 1 }
      else if (valueCharacter === ")") { if (parens === 0) break; parens -= 1 }
      else if (valueCharacter === "]") { if (brackets === 0) break; brackets -= 1 }
      else if (valueCharacter === "}") { if (braces === 0) break; braces -= 1 }
      else if ((valueCharacter === ";" || valueCharacter === "\n") && parens === 0 && brackets === 0 && braces === 0) {
        if (valueCharacter !== "\n") break
        // Continue multi-line expressions whose current line ends with a
        // binary operator or an open assignment (`self.title = "Hello" +\n"`).
        if (!/[+\-*/%&|^<>?:=]$/.test(bodySource.slice(valueStart, end).trimEnd())) break
        let next = end + 1
        while (next < bodySource.length && /\s/.test(bodySource[next])) next += 1
        end = next
        continue
      }
      end += 1
    }
    assignments.set(name, bodySource.slice(valueStart, end).trim())
    cursor = Math.max(end, cursor + header[0].length)
  }
  return assignments
}

export function structArgument(source: string): { readonly label?: string; readonly value: string } {
  const colon = topLevelColon(source)
  if (colon < 0) return { value: source.trim() }
  return { label: source.slice(0, colon).trim(), value: source.slice(colon + 1).trim() }
}

export function delegatedParameterValues(parameters: readonly StructParameter[], arguments_: readonly string[]): Map<string, string> | undefined {
  const values = new Map<string, string>()
  const used = new Set<number>()
  let nextPositional = 0
  for (const source of arguments_) {
    const argument = structArgument(source)
    let index = argument.label === undefined
      ? (() => {
          while (used.has(nextPositional)) nextPositional += 1
          return nextPositional
        })()
      : parameters.findIndex(parameter => parameter.label === argument.label || parameter.name === argument.label)
    if (index < 0 || index >= parameters.length || used.has(index)) return undefined
    used.add(index)
    if (argument.label === undefined) nextPositional = index + 1
    values.set(parameters[index].name, argument.value)
  }
  for (let index = 0; index < parameters.length; index += 1) {
    const parameter = parameters[index]
    if (!values.has(parameter.name)) {
      if (parameter.required) return undefined
      values.set(parameter.name, parameter.defaultValue ?? "undefined")
    }
  }
  return values
}

export function compilerInitializerArguments(source: string): readonly string[] {
  return splitTopLevel(source).flatMap(argument => {
    const named = /^namedArguments\s*\(\s*\{([\s\S]*)\}\s*\)$/.exec(argument.trim())
    return named ? splitTopLevel(named[1]) : [argument]
  })
}

export function compilerSemanticArgument(source: string): SemanticArgument {
  const argument = structArgument(source)
  const value = argument.value.trim()
  if (/^(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)$/.test(value)) return { label: argument.label, type: "string" }
  if (/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) return { label: argument.label, type: "number" }
  if (/^(?:true|false)$/.test(value)) return { label: argument.label, type: "boolean" }
  if (/^(?:overloadClosure|function)\s*\(/.test(value) || /=>/.test(value)) return { label: argument.label, type: "function" }
  if (/^Binding\s*\(/.test(value)) return { label: argument.label, kind: "binding", type: "binding", underlyingType: "dynamic" }
  if (/^State\s*\(/.test(value)) return { label: argument.label, type: "state" }
  return { label: argument.label, type: "unknown" }
}

export interface CanonicalRuntimeBindings {
  readonly names: ReadonlyMap<string, string>
  readonly namespaces: ReadonlySet<string>
}

export function canonicalRuntimeBindings(file: ts.SourceFile): CanonicalRuntimeBindings {
  const names = new Map<string, string>()
  const namespaces = new Set<string>()
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue
    if (statement.moduleSpecifier.text !== "@mun-ui/core/compat"
      && statement.moduleSpecifier.text !== "@mun-ui/react") continue
    const clause = statement.importClause
    if (!clause || clause.isTypeOnly) continue
    const bindings = clause.namedBindings
    if (bindings && ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text)
    if (bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        if (element.isTypeOnly) continue
        const exported = element.propertyName?.text ?? element.name.text
        if (canonicalInitializerSymbols.has(exported)) names.set(element.name.text, exported)
      }
    }
  }
  return { names, namespaces }
}

export function canonicalCallName(
  call: ts.CallExpression,
  bindings: CanonicalRuntimeBindings,
  shadowed: ReadonlySet<string>,
): { readonly localSource: string; readonly exportedName: string } | undefined {
  const callee = unwrapTsExpression(call.expression)
  if (ts.isIdentifier(callee)) {
    if (shadowed.has(callee.text)) return undefined
    const exportedName = bindings.names.get(callee.text)
    return exportedName ? { localSource: callee.text, exportedName } : undefined
  }
  if (!ts.isPropertyAccessExpression(callee)) return undefined
  const owner = unwrapTsExpression(callee.expression)
  if (!ts.isIdentifier(owner) || shadowed.has(owner.text) || !bindings.namespaces.has(owner.text)) return undefined
  return canonicalInitializerSymbols.has(callee.name.text)
    ? { localSource: `${owner.text}.${callee.name.text}`, exportedName: callee.name.text }
    : undefined
}

/**
 * Resolve the common intrinsic calls that need no TypeChecker from Mun's
 * canonical initializer manifest. Unknown/dynamic arguments deliberately stay
 * untouched for the semantic TypeScript pass below.
 */
export function lowerStaticCanonicalCalls(source: string): string {
  if (!/(?:from\s*|import\s*\()\s*["'](?:mun|@mun-ui\/(?:core|react))["']/.test(source)) return source
  const file = ts.createSourceFile("mun-canonical-calls.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const bindings = canonicalRuntimeBindings(file)
  if (bindings.names.size === 0 && bindings.namespaces.size === 0) return source
  const edits: Array<{ start: number; end: number; replacement: string }> = []
  const visit = (node: ts.Node, shadowed: ReadonlySet<string>): void => {
    if (ts.isCallExpression(node)) {
      const candidate = canonicalCallName(node, bindings, shadowed)
      if (candidate && !node.arguments.some(argument => /^namedArguments\s*\(/.test(argument.getText(file)))) {
        const semanticArguments = node.arguments.map(argument => compilerSemanticArgument(argument.getText(file)))
        if (semanticArguments.every(argument => argument.type !== "unknown")) {
          const symbols = canonicalInitializerSymbols.get(candidate.exportedName) ?? []
          const viewType: SemanticViewTypeSymbol = {
            kind: "view",
            name: candidate.exportedName,
            qualifiedName: candidate.exportedName,
            initializers: symbols,
            fields: [],
          }
          const resolution = resolveSemanticCall(viewType, semanticArguments)
          const selected = resolution.resolvedInitializer
          if (selected && !selected.parameters.some(parameter => parameter.variadic || parameter.kind === "viewBuilder" || parameter.kind === "binding")) {
            edits.push({
              start: node.getStart(file),
              end: node.end,
              replacement: `${candidate.localSource}.viewType.createNodeCompiled(${selected.index}, [${node.arguments.map(argument => argument.getText(file)).join(", ")}])`,
            })
            return
          }
        }
      }
    }
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) {
      const local = new Set(shadowed)
      for (const parameter of node.parameters) for (const name of bindingNames(parameter.name)) local.add(name)
      if (ts.isFunctionDeclaration(node) && node.name) local.add(node.name.text)
      if (node.body) visit(node.body, local)
      return
    }
    if (ts.isBlock(node)) {
      const local = new Set(shadowed)
      for (const name of directBlockBindings(node)) local.add(name)
      ts.forEachChild(node, child => visit(child, local))
      return
    }
    if (ts.isCatchClause(node)) {
      const local = new Set(shadowed)
      if (node.variableDeclaration) for (const name of bindingNames(node.variableDeclaration.name)) local.add(name)
      visit(node.block, local)
      return
    }
    ts.forEachChild(node, child => visit(child, shadowed))
  }
  visit(file, new Set())
  if (edits.length === 0) return source
  let result = source
  for (const edit of edits.sort((left, right) => right.start - left.start)) {
    result = result.slice(0, edit.start) + edit.replacement + result.slice(edit.end)
  }
  return result
}

export function legacyHostCoercion(type: string | undefined): "identity" | "boolean" | "number" {
  const normalized = type?.replace(/\s+/g, "") ?? ""
  if (/(?:^|\|)boolean(?:\||$)/.test(normalized)) return "boolean"
  if (/(?:^|\|)number(?:\||$)/.test(normalized)) return "number"
  return "identity"
}

export function legacyHostPlanSource(plans: readonly StructInitializerPlan[]): string {
  return `{ initializers: [${plans.map((plan, index) => `{ index: ${index}, parameters: [${plan.parameters.map(parameter => `{ name: ${JSON.stringify(parameter.name)}, label: ${parameter.label === undefined ? "undefined" : JSON.stringify(parameter.label)}, kind: ${JSON.stringify(parameter.kind)}, required: ${parameter.required}, trailing: ${parameter.trailing === true}, coercion: ${JSON.stringify(legacyHostCoercion(parameter.type))} }`).join(", ")}] }`).join(", ")}] }`
}

export function semanticInitializerSymbol(name: string, plan: StructInitializerPlan, index: number): SemanticInitializerSymbol {
  return {
    kind: "initializer",
    index,
    signature: `${name}(${plan.parameters.map(parameter => `${parameter.kind === "viewBuilder" ? "@ViewBuilder " : parameter.kind === "action" ? "@Action " : parameter.kind === "binding" ? "@Binding " : ""}${parameter.label ?? parameter.name}`).join(", ")})`,
    parameters: plan.parameters,
  }
}

export function staticInitializerIndex(declaration: MunStruct, argumentSource: string, offset = 0): number | undefined {
  const plans = structInitializerPlans(declaration)
  const arguments_ = compilerInitializerArguments(argumentSource).map(compilerSemanticArgument)
  const initializers = plans.map((plan, index) => semanticInitializerSymbol(declaration.name, plan, index))
  const viewType: SemanticViewTypeSymbol = {
    kind: "view",
    name: declaration.name,
    qualifiedName: declaration.name,
    genericParameters: declaration.genericParameters,
    fields: [],
    initializers,
  }
  const result = resolveSemanticCall(viewType, arguments_)
  if (result.resolvedInitializer) return result.resolvedInitializer.index
  if (result.diagnostics[0]?.code === "MUN_INITIALIZER" && arguments_.some(argument => argument.type === "unknown")) return undefined
  throw new MunInitializerSyntaxError(
    result.diagnostics[0]?.message ?? `No matching initializer for ${declaration.name}.`,
    offset,
  )
}

export function findDelegatedInitializer(plans: readonly StructInitializerPlan[], arguments_: readonly string[], excludedIndex: number): { plan: StructInitializerPlan; values: Map<string, string> } | undefined {
  for (let index = 0; index < plans.length; index += 1) {
    if (index === excludedIndex) continue
    const plan = plans[index]
    const values = delegatedParameterValues(plan.parameters, arguments_)
    if (values) return { plan, values }
  }
  return undefined
}

export function substituteStructParameters(expression: string, values: ReadonlyMap<string, string>): string {
  let result = expression
  for (const [name, value] of values) result = result.replace(new RegExp(`\\b${name}\\b`, "g"), `(${value})`)
  return result
}

export function resolvedStructFields(
  index: number,
  plans: readonly StructInitializerPlan[],
  fields: readonly StructField[],
  stack = new Set<number>(),
): Map<string, string> {
  if (stack.has(index)) return new Map()
  const nextStack = new Set(stack).add(index)
  const plan = plans[index]
  const values = new Map<string, string>()
  if (plan.delegation) {
    const delegated = findDelegatedInitializer(plans, plan.delegation, index)
    if (delegated) {
      const targetIndex = plans.indexOf(delegated.plan)
      const targetFields = resolvedStructFields(targetIndex, plans, fields, nextStack)
      for (const [field, expression] of targetFields) values.set(field, substituteStructParameters(expression, delegated.values))
    }
  }
  for (const [field, expression] of plan.assignments) values.set(field, expression)
  for (const field of fields) {
    if (values.has(field.name)) continue
    const parameter = plan.parameters.find(item => item.name === field.name)
    if (parameter) values.set(field.name, parameter.name)
    else if (field.defaultValue !== undefined && field.kind !== "state") values.set(field.name, `(${field.defaultValue})`)
    else values.set(field.name, "undefined")
  }
  return values
}

export function delegatedStructInitializer(
  name: string,
  plan: StructInitializerPlan,
  fields: readonly StructField[],
  plans: readonly StructInitializerPlan[],
  index: number,
): string {
  const parameters = plan.parameters
  const assignments = resolvedStructFields(index, plans, fields)
  const checks = parameters.map((parameter, parameterIndex) => parameter.kind === "value"
    ? "true"
    : parameter.kind === "binding"
      ? `(__munArgs[${parameterIndex}] && typeof __munArgs[${parameterIndex}] === "object" && (Object.getOwnPropertyDescriptor(__munArgs[${parameterIndex}], "value")?.get || Object.getOwnPropertyDescriptor(__munArgs[${parameterIndex}], "value")?.set))`
      : parameter.required
        ? `typeof __munArgs[${parameterIndex}] === "function"`
        : `(__munArgs[${parameterIndex}] === undefined || typeof __munArgs[${parameterIndex}] === "function")`)
  const values = fields.map(field => {
    const expression = assignments.get(field.name) ?? "undefined"
    const parameter = parameters.find(item => item.name === field.name)
    const resolved = parameter?.kind === "viewBuilder" && (expression === `${parameter.name}()` || expression === `(${parameter.name})()`)
      ? `resolveBuilderInput(${parameter.name})`
      : expression
    return `${field.name}: ${resolved}`
  })
  const signature = `${name}(${parameters.map(parameter => `${parameter.kind === "viewBuilder" ? "@ViewBuilder " : parameter.kind === "action" ? "@Action " : parameter.kind === "binding" ? "@Binding " : ""}${parameter.label ?? parameter.name}${parameter.defaultValue === undefined ? "" : ` = ${parameter.defaultValue}`}`).join(", ")})`
  const metadata = `[${parameters.map(parameter => `{ name: ${JSON.stringify(parameter.name)}, kind: ${JSON.stringify(parameter.kind)}, label: ${parameter.label ? JSON.stringify(parameter.label) : "undefined"}, labelRequired: ${parameter.labelRequired === true}, required: ${parameter.required}, trailing: ${parameter.trailing === true}, type: ${parameter.type ? JSON.stringify(parameter.type) : "undefined"} }`).join(", ")}]`
  const required = parameters.filter(parameter => parameter.required).length
  const maximum = parameters.length
  return `initializer(${JSON.stringify(signature)}, __munArgs => __munArgs.length >= ${required} && __munArgs.length <= ${maximum}${checks.length ? ` && ${checks.join(" && ")}` : ""}, __munArgs => { ${parameters.map((parameter, parameterIndex) => `const ${parameter.name} = __munArgs[${parameterIndex}]${parameter.defaultValue ? ` === undefined ? (${parameter.defaultValue}) : __munArgs[${parameterIndex}]` : ""}` ).join("; ")}; return { ${values.join(", ")} } }, ${metadata})`
}

export interface StructStateProofContext {
  readonly values: ReadonlySet<string>
  readonly namespaces: ReadonlySet<string>
}

export function parsedCompilerExpression(source: string): ts.Expression | undefined {
  const file = ts.createSourceFile("mun-struct-body.ts", `const __munBody = (${source})`, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  if (((file as ts.SourceFile & { readonly parseDiagnostics?: readonly ts.Diagnostic[] }).parseDiagnostics?.length ?? 0) > 0) return undefined
  const statement = file.statements[0]
  if (!statement || !ts.isVariableStatement(statement)) return undefined
  const initializer = statement.declarationList.declarations[0]?.initializer
  return initializer ? unwrapTsExpression(initializer) : undefined
}

export function lowerStructDefinition(
  declaration: ReturnType<typeof parseMunStructs>[number],
  registry: InitializerSymbolRegistry = canonicalInitializerSymbols,
  stateProof?: StructStateProofContext,
  swiftMembers = false,
): string {
  const appStorageFields = declaration.fields.filter(field => field.appStorageKey !== undefined)
  const fields: StructField[] = declaration.fields.filter(field => field.appStorageKey === undefined).map(field => ({
    name: field.name,
    kind: field.kind === "state" ? "state" : field.kind === "binding" ? "binding" : "value",
    type: field.type,
    defaultValue: field.initializer,
  }))
  const plans = structInitializerPlans(declaration)
  for (const field of appStorageFields) {
    if (plans.some(plan => plan.assignments.has(field.name))) {
      throw syntaxError(`Initialize @AppStorage '${field.name}' at its declaration`, field.range.start)
    }
  }
  const initializers = plans.map((plan, index) => delegatedStructInitializer(declaration.name, plan, fields, plans, index))
  const stateFields = fields.filter(field => field.kind === "state")
  const stateEntries = stateFields.map(field => `${field.name}: ${field.defaultValue !== undefined && /^State\s*\(/.test(field.defaultValue) ? field.defaultValue : `State(${field.defaultValue ?? "undefined"})`}`).join(", ")
  // Like SwiftUI, an initial value may read the View's properties; it is
  // evaluated once per View identity, so later property values do not reset it.
  const seededFrom = fields.filter(field => field.kind !== "state" && stateFields.some(state => state.defaultValue !== undefined && new RegExp(`(?<![\\w$.])${field.name.replace(/\$/g, "\\$")}(?![\\w$])`).test(state.defaultValue))).map(field => field.name)
  const state = stateFields.length === 0
    ? ""
    : seededFrom.length === 0
      ? `, state: () => ({ ${stateEntries} })`
      : `, state: (__munProps: any) => { const { ${seededFrom.join(", ")} } = __munProps; return ({ ${stateEntries} }) }`
  const rawBody = declaration.bodyExpressionSource.trim().replace(/^return\s+/, "").replace(/;\s*$/, "")
  // A body that is a bare `if`/`else`, that starts with local declarations
  // (`let x = ...` before its Views, as Swift result builders allow), or that
  // lists several Views is a ViewBuilder statement list, not an expression:
  // give it a Group to build into, as SwiftUI's implicit container does.
  const bodySource = viewBuilderSource(rawBody)
  // Struct bodies are lowered before the module-wide named-call pass. Keep
  // SwiftUI-style labels intact by lowering them here as well; otherwise a
  // call such as Button(action: ..., label: { ... }) is consumed by the
  // builder pass and can reach TypeScript as `Button(action, ..., label, ...)`.
  const stateNames = new Set(stateFields.map(field => field.name))
  const storageNames = new Set([
    ...fields.filter(field => field.kind !== "value").map(field => field.name),
    ...appStorageFields.map(field => field.name),
  ])
  const methodNames = new Set((declaration.methods ?? []).map(method => method.name))
  // Swift-only member syntax becomes ordinary call syntax before builder lowering.
  const prepare = (source: string): string => lowerLabeledCalls(lowerLifecycleModifiers(lowerSwiftInterpolation(source)), methodNames)
  // Only user-authored expressions: generated metadata such as
  // `dependencies: props => [props.count]` must keep its property reads.
  const members = (source: string): string => swiftMembers ? lowerCollectionMembers(source) : source
  const loweredBody = members(lowerBoolToggle(lowerStructStateAccess(lowerRange(lowerNamedMunCalls(prepare(bodySource), registry), registry), storageNames)))
  const environment = (declaration.environment ?? []).map(value => ` const ${value.name} = ${value.wrapper === "FocusedValue" ? "focusedValue" : "environmentValue"}(${lowerSwiftKeyPaths(value.key)});`).join("")
  const appStorage = appStorageFields.map(field => ` const ${field.name} = appStorageBinding(${field.appStorageKey}, (${field.initializer}));`).join("")
  // Methods are function declarations, so computed properties and each other may call them in any order.
  const methods = (declaration.methods ?? []).map(method => {
    // `-> some View`: TypeScript has no opaque types.
    const returnType = method.returnType?.replace(/^(?:some|any)\s+/, "")
    const source = returnType === "View" ? viewMemberSource(method.bodySource) : method.bodySource
    const valued = returnType !== undefined && !/^(?:void|Void|\(\))$/.test(returnType) && !hasStatement(source)
    const body = valued ? `return ${lowerValueBody(prepare(source).trim(), registry)}` : lowerRange(prepare(source), registry)
    const lowered = lowerStructStateAccess(`${method.asynchronous ? "async " : ""}function ${method.name}(${lowerParameters(method.parametersSource)})${returnType ? `: ${method.asynchronous ? `Promise<${returnType}>` : returnType}` : ""} {${body}}`, storageNames)
    return ` ${members(lowerBoolToggle(lowered))}`
  }).join("")
  const computed = environment + appStorage + methods + lowerComputedProperties(declaration.computed ?? [], storageNames, registry, prepare, members)
  const bodyExpression = stateFields.length > 0 && stateProof ? parsedCompilerExpression(loweredBody) : undefined
  const dependenciesComplete = bodyExpression && stateProof && computed === ""
    ? hasCompleteStaticStateDependencies(bodyExpression, stateNames, stateNames, stateProof.values, stateProof.namespaces)
    : false
  const dependencies = stateFields.length === 0
    ? ""
    : `, dependencies: (props: any) => [${stateFields.map(field => `props.${field.name}`).join(", ")}]${dependenciesComplete ? ", dependenciesComplete: true" : ""}`
  const fieldMetadata = `fields: [${declaration.fields.map(field => `{ name: ${JSON.stringify(field.name)}, kind: ${JSON.stringify(field.kind)}, type: ${field.type === undefined ? "undefined" : JSON.stringify(field.type)}, defaultValue: ${field.initializer === undefined ? "undefined" : JSON.stringify(field.initializer)} }`).join(", ")}]`
  const definitionMetadata = [
    declaration.genericParameters === undefined ? undefined : `genericParameters: ${JSON.stringify(declaration.genericParameters)}`,
    fieldMetadata,
    `legacyHost: ${legacyHostPlanSource(plans)}`,
  ].filter((item): item is string => item !== undefined).join(", ")
  return `defineView(${JSON.stringify(declaration.name)}, { ${definitionMetadata}, initializers: [${initializers.join(", ")}]${state}${dependencies}, body: (__munProps: any) => { const { ${fields.map(field => field.name).join(", ")} } = __munProps;${computed} return ${closeLineComment(withoutLeadingComments(loweredBody))} } })`
}

/** Whether a body has statements of its own, rather than being one expression that may hold closures with statements. */
function hasStatement(source: string): boolean {
  let outer = blankOpaqueSpans(source)
  for (let previous = ""; previous !== outer;) {
    previous = outer
    outer = outer.replace(/\{[^{}]*\}|\([^()]*\)/g, "")
  }
  return /^\s*(?:return|const|let|var|if|for|while|switch|guard|throw|try)\b/m.test(outer)
}

const builderGroup = "Group {\n"

/** A builder body that starts with a statement or lists several Views, in the implicit container SwiftUI gives it. */
function viewBuilderSource(source: string): string {
  return /^(?:if|let|const|var)\b/.test(source) || parseMunBuilder(source).statements.length > 1 ? `${builderGroup}${source}\n}` : source
}

/** The body of a member declared as a View. One with an explicit `return` is an ordinary function body. */
function viewMemberSource(source: string): string {
  return /(?:^|[{;])\s*return[ \t]+[^\s;}]/m.test(source) ? source : viewBuilderSource(source.slice(skipTrivia(source, 0)).trimEnd())
}

/** Swift's implicit return: the one expression of a body, as a value. */
const lowerValueBody = (source: string, registry: InitializerSymbolRegistry): string =>
  `(${closeLineComment(lowerRange(lowerNamedMunCalls(source, registry), registry))})`

/**
 * Computed properties become body-local constants, evaluated after the
 * members they read. A single expression is the value (Swift's implicit
 * return); a statement body runs as an immediately invoked block.
 */
export function lowerComputedProperties(
  properties: readonly { readonly name: string; readonly type?: string; readonly bodySource: string }[],
  storageNames: ReadonlySet<string>,
  registry: InitializerSymbolRegistry,
  prepare: (source: string) => string,
  members: (source: string) => string = source => source,
): string {
  if (properties.length === 0) return ""
  const lowered = new Map(properties.map(property => {
    const authored = /^(?:(?:some|any)\s+)?View$/.test(property.type ?? "") ? viewMemberSource(property.bodySource) : property.bodySource
    const source = prepare(authored).trim()
    const value = hasStatement(source) ? `(() => {${closeLineComment(lowerRange(source, registry))}})()` : lowerValueBody(source, registry)
    return [property.name, members(lowerBoolToggle(lowerStructStateAccess(value, storageNames)))] as const
  }))
  const ordered: string[] = []
  const visiting = new Set<string>()
  const visit = (name: string): void => {
    if (ordered.includes(name)) return
    if (visiting.has(name)) throw syntaxError(`Computed property '${name}' depends on itself`, 0)
    visiting.add(name)
    for (const other of lowered.keys()) {
      if (other !== name && new RegExp(`(?<![\\w$.])${other.replace(/\$/g, "\\$")}(?![\\w$])`).test(lowered.get(name)!)) visit(other)
    }
    visiting.delete(name)
    ordered.push(name)
  }
  for (const name of lowered.keys()) visit(name)
  return ordered.map(name => ` const ${name} = ${lowered.get(name)};`).join("")
}

export function lowerStructs(
  source: string,
  registry: InitializerSymbolRegistry = canonicalInitializerSymbols,
  stateProof?: StructStateProofContext,
  /** Canonical `.mun`: Swift collection members (`items.count`) in user code. */
  swiftMembers = false,
): string {
  const declarations = parseMunStructs(source)
  if (declarations.length === 0) return source
  const proof = stateProof ?? importedMunValueBindings(validationSourceFile(source))
  let output = source
  for (const declaration of [...declarations].sort((left, right) => right.range.start - left.range.start)) {
    const definition = lowerStructDefinition(declaration, registry, proof, swiftMembers)
    const nested = declaration.nested ?? []
    const replacement = nested.length === 0
      ? `const ${declaration.name} = ${definition}`
      : `const ${declaration.name} = (() => { ${nested.map(item => `const ${item.name} = ${lowerStructDefinition(item, registry, proof, swiftMembers)}`).join("; ")}; return Object.assign(${definition}, { ${nested.map(item => item.name).join(", ")} }); })()`
    output = output.slice(0, declaration.range.start) + replacement + output.slice(declaration.range.end)
  }
  return output
}

export function lowerStaticStructCalls(source: string, declarations: readonly MunStruct[]): string {
  if (declarations.length === 0) return source
  const known = new Map<string, MunStruct | undefined>()
  const add = (declaration: MunStruct): void => {
    known.set(declaration.name, known.has(declaration.name) ? undefined : declaration)
    for (const nested of declaration.nested ?? []) add(nested)
  }
  for (const declaration of declarations) add(declaration)

  const file = ts.createSourceFile("mun-specialization.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const edits: Array<{ start: number; end: number; replacement: string }> = []
  const simpleBuilderValue = (value: string): string | undefined => {
    const expression = /^\s*\(\s*\)\s*=>\s*(\[[\s\S]*\])\s*$/.exec(value)
    if (expression) return expression[1]
    const block = /^\s*\(\s*\)\s*=>\s*\{\s*return\s+(\[[\s\S]*\])\s*;?\s*\}\s*$/.exec(value)
    return block?.[1]
  }
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const declaration = known.get(node.expression.text)
      const initializerIndex = declaration && staticInitializerIndex(declaration, node.arguments.map(argument => argument.getText(file)).join(", "), node.expression.getStart(file))
      if (initializerIndex !== undefined && declaration) {
        const plan = structInitializerPlans(declaration)[initializerIndex]
        const flattened = plan
          ? compilerInitializerArguments(node.arguments.map(argument => argument.getText(file)).join(", "))
          : []
        const values = plan ? delegatedParameterValues(plan.parameters, flattened) : undefined
        const compiled = !!plan && !!values
        const argumentsSource = compiled
          ? plan.parameters.map(parameter => {
              const value = values!.get(parameter.name) ?? "undefined"
              return parameter.kind === "viewBuilder" ? simpleBuilderValue(value) ?? value : value
            }).join(", ")
          : node.arguments.map(argument => argument.getText(file)).join(", ")
        const method = compiled ? "createNodeCompiled" : "createNodeSpecialized"
        edits.push({
          start: node.expression.getStart(file),
          end: node.end,
          replacement: `${node.expression.text}.viewType.${method}(${initializerIndex}, [${argumentsSource}])`,
        })
        return
      }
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

export interface TopLevelStateDeclaration {
  readonly name?: string
  readonly statement: ts.VariableStatement
  readonly declaration: ts.VariableDeclaration
  readonly initializer: ts.Expression
  readonly eligible: boolean
}

export interface MunApiBindings {
  readonly state: ReadonlySet<string>
  readonly view: ReadonlySet<string>
  readonly namespaces: ReadonlySet<string>
  readonly blockedState: boolean
  readonly blockedView: boolean
}

// Generated code continues on the same line, so a trailing `// note` needs its line break back.
function closeLineComment(source: string): string {
  const lineStart = source.lastIndexOf("\n") + 1
  return source.indexOf("//", lineStart) >= 0 ? `${source}\n` : source
}

// The body's view expression without the comments before it. `return // note` followed by the
// expression on the next line would end the statement there (automatic semicolon insertion), so a
// comment on the first line of `var body` made the view render nothing, without any error.
function withoutLeadingComments(source: string): string {
  let cursor = 0
  for (;;) {
    while (cursor < source.length && /\s/.test(source[cursor])) cursor += 1
    if (source[cursor] === "/" && (source[cursor + 1] === "/" || source[cursor + 1] === "*")) { cursor = skipComment(source, cursor); continue }
    return source.slice(cursor)
  }
}
