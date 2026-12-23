// Implicit members whose type the modifier's parameter gives: `.foregroundStyle(.red.opacity(0.5))`,
// `.font(.title.bold())`, `.clipShape(.rect(cornerRadius: 8))`. This is the one place that maps a
// parameter to its type and lowers a member chain of that type.
import { Color, Font, LinearGradient, type UnitPoint } from "@mun-ui/core"
import { matching, skipTrivia, splitTopLevel, syntaxError, topLevelColon } from "./scanner.js"

export type MemberType = "ShapeStyle" | "BackdropStyle" | "Color" | "Font" | "Shape" | "ButtonBorderShape"

const shapeStyleModifiers = new Set(["foregroundStyle", "foreground", "backgroundStyle", "stroke", "strokeBorder", "border", "overlay"])
const colorModifiers = new Set(["tint", "colorMultiply"])
const colorLabelModifiers = new Set(["shadow", "underline", "strikethrough"])

/** The type of a modifier's parameter; undefined for the ones that take a plain enum case. */
export function modifierArgumentType(modifier: string, label?: string): MemberType | undefined {
  if (modifier === "background" && label === "in") return "Shape"
  if (label === undefined) {
    if (modifier === "font") return "Font"
    if (modifier === "clipShape" || modifier === "contentShape") return "Shape"
    if (modifier === "buttonBorderShape") return "ButtonBorderShape"
    if (modifier === "background" || modifier === "fill") return "BackdropStyle"
    if (shapeStyleModifiers.has(modifier)) return "ShapeStyle"
  }
  return colorModifiers.has(modifier) || (label === "color" && colorLabelModifiers.has(modifier)) ? "Color" : undefined
}

interface Link { readonly name: string; readonly arguments?: readonly string[] }

/** `[Owner].a.b(x).c`, or undefined when the source is any other expression. */
function memberChain(source: string): { readonly owner?: string; readonly links: readonly Link[] } | undefined {
  let cursor = skipTrivia(source, 0)
  const owner = /^[A-Z][A-Za-z0-9_$]*/.exec(source.slice(cursor))?.[0]
  cursor = skipTrivia(source, cursor + (owner?.length ?? 0))
  const links: Link[] = []
  while (cursor < source.length) {
    const member = /^\.\s*([A-Za-z_$][A-Za-z0-9_$]*)/.exec(source.slice(cursor))
    if (!member) return undefined
    cursor += member[0].length
    const open = skipTrivia(source, cursor)
    if (source[open] === "(") {
      const close = matching(source, open, "(", ")")
      links.push({ name: member[1]!, arguments: splitTopLevel(source.slice(open + 1, close)).map(value => value.trim()).filter(Boolean) })
      cursor = close + 1
    } else links.push({ name: member[1]! })
    cursor = skipTrivia(source, cursor)
  }
  return links.length > 0 ? { ...(owner ? { owner } : {}), links } : undefined
}

function labeled(argument: string): { readonly label?: string; readonly value: string } {
  const colon = topLevelColon(argument)
  const label = colon < 0 ? undefined : argument.slice(0, colon).trim()
  return label && /^[A-Za-z_$][\w$]*$/.test(label) ? { label, value: argument.slice(colon + 1).trim() } : { value: argument.trim() }
}

const isNumber = (value: string): boolean => /^\d[\d_]*(?:\.\d+)?$|^\.\d+$/.test(value)
const enumCase = (value: string): string | undefined => /^(?:Font\.)?(?:Weight|Design|TextStyle)?\.([A-Za-z_$][\w$]*)$/.exec(value)?.[1]
const list = (names: readonly string[]): string => names.map(name => `.${name}`).join(", ")

/** One lowered member chain: the expression, and its value when every part is a literal. */
interface Lowered { readonly code: string; readonly value?: unknown }

function lowerColorChain(links: readonly Link[], type: "ShapeStyle" | "Color", lowerValue: (value: string) => string): Lowered {
  const [first, ...rest] = links as [Link, ...Link[]]
  const color = Object.hasOwn(Color, first.name) ? (Color as unknown as Record<string, unknown>)[first.name] : undefined
  if (!(color instanceof Color) || first.arguments) {
    throw syntaxError(`Unknown Color member '.${first.name}'. Expected one of: ${Object.keys(Color).join(", ")}`, 0)
  }
  let code = `Color.${first.name}`
  let value: Color | LinearGradient | undefined = color
  for (const link of rest) {
    if (link.name === "opacity" && link.arguments?.length === 1) {
      const amount = link.arguments[0]!
      code += `.opacity(${lowerValue(amount)})`
      value = value instanceof Color && isNumber(amount) ? value.opacity(Number(amount.replaceAll("_", ""))) : undefined
    } else if (link.name === "gradient" && !link.arguments && type === "ShapeStyle" && link === rest.at(-1)) {
      code += ".gradient"
      value = value instanceof Color ? value.gradient : undefined
    } else throw syntaxError(`'.${link.name}' is not supported after a Color here. Use .opacity(_:)${type === "ShapeStyle" ? " or a final .gradient" : ""}.`, 0)
  }
  return { code, value }
}

function lowerLinearGradient(link: Link, lowerValue: (value: string) => string): Lowered {
  const arguments_ = (link.arguments ?? []).map(labeled)
  const slots = new Map(arguments_.map(({ label, value }) => [label, value]))
  const colors = slots.get("colors")
  const start = slots.get("startPoint")
  const end = slots.get("endPoint")
  if (arguments_.length !== 3 || !colors || !start || !end) {
    throw syntaxError(".linearGradient takes (colors:startPoint:endPoint:), for example .linearGradient(colors: [.red, .blue], startPoint: .top, endPoint: .bottom)", 0)
  }
  const lowerColor = (source: string): Lowered => lowerTypedChain(source, "Color", lowerValue) ?? { code: lowerValue(source) }
  const items = colors.startsWith("[") && matching(colors, 0, "[", "]") === colors.length - 1
    ? splitTopLevel(colors.slice(1, -1)).filter(item => item.trim()).map(lowerColor) : undefined
  const colorsCode = items ? `[${items.map(item => item.code).join(", ")}]` : lowerValue(colors)
  const code = `LinearGradient(namedArguments({ colors: ${colorsCode}, startPoint: ${lowerValue(start)}, endPoint: ${lowerValue(end)} }))`
  const startCase = enumCase(start)
  const endCase = enumCase(end)
  const literal = items?.length === 2 && items[0]?.value instanceof Color && items[1]?.value instanceof Color && startCase && endCase
    ? new LinearGradient(items[0].value, items[1].value, startCase as UnitPoint, endCase as UnitPoint) : undefined
  return { code, value: literal }
}

function lowerFontChain(links: readonly Link[], lowerValue: (value: string) => string): Lowered {
  const [first, ...rest] = links as [Link, ...Link[]]
  if (!Object.hasOwn(Font, first.name) && first.name !== "system") throw syntaxError(`Unknown Font member '.${first.name}'. Expected one of: ${[...Object.keys(Font), "system"].join(", ")}`, 0)
  let code = `Font.${first.name}`
  let value: unknown = (Font as unknown as Record<string, unknown>)[first.name]
  const literal = (source: string): string => {
    const name = enumCase(source)
    return name ? JSON.stringify(name) : lowerValue(source)
  }
  if (first.name === "system") {
    const parts = (first.arguments ?? []).map(labeled)
    if (parts.length === 0) throw syntaxError("Font.system requires (size:weight:design:) arguments", 0)
    let args: string[]
    // Already positional JavaScript (a second pass over lowered output) stays as it is.
    if (parts.some(part => part.label) || enumCase(parts[0]!.value)) {
      const slots: Record<string, string> = {}
      for (const [index, part] of parts.entries()) {
        const label = part.label ?? (index === 0 ? "style" : undefined)
        if (!label || !["style", "size", "weight", "design"].includes(label) || (label === "style" && part.label)) throw syntaxError(`Font.system(size:weight:design:) takes labeled arguments size:, weight: and design:, or a text style first — got ${part.label ? `${part.label}: ` : ""}${part.value}`, 0)
        slots[label] = part.value
      }
      const size = slots.size ?? slots.style
      if (!size || (slots.size && slots.style)) throw syntaxError("Font.system(size:weight:design:) requires size:", 0)
      const style = slots.style && enumCase(slots.style)
      if (style && !Object.hasOwn(Font, style)) {
        throw syntaxError(`Unknown Font text style ${slots.style}. Expected one of: ${Object.keys(Font).join(", ")}`, 0)
      }
      args = [
        slots.style ? literal(size) : lowerValue(size),
        slots.weight === undefined ? "undefined" : literal(slots.weight),
        slots.design === undefined ? "undefined" : literal(slots.design),
      ]
    } else {
      args = parts.map(part => part.value)
    }
    code = `Font.system(${args.join(", ")})`
    const constants = args.map(argument => argument === "undefined" ? null : isNumber(argument) ? Number(argument) : /^"[^"\\]*"$/.test(argument) ? argument.slice(1, -1) : undefined)
    value = constants.includes(undefined) ? undefined : Font.system(constants[0] as number, (constants[1] ?? undefined) as string, (constants[2] ?? undefined) as string)
  } else if (first.arguments) throw syntaxError(`Font.${first.name} takes no arguments`, 0)
  for (const link of rest) {
    if (["bold", "italic", "monospaced", "monospacedDigit"].includes(link.name) && link.arguments?.length === 0) {
      code += `.${link.name}()`
      value = value instanceof Font ? value[link.name as "bold"]() : undefined
    } else if (link.name === "weight" && link.arguments?.length === 1) {
      const weight = link.arguments[0]!
      code += `.weight(${literal(weight)})`
      value = value instanceof Font && enumCase(weight) ? value.weight(enumCase(weight)!) : undefined
    } else throw syntaxError(`'.${link.name}${link.arguments ? `(${link.arguments.join(", ")})` : ""}' is not supported after a Font. Use .bold(), .italic(), .weight(_:), .monospaced() or .monospacedDigit().`, 0)
  }
  return { code, value }
}

function lowerShape(links: readonly Link[], lowerValue: (value: string) => string): Lowered {
  const [shape, ...rest] = links as [Link, ...Link[]]
  const arguments_ = (shape.arguments ?? []).map(labeled)
  if (rest.length === 0) {
    if (shape.name === "rect" && arguments_.length === 0) return { code: "Rectangle()" }
    if (shape.name === "rect" && arguments_[0]!.label === "cornerRadius" && arguments_.slice(1).every(argument => argument.label === "style")) return { code: `RoundedRectangle(cornerRadius: ${lowerValue(arguments_[0]!.value)})` }
    if (shape.name === "ellipse" && arguments_.length === 0) return { code: "Ellipse()" }
    if (shape.name === "circle" && arguments_.length === 0) return { code: "Circle()" }
    if (shape.name === "capsule" && arguments_.every(argument => argument.label === "style")) return { code: "Capsule()" }
  }
  throw syntaxError(`Unknown shape '.${shape.name}'. Use ${list(["rect", "rect(cornerRadius:)", "capsule", "circle", "ellipse"])}, or a shape View such as RoundedRectangle(cornerRadius: 8)`, 0)
}

function lowerButtonBorderShape(links: readonly Link[], lowerValue: (value: string) => string): Lowered {
  const [shape, ...rest] = links as [Link, ...Link[]]
  const radius = shape.arguments?.length === 1 ? labeled(shape.arguments[0]!) : undefined
  if (rest.length === 0 && !shape.arguments && ["automatic", "capsule", "circle", "roundedRectangle"].includes(shape.name)) return { code: JSON.stringify(shape.name) }
  if (rest.length === 0 && shape.name === "roundedRectangle" && radius?.label === "radius") return { code: lowerValue(radius.value) }
  throw syntaxError(`Unknown button border shape '.${shape.name}'. Use ${list(["automatic", "capsule", "circle", "roundedRectangle", "roundedRectangle(radius:)"])}`, 0)
}

const contextualShapeStyles = new Map([
  ["tertiary", "color-mix(in srgb, currentColor 30.5%, transparent)"],
  ["quaternary", "color-mix(in srgb, currentColor 11.5%, transparent)"],
  ["tint", `var(--mun-tint, ${Color.blue})`],
])

const materialStyles = new Map([
  ["ultraThinMaterial", "-mun-ultra-thin-material"],
  ["thinMaterial", "-mun-thin-material"],
  ["regularMaterial", "-mun-regular-material"],
  ["thickMaterial", "-mun-thick-material"],
  ["ultraThickMaterial", "-mun-ultra-thick-material"],
])

function lowerTypedChain(source: string, type: MemberType, lowerValue: (value: string) => string, fold = false): Lowered | undefined {
  const chain = memberChain(source)
  if (!chain) return undefined
  const { owner, links } = chain
  if (type === "Shape") return owner ? undefined : lowerShape(links, lowerValue)
  if (type === "ButtonBorderShape") return owner ? undefined : lowerButtonBorderShape(links, lowerValue)
  if (owner && owner !== (type === "Font" ? "Font" : "Color")) return undefined
  if (type === "Font") return lowerFontChain(links, lowerValue)
  const shapeStyle = type === "ShapeStyle" || type === "BackdropStyle"
  // Color is also a View. A qualified chain can contain View modifiers and
  // must retain them when passed to a layer such as background or overlay.
  if (owner === "Color" && shapeStyle && links.slice(1).some(link => link.name !== "opacity" && link.name !== "gradient")) return undefined
  if (shapeStyle && !owner && links.length === 1 && links[0]!.name === "linearGradient") return lowerLinearGradient(links[0]!, lowerValue)
  if (shapeStyle && !owner && links.length === 1 && !links[0]!.arguments) {
    const name = links[0]!.name
    const style = contextualShapeStyles.get(name)
    if (style !== undefined) return { code: fold ? JSON.stringify(style) : `Color(${JSON.stringify(style)})` }
    const material = materialStyles.get(name)
    if (material !== undefined) {
      if (type !== "BackdropStyle") throw syntaxError(`Use .background(.${name}) or .fill(.${name}) for a material on the web.`, 0)
      return { code: JSON.stringify(material) }
    }
  }
  return lowerColorChain(links, shapeStyle ? "ShapeStyle" : "Color", lowerValue)
}

/**
 * Lower one argument of a known type, or return undefined for an expression that
 * is not a member chain. `fold` writes a literal chain as its CSS value, so
 * `.red.opacity(0.5)` allocates nothing when the View renders.
 */
export function lowerTypedMember(source: string, type: MemberType, lowerValue: (value: string) => string, fold: boolean): string | undefined {
  const lowered = lowerTypedChain(source, type, lowerValue, fold)
  if (!lowered) return undefined
  const literalChain = source.trim().startsWith(".") && !/^\.\s*[\w$]+$/.test(source.trim())
  return fold && literalChain && lowered.value !== undefined ? JSON.stringify(String(lowered.value)) : lowered.code
}
