// Finds the Views whose body is as wide as its content, and tells the runtime.
//
// A web stack hugs its content unless a child takes the offered width, and it chooses before any custom View body has
// run. So `defineView` gets a `hugsWidth` plan when the source shows that nothing in the body asks for width. Whatever
// this pass cannot follow gets no plan, and the stack around such a View takes the offered width.
import * as ts from "typescript"
import { modifierNames } from "./pipeline-validation.js"
import { unwrapTsExpression } from "./pipeline-analysis.js"

type Axis = "horizontal" | "vertical" | "overlay"

const stacks: Readonly<Record<string, Axis>> = { HStack: "horizontal", VStack: "vertical", ZStack: "overlay" }
const huggingViews = new Set(["Text", "joinedText", "Label", "Toggle", "Image", "Icon", "EmptyView"])
/** Modifiers that make a View flexible, or that can hold any CSS. */
const sizingModifiers = new Set(["aspectRatio", "scaledToFit", "scaledToFill", "position", "resizable", "containerRelativeFrame", "margin", "style", "className", "withProps", "elementRef", "modifier", "formStyle", "listStyle", "textFieldStyle", "textEditorStyle"])

type FunctionNode = ts.ArrowFunction | ts.FunctionExpression | ts.FunctionDeclaration

/** The expressions a function returns, without those of functions inside it. */
function returned(callable: FunctionNode): ts.Expression[] {
  if (!callable.body) return []
  if (!ts.isBlock(callable.body)) return [callable.body]
  const found: ts.Expression[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node)) return
    if (ts.isReturnStatement(node) && node.expression) found.push(node.expression)
    ts.forEachChild(node, visit)
  }
  visit(callable.body)
  return found
}

function propertyOf(object: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
  for (const property of object.properties) {
    if (ts.isPropertyAssignment(property) && ts.isIdentifier(property.name) && property.name.text === name) return property.initializer
  }
  return undefined
}

function isFunctionExpression(node: ts.Node | undefined): node is ts.ArrowFunction | ts.FunctionExpression {
  return !!node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node))
}

/** Views a module defines or imports: names that can stand for a custom View. */
function customViewNames(file: ts.SourceFile): Set<string> {
  const names = new Set<string>()
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause
      if (clause?.name) names.add(clause.name.text)
      if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) for (const item of clause.namedBindings.elements) names.add(item.name.text)
      return
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && /\bdefineView\(/.test(node.initializer.getText(file))) names.add(node.name.text)
    ts.forEachChild(node, visit)
  }
  visit(file)
  return names
}

function widthPlan(definition: ts.ObjectLiteralExpression, body: FunctionNode, customViews: ReadonlySet<string>, file: ts.SourceFile): string | undefined {
  const views = new Set<string>()
  const openViews = new Set<string>()
  const slots = new Map<string, string>()
  const visiting = new Set<ts.Node>()

  // What a name in the body stands for: a property of the View, or a local declared exactly once.
  const properties = new Set<string>()
  const locals = new Map<string, ts.Expression | ts.FunctionDeclaration | undefined>()
  const declare = (name: string, value: ts.Expression | ts.FunctionDeclaration | undefined): void => {
    locals.set(name, locals.has(name) ? undefined : value)
  }
  const collect = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node)) {
      if (ts.isIdentifier(node.name)) declare(node.name.text, node.initializer)
      else if (ts.isObjectBindingPattern(node.name)) {
        const own = node.initializer?.getText(file) === "__munProps"
        for (const element of node.name.elements) if (ts.isIdentifier(element.name)) {
          if (own) properties.add(element.name.text)
          else declare(element.name.text, undefined)
        }
      }
    } else if (ts.isFunctionDeclaration(node) && node.name) declare(node.name.text, node)
    else if (ts.isParameter(node) && ts.isIdentifier(node.name)) declare(node.name.text, undefined)
    ts.forEachChild(node, collect)
  }
  if (body.body) collect(body.body)

  const fields = propertyOf(definition, "fields")
  const optional = new Set<string>()
  if (fields && ts.isArrayLiteralExpression(fields)) for (const field of fields.elements) {
    if (!ts.isObjectLiteralExpression(field)) continue
    const name = propertyOf(field, "name"), type = propertyOf(field, "type")
    if (name && ts.isStringLiteral(name) && type && ts.isStringLiteral(type) && /\?\s*$|^Optional\b/.test(type.text)) optional.add(name.text)
  }

  const once = (node: ts.Node, check: () => boolean): boolean => {
    if (visiting.has(node)) return false
    visiting.add(node)
    try { return check() } finally { visiting.delete(node) }
  }

  /** Every View a builder closure lists: its returned array, or what it pushes when it has statements. */
  const builderHugs = (closure: ts.Expression | undefined, axis: Axis): boolean => {
    if (!isFunctionExpression(closure)) return false
    if (!ts.isBlock(closure.body)) return hugs(closure.body, axis)
    let result = true
    let listed = false
    const visit = (node: ts.Node): void => {
      if (!result || ts.isFunctionLike(node)) return
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "push"
        && ts.isIdentifier(node.expression.expression) && node.expression.expression.text.startsWith("__munChildren")) {
        listed = true
        result = node.arguments.every(argument => hugs(argument, axis))
        return
      }
      if (ts.isReturnStatement(node) && node.expression && !(ts.isIdentifier(node.expression) && node.expression.text.startsWith("__munChildren"))) {
        listed = true
        result = hugs(node.expression, axis)
        return
      }
      ts.forEachChild(node, visit)
    }
    visit(closure.body)
    return result && listed
  }

  const localHugs = (name: string, axis: Axis): boolean => {
    const value = locals.get(name)
    if (!value) return false
    return once(value, () => ts.isFunctionDeclaration(value) ? returned(value).every(item => hugs(item, axis)) : hugs(value, axis))
  }

  /** A property that holds a View is looked at when the View is used. */
  const slotHugs = (name: string, axis: Axis): boolean => {
    slots.set(`${name} ${axis}`, `[${JSON.stringify(name)}, ${JSON.stringify(axis)}]`)
    return true
  }

  const frameHugs = (call: ts.CallExpression, content: () => boolean): boolean => {
    const options = call.arguments[0]
    if (!options) return content()
    if (call.arguments.length > 1 || !ts.isObjectLiteralExpression(options)) return false
    if (options.properties.some(property => !ts.isPropertyAssignment(property))) return false
    const lengths = ["width", "minWidth", "idealWidth", "maxWidth"].map(name => propertyOf(options, name))
    // A string is a CSS length, which can be a share of the parent.
    if (lengths.some(length => length && /["'`]/.test(length.getText(file)))) return false
    const [width, , , maxWidth] = lengths
    if (maxWidth) return false
    if (!width) return content()
    const absent = /\?|\bundefined\b|\bnull\b/.test(width.getText(file)) || (ts.isIdentifier(width) && optional.has(width.text))
    return absent ? content() : true
  }

  /** Whether every View passed to a custom View hugs, wherever that View puts it. */
  const argumentsHug = (call: ts.CallExpression): boolean => call.arguments.every(argument => {
    if (isFunctionExpression(argument)) return builderHugs(argument, "overlay")
    if (ts.isCallExpression(argument) && ts.isIdentifier(argument.expression) && argument.expression.text === "namedArguments") {
      const labels = argument.arguments[0]
      return !!labels && ts.isObjectLiteralExpression(labels) && labels.properties.every(property => ts.isPropertyAssignment(property) && valueHugs(property.initializer))
    }
    return valueHugs(argument)
  })
  const valueHugs = (value: ts.Expression): boolean => ts.isNumericLiteral(value) || value.kind === ts.SyntaxKind.TrueKeyword || value.kind === ts.SyntaxKind.FalseKeyword
    || (isFunctionExpression(value) ? builderHugs(value, "overlay") : hugs(value, "overlay"))

  const viewHugs = (name: string, call: ts.CallExpression, axis: Axis): boolean => {
    const closure = call.arguments.at(-1)
    if (stacks[name]) return builderHugs(closure, stacks[name])
    if (huggingViews.has(name)) return true
    if (name === "Group" || name === "ForEach") return builderHugs(closure, axis)
    if (name === "Spacer") return axis === "vertical"
    if (name === "Divider") return axis === "horizontal"
    // `Button("Title") { ... }`: a closure that follows a string is the action. Any other last closure is the label.
    if (name === "Button") {
      const first = call.arguments[0]
      return !!first && (ts.isStringLiteralLike(first) || ts.isTemplateExpression(first) || builderHugs(closure, "overlay"))
    }
    return false
  }

  const hugs = (expression: ts.Expression, axis: Axis): boolean => {
    const node = unwrapTsExpression(expression)
    if (ts.isArrayLiteralExpression(node)) return node.elements.every(element => !ts.isSpreadElement(element) && hugs(element, axis))
    if (ts.isConditionalExpression(node)) return hugs(node.whenTrue, axis) && hugs(node.whenFalse, axis)
    if (node.kind === ts.SyntaxKind.NullKeyword || ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) return true
    if (ts.isIdentifier(node)) {
      if (node.text === "undefined") return true
      if (locals.has(node.text)) return localHugs(node.text, axis)
      return properties.has(node.text) && slotHugs(node.text, axis)
    }
    if (!ts.isCallExpression(node)) return false
    const callee = unwrapTsExpression(node.expression)
    if (isFunctionExpression(callee)) return returned(callee).every(item => hugs(item, axis))
    if (ts.isPropertyAccessExpression(callee)) {
      const name = callee.name.text
      if (name === "frame") return frameHugs(node, () => hugs(callee.expression, axis))
      return modifierNames.has(name) && !sizingModifiers.has(name) && hugs(callee.expression, axis)
    }
    if (!ts.isIdentifier(callee)) return false
    const name = callee.text
    // The Views of a branch are read where they are pushed.
    if (name === "viewFragment") return node.arguments.every(argument => ts.isIdentifier(argument) && argument.text.startsWith("__munChildren"))
    if (locals.has(name)) return localHugs(name, axis)
    if (properties.has(name)) return slotHugs(name, axis)
    if (customViews.has(name)) {
      ;(argumentsHug(node) ? views : openViews).add(name)
      return true
    }
    return viewHugs(name, node, axis)
  }

  const results = returned(body)
  // A Spacer or Divider alone in a body depends on the stack around it, which "overlay" counts as flexible.
  if (results.length === 0 || !results.every(item => hugs(item, "overlay"))) return undefined
  const entries = [
    ...(views.size > 0 ? [`views: () => [${[...views].join(", ")}]`] : []),
    ...(openViews.size > 0 ? [`openViews: () => [${[...openViews].join(", ")}]`] : []),
    ...(slots.size > 0 ? [`slots: [${[...slots.values()].join(", ")}]`] : []),
  ]
  return entries.length > 0 ? `{ ${entries.join(", ")} }` : "{}"
}

/** Adds `hugsWidth` to every `defineView` whose body only hugs. Takes lowered source, before templates hide its calls. */
export function markHuggingViews(source: string): string {
  if (!source.includes("defineView(")) return source
  const file = ts.createSourceFile("mun-view-width.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const customViews = customViewNames(file)
  const edits: Array<{ readonly at: number; readonly text: string }> = []
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "defineView") {
      const definition = node.arguments[1]
      if (definition && ts.isObjectLiteralExpression(definition)) {
        const body = propertyOf(definition, "body")
        if (body && isFunctionExpression(body)) {
          const plan = widthPlan(definition, body, customViews, file)
          if (plan) edits.push({ at: body.parent.getStart(file), text: `hugsWidth: ${plan}, ` })
        }
      }
      return
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  let output = source
  for (const edit of edits.reverse()) output = output.slice(0, edit.at) + edit.text + output.slice(edit.at)
  return output
}
