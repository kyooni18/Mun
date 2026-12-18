import * as ts from "typescript"
import { unwrapCompilerExpression as unwrap } from "./effect-analysis.js"

/**
 * Compiler-inferred row memoization.
 *
 * A row built only from host elements renders nothing but the values written in
 * it. Listing those values lets a renderer skip a row when its item and every
 * value are unchanged, without building the row's graph. Values are evaluated
 * on every update, so what they read does not matter. Event handlers are kept
 * from the earlier render, so they may only capture what cannot go stale: the
 * item, State references and module bindings.
 *
 * The same proof yields the row's static shape, with each value left as a slot,
 * so an HTML renderer can write the row without building its graph.
 */

const unsupportedProps = new Set(["children", "key", "ref", "unsafeHTML", "innerHTML", "outerHTML", "textContent", "innerText", "dangerouslySetInnerHTML", "__proto__"])
const unsupportedTags = new Set(["script", "style", "title", "textarea", "xmp", "iframe", "noembed", "noframes", "plaintext", "select", "option", "optgroup", "template", "svg", "math", "table"])

export interface RowMemoScope {
  isElementCall(call: ts.CallExpression): boolean
  /** True when the identifier names a State reference, stable for the View's lifetime. */
  isStateRef(identifier: ts.Identifier): boolean
}

function declares(name: ts.BindingName, target: string): boolean {
  if (ts.isIdentifier(name)) return name.text === target
  return name.elements.some(element => !ts.isOmittedExpression(element) && declares(element.name, target))
}

/** A value that only reads. Calls could be impure or costly, so none are allowed. */
function readOnly(node: ts.Node): boolean {
  if (ts.isCallExpression(node) || ts.isNewExpression(node) || ts.isTaggedTemplateExpression(node)
    || ts.isAwaitExpression(node) || ts.isYieldExpression(node) || ts.isDeleteExpression(node)
    || ts.isPostfixUnaryExpression(node) || ts.isFunctionLike(node) || ts.isClassExpression(node)
    || ts.isObjectLiteralExpression(node) || ts.isArrayLiteralExpression(node)) return false
  if (ts.isPrefixUnaryExpression(node) && (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken)) return false
  if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) return false
  return ts.forEachChild(node, child => readOnly(child) ? undefined : true) !== true
}

function handlerCapturesStable(handler: ts.ArrowFunction, row: ts.ArrowFunction | ts.FunctionExpression, scope: RowMemoScope): boolean {
  const rowParameters = row.parameters.map(parameter => (parameter.name as ts.Identifier).text)
  const resolves = (identifier: ts.Identifier): boolean => {
    const target = identifier.text
    for (let current: ts.Node | undefined = identifier.parent; current && current !== row; current = current.parent) {
      if (ts.isFunctionLike(current) && current.parameters.some(parameter => declares(parameter.name, target))) return true
      if (ts.isBlock(current) && current.statements.some(statement => ts.isVariableStatement(statement)
        && statement.declarationList.declarations.some(declaration => declares(declaration.name, target)))) return true
      if (current === handler) break
    }
    if (rowParameters.includes(target) || scope.isStateRef(identifier)) return true
    // Anything declared by an enclosing function can differ between renders.
    for (let current: ts.Node | undefined = row.parent; current && !ts.isSourceFile(current); current = current.parent) {
      if (ts.isFunctionLike(current) && current.parameters.some(parameter => declares(parameter.name, target))) return false
      if (ts.isBlock(current) && current.statements.some(statement =>
        (ts.isVariableStatement(statement) && statement.declarationList.declarations.some(declaration => declares(declaration.name, target)))
        || ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name?.text === target))) return false
    }
    return true
  }
  const visit = (node: ts.Node): boolean => {
    if (node.kind === ts.SyntaxKind.ThisKeyword || (ts.isIdentifier(node) && node.text === "arguments")) return false
    if (ts.isTypeNode(node)) return true
    if (ts.isIdentifier(node)) {
      const parent = node.parent
      if ((ts.isPropertyAccessExpression(parent) && parent.name === node)
        || (ts.isPropertyAssignment(parent) && parent.name === node)
        || ts.isParameter(parent) || (ts.isVariableDeclaration(parent) && parent.name === node)) return true
      return resolves(node)
    }
    return ts.forEachChild(node, child => visit(child) ? undefined : true) !== true
  }
  return visit(handler.body)
}

export interface RowMemoSource {
  /** Source of `(item, index) => [...values]` listing every value the row renders. */
  readonly memo: string
  /** Source of the row's `CollectionRowShape` literal. */
  readonly shape: string
  /**
   * The same values split in two: `outer()` lists the row-independent reads once
   * per render, and `values(item, index, outer)` computes the row's values from
   * them. Undefined when the split is not proven.
   */
  readonly split?: { readonly outer: string; readonly values: string }
}

const outerName = "__munOuter"
const indexFallbackName = "__munIndex"

const constantKinds = new Set([ts.SyntaxKind.NullKeyword, ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword, ts.SyntaxKind.ThisKeyword])

/**
 * Rewrite one row value so each maximal subexpression that reads neither the
 * item nor the index comes from `outer`. Hoisting cannot change a result: the
 * value is read-only, and outer reads are re-evaluated on every render. A hoisted
 * read that throws only where the row would have short-circuited is caught by the
 * renderer, which then takes the ordinary path.
 */
function hoistRowIndependent(expression: ts.Expression, rowNames: ReadonlySet<string>, sourceFile: ts.SourceFile, outer: string[]): string | undefined {
  const reads = (node: ts.Node): boolean => {
    if (ts.isIdentifier(node)) return rowNames.has(node.text)
    if (ts.isPropertyAccessExpression(node)) return reads(node.expression)
    return ts.forEachChild(node, child => reads(child) ? true : undefined) === true
  }
  const hoisted: ts.Node[] = []
  let opaque = false
  const visit = (node: ts.Node): void => {
    if (ts.isToken(node) && !ts.isIdentifier(node) && !constantKinds.has(node.kind)) return
    if (ts.isTypeNode(node)) return
    if (!reads(node)) {
      const bare = unwrap(node as ts.Expression)
      if (ts.isLiteralExpression(bare) || ts.isNoSubstitutionTemplateLiteral(bare) || constantKinds.has(bare.kind)) {
        if (bare.kind === ts.SyntaxKind.ThisKeyword) opaque = true
        return
      }
      hoisted.push(node)
      return
    }
    if (ts.isPropertyAccessExpression(node)) return visit(node.expression)
    ts.forEachChild(node, visit)
  }
  visit(expression)
  if (opaque) return undefined
  const start = expression.getStart(sourceFile)
  let text = expression.getText(sourceFile)
  for (const node of hoisted.sort((left, right) => right.getStart(sourceFile) - left.getStart(sourceFile))) {
    const from = node.getStart(sourceFile) - start
    const slot = outer.push(node.getText(sourceFile)) - 1
    text = `${text.slice(0, from)}${outerName}[${slot}]${text.slice(node.end - start)}`
  }
  return text
}

/** The row's memo and shape, or undefined when it cannot be proven safe to skip. */
export function rowMemoSource(content: ts.Expression, sourceFile: ts.SourceFile, scope: RowMemoScope): RowMemoSource | undefined {
  const row = unwrap(content)
  if (!ts.isArrowFunction(row) && !ts.isFunctionExpression(row)) return undefined
  if (row.asteriskToken || row.modifiers?.length || row.parameters.length < 1 || row.parameters.length > 2) return undefined
  if (!row.parameters.every(parameter => ts.isIdentifier(parameter.name) && !parameter.dotDotDotToken && !parameter.initializer)) return undefined
  let result: ts.Expression
  if (!ts.isBlock(row.body)) result = unwrap(row.body)
  else {
    const only = row.body.statements.length === 1 ? row.body.statements[0] : undefined
    if (!only || !ts.isReturnStatement(only) || !only.expression) return undefined
    result = unwrap(only.expression)
  }
  if (ts.isArrayLiteralExpression(result) && result.elements.length === 1) result = unwrap(result.elements[0])

  const values: string[] = []
  const valueNodes: ts.Expression[] = []
  const indexName = row.parameters[1] && (row.parameters[1].name as ts.Identifier).text
  let usesIndex = false
  /** Shape operand: a slot number, or a literal wrapped in `{ v }`. */
  const value = (expression: ts.Expression): string | undefined => {
    const bare = unwrap(expression)
    if (ts.isStringLiteralLike(bare) || ts.isNumericLiteral(bare) || bare.kind === ts.SyntaxKind.NullKeyword
      || bare.kind === ts.SyntaxKind.TrueKeyword || bare.kind === ts.SyntaxKind.FalseKeyword) return `{ v: ${bare.getText(sourceFile)} }`
    if (!readOnly(bare)) return undefined
    valueNodes.push(expression)
    return String(values.push(expression.getText(sourceFile)) - 1)
  }
  const element = (expression: ts.Expression): string | undefined => {
    const call = unwrap(expression)
    if (!ts.isCallExpression(call) || !scope.isElementCall(call)) return undefined
    const [type, props, ...children] = call.arguments
    if (!type || !ts.isStringLiteral(type) || type.text !== type.text.toLowerCase() || type.text.includes("-") || unsupportedTags.has(type.text)) return undefined
    const attributes: string[] = []
    if (props && unwrap(props).kind !== ts.SyntaxKind.NullKeyword) {
      const object = unwrap(props)
      if (!ts.isObjectLiteralExpression(object)) return undefined
      for (const property of object.properties) {
        if (!ts.isPropertyAssignment(property) || !(ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name))) return undefined
        const name = property.name.text
        if (unsupportedProps.has(name) || name.startsWith("data-mun-")) return undefined
        if (/^on/i.test(name)) {
          const handler = unwrap(property.initializer)
          if (!ts.isArrowFunction(handler) || !handlerCapturesStable(handler, row, scope)) return undefined
          if (indexName && new RegExp(`\\b${indexName}\\b`).test(handler.getText(sourceFile))) usesIndex = true
          continue
        }
        const style = name === "style" ? unwrap(property.initializer) : undefined
        if (style && ts.isObjectLiteralExpression(style)) {
          const entries: string[] = []
          for (const entry of style.properties) {
            if (!ts.isPropertyAssignment(entry) || ts.isComputedPropertyName(entry.name)) return undefined
            const operand = value(entry.initializer)
            if (operand === undefined) return undefined
            entries.push(`[${JSON.stringify(entry.name.text)}, ${operand}]`)
          }
          attributes.push(`["style", { style: [${entries.join(", ")}] }]`)
          continue
        }
        const operand = value(property.initializer)
        if (operand === undefined) return undefined
        attributes.push(`[${JSON.stringify(name)}, ${operand}]`)
      }
    }
    const content: string[] = []
    for (const child of children) {
      const bare = unwrap(child)
      const part = ts.isCallExpression(bare) ? element(bare) : ts.isSpreadElement(child) ? undefined : value(child)
      if (part === undefined) return undefined
      content.push(part)
    }
    return `[${[JSON.stringify(type.text), `[${attributes.join(", ")}]`, ...content].join(", ")}]`
  }
  const shape = element(result)
  if (shape === undefined) return undefined
  const names = row.parameters.map(parameter => (parameter.name as ts.Identifier).text)
  const parameters = names.join(", ")
  const split = splitRowValues(valueNodes, names, usesIndex ? indexName : undefined, row, sourceFile)
  if (usesIndex) values.push(indexName!)
  return { memo: `(${parameters}) => [${values.join(", ")}]`, shape, ...(split ? { split } : {}) }
}

function splitRowValues(
  valueNodes: readonly ts.Expression[],
  names: readonly string[],
  indexValue: string | undefined,
  row: ts.ArrowFunction | ts.FunctionExpression,
  sourceFile: ts.SourceFile,
): { readonly outer: string; readonly values: string } | undefined {
  const rowText = row.getText(sourceFile)
  if (rowText.includes(outerName) || rowText.includes(indexFallbackName)) return undefined
  const outer: string[] = []
  const values: string[] = []
  for (const node of valueNodes) {
    const value = hoistRowIndependent(node, new Set(names), sourceFile, outer)
    if (value === undefined) return undefined
    values.push(value)
  }
  if (indexValue) values.push(indexValue)
  const parameters = [names[0], names[1] ?? indexFallbackName, outerName].join(", ")
  return { outer: `() => [${outer.join(", ")}]`, values: `(${parameters}) => [${values.join(", ")}]` }
}
