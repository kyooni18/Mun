// Split from pipeline.ts without behavior change.
import * as ts from "typescript"
import { staticModifierNames } from "./specialization.js"
import { canonicalInitializerSymbols } from "./pipeline-validation.js"
import { type TopLevelStateDeclaration, type MunApiBindings } from "./pipeline-structs.js"


export function isMunPackage(moduleName: string): boolean {
  return moduleName.startsWith("@mun-ui/")
}

export function bindingNames(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [name.text]
  if (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name)) {
    return name.elements.flatMap(element => ts.isOmittedExpression(element) ? [] : bindingNames(element.name))
  }
  return []
}

export function munApiBindings(file: ts.SourceFile): MunApiBindings {
  const state = new Set<string>()
  const view = new Set<string>()
  const namespaces = new Set<string>()
  let blockedState = false
  let blockedView = false

  for (const statement of file.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const mun = isMunPackage(statement.moduleSpecifier.text)
      const clause = statement.importClause
      if (clause?.name) {
        if (!mun && clause.name.text === "State") blockedState = true
        if (!mun && clause.name.text === "view") blockedView = true
      }
      const bindings = clause?.namedBindings
      if (bindings && ts.isNamespaceImport(bindings)) {
        if (mun) namespaces.add(bindings.name.text)
        continue
      }
      if (bindings && ts.isNamedImports(bindings)) {
        for (const element of bindings.elements) {
          const imported = element.propertyName?.text ?? element.name.text
          const local = element.name.text
          if (mun && imported === "State") state.add(local)
          else if (!mun && local === "State") blockedState = true
          if (mun && imported === "view") view.add(local)
          else if (!mun && local === "view") blockedView = true
        }
      }
      continue
    }
    const names: string[] = []
    if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name) names.push(statement.name.text)
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) names.push(...bindingNames(declaration.name))
    }
    if (names.includes("State")) blockedState = true
    if (names.includes("view")) blockedView = true
  }
  return { state, view, namespaces, blockedState, blockedView }
}

export function unwrapTsExpression(expression: ts.Expression): ts.Expression {
  let current = expression
  while (ts.isParenthesizedExpression(current)
    || ts.isAsExpression(current)
    || ts.isTypeAssertionExpression(current)
    || ts.isNonNullExpression(current)
    || ts.isSatisfiesExpression(current)) {
    current = current.expression
  }
  return current
}

export function isMunApiCall(call: ts.CallExpression, api: "State" | "view", bindings: MunApiBindings): boolean {
  const expression = unwrapTsExpression(call.expression)
  const named = api === "State" ? bindings.state : bindings.view
  const blocked = api === "State" ? bindings.blockedState : bindings.blockedView
  if (ts.isIdentifier(expression)) {
    if (named.has(expression.text)) return true
    // `.mun.ts` supports the canonical names without an explicit import; do
    // not claim them when the file has provided an unrelated binding.
    return expression.text === api && !blocked && named.size === 0
  }
  if (ts.isPropertyAccessExpression(expression)
    && expression.name.text === api
    && ts.isIdentifier(expression.expression)
    && bindings.namespaces.has(expression.expression.text)) return true
  return false
}

export function collectTopLevelStates(file: ts.SourceFile, bindings: MunApiBindings): TopLevelStateDeclaration[] {
  const states: TopLevelStateDeclaration[] = []
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) continue
    const isConst = (statement.declarationList.flags & ts.NodeFlags.Const) !== 0
    const exported = statement.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword) ?? false
    for (const declaration of statement.declarationList.declarations) {
      if (!declaration.initializer) continue
      const initializer = unwrapTsExpression(declaration.initializer)
      if (!ts.isCallExpression(initializer) || !isMunApiCall(initializer, "State", bindings)) continue
      states.push({
        name: ts.isIdentifier(declaration.name) ? declaration.name.text : undefined,
        statement,
        declaration,
        initializer: declaration.initializer,
        eligible: isConst && !exported && ts.isIdentifier(declaration.name),
      })
    }
  }
  return states
}

export function isNonReferenceIdentifier(node: ts.Identifier): boolean {
  const parent = node.parent
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return true
  if (ts.isPropertyAssignment(parent) && parent.name === node) return true
  if (ts.isMethodDeclaration(parent) && parent.name === node) return true
  if (ts.isPropertyDeclaration(parent) && parent.name === node) return true
  if (ts.isMethodSignature(parent) && parent.name === node) return true
  if (ts.isPropertySignature(parent) && parent.name === node) return true
  if (ts.isVariableDeclaration(parent) && parent.name === node) return true
  if (ts.isParameter(parent) && parent.name === node) return true
  if (ts.isBindingElement(parent) && parent.name === node) return true
  if (ts.isFunctionDeclaration(parent) && parent.name === node) return true
  if (ts.isClassDeclaration(parent) && parent.name === node) return true
  if (ts.isImportSpecifier(parent) || ts.isImportClause(parent) || ts.isNamespaceImport(parent)) return true
  return false
}

export function directBlockBindings(node: ts.SourceFile | ts.Block): Set<string> {
  const bindings = new Set<string>()
  for (const statement of node.statements) {
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        for (const name of bindingNames(declaration.name)) bindings.add(name)
      }
    } else if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name) {
      bindings.add(statement.name.text)
    }
  }
  return bindings
}

export function referencedStateNames(
  root: ts.Node,
  stateNames: ReadonlySet<string>,
  skipped: ReadonlySet<ts.Node> = new Set(),
): Set<string> {
  const result = new Set<string>()
  const visit = (node: ts.Node, shadowed: ReadonlySet<string>): void => {
    if (skipped.has(node)) return
    if (ts.isIdentifier(node) && stateNames.has(node.text) && !shadowed.has(node.text) && !isNonReferenceIdentifier(node)) result.add(node.text)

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
  visit(root, new Set())
  return result
}

export function collectMunViewCalls(file: ts.SourceFile, bindings: MunApiBindings): ts.CallExpression[] {
  const calls: ts.CallExpression[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && isMunApiCall(node, "view", bindings)) {
      calls.push(node)
      return
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return calls.sort((left, right) => left.getStart(file) - right.getStart(file))
}

export function stateDependencies(state: TopLevelStateDeclaration, stateNames: ReadonlySet<string>): Set<string> {
  return referencedStateNames(state.initializer, stateNames)
}

export function importedMunValueBindings(file: ts.SourceFile): { readonly values: ReadonlySet<string>; readonly namespaces: ReadonlySet<string> } {
  const values = new Set<string>()
  const namespaces = new Set<string>()
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || !isMunPackage(statement.moduleSpecifier.text)) continue
    const clause = statement.importClause
    if (!clause || clause.isTypeOnly) continue
    if (clause.name) values.add(clause.name.text)
    const named = clause.namedBindings
    if (named && ts.isNamespaceImport(named)) namespaces.add(named.name.text)
    if (named && ts.isNamedImports(named)) {
      for (const element of named.elements) if (!element.isTypeOnly) values.add(element.name.text)
    }
  }
  return { values, namespaces }
}

export const compilerPureCallNames = new Set([
  "String", "Number", "Boolean", "BigInt",
  "namedArguments", "overloadClosure", "resolveBuilderInput", "Element",
])

export const compilerAnimationFactoryNames = new Set([
  "linear", "easeIn", "easeOut", "easeInOut", "spring",
  "interactiveSpring", "smooth", "snappy", "bouncy",
])
export const compilerAnimationTransformNames = new Set(["delay", "speed", "repeatCount", "repeatForever"])

export function isProvenAnimationExpression(expression: ts.Expression, munValues: ReadonlySet<string>): boolean {
  const value = unwrapTsExpression(expression)
  if (!ts.isCallExpression(value)) return false
  const callee = unwrapTsExpression(value.expression)
  if (!ts.isPropertyAccessExpression(callee)) return false
  const owner = unwrapTsExpression(callee.expression)
  if (compilerAnimationFactoryNames.has(callee.name.text)) return ts.isIdentifier(owner) && munValues.has(owner.text)
  return compilerAnimationTransformNames.has(callee.name.text) && isProvenAnimationExpression(owner, munValues)
}

export function isProvenAnimationMember(expression: ts.PropertyAccessExpression, munValues: ReadonlySet<string>): boolean {
  const owner = unwrapTsExpression(expression.expression)
  if (compilerAnimationFactoryNames.has(expression.name.text)) return ts.isIdentifier(owner) && munValues.has(owner.text)
  return compilerAnimationTransformNames.has(expression.name.text) && isProvenAnimationExpression(owner, munValues)
}

export function valueBindingNames(root: ts.Node): Set<string> {
  const names = new Set<string>()
  const addBinding = (name: ts.BindingName): void => {
    for (const value of bindingNames(name)) names.add(value)
  }
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) || ts.isParameter(node)) addBinding(node.name)
    else if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isEnumDeclaration(node)) && node.name) names.add(node.name.text)
    else if (ts.isCatchClause(node) && node.variableDeclaration) addBinding(node.variableDeclaration.name)
    else if (ts.isImportClause(node) && node.name && !node.isTypeOnly) names.add(node.name.text)
    else if (ts.isNamespaceImport(node)) names.add(node.name.text)
    else if (ts.isImportSpecifier(node) && !node.isTypeOnly) names.add(node.name.text)
    ts.forEachChild(node, visit)
  }
  visit(root)
  return names
}

export function isProvenMunViewExpression(
  expression: ts.Expression,
  munValues: ReadonlySet<string>,
  munNamespaces: ReadonlySet<string>,
): boolean {
  const value = unwrapTsExpression(expression)
  if (!ts.isCallExpression(value)) return false
  const callee = unwrapTsExpression(value.expression)
  if (ts.isIdentifier(callee)) return munValues.has(callee.text) && canonicalInitializerSymbols.has(callee.text)
  if (!ts.isPropertyAccessExpression(callee)) return false
  const owner = unwrapTsExpression(callee.expression)
  if (staticModifierNames.has(callee.name.text)) return isProvenMunViewExpression(owner, munValues, munNamespaces)
  return ts.isIdentifier(owner)
    && munNamespaces.has(owner.text)
    && canonicalInitializerSymbols.has(callee.name.text)
}

/**
 * Prove a deliberately small closed world for State reads. A false result is
 * not an error; it simply keeps runtime dependency discovery enabled. This
 * avoids unsoundly skipping a shared/module State that is read through an
 * opaque helper, getter, or other user-controlled call.
 */
export function hasCompleteStaticStateDependencies(
  root: ts.Expression,
  ownedStateNames: ReadonlySet<string>,
  allStateNames: ReadonlySet<string>,
  munValues: ReadonlySet<string>,
  munNamespaces: ReadonlySet<string>,
  shadowedPureCalls: ReadonlySet<string> = new Set(),
): boolean {
  const directlyReferenced = referencedStateNames(root, allStateNames)
  if ([...directlyReferenced].some(name => !ownedStateNames.has(name))) return false
  const localBindings = valueBindingNames(root)
  const pureCallAllowed = (name: string): boolean => compilerPureCallNames.has(name)
    && !shadowedPureCalls.has(name)
    && !localBindings.has(name)

  let safe = true
  const visit = (node: ts.Node): void => {
    if (!safe) return
    if (ts.isPropertyAccessExpression(node)) {
      const expression = unwrapTsExpression(node.expression)
      const ownedStateValue = node.name.text === "value" && ts.isIdentifier(expression) && ownedStateNames.has(expression.text)
      const munNamespaceMember = ts.isIdentifier(expression) && munNamespaces.has(expression.text)
      const provenViewModifier = staticModifierNames.has(node.name.text)
        && isProvenMunViewExpression(node.expression, munValues, munNamespaces)
      const provenAnimationMember = isProvenAnimationMember(node, munValues)
      // Modifier names alone are not enough: a user object may expose an
      // `opacity()`/`padding()` method. Only a chain rooted in an imported Mun
      // View constructor is admitted into the static dependency proof. Immutable
      // Animation factory/configuration chains are also closed and pure.
      if (!ownedStateValue && !munNamespaceMember && !provenViewModifier && !provenAnimationMember) { safe = false; return }
    }
    if (ts.isElementAccessExpression(node)) { safe = false; return }
    if (ts.isCallExpression(node)) {
      const callee = unwrapTsExpression(node.expression)
      if (ts.isIdentifier(callee)) {
        if (!munValues.has(callee.text) && !pureCallAllowed(callee.text)) { safe = false; return }
      } else if (ts.isPropertyAccessExpression(callee)) {
        const owner = unwrapTsExpression(callee.expression)
        const namespaceCall = ts.isIdentifier(owner) && munNamespaces.has(owner.text)
        const modifierCall = staticModifierNames.has(callee.name.text)
          && isProvenMunViewExpression(owner, munValues, munNamespaces)
        const animationCall = isProvenAnimationMember(callee, munValues)
        if (!namespaceCall && !modifierCall && !animationCall) { safe = false; return }
      } else { safe = false; return }
    }
    ts.forEachChild(node, visit)
  }
  visit(root)
  return safe
}


export function transitiveStateClosure(
  initial: Iterable<string>,
  eligible: ReadonlySet<string>,
  dependencies: ReadonlyMap<string, ReadonlySet<string>>,
): Set<string> {
  const result = new Set<string>()
  const queue = [...initial]
  while (queue.length > 0) {
    const name = queue.pop()!
    if (!eligible.has(name) || result.has(name)) continue
    result.add(name)
    for (const dependency of dependencies.get(name) ?? []) queue.push(dependency)
  }
  return result
}

export function lowerTopLevelState(source: string): string {
  // Aliases still contain the exported name in their import declaration
  // (`State as LocalState`), so this is a safe conservative preflight.
  if (!/\bState\b/.test(source)) return source
  const file = ts.createSourceFile("mun-state.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const bindings = munApiBindings(file)
  const munValues = importedMunValueBindings(file)
  const fileValueBindings = valueBindingNames(file)
  const states = collectTopLevelStates(file, bindings)
  const eligibleStates = states.filter((state): state is TopLevelStateDeclaration & { readonly name: string } => state.eligible && state.name !== undefined)
  if (eligibleStates.length === 0) return source
  const byName = new Map(eligibleStates.map(state => [state.name, state] as const))
  const eligibleNames = new Set(byName.keys())
  const allNames = new Set(states.flatMap(state => state.name ? [state.name] : []))
  const dependencies = new Map<string, ReadonlySet<string>>()
  for (const state of eligibleStates) dependencies.set(state.name, stateDependencies(state, allNames))

  const views = collectMunViewCalls(file, bindings)
  if (views.length === 0) return source
  const viewSet = new Set<ts.Node>(views)

  // Any reference outside a Mun view keeps that State module-scoped. This
  // includes helper functions and ineligible/exported/mutable State factories.
  const directOutside = new Set<string>()
  const stateDeclarations = new Set(states.map(state => state.declaration))
  for (const statement of file.statements) {
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (stateDeclarations.has(declaration)) {
          const state = states.find(item => item.declaration === declaration)
          if (state && !state.eligible) {
            for (const dependency of referencedStateNames(state.initializer, allNames)) directOutside.add(dependency)
          }
          continue
        }
        if (declaration.initializer) for (const name of referencedStateNames(declaration.initializer, allNames, viewSet)) directOutside.add(name)
      }
      continue
    }
    for (const name of referencedStateNames(statement, allNames, viewSet)) directOutside.add(name)
  }
  const outside = transitiveStateClosure(directOutside, eligibleNames, dependencies)

  const owners = new Map<string, Set<number>>()
  const statesByView = new Map<number, TopLevelStateDeclaration[]>()
  views.forEach((view, index) => {
    const direct = referencedStateNames(view.arguments[0] ?? view, allNames)
    const closure = transitiveStateClosure(direct, eligibleNames, dependencies)
    for (const name of closure) {
      const set = owners.get(name) ?? new Set<number>()
      set.add(index)
      owners.set(name, set)
    }
  })

  for (const state of eligibleStates) {
    const stateOwners = owners.get(state.name)
    if (outside.has(state.name) || stateOwners?.size !== 1) continue
    const owner = [...stateOwners][0]
    const list = statesByView.get(owner) ?? []
    list.push(state)
    statesByView.set(owner, list)
  }
  if (statesByView.size === 0) return source

  const hoisted = new Set([...statesByView.values()].flat().map(state => state.declaration))
  const hoistedSpans: Array<{ readonly start: number; readonly end: number }> = []
  const removalEdits: Array<{ start: number; end: number; replacement: string }> = []

  // Remove each hoisted declarator individually instead of rewriting the whole
  // variable statement from original source text. A whole-statement rewrite
  // clobbers any nested view() replacement inside a preserved sibling
  // declarator (e.g. `const count = State(0), app = view(() => Text(count))`).
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) continue
    const declarations = statement.declarationList.declarations
    const removedIndexes = declarations.map((declaration, index) => hoisted.has(declaration) ? index : -1).filter(index => index >= 0)
    if (removedIndexes.length === 0) continue
    const hasPreserved = declarations.some(declaration => !hoisted.has(declaration))
    if (!hasPreserved) {
      removalEdits.push({ start: statement.getStart(file), end: statement.end, replacement: "" })
      for (const declaration of declarations) {
        if (!hoisted.has(declaration)) continue
        hoistedSpans.push({ start: declaration.getStart(file), end: declaration.end })
      }
      continue
    }
    for (const index of removedIndexes) {
      const declaration = declarations[index]
      let start = declaration.getStart(file)
      let end = declaration.end
      const trailingSeparator = /^\s*,/.exec(source.slice(end))
      if (trailingSeparator) end += trailingSeparator[0].length
      else {
        const leadingSeparator = /,\s*$/.exec(source.slice(0, start))
        if (leadingSeparator) start -= leadingSeparator[0].length
      }
      removalEdits.push({ start, end, replacement: "" })
      hoistedSpans.push({ start: declaration.getStart(file), end: declaration.end })
    }
  }

  // A view replacement lexically inside a removed State declarator cannot be
  // applied safely alongside the removal; leave that call on the runtime path.
  const viewEdits = [...statesByView]
    .flatMap(([viewIndex]) => {
      const call = views[viewIndex]
      if (!call) return []
      if (hoistedSpans.some(span => call.getStart(file) < span.end && span.start < call.end)) return []
      return [viewIndex]
    })
    .map(viewIndex => {
      const call = views[viewIndex]
      const argument = call.arguments[0]
      if (!argument || call.arguments.length !== 1) return undefined
      const callee = call.expression.getText(file)
      const body = argument.getText(file)
      const unwrapped = unwrapTsExpression(argument)
      const functionBody = ts.isArrowFunction(unwrapped) || ts.isFunctionExpression(unwrapped)
      const hasProps = functionBody && unwrapped.parameters.length > 0
      const names = statesByView.get(viewIndex)!.map(state => state.name!)
      const declarations = statesByView.get(viewIndex)!
        .sort((left, right) => left.declaration.getStart(file) - right.declaration.getStart(file))
        .map(state => `const ${state.name} = ${state.initializer.getText(file)};`)
        .join(" ")
      const renderedBody = functionBody ? `((${body})(${hasProps ? "props" : ""}))` : `(${body})`
      const bodyParameters = hasProps ? `({ ${names.join(", ")} }, props)` : `({ ${names.join(", ")} })`
      const dependencyParameters = `({ ${names.join(", ")} })`
      const ownedNames = new Set(names)
      const dependenciesComplete = !hasProps && hasCompleteStaticStateDependencies(
        argument, ownedNames, allNames, munValues.values, munValues.namespaces, fileValueBindings,
      )
      const completeness = dependenciesComplete ? `, dependenciesComplete: true` : ""
      const replacement = `${callee}({ state: () => { ${declarations} return { ${names.join(", ")} } }, dependencies: ${dependencyParameters} => [${names.join(", ")}]${completeness}, body: ${bodyParameters} => ${renderedBody} })`
      return { start: call.getStart(file), end: call.end, replacement }
    })
    .filter((edit): edit is { start: number; end: number; replacement: string } => edit !== undefined)

  const edits = [...removalEdits, ...viewEdits].sort((left, right) => right.start - left.start)
  let result = source
  for (const edit of edits) result = result.slice(0, edit.start) + edit.replacement + result.slice(edit.end)
  return result
}
