import { munNamedArguments } from "./graph/symbols.js"

export type UnitPoint =
  | "center"
  | "leading"
  | "trailing"
  | "top"
  | "bottom"
  | "topLeading"
  | "topTrailing"
  | "bottomLeading"
  | "bottomTrailing"

type LabeledArguments = Readonly<Record<string, unknown>>

/** The compiler's labeled-argument carrier (`Color(red: 1, ...)` → `Color(namedArguments({ red: 1, ... }))`). */
function labeledArguments(value: unknown): LabeledArguments | undefined {
  if (!value || typeof value !== "object") return undefined
  const marker = Object.getOwnPropertyDescriptor(value, munNamedArguments)
  return marker && "value" in marker && marker.value === true ? value as LabeledArguments : undefined
}

function unitComponent(args: LabeledArguments, name: string, fallback?: number): number {
  const value = args[name] ?? fallback
  if (typeof value !== "number" || !Number.isFinite(value)) throw new TypeError(`Color ${name} must be a finite number`)
  return Math.min(1, Math.max(0, value))
}

function rgbCss(red: number, green: number, blue: number, opacity: number): string {
  const channel = (value: number) => Math.round(value * 255)
  const rgb = `${channel(red)} ${channel(green)} ${channel(blue)}`
  return opacity >= 1 ? `rgb(${rgb})` : `rgb(${rgb} / ${opacity})`
}

/** SwiftUI's component initializers, all in extended sRGB like the native palette. */
function colorFromComponents(args: LabeledArguments): string {
  const opacity = unitComponent(args, "opacity", 1)
  if ("white" in args) {
    const white = unitComponent(args, "white")
    return rgbCss(white, white, white, opacity)
  }
  if ("hue" in args) {
    const hue = unitComponent(args, "hue")
    const saturation = unitComponent(args, "saturation")
    const brightness = unitComponent(args, "brightness")
    const channel = (offset: number) => {
      const k = (offset + hue * 6) % 6
      return brightness - brightness * saturation * Math.max(0, Math.min(k, 4 - k, 1))
    }
    return rgbCss(channel(5), channel(3), channel(1), opacity)
  }
  return rgbCss(unitComponent(args, "red"), unitComponent(args, "green"), unitComponent(args, "blue"), opacity)
}

/**
 * Lets a value type be called like a SwiftUI initializer (`Color("#fff")`)
 * while staying a class: `new`, statics and `instanceof` keep working.
 */
function initializable<T extends new (...args: any[]) => object>(type: T): T & ((...args: ConstructorParameters<T>) => InstanceType<T>) {
  return new Proxy(type, {
    apply: (target, _receiver, args) => Reflect.construct(target, args),
  }) as T & ((...args: ConstructorParameters<T>) => InstanceType<T>)
}

class ColorValue {
  // macOS SwiftUI’s standard appearance, as resolved by Color.resolve(in:).
  static readonly black = new ColorValue("#000000")
  static readonly blue = new ColorValue("light-dark(#0088FF, #0091FF)")
  static readonly brown = new ColorValue("light-dark(#AC7F5E, #B78A66)")
  static readonly clear = new ColorValue("#00000000")
  static readonly cyan = new ColorValue("light-dark(#00C0E8, #3CD3FE)")
  static readonly gray = new ColorValue("light-dark(#8E8E93, #98989D)")
  static readonly green = new ColorValue("light-dark(#34C759, #30D158)")
  static readonly indigo = new ColorValue("light-dark(#6155F5, #6D7CFF)")
  static readonly mint = new ColorValue("light-dark(#00C8B3, #00DAC3)")
  static readonly orange = new ColorValue("light-dark(#FF8D28, #FF9230)")
  static readonly pink = new ColorValue("light-dark(#FF2D55, #FF375F)")
  static readonly primary = new ColorValue("light-dark(#000000D8, #FFFFFFD8)")
  static readonly purple = new ColorValue("light-dark(#CB30E0, #DB34F2)")
  static readonly red = new ColorValue("light-dark(#FF383C, #FF4245)")
  static readonly secondary = new ColorValue("light-dark(#0000007F, #FFFFFF8C)")
  static readonly teal = new ColorValue("light-dark(#00C3D0, #00D2E0)")
  static readonly white = new ColorValue("#FFFFFF")
  static readonly yellow = new ColorValue("light-dark(#FFCC00, #FFD600)")
  readonly kind = "solid" as const
  readonly value: string

  constructor(value: string | LabeledArguments, components?: LabeledArguments) {
    // `Color(.sRGB, red:...)` passes the color space first; only sRGB exists.
    const labeled = labeledArguments(components) ?? labeledArguments(value)
    if (labeled && components !== undefined && value !== "sRGB") {
      throw new TypeError("Color supports only the .sRGB color space")
    }
    const resolved = labeled ? colorFromComponents(labeled) : value
    if (typeof resolved !== "string" || resolved.length === 0) {
      throw new TypeError("Color requires a non-empty color string")
    }
    this.value = resolved
    Object.freeze(this)
  }

  /** `Color.opacity(_:)`: the same color with its alpha multiplied. */
  opacity(opacity: number): Color {
    if (typeof opacity !== "number" || !Number.isFinite(opacity)) throw new TypeError("Color opacity must be a finite number")
    const percent = Math.min(1, Math.max(0, opacity)) * 100
    return new ColorValue(`color-mix(in srgb, ${this.value} ${percent}%, transparent)`)
  }

  toString(): string {
    return this.value
  }
}

export type Color = ColorValue
export const Color = initializable(ColorValue)

/** `[.red, .blue]` lowers to member names; resolve them to the Color members. */
function namedColor(value: Color | string): Color | string {
  return typeof value === "string" && Object.hasOwn(ColorValue, value) && (ColorValue as unknown as Record<string, unknown>)[value] instanceof ColorValue
    ? (ColorValue as unknown as Record<string, Color>)[value]
    : value
}

class LinearGradientValue {
  readonly kind = "linearGradient" as const
  readonly start: Color
  readonly end: Color
  readonly startPoint: UnitPoint
  readonly endPoint: UnitPoint

  constructor(
    start: Color | string | LabeledArguments,
    end?: Color | string,
    startPoint: UnitPoint = "leading",
    endPoint: UnitPoint = "trailing",
  ) {
    // `LinearGradient(colors: [a, b], startPoint:, endPoint:)`.
    const labeled = labeledArguments(start)
    if (labeled) {
      const colors = labeled.colors
      if (!Array.isArray(colors) || colors.length !== 2) throw new TypeError("LinearGradient requires exactly two colors")
      ;[start, end] = (colors as [Color | string, Color | string]).map(namedColor) as [Color | string, Color | string]
      startPoint = (labeled.startPoint ?? "leading") as UnitPoint
      endPoint = (labeled.endPoint ?? "trailing") as UnitPoint
    }
    if (end === undefined) throw new TypeError("LinearGradient requires two colors")
    this.start = start instanceof Color ? start : new Color(start as string)
    this.end = end instanceof Color ? end : new Color(end)
    this.startPoint = startPoint
    this.endPoint = endPoint
    Object.freeze(this)
  }

  toString(): string {
    return `linear-gradient(${gradientDirection(this.startPoint, this.endPoint)}, ${this.start}, ${this.end})`
  }
}

export type LinearGradient = LinearGradientValue
export const LinearGradient = initializable(LinearGradientValue)

export type ShapeStyle = string | Color | LinearGradient

export function shapeStyleCss(value: ShapeStyle): string {
  return typeof value === "string" ? value : value.toString()
}

function gradientDirection(start: UnitPoint, end: UnitPoint): string {
  switch (`${start}:${end}`) {
    case "leading:trailing": return "to right"
    case "trailing:leading": return "to left"
    case "top:bottom": return "to bottom"
    case "bottom:top": return "to top"
    case "topLeading:bottomTrailing": return "to bottom right"
    case "topTrailing:bottomLeading": return "to bottom left"
    case "bottomLeading:topTrailing": return "to top right"
    case "bottomTrailing:topLeading": return "to top left"
    default: return "to right"
  }
}

/** Semantic typography shared by all renderers; values are CSS font shorthands. */
export class Font {
  private constructor(readonly css: string) { Object.freeze(this) }
  toString(): string { return this.css }
  static readonly largeTitle = new Font("400 34px/41px system-ui")
  static readonly title = new Font("400 28px/34px system-ui")
  static readonly title2 = new Font("400 22px/28px system-ui")
  static readonly title3 = new Font("400 20px/25px system-ui")
  static readonly headline = new Font("600 17px/22px system-ui")
  static readonly subheadline = new Font("400 15px/20px system-ui")
  static readonly body = new Font("400 17px/22px system-ui")
  static readonly callout = new Font("400 16px/21px system-ui")
  static readonly footnote = new Font("400 13px/18px system-ui")
  static readonly caption = new Font("400 12px/16px system-ui")
  static readonly caption2 = new Font("400 11px/13px system-ui")

  /**
   * `Font.system(size:weight:design:)`: a fixed-size system font. Weight is a
   * `Font.Weight` name or CSS number; design selects the family. The line
   * height is 1.25× the size, matching the native renderer.
   */
  static system(size: number, weight?: string | number, design?: string): Font {
    const weights: Record<string, number> = { ultraLight: 100, thin: 200, light: 300, regular: 400, medium: 500, semibold: 600, bold: 700, heavy: 800, black: 900 }
    const resolvedWeight = typeof weight === "number" ? weight : weight ? weights[weight.replace(/^\./, "")] ?? 400 : 400
    const families: Record<string, string> = {
      monospaced: "ui-monospace, SFMono-Regular, Menlo, monospace",
      rounded: "ui-rounded, system-ui, sans-serif",
      serif: "ui-serif, Georgia, serif",
    }
    const family = families[(design ?? "default").replace(/^\./, "")] ?? "system-ui"
    const px = Number.isFinite(size) && size > 0 ? size : 17
    return new Font(`${resolvedWeight} ${px}px/${Math.round(px * 1.25 * 100) / 100}px ${family}`)
  }
}
