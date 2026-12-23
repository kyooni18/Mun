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

  /**
   * `Color.gradient`: the standard subtle gradient SwiftUI derives from a color,
   * from a lighter top down to the color itself. A color that is already light
   * keeps its top and gets a darker bottom instead. Measured on macOS 27.4.
   */
  get gradient(): LinearGradient {
    const light = isLightColor(this.value)
    const shade = (scale: number, lift: number) => new ColorValue(`color(from ${this.value} srgb ${["r", "g", "b"].map(channel => `calc(${channel} * ${scale} + ${lift})`).join(" ")} / alpha)`)
    return light
      ? new LinearGradientValue(this, shade(0.9, 0), "top", "bottom", [0.3, 1])
      : new LinearGradientValue(shade(0.84, 0.2), this, "top", "bottom", [0, 0.7])
  }

  toString(): string {
    return this.value
  }
}

/** Whether SwiftUI shades this color downwards in `Color.gradient`. Reads the light appearance. */
function isLightColor(value: string): boolean {
  const hex = /#([0-9a-f]{6})/i.exec(value)?.[1]
  const rgb = hex ? [0, 2, 4].map(index => parseInt(hex.slice(index, index + 2), 16))
    : /rgb\((\d+) (\d+) (\d+)/.exec(value)?.slice(1).map(Number)
  if (!rgb) return false
  const [red, green, blue] = rgb.map(channel => (channel / 255) ** 2.2) as [number, number, number]
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue > 0.6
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
  /** Every color in order; `start` and `end` are the outer two. */
  readonly colors: readonly Color[]
  /** Unit positions of the colors; evenly spread when absent. */
  readonly locations?: readonly number[]

  constructor(
    start: Color | string | LabeledArguments,
    end?: Color | string,
    startPoint: UnitPoint = "leading",
    endPoint: UnitPoint = "trailing",
    locations?: readonly number[],
  ) {
    let inner: readonly (Color | string)[] = []
    // `LinearGradient(colors: [a, b], startPoint:, endPoint:)`.
    const labeled = labeledArguments(start)
    if (labeled) {
      const colors = labeled.colors
      if (!Array.isArray(colors) || colors.length < 2) throw new TypeError("LinearGradient requires at least two colors")
      const resolved = (colors as (Color | string)[]).map(namedColor)
      start = resolved[0]!
      end = resolved.at(-1)!
      inner = resolved.slice(1, -1)
      startPoint = (labeled.startPoint ?? "leading") as UnitPoint
      endPoint = (labeled.endPoint ?? "trailing") as UnitPoint
    }
    if (end === undefined) throw new TypeError("LinearGradient requires two colors")
    this.start = start instanceof Color ? start : new Color(start as string)
    this.end = end instanceof Color ? end : new Color(end)
    this.startPoint = startPoint
    this.endPoint = endPoint
    this.colors = Object.freeze([this.start, ...inner.map(color => color instanceof Color ? color : new Color(color)), this.end])
    if (locations) this.locations = Object.freeze([...locations])
    Object.freeze(this)
  }

  toString(): string {
    const direction = gradientDirection(this.startPoint, this.endPoint)
    if (!this.locations && this.colors.length === 2) return `linear-gradient(${direction} in oklab, ${this.start}, ${this.end})`
    const stops = this.colors.map((color, index) => this.locations ? `${color} ${this.locations[index]! * 100}%` : `${color}`)
    return `linear-gradient(${direction}${this.locations ? "" : " in oklab"}, ${stops.join(", ")})`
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

const fontWeights: Readonly<Record<string, number>> = Object.freeze({ ultraLight: 100, thin: 200, light: 300, regular: 400, medium: 500, semibold: 600, bold: 700, heavy: 800, black: 900 })
const fontFamilies: Readonly<Record<string, string>> = Object.freeze({
  monospaced: "ui-monospace, SFMono-Regular, Menlo, monospace",
  rounded: "ui-rounded, system-ui, sans-serif",
  serif: "ui-serif, Georgia, serif",
})
const fontFamily = (design: string | undefined): string => fontFamilies[(design ?? "default").replace(/^\./, "")] ?? "system-ui"
const fontWeight = (weight: string | number): number => typeof weight === "number" ? weight : fontWeights[weight.replace(/^\./, "")] ?? 400

/**
 * Ends the value of a font with `Font.monospacedDigit()`. The CSS `font`
 * shorthand cannot carry tabular digits (it resets them), so renderers that
 * see this comment set `font-variant-numeric` beside it.
 */
export const tabularDigitsMark = " /*tabular-nums*/"

/** Semantic typography shared by all renderers; values are CSS font shorthands. */
export class Font {
  private constructor(readonly css: string) { Object.freeze(this) }
  toString(): string { return this.css }
  /** `[italic] weight size/line family[mark]`, the one form every Font here has. */
  private with(changes: { readonly weight?: number; readonly italic?: boolean; readonly family?: string; readonly tabular?: boolean }): Font {
    const [, italic, weight, size, family, tabular] = /^(italic )?(\d+) (\S+) (.*?)( \/\*tabular-nums\*\/)?$/.exec(this.css)!
    return new Font(`${changes.italic || italic ? "italic " : ""}${changes.weight ?? weight} ${size} ${changes.family ?? family}${changes.tabular || tabular ? tabularDigitsMark : ""}`)
  }
  bold(): Font { return this.with({ weight: 700 }) }
  italic(): Font { return this.with({ italic: true }) }
  weight(weight: string | number): Font { return this.with({ weight: fontWeight(weight) }) }
  monospaced(): Font { return this.with({ family: fontFamilies.monospaced! }) }
  monospacedDigit(): Font { return this.with({ tabular: true }) }
  static readonly largeTitle = new Font("400 26px/32px system-ui")
  static readonly title = new Font("400 22px/26px system-ui")
  static readonly title2 = new Font("400 17px/21px system-ui")
  static readonly title3 = new Font("400 15px/18px system-ui")
  static readonly headline = new Font("600 13px/16px system-ui")
  static readonly subheadline = new Font("400 11px/14px system-ui")
  static readonly body = new Font("400 13px/16px system-ui")
  static readonly callout = new Font("400 12px/15px system-ui")
  static readonly footnote = new Font("400 10px/13px system-ui")
  static readonly caption = new Font("400 10px/13px system-ui")
  static readonly caption2 = new Font("400 10px/13px system-ui")

  /**
   * `Font.system(size:weight:design:)`: a fixed-size system font, or
   * `Font.system(_:design:weight:)`: a text style by name. Weight is a
   * `Font.Weight` name or CSS number; design selects the family. A fixed size
   * has the line height SwiftUI gives the system font on macOS, in whole points.
   */
  static system(size: number | string, weight?: string | number, design?: string): Font {
    if (typeof size === "string") {
      const style = Object.hasOwn(Font, size) ? (Font as unknown as Record<string, unknown>)[size] : undefined
      if (!(style instanceof Font)) throw new TypeError(`Unknown Font text style .${size}`)
      return style.with({ ...(weight == null ? {} : { weight: fontWeight(weight) }), family: fontFamily(design) })
    }
    const px = Number.isFinite(size) && size > 0 ? size : 17
    return new Font(`${weight == null ? 400 : fontWeight(weight)} ${px}px/${px < 16 ? Math.ceil(px * 1.178) : Math.round(px * 1.178)}px ${fontFamily(design)}`)
  }
}
