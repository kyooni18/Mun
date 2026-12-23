// Split from ui-ir.ts without behavior change.
import ts from "typescript"
import { compileMotionPlan as compileInheritedMotionPlan, curves as inheritedCurves, spring as inheritedSpring, timing as inheritedTiming } from "@mun-ui/animation/core"
import { Animation, type MunMotionExecutionPlan, type MunUiAction, type MunUiBinaryOperator, type MunUiExpression, type MunUiScalar, type MunUiState, type MunUiValue, type MunUiTransition } from "@mun-ui/core"
import { parseMunBuilder, type MunArgument, type MunCallExpression } from "./ast.js"
import { parseMunType, runtimeTypeName, type MunType } from "./value-types.js"
import { lowerAnimationValue, lowerTransitionValue } from "./native-values.js"
import { matching, skipComment, skipString, splitStatements, splitTopLevel } from "./scanner.js"
import { argumentSource } from "./ui-ir-nodes.js"
import { type UiBindings, type ComponentSemanticArgument } from "./ui-ir.js"


export const emptyBindings: UiBindings = new Map()
export const literal = (value: MunUiValue): MunUiExpression => ({ kind: "literal", value })

export function unwrap(expression: ts.Expression): ts.Expression {
  let current = expression
  while (ts.isParenthesizedExpression(current)) current = current.expression
  return current
}

/**
 * Parsed expressions keyed by source text. TypeScript nodes are immutable, so
 * an identical expression (within one compile or across development
 * recompiles) is parsed once. Bounded: cleared when it grows past the limit.
 */
export const parsedExpressions = new Map<string, ts.Expression>()
export const parsedExpressionLimit = 8192
export let parsedExpressionHits = 0
export let parsedExpressionMisses = 0

/** Development counters for the expression cache; never part of the IR. */
export function parsedExpressionCacheStats(): { readonly hits: number; readonly misses: number; readonly size: number } {
  return { hits: parsedExpressionHits, misses: parsedExpressionMisses, size: parsedExpressions.size }
}

export function parsedExpression(source: string): ts.Expression {
  const cached = parsedExpressions.get(source)
  if (cached) {
    parsedExpressionHits += 1
    return cached
  }
  parsedExpressionMisses += 1
  const expression = parseExpressionUncached(source)
  if (parsedExpressions.size >= parsedExpressionLimit) parsedExpressions.clear()
  parsedExpressions.set(source, expression)
  return expression
}

export function parseExpressionUncached(source: string): ts.Expression {
  const file = ts.createSourceFile(
    "mun-ui-expression.ts",
    `(${swiftDictionaryLiterals(source)})`,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  )
  const statement = file.statements[0]
  if (!statement || !ts.isExpressionStatement(statement)) {
    throw new SyntaxError(`Expected Mün UI expression, received: ${source}`)
  }
  return unwrap(statement.expression)
}

/**
 * TypeScript recovers from syntax errors (`[` parses as `[]`). State initial
 * values are stored data, so a recovered tree must never become one.
 */
/**
 * Swift dictionary literals (`[:]`, `["a": 1, "b": 2]`) as record literals, so
 * value expressions keep one parser. Array literals and ternaries are untouched.
 */
export function swiftDictionaryLiterals(source: string): string {
  let output = ""
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index]
    if (character === "\"" || character === "'" || character === "`") {
      let end = index + 1
      while (end < source.length && source[end] !== character) {
        // Swift interpolation `\(…)` may itself contain quotes.
        if (character === "\"" && source[end] === "\\" && source[end + 1] === "(") {
          end = matchingParenthesis(source, end + 1) + 1
          continue
        }
        end += source[end] === "\\" ? 2 : 1
      }
      const literal = source.slice(index, end + 1)
      output += character === "\"" ? swiftInterpolation(literal) : literal
      index = end
      continue
    }
    if (character !== "[") { output += character; continue }
    let depth = 0
    let close = -1
    for (let scan = index; scan < source.length; scan += 1) {
      const next = source[scan]
      if (next === "\"" || next === "'") { scan += 1; while (scan < source.length && source[scan] !== next) scan += source[scan] === "\\" ? 2 : 1; continue }
      if ("([{".includes(next)) depth += 1
      else if (")]}".includes(next) && --depth === 0) { close = scan; break }
    }
    if (close < 0) { output += character; continue }
    const inner = source.slice(index + 1, close)
    if (inner.trim() === ":") {
      output += "{}"
      index = close
      continue
    }
    const entries = splitTopLevel(inner).filter(entry => entry.trim())
    const pairs = entries.map(entry => {
      let level = 0
      for (let scan = 0; scan < entry.length; scan += 1) {
        const next = entry[scan]
        if (next === "\"" || next === "'") { scan += 1; while (scan < entry.length && entry[scan] !== next) scan += entry[scan] === "\\" ? 2 : 1; continue }
        if ("([{".includes(next)) level += 1
        else if (")]}".includes(next)) level -= 1
        else if (level === 0 && next === "?") return undefined
        else if (level === 0 && next === ":") return [entry.slice(0, scan).trim(), entry.slice(scan + 1).trim()] as const
      }
      return undefined
    })
    if (entries.length > 0 && pairs.every(pair => pair !== undefined)) {
      output += `{ ${pairs.map(pair => `${pair![0]}: ${swiftDictionaryLiterals(pair![1])}`).join(", ")} }`
    } else {
      output += `[${swiftDictionaryLiterals(inner)}]`
    }
    index = close
  }
  return output
}

export function matchingParenthesis(source: string, open: number): number {
  let depth = 0
  for (let index = open; index < source.length; index += 1) {
    const character = source[index]
    if (character === "\"") {
      index += 1
      while (index < source.length && source[index] !== "\"") {
        if (source[index] === "\\" && source[index + 1] === "(") { index = matchingParenthesis(source, index + 1) + 1; continue }
        index += source[index] === "\\" ? 2 : 1
      }
      continue
    }
    if (character === "(") depth += 1
    else if (character === ")" && --depth === 0) return index
  }
  throw new SyntaxError(`Unclosed string interpolation in Mün source: ${source}`)
}

/** `"Total: \(count) items"` → `("Total: " + String(count) + " items")`. */
export function swiftInterpolation(literal: string): string {
  if (!literal.includes("\\(")) return literal
  const body = literal.slice(1, -1)
  const parts: string[] = []
  let segment = ""
  for (let index = 0; index < body.length; index += 1) {
    if (body[index] === "\\" && body[index + 1] === "(") {
      const close = matchingParenthesis(body, index + 1)
      if (segment) parts.push(`"${segment}"`)
      segment = ""
      parts.push(`String(${swiftDictionaryLiterals(body.slice(index + 2, close))})`)
      index = close
      continue
    }
    if (body[index] === "\\") {
      segment += body.slice(index, index + 2)
      index += 1
      continue
    }
    segment += body[index]
  }
  if (segment) parts.push(`"${segment}"`)
  return `(${parts.join(" + ")})`
}

/** Initial-value sources already proven well-formed; the check is pure. Bounded. */
export const wellFormedValueSources = new Set<string>()

export function assertWellFormedValueSource(source: string, owner: string): void {
  if (wellFormedValueSources.has(source)) return
  const file = ts.createSourceFile("mun-ui-value.ts", `(${swiftDictionaryLiterals(source)})`, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const diagnostics = (file as ts.SourceFile & { readonly parseDiagnostics?: readonly ts.Diagnostic[] }).parseDiagnostics
  if (file.statements.length !== 1 || (diagnostics?.length ?? 0) > 0) {
    throw new SyntaxError(`${owner} has a malformed initial value: ${source}`)
  }
  if (wellFormedValueSources.size >= parsedExpressionLimit) wellFormedValueSources.clear()
  wellFormedValueSources.add(source)
}

export function scalarFromExpression(expression: ts.Expression): MunUiScalar | undefined {
  const value = unwrap(expression)
  if (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) return value.text
  if (ts.isNumericLiteral(value)) return Number(value.text)
  if (value.kind === ts.SyntaxKind.TrueKeyword) return true
  if (value.kind === ts.SyntaxKind.FalseKeyword) return false
  if (value.kind === ts.SyntaxKind.NullKeyword) return null
  if (ts.isPrefixUnaryExpression(value) && value.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(unwrap(value.operand))) {
    return -Number((unwrap(value.operand) as ts.NumericLiteral).text)
  }
  return undefined
}

/** Fully static array/object/scalar literal values (collection initial state). */
export function staticValueFromExpression(expression: ts.Expression): MunUiValue | undefined {
  const value = unwrap(expression)
  const scalar = scalarFromExpression(value)
  if (scalar !== undefined || value.kind === ts.SyntaxKind.NullKeyword) return scalar ?? null
  if (ts.isArrayLiteralExpression(value)) {
    const items: MunUiValue[] = []
    for (const element of value.elements) {
      const item = staticValueFromExpression(element)
      if (item === undefined) return undefined
      items.push(item)
    }
    return items
  }
  if (ts.isObjectLiteralExpression(value)) {
    const record: Record<string, MunUiValue> = {}
    for (const property of value.properties) {
      if (!ts.isPropertyAssignment(property)) return undefined
      const name = propertyName(property.name)
      if (name === undefined) return undefined
      const field = staticValueFromExpression(property.initializer)
      if (field === undefined) return undefined
      record[name] = field
    }
    return record
  }
  return undefined
}

export function propertyName(name: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) return name.text
  return undefined
}

/** `\.a.b` key paths; `\.self` (or absent) is the item itself. */
export function keyPathFromSource(source: string | undefined): readonly string[] {
  if (!source) return ["id"]
  const match = /^\\\.([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)$/.exec(source.trim())
  if (!match) throw new SyntaxError(`ForEach id must be a key path such as \\.id: ${source}`)
  return match[1] === "self" ? [] : match[1].split(".")
}

export function binaryOperator(kind: ts.SyntaxKind): MunUiBinaryOperator | undefined {
  switch (kind) {
    case ts.SyntaxKind.PlusToken: return "add"
    case ts.SyntaxKind.MinusToken: return "subtract"
    case ts.SyntaxKind.AsteriskToken: return "multiply"
    case ts.SyntaxKind.SlashToken: return "divide"
    case ts.SyntaxKind.PercentToken: return "modulo"
    case ts.SyntaxKind.EqualsEqualsToken:
    case ts.SyntaxKind.EqualsEqualsEqualsToken: return "equal"
    case ts.SyntaxKind.ExclamationEqualsToken:
    case ts.SyntaxKind.ExclamationEqualsEqualsToken: return "notEqual"
    case ts.SyntaxKind.LessThanToken: return "less"
    case ts.SyntaxKind.LessThanEqualsToken: return "lessOrEqual"
    case ts.SyntaxKind.GreaterThanToken: return "greater"
    case ts.SyntaxKind.GreaterThanEqualsToken: return "greaterOrEqual"
    case ts.SyntaxKind.AmpersandAmpersandToken: return "and"
    case ts.SyntaxKind.BarBarToken: return "or"
    default: return undefined
  }
}

export function lowerValueExpression(source: string, bindings: UiBindings = emptyBindings): MunUiExpression {
  const expression = unwrap(parsedExpression(source))
  const scalar = scalarFromExpression(expression)
  if (scalar !== undefined || expression.kind === ts.SyntaxKind.NullKeyword) return literal(scalar ?? null)
  const staticValue = staticValueFromExpression(expression)
  if (staticValue !== undefined) return literal(staticValue)

  if (ts.isIdentifier(expression)) {
    const binding = bindings.get(expression.text)
    if (binding) return binding
    // Swift's `nil` is Mün's absent optional value.
    if (expression.text === "nil") return literal(null)
  }

  if (ts.isObjectLiteralExpression(expression)) {
    const fields: Record<string, MunUiExpression> = {}
    for (const property of expression.properties) {
      if (ts.isShorthandPropertyAssignment(property)) {
        fields[property.name.text] = lowerValueExpression(property.name.text, bindings)
        continue
      }
      const name = ts.isPropertyAssignment(property) ? propertyName(property.name) : undefined
      if (!ts.isPropertyAssignment(property) || name === undefined) {
        throw new SyntaxError(`Native record fields must be plain property assignments: ${source}`)
      }
      fields[name] = lowerValueExpression(property.initializer.getText(), bindings)
    }
    return { kind: "record", fields }
  }

  if (ts.isPropertyAccessExpression(expression)) {
    const base = expression.expression
    const name = expression.name.text
    const baseBinding = ts.isIdentifier(base) ? bindings.get(base.text) : undefined
    if (name !== "value" || baseBinding?.kind === "item") {
      if (name === "count" || name === "length") {
        const collection = lowerValueExpression(base.getText(), bindings)
        if (collection.kind !== "item" || collection.path.length > 0 || name === "count") {
          return { kind: "count", collection }
        }
      }
      const lowered = name === "value" && baseBinding?.kind !== "item"
        ? undefined
        : lowerValueExpression(base.getText(), bindings)
      if (lowered?.kind === "item" || lowered?.kind === "event") return { ...lowered, path: [...lowered.path, name] }
    }
  }

  if (
    ts.isCallExpression(expression)
    && ts.isPropertyAccessExpression(expression.expression)
    && expression.expression.name.text === "filter"
    && expression.arguments.length === 1
  ) {
    const predicate = unwrap(expression.arguments[0])
    const parameter = ts.isArrowFunction(predicate) && predicate.parameters.length === 1
      && ts.isIdentifier(predicate.parameters[0].name)
      ? predicate.parameters[0].name.text
      : undefined
    const body = parameter && ts.isArrowFunction(predicate) && !ts.isBlock(predicate.body)
      ? unwrap(predicate.body)
      : undefined
    const operator = body && ts.isBinaryExpression(body) ? binaryOperator(body.operatorToken.kind) : undefined
    const fieldPath = (side: ts.Expression): string[] | undefined => {
      const path: string[] = []
      let current = unwrap(side)
      while (ts.isPropertyAccessExpression(current)) {
        path.unshift(current.name.text)
        current = unwrap(current.expression)
      }
      return ts.isIdentifier(current) && current.text === parameter && path.length > 0 ? path : undefined
    }
    if (body && ts.isBinaryExpression(body) && (operator === "equal" || operator === "notEqual")) {
      const leftPath = fieldPath(body.left)
      const rightPath = fieldPath(body.right)
      const path = leftPath ?? rightPath
      const other = leftPath ? body.right : body.left
      if (path && !(leftPath && rightPath)) {
        return {
          kind: "filter",
          collection: lowerValueExpression(expression.expression.expression.getText(), bindings),
          path,
          operator,
          value: lowerValueExpression(other.getText(), bindings),
        }
      }
    }
    throw new SyntaxError(
      `Native collection filters must compare one item field with a value, e.g. items.filter(item => item.done == false): ${source}`,
    )
  }

  if (
    ts.isPropertyAccessExpression(expression)
    && expression.name.text === "value"
    && ts.isIdentifier(expression.expression)
  ) {
    const binding = bindings.get(expression.expression.text)
    if (binding?.kind === "state") return binding
    return { kind: "state", state: expression.expression.text }
  }

  if (
    ts.isCallExpression(expression)
    && ts.isIdentifier(expression.expression)
    && expression.expression.text === "String"
    && expression.arguments.length === 1
  ) {
    return {
      kind: "stringify",
      value: lowerValueExpression(expression.arguments[0].getText(), bindings),
    }
  }

  if (ts.isBinaryExpression(expression)) {
    const operator = binaryOperator(expression.operatorToken.kind)
    if (operator) {
      return {
        kind: "binary",
        operator,
        left: lowerValueExpression(expression.left.getText(), bindings),
        right: lowerValueExpression(expression.right.getText(), bindings),
      }
    }
  }
  if (ts.isPrefixUnaryExpression(expression) && expression.operator === ts.SyntaxKind.ExclamationToken) {
    return { kind: "not", value: lowerValueExpression(expression.operand.getText(), bindings) }
  }

  if (ts.isConditionalExpression(expression)) {
    return {
      kind: "conditional",
      condition: lowerValueExpression(expression.condition.getText(), bindings),
      then: lowerValueExpression(expression.whenTrue.getText(), bindings),
      otherwise: lowerValueExpression(expression.whenFalse.getText(), bindings),
    }
  }

  throw new SyntaxError(`Expression is not yet representable in Mün semantic UI IR: ${source}`)
}

export function semanticTypeForUiExpression(
  expression: MunUiExpression,
  stateTypes: ReadonlyMap<string, string>,
): string | undefined {
  if (expression.kind === "literal") return expression.value === null ? "null" : typeof expression.value
  if (expression.kind === "state") return stateTypes.get(expression.state)
  if (expression.kind === "not") return "boolean"
  if (expression.kind === "stringify") return "string"
  if (expression.kind === "binary") {
    if (["equal", "notEqual", "less", "lessOrEqual", "greater", "greaterOrEqual", "and", "or"].includes(expression.operator)) {
      return "boolean"
    }
    if (expression.operator === "add") {
      const left = semanticTypeForUiExpression(expression.left, stateTypes)
      const right = semanticTypeForUiExpression(expression.right, stateTypes)
      if (left === "string" && right === "string") return "string"
    }
    return "number"
  }
  if (expression.kind === "conditional") {
    const thenType = semanticTypeForUiExpression(expression.then, stateTypes)
    const otherwiseType = semanticTypeForUiExpression(expression.otherwise, stateTypes)
    return thenType && thenType === otherwiseType ? thenType : undefined
  }
  if (expression.kind === "item" || expression.kind === "event") return "dynamic"
  if (expression.kind === "record") return "object"
  if (expression.kind === "count") return "number"
  if (expression.kind === "filter") return "array"
  return undefined
}

export function componentSemanticArgument(
  argument: MunArgument,
  bindings: UiBindings,
  stateTypes: ReadonlyMap<string, string>,
): ComponentSemanticArgument {
  if (argument.value.kind === "closure") {
    return { label: argument.label, type: "function", sourceArgument: argument }
  }

  if (isBindingSource(argument.value.source)) {
    const binding = bindingStateExpression(argument.value.source, bindings)
    const underlyingType = stateTypes.get(binding.state)
    return {
      label: argument.label,
      kind: "binding",
      type: "binding",
      ...(underlyingType ? { underlyingType } : {}),
      sourceArgument: argument,
    }
  }

  const implicitMember = /^\.([A-Za-z_$][A-Za-z0-9_$]*)$/.exec(argument.value.source.trim())
  if (implicitMember) {
    return {
      label: argument.label,
      // `.infinity` is CGFloat.infinity; other implicit members are enum cases.
      type: implicitMember[1] === "infinity" ? "number" : "string",
      value: implicitMember[1],
      sourceArgument: argument,
    }
  }

  const source = argument.value.source.trim()
  if (/^(?:\[|Array\s*\()/.test(source)) {
    return { label: argument.label, type: "array", sourceArgument: argument }
  }
  if (/^\{[\s\S]*\}$/.test(source)) {
    return { label: argument.label, type: "object", sourceArgument: argument }
  }

  let type: string | undefined
  try {
    type = semanticTypeForUiExpression(lowerValueExpression(argument.value.source, bindings), stateTypes)
  } catch {
    type = undefined
  }
  return {
    label: argument.label,
    ...(type ? { type } : {}),
    sourceArgument: argument,
  }
}

/**
 * Collection state is typed structurally at runtime ("array"); a declared
 * element type (`Task[]`, `Array<Task>`) is accepted for it. Element shapes are
 * not checked here: the runtime validates keys when it materializes items.
 */
export function bindingTypeMatches(expected: string, actual: string): boolean {
  if (expected === actual) return true
  let declared: MunType
  try {
    declared = parseMunType(expected, { canonical: false, what: "@Binding" })
  } catch {
    return false
  }
  if (actual === "null") return declared.kind === "optional"
  return runtimeTypeName(declared) === actual
}

export function stateTypeMap(states: readonly MunUiState[]): Map<string, string> {
  return new Map(states.map(state => [
    state.name,
    state.initial === null ? "null" : typeof state.initial,
  ] as const))
}

export function stateTarget(name: string, bindings: UiBindings): string {
  const binding = bindings.get(name)
  return binding?.kind === "state" ? binding.state : name
}

export function isBindingSource(source: string): boolean {
  const trimmed = source.trim()
  return /^\$[A-Za-z_$][A-Za-z0-9_$]*$/.test(trimmed)
    || /^Binding\s*\(/.test(trimmed)
}

export function bindingStateExpression(
  source: string,
  bindings: UiBindings,
): Extract<MunUiExpression, { readonly kind: "state" }> {
  const trimmed = source.trim()
  const shorthand = /^\$([A-Za-z_$][A-Za-z0-9_$]*)$/.exec(trimmed)
  const constructor = /^Binding\s*\(\s*\$?([A-Za-z_$][A-Za-z0-9_$]*)\s*\)$/.exec(trimmed)
  const name = shorthand?.[1] ?? constructor?.[1]
  if (!name) {
    const plain = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(trimmed) ? ` — pass $${trimmed}` : ""
    throw new SyntaxError(`A Binding is required, but '${trimmed}' is a value${plain}. Use $state or Binding(state).`)
  }
  const bound = bindings.get(name)
  if (bound?.kind === "state") return bound
  return { kind: "state", state: name }
}

export function initializerDefaultSources(
  parametersSource: string,
  parameters: readonly { readonly name?: string }[],
): ReadonlyMap<string, string> {
  const declarations = splitTopLevel(parametersSource)
  const defaults = new Map<string, string>()
  for (let index = 0; index < parameters.length; index += 1) {
    const name = parameters[index]?.name
    const declaration = declarations[index]
    if (!name || !declaration) continue
    const equals = declaration.search(/=(?!>)/)
    if (equals < 0) continue
    defaults.set(name, declaration.slice(equals + 1).trim())
  }
  return defaults
}

export function explicitInitializerAssignments(bodySource: string): ReadonlyMap<string, string> {
  const assignments = new Map<string, string>()
  for (const statement of splitStatements(bodySource)) {
    if (/^self\.init\s*\(/.test(statement)) {
      throw new SyntaxError("Native explicit initializer delegation is not implemented yet")
    }
    const match = /^self\.([A-Za-z_$][A-Za-z0-9_$]*)\s*=(?!=|>)\s*([\s\S]+)$/.exec(statement)
    if (!match) {
      throw new SyntaxError(
        `Native explicit initializer supports direct self.field assignments only: ${statement}`,
      )
    }
    assignments.set(match[1], match[2].trim())
  }
  return assignments
}

export function numberValue(source: string | undefined, fallback?: number, bindings: UiBindings = emptyBindings): number | undefined {
  if (source === undefined) return fallback
  const value = lowerValueExpression(source, bindings)
  if (value.kind === "literal" && typeof value.value === "number" && Number.isFinite(value.value)) {
    return value.value
  }
  throw new SyntaxError(`Native semantic numeric value must be a finite static number: ${source}`)
}

export function stringValue(source: string | undefined, fallback?: string, bindings: UiBindings = emptyBindings): string | undefined {
  if (source === undefined) return fallback
  const value = lowerValueExpression(source, bindings)
  if (value.kind === "literal" && typeof value.value === "string") return value.value
  throw new SyntaxError(`Native semantic string value must be static: ${source}`)
}

export function bindingState(source: string | undefined, bindings: UiBindings, control: string): string {
  if (!source) throw new SyntaxError(`${control} requires a Binding`)
  return bindingStateExpression(source, bindings).state
}

export function rawArgument(call: MunCallExpression, label: string, positionalIndex: number): string | undefined {
  const labeled = call.arguments.find(argument => argument.label === label)
  const argument = labeled ?? call.arguments.filter(item => item.label === undefined)[positionalIndex]
  return argument?.value.kind === "raw" ? argument.value.source.trim() : undefined
}

export function stateDeclarations(source: string): MunUiState[] {
  const states: MunUiState[] = []
  const pattern = /\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*State\s*\(\s*([^\n;]+?)\s*\)/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(source))) {
    const expression = parsedExpression(match[2])
    const initial = scalarFromExpression(expression)
    if (initial === undefined && expression.kind !== ts.SyntaxKind.NullKeyword) {
      throw new SyntaxError(`Native semantic state '${match[1]}' requires a scalar initial value for now`)
    }
    states.push({ name: match[1], initial: initial ?? null })
  }
  return states
}

/**
 * The entry View: `@main struct App: View` (canonical, as in Swift) or the
 * compatibility spelling `export default App()`. Without either, the first View.
 */
export function entryName(source: string, fallback: string): string {
  const main = [...source.matchAll(/@main\s+struct\s+([A-Za-z_$][\w$]*)/g)].map(match => match[1])
  if (main.length > 1) throw new SyntaxError(`Only one View can be @main; found ${main.join(", ")}`)
  const exported = source.match(/\bexport\s+default\s+([A-Za-z_$][\w$]*)\s*\(/)?.[1]
  if (main[0] && exported && main[0] !== exported) {
    throw new SyntaxError(`@main ${main[0]} and export default ${exported}() name different entry Views`)
  }
  return main[0] ?? exported ?? fallback
}

/** Labeled/positional arguments of a collection method call. */
export function collectionArguments(source: string): { readonly label?: string; readonly source: string }[] {
  if (!source.trim()) return []
  return splitTopLevel(source).map(part => {
    const labeled = /^([A-Za-z_$][\w$]*)\s*:\s*([\s\S]+)$/.exec(part.trim())
    return labeled ? { label: labeled[1], source: labeled[2] } : { source: part.trim() }
  })
}

export function collectionAction(
  state: string,
  method: string,
  argumentSource: string,
  bindings: UiBindings,
): MunUiAction {
  const args = collectionArguments(argumentSource)
  const positional = args.filter(argument => argument.label === undefined)
  const labeled = (label: string) => args.find(argument => argument.label === label)?.source
  const value = (expression: string | undefined, role: string): MunUiExpression => {
    if (!expression) throw new SyntaxError(`Collection ${method} requires ${role}: ${state}.${method}(${argumentSource})`)
    return lowerValueExpression(expression, bindings)
  }
  // Key paths are stamped from the rendering ForEach after lowering.
  const base = { kind: "collection" as const, state, keyPath: [] as readonly string[] }
  switch (method) {
    case "insert":
      return { ...base, operation: "insert", value: value(positional[0]?.source, "a value"), index: value(labeled("at"), "at: index") }
    case "append":
      return { ...base, operation: "append", value: value(positional[0]?.source, "a value") }
    case "remove":
      return { ...base, operation: "remove", key: value(positional[0]?.source ?? labeled("id"), "an item key") }
    case "move":
      return { ...base, operation: "move", key: value(positional[0]?.source, "an item key"), offset: value(labeled("by"), "by: offset") }
    case "update": {
      const key = value(positional[0]?.source, "an item key")
      const fields = args.filter(argument => argument.label !== undefined)
      if (fields.length === 0) throw new SyntaxError(`Collection update requires field: value arguments: ${state}.update(${argumentSource})`)
      const updates = fields.map(field => ({
        ...base,
        operation: "update" as const,
        key,
        path: [field.label as string],
        value: lowerValueExpression(field.source, bindings),
      }))
      return updates.length === 1 ? updates[0] : { kind: "sequence", actions: updates }
    }
    default:
      throw new SyntaxError(`Unsupported native collection operation '${method}'`)
  }
}

/** Operating-system service calls: owner → service, operation → arity, whether it yields a value. */
export const hostOperations: Readonly<Record<string, { readonly service: "files" | "workspace"; readonly operations: Readonly<Record<string, { readonly arity: number; readonly result: boolean }>> }>> = {
  FileManager: {
    service: "files",
    operations: {
      homeDirectory: { arity: 0, result: true },
      list: { arity: 1, result: true },
      exists: { arity: 1, result: true },
      readText: { arity: 1, result: true },
      writeText: { arity: 2, result: false },
      createDirectory: { arity: 1, result: false },
      remove: { arity: 1, result: false },
      parent: { arity: 1, result: true },
      join: { arity: 2, result: true },
    },
  },
  Workspace: { service: "workspace", operations: { open: { arity: 1, result: false }, reveal: { arity: 1, result: false } } },
}

export function hostAction(owner: string, operation: string, argumentSource: string, state: string | undefined, bindings: UiBindings): MunUiAction {
  const contract = hostOperations[owner]?.operations[operation]
  if (!contract) {
    const known = Object.keys(hostOperations[owner]?.operations ?? {}).join(", ")
    throw new SyntaxError(`Unknown host operation ${owner}.${operation}; available: ${known}`)
  }
  const args = collectionArguments(argumentSource)
  if (args.some(argument => argument.label !== undefined)) {
    throw new SyntaxError(`${owner}.${operation} takes positional arguments only: ${owner}.${operation}(${argumentSource})`)
  }
  if (args.length !== contract.arity) {
    throw new SyntaxError(`${owner}.${operation} takes ${contract.arity} argument(s), got ${args.length}: ${owner}.${operation}(${argumentSource})`)
  }
  if (state && !contract.result) throw new SyntaxError(`${owner}.${operation} returns no value to assign`)
  return {
    kind: "host",
    service: hostOperations[owner].service,
    operation,
    arguments: args.map(argument => lowerValueExpression(argument.source, bindings)),
    ...(state ? { state } : {}),
  }
}

/** Statements of an action body; a newline before `else` does not end the `if`. */
function actionStatements(body: string): string[] {
  const statements: string[] = []
  for (const statement of splitStatements(body)) {
    const previous = statements.length - 1
    if (/^else\b/.test(statement) && previous >= 0 && /^if\b/.test(statements[previous])) statements[previous] += ` ${statement}`
    else statements.push(statement)
  }
  return statements
}

function blockStart(source: string, from: number): number {
  for (let cursor = from; cursor < source.length; cursor += 1) {
    const character = source[cursor]
    if (character === "\"" || character === "'") cursor = skipString(source, cursor) - 1
    else if (character === "/" && (source[cursor + 1] === "/" || source[cursor + 1] === "*")) cursor = skipComment(source, cursor) - 1
    else if (character === "(") cursor = matching(source, cursor, "(", ")")
    else if (character === "[") cursor = matching(source, cursor, "[", "]")
    else if (character === "{") return cursor
  }
  throw new SyntaxError(`Expected { after the condition: ${source}`)
}

/** `if condition { … } else if other { … } else { … }`; Swift and parenthesized conditions. */
function conditionalAction(source: string, bindings: UiBindings): MunUiAction {
  const open = blockStart(source, 2)
  const close = matching(source, open, "{", "}")
  const condition = source.slice(2, open).trim()
  if (!condition) throw new SyntaxError(`if requires a condition: ${source}`)
  const rest = source.slice(close + 1).trim()
  const block = (text: string): MunUiAction => text.trim() ? actionFromClosure(text, bindings) : { kind: "sequence", actions: [] }
  let otherwise: MunUiAction | undefined
  if (rest) {
    const branch = rest.replace(/^else\b\s*/, "")
    if (branch === rest) throw new SyntaxError(`Unexpected tokens after if: ${rest}`)
    if (/^if\b/.test(branch)) otherwise = conditionalAction(branch, bindings)
    else {
      if (branch[0] !== "{" || matching(branch, 0, "{", "}") !== branch.length - 1) throw new SyntaxError(`Expected else { … }: ${rest}`)
      otherwise = block(branch.slice(1, -1))
    }
  }
  return {
    kind: "conditional",
    condition: lowerValueExpression(condition, bindings),
    then: block(source.slice(open + 1, close)),
    ...(otherwise ? { otherwise } : {}),
  }
}

/** Prefix of the hidden states that hold an action's `let` constants. */
export const localStatePrefix = "$local."

/**
 * `let name = value` snapshots the value into a hidden state when the statement
 * runs, so a later write to a state the value reads does not change it.
 */
function actionSequence(statements: readonly string[], body: string, bindings: UiBindings): MunUiAction {
  const scope = new Map(bindings)
  let hash = 5381
  for (let index = 0; index < body.length; index += 1) hash = (Math.imul(hash, 33) ^ body.charCodeAt(index)) >>> 0
  const declared = new Set<string>()
  const actions = statements.map((statement): MunUiAction => {
    if (!/^let\b/.test(statement)) return actionFromClosure(statement, scope)
    const local = /^let\s+([A-Za-z_$][\w$]*)\s*(?::\s*[^=]+?)?=(?!=)\s*([\s\S]+?);?$/.exec(statement)
    if (!local) throw new SyntaxError(`Native actions support 'let name = value' only: ${statement}`)
    const [, name, value] = local
    if (declared.has(name)) throw new SyntaxError(`'${name}' is declared twice in this action: ${statement}`)
    declared.add(name)
    const state = `${localStatePrefix}${name}.${hash.toString(36)}`
    const action: MunUiAction = { kind: "set-state", state, value: lowerValueExpression(value, scope) }
    scope.set(name, { kind: "state", state })
    return action
  })
  return { kind: "sequence", actions }
}

export function actionFromClosure(source: string, bindings: UiBindings = emptyBindings): MunUiAction {
  const body = source.trim().replace(/;$/, "").trim()
  const statements = actionStatements(body)
  // A lone `let` still goes through the sequence, so its value is checked.
  if (statements.length !== 1 || /^let\b/.test(statements[0])) return actionSequence(statements, body, bindings)
  if (/^if\b/.test(statements[0] ?? "")) return conditionalAction(statements[0], bindings)
  // The parser reads `withAnimation { }` only with its parentheses.
  const actionProgram = parseMunBuilder(body.replace(/^withAnimation\s*\{/, "withAnimation() {"))
  if (actionProgram.statements.length === 1) {
    const statement = actionProgram.statements[0]
    if (statement.kind === "call" && statement.callee === "withAnimation" && statement.trailing) {
      const animationSource = statement.arguments[0]?.value.kind === "raw"
        ? statement.arguments[0].value.source.trim()
        : undefined
      const animation = animationSource === "null"
        ? null
        : animationPlan(animationSource ?? "Animation.default")
      const nested = actionFromClosure(statement.trailing.bodySource, bindings)
      if (nested.transaction) return nested
      return {
        ...nested,
        transaction: {
          animation,
          disablesAnimations: false,
          isContinuous: false,
        },
      }
    }
    if (statement.kind === "call" && statement.callee === "withTransaction" && statement.trailing) {
      const transactionSource = statement.arguments[0]?.value.kind === "raw"
        ? statement.arguments[0].value.source.trim()
        : undefined
      if (!transactionSource) {
        throw new SyntaxError("withTransaction requires a statically representable Transaction")
      }
      const nested = actionFromClosure(statement.trailing.bodySource, bindings)
      if (nested.transaction) return nested
      return { ...nested, transaction: transactionPlan(transactionSource) }
    }
  }

  const written = /^([A-Za-z_$][\w$]*)(?:\.value)?\s*(?:(?:\+|-|\*|\/|%)?=(?!=)|\.(?:toggle|insert|append|remove|move|update)\s*\()/.exec(body)?.[1]
  const writtenBinding = written ? bindings.get(written) : undefined
  if (writtenBinding?.kind === "state" && writtenBinding.state.startsWith(localStatePrefix)) {
    throw new SyntaxError(`'${written}' is a let constant in this action and cannot be changed; store a value that changes in @State: ${body}`)
  }

  const toggleAssignment = body.match(/^([A-Za-z_$][\w$]*)\.value\s*=\s*!\s*\1\.value$/)
  if (toggleAssignment) return { kind: "toggle-state", state: stateTarget(toggleAssignment[1], bindings) }

  const toggleCall = body.match(/^([A-Za-z_$][\w$]*)\.toggle\s*\(\s*\)$/)
  if (toggleCall) return { kind: "toggle-state", state: stateTarget(toggleCall[1], bindings) }

  const compoundAssignment = body.match(/^([A-Za-z_$][\w$]*)\.value\s*(\+=|-=|\*=|\/=|%=)\s*(.+)$/s)
  if (compoundAssignment) {
    const operator = compoundAssignment[2][0]
    return {
      kind: "set-state",
      state: stateTarget(compoundAssignment[1], bindings),
      value: lowerValueExpression(
        `${compoundAssignment[1]}.value ${operator} (${compoundAssignment[3]})`,
        bindings,
      ),
    }
  }
  const assignment = body.match(/^([A-Za-z_$][\w$]*)\.value\s*=\s*(.+)$/s)
  if (assignment) {
    return {
      kind: "set-state",
      state: stateTarget(assignment[1], bindings),
      value: lowerValueExpression(assignment[2], bindings),
    }
  }

  const hostCall = /^(?:([A-Za-z_$][\w$]*)(?:\.value)?\s*=\s*)?(FileManager|Workspace)\.([A-Za-z]+)\s*\(([\s\S]*)\)$/.exec(body)
  if (hostCall) {
    const [, target, owner, operation, argumentSource] = hostCall
    if (target && bindings.get(target)?.kind !== "state" && !/\.value\s*=/.test(body)) {
      throw new SyntaxError(`${owner}.${operation} results can only be assigned to @State: ${body}`)
    }
    return hostAction(owner, operation, argumentSource, target ? stateTarget(target, bindings) : undefined, bindings)
  }

  const collectionCall = /^([A-Za-z_$][\w$]*)\.(insert|append|remove|move|update)\s*\(([\s\S]*)\)$/.exec(body)
  if (collectionCall) {
    return collectionAction(stateTarget(collectionCall[1], bindings), collectionCall[2], collectionCall[3], bindings)
  }

  const plainAssignment = /^([A-Za-z_$][\w$]*)\s*(\+=|-=|\*=|\/=|%=|=)(?!=)\s*([\s\S]+)$/.exec(body)
  if (plainAssignment && bindings.get(plainAssignment[1])?.kind === "state") {
    const [, name, operator, valueSource] = plainAssignment
    return {
      kind: "set-state",
      state: stateTarget(name, bindings),
      value: lowerValueExpression(
        operator === "=" ? valueSource : `${name} ${operator[0]} (${valueSource})`,
        bindings,
      ),
    }
  }

  const keyword = /^(var|for|while|guard|switch|return|defer|do|Task)\b/.exec(body)?.[1]
  const hint = keyword === "var" ? " Use let for a value that does not change, or @State."
    : keyword ? ` Native actions have no '${keyword}'; they take let, if/else, assignments and calls.`
      : ""
  throw new SyntaxError(`Action body is not yet representable in native Mün IR: ${source.trim()}${hint}`)
}

export function lowerAnimation(animation: Animation, source: string): MunMotionExecutionPlan {
  const descriptor = animation.descriptor
  const repeatCount: number | "infinite" = descriptor.repeatCount === Number.POSITIVE_INFINITY
    ? "infinite"
    : Math.max(1, Math.floor(Number.isFinite(descriptor.repeatCount) ? descriptor.repeatCount ?? 1 : 1))

  const speed = descriptor.speed > 0 && Number.isFinite(descriptor.speed) ? descriptor.speed : 1
  const delayMs = Math.max(0, descriptor.delay) / speed * 1000

  if (descriptor.kind === "spring") {
    const response = Math.max(0.05, descriptor.response ?? descriptor.duration) / speed
    const dampingRatio = Math.max(0, descriptor.dampingFraction ?? 0.825)
    const blendDuration = Math.max(0, descriptor.blendDuration ?? 0) / speed
    const inherited = compileInheritedMotionPlan(inheritedSpring({ response, dampingRatio, blendDuration }))
    if (inherited.route !== "spring") {
      throw new SyntaxError(`Inherited motion planner did not produce a spring plan for ${source}`)
    }
    return {
      kind: "spring",
      omega: inherited.omega,
      dampingRatio: inherited.dampingRatio,
      blendDuration: inherited.spec.blendDuration ?? blendDuration,
      delayMs,
      repeatCount,
      autoreverses: descriptor.autoreverses ?? true,
    }
  }

  const curve = descriptor.kind === "linear" ? inheritedCurves.linear
    : descriptor.kind === "easeIn" ? inheritedCurves.easeIn
      : descriptor.kind === "easeOut" ? inheritedCurves.easeOut
        : inheritedCurves.easeInOut
  const duration = Math.max(0, descriptor.duration) / speed
  const inherited = compileInheritedMotionPlan(inheritedTiming({ duration, curve }))
  if (inherited.route !== "timing") {
    throw new SyntaxError(`Inherited motion planner did not produce a timing plan for ${source}`)
  }
  return {
    kind: "timing",
    duration: inherited.spec.duration,
    curve: [inherited.spec.curve.x1, inherited.spec.curve.y1, inherited.spec.curve.x2, inherited.spec.curve.y2],
    delayMs,
    repeatCount,
    autoreverses: descriptor.autoreverses ?? true,
  }
}

export function animationPlan(source: string): MunMotionExecutionPlan {
  return lowerAnimation(lowerAnimationValue(source), source)
}

export function lowerTransition(source: string): MunUiTransition {
  const transition = lowerTransitionValue(source)
  return {
    insertion: transition.insertion.map(effect => ({ ...effect })),
    removal: transition.removal.map(effect => ({ ...effect })),
    ...(transition.animation ? { animation: lowerAnimation(transition.animation, `${source}.animation`) } : {}),
  }
}

/** `Transaction(animation: .linear(duration: 1))`. */
export function transactionPlan(source: string): MunUiAction["transaction"] & {} {
  const trimmed = source.trim()
  if (/^new\s/.test(trimmed)) throw new SyntaxError(`'new' is TypeScript syntax. Use Transaction(animation: …): ${source}`)
  const statement = parseMunBuilder(trimmed).statements[0]
  const argument = statement?.kind === "call" && statement.callee === "Transaction" && !statement.trailing && statement.arguments.length === 1
    ? statement.arguments[0]
    : undefined
  if (!argument || argument.label !== "animation" || argument.value.kind !== "raw") {
    throw new SyntaxError(`withTransaction requires Transaction(animation: …): ${source}`)
  }
  const animationSource = argument.value.source.trim()
  const animation = animationSource === "nil" ? null : lowerAnimationValue(animationSource)
  return { animation: animation ? lowerAnimation(animation, source) : null, disablesAnimations: false, isContinuous: false }
}
