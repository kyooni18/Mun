import * as ts from "typescript"
import { parseMunBuilder, parseMunStructs, lowerMunBuilderAst, type MunBuilderNode, type MunBuilderProgram, type MunCallExpression } from "./ast.js"
import {
  findBuilder,
  findRawHtml,
  identifierAt,
  matching,
  previousSignificantCharacter,
  previousWord,
  regexCanStart,
  rawHtmlAt,
  skipComment,
  skipRegex,
  skipString,
  skipTrivia,
  splitStatements,
  splitTopLevel,
  syntaxError,
  topLevelColon,
  type BuilderCall,
} from "./scanner.js"
import * as Core from "@mun-ui/core/compat"
import { resolveSemanticCall, swiftUIModifierLowering, type SemanticArgument, type SemanticCallResolution, type SemanticInitializerSymbol, type SemanticViewTypeSymbol } from "@mun-ui/core/compat"
import { blankOpaqueSpans, lowerImplicitMemberShorthand, lowerAnimationValues, lowerNamedAnimationFactoryCalls, lowerShorthand } from "./shorthand.js"
import { modifierArgumentType } from "./typed-members.js"
import { foldStaticResults, hoistStaticViewSubtrees, lowerCompiledViewTemplates, lowerContentTransitionArgument, lowerStaticSemanticSpecializations, staticModifierNames } from "./specialization.js"
import { lowerCompiledCollections } from "./collection-specialization.js"
import { lowerStateArrayMaps } from "./state-specialization.js"
import { lowerBoolToggle, lowerCollectionMembers, lowerStructStateAccess, lowerSwiftInterpolation } from "./struct-state.js"
import { lowerLabeledCalls, lowerObservableClasses, lowerParameters, lowerSwiftKeyPaths } from "./observable.js"
import { lowerBareClosureCalls, lowerBareConditions, lowerDropDestination, lowerLifecycleModifiers } from "./lifecycle.js"
import { validateWebBindings, validateWebLowering } from "./web-analysis.js"
import { canonicalViewSymbols } from "./semantic.js"
import { addNamedImports, munBuiltinSymbols, resolveMunBuiltins } from "./builtins.js"
import { lowerLayoutStructs } from "./layout-struct.js"
import { markHuggingViews } from "./view-width.js"
import { lowerJoinedText } from "./text-runs.js"
import { createMunSourceMap, mapGeneratedPosition } from "./source-map.js"
import { bindingNames, unwrapTsExpression, directBlockBindings, importedMunValueBindings, hasCompleteStaticStateDependencies, lowerTopLevelState } from "./pipeline-analysis.js"
import { type MunStruct, structInitializerPlans, compilerSemanticArgument, lowerStaticCanonicalCalls, semanticInitializerSymbol, lowerStructs, lowerStaticStructCalls } from "./pipeline-structs.js"
import type { TopLevelStateDeclaration, MunApiBindings } from "./pipeline-structs.js"
import { nestedNamedMunCallHint, validateAccessibilityTraits, validateCollectionIdentity, validateModifierNames, modifierNames, implicitModifierDiagnostic, validateKnownCalls, validateKnownTypeScriptCalls, closureRoleForKnownCall, closureEffects } from "./pipeline-validation.js"
import { validationSourceFile, canonicalInitializerSymbols } from "./pipeline-validation.js"
export { validationSourceFile, canonicalInitializerSymbols, MunInitializerSyntaxError } from "./pipeline-validation.js"
import type { InitializerSymbolRegistry } from "./pipeline-validation.js"
export type { InitializerSymbolRegistry } from "./pipeline-validation.js"
export type { TopLevelStateDeclaration, MunApiBindings } from "./pipeline-structs.js"

function isViewBuilderExpression(expression: ts.Expression): boolean {
  if (ts.isParenthesizedExpression(expression)
    || ts.isAsExpression(expression)
    || ts.isTypeAssertionExpression(expression)
    || ts.isNonNullExpression(expression)
    || ts.isSatisfiesExpression(expression)
    || ts.isAwaitExpression(expression)) {
    return isViewBuilderExpression(expression.expression)
  }
  if (ts.isConditionalExpression(expression)) {
    return isViewBuilderExpression(expression.whenTrue) || isViewBuilderExpression(expression.whenFalse)
  }
  if (ts.isBinaryExpression(expression)) {
    const operator = expression.operatorToken.kind
    if (operator === ts.SyntaxKind.AmpersandAmpersandToken
      || operator === ts.SyntaxKind.BarBarToken
      || operator === ts.SyntaxKind.QuestionQuestionToken) {
      return isViewBuilderExpression(expression.left) || isViewBuilderExpression(expression.right)
    }
    return false
  }
  if (ts.isArrayLiteralExpression(expression)) return expression.elements.some(item => ts.isExpression(item) && isViewBuilderExpression(item))
  if (ts.isCallExpression(expression) || ts.isNewExpression(expression)) return true
  if (ts.isIdentifier(expression) || ts.isPropertyAccessExpression(expression) || ts.isElementAccessExpression(expression)) return true
  return false
}

function lowerViewBuilderAstStatements(source: string, registry: InitializerSymbolRegistry, childrenName: string): string {
  // First lower nested Mun-only expressions (trailing closures, raw HTML,
  // binding shorthand) so the statement tree is valid TypeScript. Then let
  // TypeScript own control-flow parsing instead of maintaining a second,
  // incomplete statement grammar in Mun.
  // Labeled Mun arguments are not valid TypeScript syntax. They must be
  // converted before the TypeScript parser sees statement-bearing builders;
  // otherwise parser recovery rewrites `Foo(value, label: other)` into the
  // semantically different `Foo(value, label, other)` and leaks `label` as an
  // undeclared runtime identifier.
  const lowered = lowerRange(lowerNamedMunCalls(source, registry), registry)
  const wrapper = `function __mun_builder__() {\n${lowered}\n}`
  const file = ts.createSourceFile("mun-view-builder.ts", wrapper, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const fn = file.statements.find(ts.isFunctionDeclaration)
  if (!fn?.body) return lowered

  const factory = ts.factory
  let activeChildrenName = childrenName
  let conditionalIndex = 0
  const pushExpression = (expression: ts.Expression): ts.Statement => factory.createExpressionStatement(
    factory.createCallExpression(
      factory.createPropertyAccessExpression(factory.createIdentifier(activeChildrenName), "push"),
      undefined,
      [expression],
    ),
  )

  const transformStatement = (statement: ts.Statement): ts.Statement => {
    if (ts.isExpressionStatement(statement)) {
      return isViewBuilderExpression(statement.expression) ? pushExpression(statement.expression) : statement
    }
    if (ts.isBlock(statement)) return factory.updateBlock(statement, statement.statements.map(transformStatement))
    if (ts.isIfStatement(statement)) {
      // Keep each conditional in a permanent structural slot. Flattening its
      // children into the parent lets removing one branch renumber its siblings.
      const index = conditionalIndex++
      let branchName = `${childrenName}Branch${index}`
      while (new RegExp(`\\b${branchName}\\b`).test(source)) branchName += "_"
      const parentChildrenName = activeChildrenName
      activeChildrenName = branchName
      // SwiftUI gives the `if` and `else` content distinct identities
      // (_ConditionalContent). Record which branch produced the children so
      // switching branches ends one identity (state, onDisappear, removal
      // transition) and starts another instead of patching one into the other.
      const takenName = `${branchName}Taken`
      const mark = (branch: ts.Statement, taken: number): ts.Statement => factory.createBlock([
        factory.createExpressionStatement(factory.createBinaryExpression(factory.createIdentifier(takenName), ts.SyntaxKind.EqualsToken, factory.createNumericLiteral(taken))),
        branch,
      ], true)
      // An `else if` chain is one nested conditional with its own slot, so the
      // outer else branch stays one identity and the nested id tells its arms apart.
      const conditional = factory.updateIfStatement(
        statement,
        statement.expression,
        mark(transformStatement(statement.thenStatement), 1),
        statement.elseStatement ? mark(transformStatement(statement.elseStatement), 2) : undefined,
      )
      activeChildrenName = parentChildrenName
      const fragment = factory.createCallExpression(factory.createIdentifier("viewFragment"), undefined, [factory.createIdentifier(branchName)])
      return factory.createBlock([
        factory.createVariableStatement(undefined, factory.createVariableDeclarationList([
          factory.createVariableDeclaration(branchName, undefined, undefined, factory.createArrayLiteralExpression()),
        ], ts.NodeFlags.Const)),
        factory.createVariableStatement(undefined, factory.createVariableDeclarationList([
          factory.createVariableDeclaration(takenName, undefined, undefined, factory.createNumericLiteral(0)),
        ], ts.NodeFlags.Let)),
        conditional,
        pushExpression(factory.createCallExpression(factory.createPropertyAccessExpression(fragment, "id"), undefined, [
          factory.createBinaryExpression(
            factory.createBinaryExpression(
              factory.createBinaryExpression(factory.createStringLiteral(`mun:conditional:${index}:`), ts.SyntaxKind.PlusToken,
                factory.createPropertyAccessExpression(factory.createIdentifier(parentChildrenName), "length")),
              ts.SyntaxKind.PlusToken, factory.createStringLiteral(":")),
            ts.SyntaxKind.PlusToken, factory.createIdentifier(takenName)),
        ])),
      ], true)
    }
    if (ts.isForStatement(statement)) {
      return factory.updateForStatement(statement, statement.initializer, statement.condition, statement.incrementor, transformStatement(statement.statement))
    }
    if (ts.isForInStatement(statement)) {
      return factory.updateForInStatement(statement, statement.initializer, statement.expression, transformStatement(statement.statement))
    }
    if (ts.isForOfStatement(statement)) {
      return factory.updateForOfStatement(statement, statement.awaitModifier, statement.initializer, statement.expression, transformStatement(statement.statement))
    }
    if (ts.isWhileStatement(statement)) return factory.updateWhileStatement(statement, statement.expression, transformStatement(statement.statement))
    if (ts.isDoStatement(statement)) return factory.updateDoStatement(statement, transformStatement(statement.statement), statement.expression)
    if (ts.isSwitchStatement(statement)) {
      const clauses = statement.caseBlock.clauses.map(clause => ts.isCaseClause(clause)
        ? factory.updateCaseClause(clause, clause.expression, clause.statements.map(transformStatement))
        : factory.updateDefaultClause(clause, clause.statements.map(transformStatement)))
      return factory.updateSwitchStatement(statement, statement.expression, factory.updateCaseBlock(statement.caseBlock, clauses))
    }
    if (ts.isTryStatement(statement)) {
      const tryBlock = factory.updateBlock(statement.tryBlock, statement.tryBlock.statements.map(transformStatement))
      const catchClause = statement.catchClause
        ? factory.updateCatchClause(
            statement.catchClause,
            statement.catchClause.variableDeclaration,
            factory.updateBlock(statement.catchClause.block, statement.catchClause.block.statements.map(transformStatement)),
          )
        : undefined
      const finallyBlock = statement.finallyBlock
        ? factory.updateBlock(statement.finallyBlock, statement.finallyBlock.statements.map(transformStatement))
        : undefined
      return factory.updateTryStatement(statement, tryBlock, catchClause, finallyBlock)
    }
    if (ts.isLabeledStatement(statement)) return factory.updateLabeledStatement(statement, statement.label, transformStatement(statement.statement))
    if (ts.isWithStatement(statement)) return factory.updateWithStatement(statement, statement.expression, transformStatement(statement.statement))
    // Function/class declarations intentionally remain opaque. A Text() call
    // inside a helper function is not a child of the surrounding ViewBuilder.
    return statement
  }

  const printer = ts.createPrinter({ newLine: ts.NewLineKind.LineFeed, removeComments: false })
  return fn.body.statements
    .map(transformStatement)
    .map(statement => printer.printNode(ts.EmitHint.Unspecified, statement, file))
    .join("\n")
}

function needsStatementAwareViewBody(source: string): boolean {
  return /\b(?:const|let|var|return|throw|if|else|switch|case|for|while|do|try|catch|finally|break|continue|debugger)\b/.test(source)
}

function lowerViewBuilderClosure(body: string, parameter: string | undefined, registry: InitializerSymbolRegistry): string {
  if (!needsStatementAwareViewBody(body)) {
    const lowered = lowerMunBuilderAst(parseMunBuilder(body), {
      transformRaw: value => lowerRange(value, registry),
      transformArgument: (value, call, argumentIndex) => lowerForEachIdentityOptions(value, call, argumentIndex, registry),
      closure: (nestedBody, nestedParameter, nestedRole) => lowerAstClosure(nestedBody, nestedParameter, nestedRole, registry),
      closureRole: (nestedCall, context) => closureRoleForKnownCall(nestedCall, context, registry),
    }).join(", ")
    return `${parameter ? `(${parameter})` : "()"} => [${lowered}]`
  }
  const prefix = parameter ? `(${parameter})` : "()"
  let childrenName = "__munChildren"
  let suffix = 0
  while (new RegExp(`\\b${childrenName}\\b`).test(body)) childrenName = `__munChildren${++suffix}`
  const statements = lowerViewBuilderAstStatements(body, registry, childrenName)
  return `${prefix} => { const ${childrenName} = []; ${statements} return ${childrenName}; }`
}

function lowerClosure(value: string, role?: "value" | "viewBuilder" | "action", registry: InitializerSymbolRegistry = canonicalInitializerSymbols): string {
  const source = value.trim()
  if (!source.startsWith("{") || matching(source, 0, "{", "}") !== source.length - 1) return lowerRange(source, registry)
  const inner = source.slice(1, -1).trim()
  const parameterMatch = /^([A-Za-z_$][A-Za-z0-9_$]*)\s+in\s+([\s\S]*)$/.exec(inner)
  const parameter = parameterMatch?.[1]
  const body = parameterMatch?.[2] ?? inner
  if (role === "viewBuilder") return lowerViewBuilderClosure(body, parameter, registry)
  const lowered = lowerStatements(body, registry)
  const actionBody = lowerRange(body, registry)
  const { asynchronous, statements } = closureEffects(actionBody)
  if (role === "action") return `${asynchronous ? "async " : ""}(${parameter ?? ""}) => {${actionBody}}`
  if (parameter) return `(${parameter}) => [${lowered}]`
  const action = asynchronous || statements
  const builder = action ? "() => []" : `() => [${lowered}]`
  return `overloadClosure(${builder}, ${asynchronous ? "async " : ""}() => {${actionBody}})`
}

function lowerArguments(source: string, calleeName?: string, registry: InitializerSymbolRegistry = canonicalInitializerSymbols): string {
  const parsed = calleeName ? parseMunBuilder(`${calleeName}(${source})`).statements[0] : undefined
  const call = parsed?.kind === "call" ? parsed : undefined
  const positional: string[] = []
  const named: string[] = []
  for (const [argumentIndex, argument] of splitTopLevel(source).entries()) {
    const colon = topLevelColon(argument)
    const labelStart = skipTrivia(argument, 0)
    if (colon >= 0 && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(argument.slice(labelStart, colon).trim())) {
      const label = argument.slice(labelStart, colon).trim()
      const role = call ? closureRoleForKnownCall(call, { position: "argument", argumentIndex, label }, registry) : undefined
      named.push(`${label}: ${lowerClosureOrExpression(argument.slice(colon + 1), role, registry)}`)
    } else {
      const role = call ? closureRoleForKnownCall(call, { position: "argument", argumentIndex }, registry) : undefined
      positional.push(lowerClosureOrExpression(argument, role, registry))
    }
  }
  if (named.length === 0) return positional.join(", ")
  return [...positional, `namedArguments({ ${named.join(", ")} })`].join(", ")
}

function lowerClosureOrExpression(source: string, role?: "value" | "viewBuilder" | "action", registry: InitializerSymbolRegistry = canonicalInitializerSymbols): string {
  const value = source.trim()
  if (value.startsWith("{") && matching(value, 0, "{", "}") === value.length - 1 && !/^(?:\s*(?:\.\.\.|(?:[A-Za-z_$][A-Za-z0-9_$]*|["'][^"']*["']|-?\d+(?:\.\d+)?)\s*:))/.test(value.slice(1, -1))) return lowerClosure(value, role, registry)
  // Named Mun calls can be nested inside an argument expression. Lower them
  // from the already-isolated argument rather than restarting a global scan
  // over the whole module for each inner call.
  const lowered = lowerRange(value, registry)
  return lowerImplicitMemberShorthand(lowerShorthand(
    nestedNamedMunCallHint.test(lowered) ? lowerNamedMunCalls(lowered, registry) : lowered,
  ))
}

function lowerForEachIdentityOptions(source: string, call: MunCallExpression, argumentIndex: number, registry: InitializerSymbolRegistry): string {
  const value = source.trim()
  if (call.callee !== "ForEach" || argumentIndex !== 1 || !value.startsWith("{") || matching(value, 0, "{", "}") !== value.length - 1) {
    return lowerImplicitMemberShorthand(lowerRange(source, registry))
  }
  const entries = splitTopLevel(value.slice(1, -1)).map(entry => {
    const colon = topLevelColon(entry)
    return colon < 0 ? undefined : { name: entry.slice(0, colon).trim(), value: entry.slice(colon + 1).trim() }
  }).filter((entry): entry is { name: string; value: string } => entry !== undefined)
  const identity = entries.find(entry => entry.name === "id" || entry.name === "key")
  if (!identity) return lowerRange(source, registry)
  return `namedArguments({ key: ${lowerRange(identity.value, registry)} })`
}

function lowerConditional(source: string, registry: InitializerSymbolRegistry = canonicalInitializerSymbols): string | undefined {
  const match = /^if\s*\(/.exec(source)
  if (!match) return undefined
  const open = source.indexOf("(", match.index + match[0].length - 1)
  const close = matching(source, open, "(", ")")
  const thenOpen = skipTrivia(source, close + 1)
  if (source[thenOpen] !== "{") return undefined
  const thenClose = matching(source, thenOpen, "{", "}")
  const afterThen = skipTrivia(source, thenClose + 1)
  const condition = source.slice(open + 1, close).trim()
  const thenValue = `[${lowerStatements(source.slice(thenOpen + 1, thenClose), registry)}]`
  if (source.slice(afterThen, afterThen + 4) !== "else"
    || /[A-Za-z0-9_$]/.test(source[afterThen + 4] ?? "")) {
    return afterThen === source.length ? `(${lowerShorthand(condition)} ? ${thenValue} : [])` : undefined
  }
  const elseOpen = skipTrivia(source, afterThen + 4)
  if (source[elseOpen] !== "{") return undefined
  const elseClose = matching(source, elseOpen, "{", "}")
  if (skipTrivia(source, elseClose + 1) !== source.length) return undefined
  return `(${lowerShorthand(condition)} ? ${thenValue} : [${lowerStatements(source.slice(elseOpen + 1, elseClose), registry)}])`
}

function lowerStatements(source: string, registry: InitializerSymbolRegistry = canonicalInitializerSymbols): string {
  const values: string[] = []
  for (const statement of splitStatements(source)) {
    const conditional = lowerConditional(statement, registry)
    if (conditional) values.push(conditional)
    else if (/^\s*(const|let|var|return|throw)\b/.test(statement)) continue
    else values.push(lowerRange(statement, registry))
  }
  return values.join(", ")
}

function lowerAstClosure(body: string, parameter?: string, role?: "value" | "viewBuilder" | "action", registry: InitializerSymbolRegistry = canonicalInitializerSymbols): string {
  if (role === "viewBuilder") return lowerViewBuilderClosure(body, parameter, registry)
  const parsed = parseMunBuilder(body)
  const lowered = lowerMunBuilderAst(parsed, {
    transformRaw: value => lowerRange(value, registry),
    transformArgument: (value, call, argumentIndex) => lowerForEachIdentityOptions(value, call, argumentIndex, registry),
    closure: (nestedBody, nestedParameter, nestedRole) => lowerAstClosure(nestedBody, nestedParameter, nestedRole, registry),
    closureRole: (nestedCall, context) => closureRoleForKnownCall(nestedCall, context, registry),
  }).join(", ")
  const actionBody = lowerRange(body, registry)
  const { asynchronous, statements } = closureEffects(actionBody)
  if (role === "action") return `${asynchronous ? "async " : ""}(${parameter ?? ""}) => {${actionBody}}`
  if (parameter) return `(${parameter}) => [${lowered}]`
  const action = asynchronous || statements
  const builder = action ? "() => []" : `() => [${lowered}]`
  return `overloadClosure(${builder}, ${asynchronous ? "async " : ""}() => {${actionBody}})`
}

function lowerBuilder(call: BuilderCall, source: string, registry: InitializerSymbolRegistry = canonicalInitializerSymbols): string {
  const parsed = parseMunBuilder(source.slice(call.start, call.end), call.start)
  // The scanner intentionally finds call-shaped blocks before the AST knows
  // whether the block is a Mun closure. If it is an object/ordinary block,
  // preserve it as source instead of feeding the same span back into
  // lowerRange forever.
  if (parsed.statements.length === 1 && parsed.statements[0]?.kind === "raw") {
    return source.slice(call.start, call.end)
  }
  const lowered = lowerMunBuilderAst(parsed, {
    transformRaw: value => lowerRange(value, registry),
    transformArgument: (value, call, argumentIndex) => lowerForEachIdentityOptions(value, call, argumentIndex, registry),
    closure: (body, parameter, role) => lowerAstClosure(body, parameter, role, registry),
    closureRole: (nestedCall, context) => closureRoleForKnownCall(nestedCall, context, registry),
  })
  if (lowered.length === 1) return lowered[0]
  return `${call.name}(${lowerArguments(call.argumentSource, call.name, registry)})`
}

/**
 * Swift's further trailing closures, by callee: `.alert(…) { actions } message: { … }` for
 * modifiers, `Section { rows } header: { … } footer: { … }` for views.
 */
const extraTrailingClosures: ReadonlyMap<string, { readonly labels: readonly string[]; readonly modifier: boolean }> = new Map([
  ["alert", { labels: ["message"], modifier: true }],
  ["confirmationDialog", { labels: ["message"], modifier: true }],
  ["Section", { labels: ["header", "footer"], modifier: false }],
  ["Menu", { labels: ["label"], modifier: false }],
])

function lowerExtraTrailingClosures(call: BuilderCall, source: string, code: string, registry: InitializerSymbolRegistry): { code: string; end: number } {
  const extra = extraTrailingClosures.get(call.name)
  const unchanged = { code, end: call.end }
  if (!extra || (previousSignificantCharacter(source, call.start) === ".") !== extra.modifier) return unchanged
  const closures: (string | undefined)[] = []
  let end = call.end
  for (const label of extra.labels) {
    const at = skipTrivia(source, end)
    const colon = skipTrivia(source, at + label.length)
    const brace = source.startsWith(label, at) && source[colon] === ":" ? skipTrivia(source, colon + 1) : -1
    if (source[brace] !== "{") {
      closures.push(undefined)
      continue
    }
    const close = matching(source, brace, "{", "}")
    closures.push(lowerViewBuilderClosure(source.slice(brace + 1, close), undefined, registry))
    end = close + 1
  }
  if (end === call.end) return unchanged
  // A view's parts are positional, so a missing earlier one stays `undefined`.
  const list = (extra.modifier ? closures.filter(Boolean) : closures.map(closure => closure ?? "undefined")).join(", ")
  return { code: `${code.trimEnd().replace(/\)$/, "")}, ${list})`, end }
}

export function lowerRange(source: string, registry: InitializerSymbolRegistry = canonicalInitializerSymbols): string {
  let output = ""
  let cursor = 0
  let iterations = 0
  while (cursor < source.length) {
    if (++iterations > source.length + 1) throw syntaxError("Mun lowering did not advance past a builder expression", cursor)
    const call = findBuilder(source, cursor)
    const html = findRawHtml(source, cursor, value => lowerRange(value, registry))
    if (!call && !html) break
    if (html && (!call || html.start < call.start)) {
      output += lowerShorthand(source.slice(cursor, html.start))
      output += html.code
      cursor = html.end
      continue
    }
    output += lowerShorthand(source.slice(cursor, call!.start))
    const lowered = lowerExtraTrailingClosures(call!, source, lowerBuilder(call!, source, registry), registry)
    output += lowered.code
    cursor = lowered.end
  }
  output += lowerShorthand(source.slice(cursor))
  return output
}

export interface StructParameter {
  readonly name: string
  readonly label?: string
  readonly labelRequired?: boolean
  readonly kind: "value" | "binding" | "viewBuilder" | "action"
  readonly required: boolean
  readonly trailing?: boolean
  readonly defaultValue?: string
  readonly type?: string
}

export interface StructField {
  readonly name: string
  readonly kind: "value" | "state" | "binding"
  readonly type?: string
  readonly defaultValue?: string
}

/**
 * `.mun` modules resolve built-ins statically: every free identifier of the
 * lowered module is looked up in the shared registry after lexical scoping, so
 * local declarations and explicit imports shadow built-ins and only the
 * built-ins actually read become (tree-shakable) named imports.
 */
function importMunBuiltins(source: string, lowered: string, fileName: string, externalScope: boolean): string {
  const file = ts.createSourceFile(fileName + ".ts", lowered, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  // A module TypeScript cannot parse is reported by validateWebLowering with
  // the parser's own message; scope analysis of a broken tree would only add noise.
  if (((file as ts.SourceFile & { parseDiagnostics?: readonly ts.Diagnostic[] }).parseDiagnostics ?? []).length > 0) return lowered
  const resolution = resolveMunBuiltins(file)
  const unresolved = externalScope ? undefined : resolution.unresolved[0]
  if (unresolved) {
    const position = file.getLineAndCharacterOfPosition(unresolved.offset)
    const mapped = mapGeneratedPosition(createMunSourceMap(source, lowered, fileName), { line: position.line + 1, column: position.character + 1 })
    const offset = source.split("\n").slice(0, mapped.line - 1).reduce((sum, line) => sum + line.length + 1, 0) + mapped.column - 1
    const modifier = implicitModifierDiagnostic(source, offset)
    throw Object.assign(new SyntaxError(modifier?.message ?? unresolved.message), { offset: modifier?.offset ?? offset, code: "MUN_SYNTAX" })
  }
  let result = lowered
  for (const [module, names] of [...resolution.imports].reverse()) result = addNamedImports(result, module, names)
  return result
}

function ensureImports(source: string, includeViewBuiltins = false): string {
  const callableRequired = ["defineView", "initializer", "resolveBuilderInput", "namedArguments", "overloadClosure", "viewFragment", "withAnimation", "withTransaction", "Binding", "State", "Element", "modifiedContent", "modifiedContentCompiled", "compiledTemplate", "defineCompiledTemplate", "Observable", "environmentValue", "focusedValue"]
    .filter(name => new RegExp(`\\b${name}(?:<[^()\\n]*>)?\\s*\\(`).test(source) || (name === "defineView" && /const\s+[A-Z]\w*\s*=\s*defineView/.test(source)))
  const valueRequired = ["Transition", "Animation", "ContentTransition", "SymbolEffect", "Color", "Font"].filter(name => {
    if (!new RegExp(`\\b${name}\\s*\\.`).test(source)) return false
    return !new RegExp(`\\b(?:const|let|var|class|function|enum|namespace)\\s+${name}\\b`).test(source)
  })
  const viewRequired = includeViewBuiltins
    ? [...canonicalInitializerSymbols.keys()].filter(name => {
        if (!new RegExp(`\\b${name}\\s*\\(`).test(source)) return false
        return !new RegExp(`\\b(?:const|let|var|class|function|enum|namespace)\\s+${name}\\b`).test(source)
      })
    : []
  const required = [...new Set([...callableRequired, ...valueRequired, ...viewRequired])]
  let result = source
  const internalRequired = ["appStorageBinding", "compiledCollectionContent", "memoizedCollectionContent", "mapStateArrayData"].filter(name => new RegExp(`\\b${name}\\s*\\(`).test(source))
  if (required.length === 0 && internalRequired.length === 0) return result
  const imports = [...result.matchAll(/import\s*\{([^}]*)\}\s*from\s*(["'])(@mun-ui\/core\/compat|@mun-ui\/react)\2[\t ]*;?/g)]
  // Respect local named bindings from every entrypoint, including @mun-ui/core
  // and @mun-ui/ui, so adding implicit helpers cannot duplicate explicit imports.
  const imported = new Set([...result.matchAll(/import\s*\{([^}]*)\}\s*from\s*["'][^"']+["']/g)]
    .flatMap(match => match[1].split(",").map(value => value.trim()).filter(value => value && !/^type\s/.test(value))
      .map(value => value.split(/\s+as\s+/).at(-1)!)))
  const missing = required.filter(name => !imported.has(name))
  if (missing.length > 0) {
    const existingCore = imports.find(match => match[3] === "@mun-ui/core/compat")
    if (!existingCore) result = `import { ${missing.join(", ")} } from "@mun-ui/core/compat"\n${result}`
    else {
      const names = existingCore[1].split(",").map(value => value.trim()).filter(Boolean)
      for (const name of missing) if (!names.includes(name)) names.push(name)
      const replacement = `import { ${names.join(", ")} } from ${existingCore[2]}@mun-ui/core/compat${existingCore[2]}`
      result = result.slice(0, existingCore.index) + replacement + result.slice(existingCore.index + existingCore[0].length)
    }
  }
  if (internalRequired.length > 0) {
    const internalImport = /import\s*\{([^}]*)\}\s*from\s*(["'])@mun-ui\/core\/internal\/runtime\2[\t ]*;?/.exec(result)
    if (!internalImport) result = `import { ${internalRequired.join(", ")} } from "@mun-ui/core/internal/runtime"\n${result}`
    else {
      const names = internalImport[1].split(",").map(value => value.trim()).filter(Boolean)
      for (const name of internalRequired) if (!names.includes(name)) names.push(name)
      const replacement = `import { ${names.join(", ")} } from ${internalImport[2]}@mun-ui/core/internal/runtime${internalImport[2]}`
      result = result.slice(0, internalImport.index) + replacement + result.slice(internalImport.index + internalImport[0].length)
    }
  }
  return result
}

/** Whether `index` follows a `//` on its line, or sits on a block comment's continuation line. */
function startsInComment(source: string, index: number): boolean {
  const lineStart = source.lastIndexOf("\n", index) + 1
  const before = source.slice(lineStart, index).replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g, "")
  return /^\s*\/?\*/.test(before) || before.includes("//")
}

export function lowerNamedMunCalls(source: string, registry: InitializerSymbolRegistry = canonicalInitializerSymbols): string {
  // A labeled call must contain a colon. Most host TypeScript modules do not,
  // so avoid even collecting uppercase call candidates in that common case.
  if (!source.includes(":")) return source
  const candidates: Array<{ start: number; end: number; callee: string; open: number; close: number }> = []
  for (const match of source.matchAll(/\b(?:[A-Z][A-Za-z0-9_$]*\.)*[A-Z][A-Za-z0-9_$]*\s*\(/g)) {
    const start = match.index ?? 0
    const callee = /^(?:[A-Z][A-Za-z0-9_$]*\.)*[A-Z][A-Za-z0-9_$]*/.exec(match[0])?.[0]
    // Prose such as `// Recent Vaults (the open one couldn't …)` is not a call.
    if (!callee || startsInComment(source, start)) continue
    const previous = previousSignificantCharacter(source, start)
    const word = previousWord(source, start)
    const wordBeforeStar = previous === "*" ? previousWord(source, start - 2) : undefined
    if (previous === "." || word === "function" || word === "class" || word === "interface" || word === "type" || word === "new" || wordBeforeStar === "function") continue
    const open = source.indexOf("(", start + callee.length)
    const close = matching(source, open, "(", ")")
    const argumentSource = source.slice(open + 1, close)
    if (!splitTopLevel(argumentSource).some(argument => topLevelColon(argument) >= 0)) continue
    candidates.push({ start, end: close + 1, callee, open, close })
  }
  if (candidates.length === 0) return source
  if (candidates.length === 1) {
    const candidate = candidates[0]
    const value = `${candidate.callee}(${lowerArguments(source.slice(candidate.open + 1, candidate.close), candidate.callee.split(".").at(-1), registry)})`
    return source.slice(0, candidate.start) + value + source.slice(candidate.end)
  }

  // An outer labeled call owns any nested labeled calls in its arguments.
  // lowerArguments recursively lowers those isolated expressions, so only
  // the maximal candidates become edits and no overlapping slices are kept.
  const maximal: typeof candidates = []
  const active: typeof candidates = []
  for (const candidate of candidates) {
    while (active.length > 0 && candidate.start >= active.at(-1)!.end) active.pop()
    if (active.length === 0) maximal.push(candidate)
    active.push(candidate)
  }
  const edits = maximal
    .map(candidate => ({
      start: candidate.start,
      end: candidate.end,
      value: `${candidate.callee}(${lowerArguments(source.slice(candidate.open + 1, candidate.close), candidate.callee.split(".").at(-1), registry)})`,
    }))
    .sort((left, right) => right.start - left.start)
  let output = source
  for (const edit of edits) output = output.slice(0, edit.start) + edit.value + output.slice(edit.end)
  return output
}

/**
 * `.transition(_:)` takes an AnyTransition written with implicit members:
 * `.opacity`, `.move(edge: .top)`, `.scale.combined(with: .opacity)`,
 * `.asymmetric(insertion: .scale, removal: .opacity)`. Resolve the leading
 * member against `Transition` and drop the labels, so the runtime receives a
 * real Transition rather than a string it cannot animate.
 */
function lowerTransitionArgument(value: string): string {
  const source = value.trim().replace(/^AnyTransition(?=\.)/, "")
  if (!source.startsWith(".")) return value
  let output = "Transition"
  let cursor = 0
  while (cursor < source.length) {
    const member = /^\.([A-Za-z_$][A-Za-z0-9_$]*)/.exec(source.slice(cursor))
    if (!member) return value
    output += member[0]
    cursor += member[0].length
    if (source[cursor] !== "(") {
      // SwiftUI spells the default scale and blur as properties; the runtime factories are calls.
      if (member[1] === "scale" || member[1] === "blur") output += "()"
      continue
    }
    const close = matching(source, cursor, "(", ")")
    const lowered = splitTopLevel(source.slice(cursor + 1, close)).filter(argument => argument.trim()).map(argument => {
      const colon = topLevelColon(argument)
      const label = colon < 0 ? undefined : argument.slice(0, colon).trim()
      const labeled = label !== undefined && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(label)
      const inner = (labeled ? argument.slice(colon + 1) : argument).trim()
      if (member[1] === "combined" || member[1] === "asymmetric") return lowerTransitionArgument(inner)
      if (member[1] === "animation") {
        if (!inner.startsWith(".")) return inner
        // `.default` is a value; the timing curves are factories with defaulted durations.
        return /^\.[A-Za-z_$][A-Za-z0-9_$]*$/.test(inner) && inner !== ".default" ? `Animation${inner}()` : `Animation${inner}`
      }
      return /^\.[A-Za-z_$][A-Za-z0-9_$]*$/.test(inner) ? JSON.stringify(inner.slice(1)) : inner
    })
    output += `(${lowered.join(", ")})`
    cursor = close + 1
  }
  return output
}

/** A ternary with an implicit member in either branch (`a ? .x : y`, `a ? x : .y`). */
function conditionalMember(argument: string): boolean {
  if (/\?\s+(?:\[\s*)?\.[A-Za-z_$]/.test(argument)) return true
  return /\?(?!\.)/.test(argument) && /:\s*(?:\[\s*)?\.[A-Za-z_$]/.test(argument)
}

/**
 * SwiftUI modifiers use argument labels even though their JavaScript runtime
 * implementation ultimately receives positional values or an option record.
 * Lower those labels before the source reaches TypeScript so authoring syntax
 * can stay SwiftUI-shaped without teaching TypeScript a second call grammar.
 */
function lowerNamedModifierCalls(source: string): string {
  let output = source
  let iterations = 0
  while (true) {
    if (++iterations > output.length + 1) throw syntaxError("Mun modifier argument lowering did not advance", 0)
    let candidate: { readonly name: string; readonly open: number; readonly close: number } | undefined
    for (let cursor = 0; cursor < output.length; cursor += 1) {
      const character = output[cursor]
      if (character === "\"" || character === "'" || character === "`") { cursor = skipString(output, cursor) - 1; continue }
      // Raw HTML may contain closing tags (`</span>`). Treat the complete tag
      // as an opaque token before the generic slash/regex scanner sees the
      // closing slash as a regular-expression opener.
      if (character === "<") {
        const html = rawHtmlAt(output, cursor)
        if (html) { cursor = html.end - 1; continue }
      }
      if (character === "/" && (output[cursor + 1] === "/" || output[cursor + 1] === "*")) { cursor = skipComment(output, cursor) - 1; continue }
      if (character === "/" && regexCanStart(output, cursor)) { cursor = skipRegex(output, cursor) - 1; continue }
      if (character !== ".") continue
      const identifier = identifierAt(output, cursor + 1)
      if (!identifier || !modifierNames.has(identifier.name)) continue
      const open = skipTrivia(output, identifier.end)
      if (output[open] !== "(") continue
      const close = matching(output, open, "(", ")")
      const argumentsSource = output.slice(open + 1, close)
      const contentTransitionShorthand = identifier.name === "contentTransition" && /^\s*\./.test(argumentsSource)
      const argumentsList = splitTopLevel(argumentsSource)
      const swiftClosure = argumentsList.some(argument => /^\s*\{\s*[A-Za-z_$][A-Za-z0-9_$]*\s+in\b/.test(argument))
      // A positional implicit member is not valid TypeScript: resolve it
      // before the TypeScript parser sees .font(.title) or .foregroundStyle(.blue).
      // Angle members (`.degrees(45)`) and array literals of members (`[.top, .leading]`) too.
      // Member chains and calls (`.red.opacity(0.5)`, `.rect(cornerRadius: 8)`) and labeled members (`color: .red`) count.
      const implicitMember = argumentsList.some(argument => /^\s*(?:[A-Za-z_$][\w$]*\s*:\s*)?(?:\[\s*)?\.\s*[A-Za-z_$]/.test(argument)
        // A conditional of members: `.accessibilityAddTraits(on ? .isSelected : [])`,
        // `.foregroundStyle(on ? Color.red : .blue)`. `? .member` is never optional
        // chaining (that is `?.`), and once a ternary `?` is present `: .member` is
        // its else branch. Strings and comments are blanked first so prose such as
        // "Really? .foo" is not read as a member.
        || conditionalMember(blankOpaqueSpans(argument)))
        // `.font(Font.system(size: 13))`, `.font(Font.title.weight(.bold))`: Swift inside the member call.
        || (identifier.name === "font" && /^\s*Font\s*\.[^]*(?:\b(?:size|weight|design)\s*:|\(\s*\.)/.test(argumentsSource))
        || (identifier.name === "transition" && /^\s*AnyTransition\./.test(argumentsSource))
      if ((!swiftUIModifierLowering(identifier.name) && !swiftClosure && !implicitMember)
        || (!swiftClosure && !contentTransitionShorthand && !implicitMember && !argumentsList.some(argument => topLevelColon(argument) >= 0))) {
        cursor = open
        continue
      }
      // Go on inside the arguments: `.overlay(Circle().stroke(.red))` holds a modifier
      // of its own, and the innermost one has to be lowered first.
      candidate = { name: identifier.name, open, close }
      cursor = open
    }
    if (!candidate) return output

    const lowering = swiftUIModifierLowering(candidate.name)
    const entries = splitTopLevel(output.slice(candidate.open + 1, candidate.close)).map(source => {
      const colon = topLevelColon(source)
      const label = colon < 0 ? undefined : source.slice(skipTrivia(source, 0), colon).trim()
      const validLabel = label && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(label) ? label : undefined
      return {
        label: validLabel,
        value: (validLabel ? source.slice(colon + 1) : source).trim(),
      }
    })
    const lowerCallback = (value: string, parameterized: boolean): string => {
      const source = value.trim()
      if (!source.startsWith("{") || matching(source, 0, "{", "}") !== source.length - 1) {
        return lowerImplicitMemberShorthand(lowerShorthand(source))
      }
      const body = source.slice(1, -1).trim()
      if (parameterized) {
        const match = /^([A-Za-z_$][A-Za-z0-9_$]*)\s+in\s+([\s\S]*)$/.exec(body)
        if (match) return `(${match[1]}) => {${lowerRange(match[2])}}`
      }
      return `() => {${lowerRange(body)}}`
    }
    const lowerModifierValue = (value: string, label?: string): string => {
      if (value.startsWith("(") && matching(value, 0, "(", ")") === value.length - 1
        && /^\s*[A-Za-z_$][\w$]*\s*:/.test(value.slice(1))) {
        if (candidate.name === "rotation3DEffect" && label === "axis") {
          const fields = new Map<string, string>()
          for (const entry of splitTopLevel(value.slice(1, -1))) {
            const colon = topLevelColon(entry)
            const axis = entry.slice(0, colon).trim()
            const component = entry.slice(colon + 1).trim()
            if (colon < 0 || !["x", "y", "z"].includes(axis) || !component || fields.has(axis)) {
              throw syntaxError(".rotation3DEffect axis requires (x:y:z:) components", candidate.open)
            }
            fields.set(axis, lowerImplicitMemberShorthand(lowerShorthand(component)))
          }
          if (fields.size !== 3) throw syntaxError(".rotation3DEffect axis requires (x:y:z:) components", candidate.open)
          return `{ ${[...fields].map(([axis, component]) => `${axis}: ${component}`).join(", ")} }`
        }
        throw syntaxError(`.${candidate.name} does not support labeled tuple arguments on the web.`, candidate.open)
      }
      if (/^\s*\{\s*[A-Za-z_$][A-Za-z0-9_$]*\s+in\b/.test(value)) return lowerCallback(value, true)
      if (candidate.name === "redacted" && /^\.[\w$]+$/.test(value) && value !== ".placeholder") {
        throw syntaxError(".redacted supports reason: .placeholder on the web", candidate.open)
      }
      if (candidate.name === "contentTransition") return lowerContentTransitionArgument(value)
      if (candidate.name === "transition") return lowerTransitionArgument(value)
      if (candidate.name === "onTapGesture" && label === "perform") return lowerCallback(value, false)
      if (candidate.name === "onLongPressGesture" && label === "perform") return lowerCallback(value, false)
      if (candidate.name === "onLongPressGesture" && label === "onPressingChanged") return lowerCallback(value, true)
      if (candidate.name === "onHover" && label === "perform") return lowerCallback(value, true)
      const type = modifierArgumentType(candidate.name, label)
      try {
        // A Font chain keeps its Swift labels until the typed lowering reads them. An overlay needs a View, not CSS.
        return lowerImplicitMemberShorthand(type === "Font" ? value : lowerShorthand(value), type, candidate.name !== "overlay")
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error
        throw syntaxError(`.${candidate.name}(${label ? `${label}: ` : ""}${value}): ${error.message}`, candidate.open)
      }
    }
    const positional = entries.filter(entry => !entry.label).map(entry => lowerModifierValue(entry.value))
    const named = new Map<string, string>()
    for (const entry of entries) {
      if (!entry.label) continue
      if (named.has(entry.label)) throw syntaxError(`Duplicate labeled argument ${entry.label}: in .${candidate.name}(...)`, candidate.open)
      named.set(entry.label, lowerModifierValue(entry.value, entry.label))
    }

    if (candidate.name === "stroke" && named.has("style") && named.has("lineWidth")) {
      throw syntaxError(".stroke accepts either lineWidth: or style:", candidate.open)
    }

    if (candidate.name === "background" && named.has("in")) {
      if (positional.length !== 1 || named.has("alignment")) {
        throw syntaxError(".background with in: requires a style followed by the shape", candidate.open)
      }
    }

    let lowered: string
    if (!lowering && named.size > 0 && staticModifierNames.has(candidate.name)) throw syntaxError(`Unknown labeled argument ${[...named.keys()][0]}: in .${candidate.name}(...)`, candidate.open)
    if (!lowering || named.size === 0) {
      lowered = positional.join(", ")
    } else if (lowering.kind === "object") {
      if (positional.length > 0) throw syntaxError(`.${candidate.name}(...) does not mix positional and labeled arguments in this overload`, candidate.open)
      for (const label of named.keys()) if (!lowering.labels.includes(label)) throw syntaxError(`Unknown labeled argument ${label}: in .${candidate.name}(...)`, candidate.open)
      lowered = `{ ${lowering.labels.flatMap(label => named.has(label) ? [`${label}: ${named.get(label)}`] : []).join(", ")} }`
    } else if (lowering.kind === "ordered") {
      for (const label of named.keys()) if (!lowering.labels.includes(label)) throw syntaxError(`Unknown labeled argument ${label}: in .${candidate.name}(...)`, candidate.open)
      lowered = [...positional, ...lowering.labels.flatMap(label => named.has(label) ? [named.get(label)!] : [])].join(", ")
    } else if (lowering.kind === "slots") {
      const allowed = new Set(lowering.labels.filter((label): label is string => label !== null))
      for (const label of named.keys()) if (!allowed.has(label)) throw syntaxError(`Unknown labeled argument ${label}: in .${candidate.name}(...)`, candidate.open)
      // Fill explicitly: sparse Array holes are skipped by .map(), which used
      // to serialize omitted leading Swift defaults as `.shadow(, 8)` instead
      // of the intentional `.shadow(undefined, 8)` runtime call.
      const slots = new Array<string | undefined>(lowering.labels.length).fill(undefined)
      let positionalIndex = 0
      for (let index = 0; index < lowering.labels.length; index += 1) {
        const label = lowering.labels[index]
        if (label !== null && named.has(label)) slots[index] = named.get(label)!
        else if (label === null && positionalIndex < positional.length) slots[index] = positional[positionalIndex++]
      }
      if (positionalIndex < positional.length) throw syntaxError(`Too many positional arguments in .${candidate.name}(...)`, candidate.open)
      let last = slots.length - 1
      while (last >= 0 && slots[last] === undefined) last -= 1
      lowered = Array.from({ length: last + 1 }, (_value, index) => slots[index] ?? "undefined").join(", ")
    } else {
      const allowed = new Set([...lowering.objectLabels, ...lowering.orderedLabels])
      for (const label of named.keys()) if (!allowed.has(label)) throw syntaxError(`Unknown labeled argument ${label}: in .${candidate.name}(...)`, candidate.open)
      const objectEntries = lowering.objectLabels.flatMap(label => named.has(label) ? [`${label}: ${named.get(label)}`] : [])
      if (objectEntries.length > 0 && positional.length > 0) throw syntaxError(`.${candidate.name}(...) cannot mix its x/y labeled overload with a positional scale`, candidate.open)
      lowered = [
        ...(objectEntries.length > 0 ? [`{ ${objectEntries.join(", ")} }`] : positional),
        ...lowering.orderedLabels.flatMap(label => named.has(label) ? [named.get(label)!] : []),
      ].join(", ")
    }
    output = output.slice(0, candidate.open + 1) + lowered + output.slice(candidate.close)
  }
}

function initializerRegistryFor(declarations: readonly MunStruct[]): Map<string, readonly SemanticInitializerSymbol[]> {
  const registry = new Map(canonicalInitializerSymbols)
  const add = (declaration: MunStruct): void => {
    registry.set(
      declaration.name,
      structInitializerPlans(declaration).map((plan, index) => semanticInitializerSymbol(declaration.name, plan, index)),
    )
    for (const nested of declaration.nested ?? []) add(nested)
  }
  for (const declaration of declarations) add(declaration)
  return registry
}

function lowerVueComponentImports(source: string): string {
  if (!/\.vue["']/.test(source)) return source
  const file = ts.createSourceFile("mun-vue-imports.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const existingNames = new Set<string>()
  const collectNames = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) existingNames.add(node.text)
    ts.forEachChild(node, collectNames)
  }
  collectNames(file)
  const replacements: Array<{ start: number; end: number; value: string }> = []
  let index = 0
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue
    if (!/\.vue$/i.test(statement.moduleSpecifier.text) || statement.importClause?.isTypeOnly) continue
    const importedName = statement.importClause?.name?.text
      ?? (statement.importClause?.namedBindings && ts.isNamedImports(statement.importClause.namedBindings)
        ? statement.importClause.namedBindings.elements.find(element => element.propertyName?.text === "default")?.name.text
        : undefined)
    if (!importedName) continue
    let adapterName = `__munForeignComponent${index++}`
    while (existingNames.has(adapterName)) adapterName = `__munForeignComponent${index++}`
    existingNames.add(adapterName)
    const quote = source[statement.moduleSpecifier.getStart(file)]
    const module = statement.moduleSpecifier.text
    const lineStart = source.lastIndexOf("\n", statement.getStart(file) - 1) + 1
    const indent = source.slice(lineStart, statement.getStart(file)).match(/^[ \t]*/)?.[0] ?? ""
    replacements.push({
      start: statement.getStart(file),
      end: statement.end,
      value: `${indent}import ${adapterName} from ${quote}${module}${quote}\n${indent}const ${importedName} = __munForeignComponent(${adapterName})`,
    })
  }
  if (replacements.length === 0) return source
  let result = source
  for (const replacement of replacements.reverse()) result = result.slice(0, replacement.start) + replacement.value + result.slice(replacement.end)
  return `import { foreignComponent as __munForeignComponent } from "@mun-ui/vue"\n${result}`
}

function lowerReactComponentImports(source: string): string {
  if (!/\.(?:tsx|jsx)["']/.test(source)) return source
  const file = ts.createSourceFile("mun-react-imports.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const existingNames = new Set<string>()
  const collectNames = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) existingNames.add(node.text)
    ts.forEachChild(node, collectNames)
  }
  collectNames(file)
  const replacements: Array<{ start: number; end: number; value: string }> = []
  let index = 0
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue
    if (!/\.(?:tsx|jsx)$/i.test(statement.moduleSpecifier.text) || statement.importClause?.isTypeOnly) continue
    const importedName = statement.importClause?.name?.text
    if (!importedName) continue
    let adapterName = `__munReactComponent${index++}`
    while (existingNames.has(adapterName)) adapterName = `__munReactComponent${index++}`
    existingNames.add(adapterName)
    const quote = source[statement.moduleSpecifier.getStart(file)]
    const module = statement.moduleSpecifier.text
    const lineStart = source.lastIndexOf("\n", statement.getStart(file) - 1) + 1
    const indent = source.slice(lineStart, statement.getStart(file)).match(/^[ \t]*/)?.[0] ?? ""
    replacements.push({
      start: statement.getStart(file),
      end: statement.end,
      value: `${indent}import ${adapterName} from ${quote}${module}${quote}\n${indent}const ${importedName} = __munReactComponent(${adapterName})`,
    })
  }
  if (replacements.length === 0) return source
  let result = source
  for (const replacement of replacements.reverse()) result = result.slice(0, replacement.start) + replacement.value + result.slice(replacement.end)
  return `import { reactComponent as __munReactComponent } from "@mun-ui/react"\n${result}`
}

export interface MunTransformOptions {
  /**
   * The module is a fragment whose free names are bound by its host (an Astro
   * `@mun` block reads frontmatter). Built-ins still resolve; names that do not
   * resolve are left to the host's own scope analysis instead of rejected.
   */
  readonly externalScope?: boolean
}

/** SwiftUI's older `.foregroundColor(_:)` is `.foregroundStyle(_:)`. The names have the same length, so offsets stay true. */
function lowerModifierAliases(source: string): string {
  if (!source.includes(".foregroundColor")) return source
  const text = blankOpaqueSpans(source)
  return source.replace(/\.foregroundColor(?=\s*\()/g, (match, offset: number) => text.startsWith(match, offset) ? ".foregroundStyle" : match)
}

export function transformMunSource(authoredSource: string, fileName = "mun-source.ts", options: MunTransformOptions = {}): string {
  const source = /\.mun$/i.test(fileName) ? lowerBareConditions(lowerBareClosureCalls(lowerLayoutStructs(lowerJoinedText(lowerModifierAliases(authoredSource))))) : authoredSource
  if (/\.mun$/i.test(fileName)) {
    const originalDeclarations = parseMunStructs(source)
    validateWebBindings(originalDeclarations, initializerRegistryFor(originalDeclarations))
    validateAccessibilityTraits(source)
    validateCollectionIdentity(source)
    validateModifierNames(source, originalDeclarations)
  }
  const withVueImports = lowerVueComponentImports(lowerSwiftKeyPaths(lowerObservableClasses(source)))
  const withForeignImports = lowerReactComponentImports(withVueImports)
  const withAnimationArguments = lowerNamedAnimationFactoryCalls(/\.mun$/i.test(fileName) ? lowerAnimationValues(withForeignImports) : withForeignImports)
  const withModifierArguments = lowerNamedModifierCalls(/\.mun$/i.test(fileName) ? lowerDropDestination(withAnimationArguments) : withAnimationArguments)
  const declarations = parseMunStructs(withModifierArguments)
  const registry = initializerRegistryFor(declarations)
  // Button validation and struct dependency proof both need the same pre-lowered
  // TypeScript syntax snapshot. Build it at most once and share it rather than
  // reparsing the module independently in two compiler stages.
  const needsValidationSyntax = declarations.length > 0 || /\bButton\s*\(/.test(withModifierArguments)
  const validationSyntax = needsValidationSyntax ? validationSourceFile(withModifierArguments) : undefined
  validateKnownCalls(parseMunBuilder(withModifierArguments), registry)
  validateKnownTypeScriptCalls(withModifierArguments, registry, validationSyntax)
  for (const declaration of declarations) {
    validateKnownCalls(parseMunBuilder(declaration.bodyExpressionSource, declaration.bodyExpressionRange.start), registry)
  }
  const structStateProof = declarations.length > 0 && validationSyntax
    ? importedMunValueBindings(validationSyntax)
    : undefined
  const withStructs = lowerStructs(withModifierArguments, registry, structStateProof, /\.mun$/i.test(fileName))
  const withNamedArguments = lowerNamedMunCalls(withStructs, registry)
  const withBuilderSyntax = lowerRange(withNamedArguments, registry)
  // State ownership is resolved only after Mun-only syntax has become valid
  // TypeScript. This lets the TypeScript AST see complete view() arguments
  // instead of truncating them at trailing builder blocks.
  const lowered = markHuggingViews(lowerTopLevelState(withBuilderSyntax))
  // Capture common authored collection rows before any later specialization
  // turns Text/Element calls into more opaque compiled templates. A second
  // collection pass below still picks up shapes exposed by constant folding
  // or static struct specialization.
  const withStateArrayMaps = lowerStateArrayMaps(lowered)
  const withAuthoredCollections = lowerCompiledCollections(withStateArrayMaps)
  const withStaticResults = foldStaticResults(withAuthoredCollections)
  const withStaticStructCalls = lowerStaticStructCalls(withStaticResults, declarations)
  // Collection planning must see authored Text/Element rows before general
  // semantic specialization lowers those calls into templates. Otherwise
  // making a core View canonical can accidentally disable the faster keyed
  // flat-row plan. The fallback closure may still be specialized afterwards.
  const withCompiledCollections = lowerCompiledCollections(withStaticStructCalls)
  const withCanonicalCalls = lowerStaticCanonicalCalls(withCompiledCollections)
  const withSemanticSpecializations = lowerStaticSemanticSpecializations(withCanonicalCalls, fileName)
  const withCompiledTemplates = lowerCompiledViewTemplates(withSemanticSpecializations)
  // Hoisting only needs the imports authored/retained by the source. Injecting
  // compiler helper imports first makes the final static pass parse a larger
  // module and can only add irrelevant bindings to its candidate set.
  const withStaticHoists = hoistStaticViewSubtrees(withCompiledTemplates)
  const output = /\.mun$/i.test(fileName) ? importMunBuiltins(source, withStaticHoists, fileName, options.externalScope === true) : ensureImports(withStaticHoists)
  if (/\.mun$/i.test(fileName)) validateWebLowering(source, output, fileName)
  return output
}

function hasNamedMunArguments(source: string): boolean {
  const calls = /\b[A-Z][A-Za-z0-9_$]*\s*\(/g
  let match: RegExpExecArray | null
  while ((match = calls.exec(source))) {
    const open = source.indexOf("(", match.index)
    const close = matching(source, open, "(", ")")
    if (previousWord(source, match.index) === "function") {
      calls.lastIndex = close + 1
      continue
    }
    if (splitTopLevel(source.slice(open + 1, close)).some(argument => topLevelColon(argument) >= 0)) return true
    calls.lastIndex = close + 1
  }
  return false
}

function hasBindingShorthand(source: string): boolean {
  return lowerShorthand(source) !== source
}

function hasStaticModifierSyntax(source: string): boolean {
  return Array.from(staticModifierNames).some(name => new RegExp(`\\.${name}\\s*\\(`).test(source))
}

export function hasMunSyntax(source: string, allowRawHtml = true): boolean {
  return /\bstruct\s+[A-Z][A-Za-z0-9_$]*(?:\s*<[^>{}]*>)?\s*:\s*View/.test(source)
    || (allowRawHtml && findRawHtml(source) !== undefined)
    || findBuilder(source, 0, true) !== undefined
    || hasBindingShorthand(source)
    || hasNamedMunArguments(source)
    || hasStaticModifierSyntax(source)
}
