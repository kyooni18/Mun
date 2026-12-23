import type { LazyMeasurementIndex } from "./lazy-index.js"
import { animationCSSStyle, classNameOf, currentRenderTransaction, frameStyle, layoutLength, swiftUIAnimatableModifierNames, tabularDigitsMark, type Animation, type GeometryProxy, type LazyViewNode, type LazyViewRange, type Transaction, type ViewModifierNode } from "@mun-ui/core/compat"
import { APPLE_CONTINUOUS_CORNER_SMOOTHING, brightnessFactors, ignoresSafeAreaStyle, lineLimits, paddingStyle, pointerStyleCursor, safeAreaPaddingStyle, type SplitCollectionRows } from "@mun-ui/core/internal/runtime"
import { controlStyleProps } from "./control-style-names.js"
import { textLayoutStyle } from "./text-layout-style.js"
import { symbolRenderingProps } from "./symbols.js"
import { keyframeAnimationRef, noteMatchedGeometry } from "./features.js"
import { observeRotationExtent, rotationExtent } from "./rotation-perspective.js"
import { resolveTextType } from "./text-input.js"

function colorMultiplyStyle(value: unknown): Record<string, string> {
  const color = String(value)
  // A deterministic, injective CSS identifier also lets repeated modifiers
  // compose in order without every filter reading the last color's value.
  const key = Array.from(color, character => character.codePointAt(0)!.toString(16)).join('-') || 'empty'
  return { [`--mun-color-multiply-color-${key}`]: color, filter: `var(--mun-color-multiply-filter-${key}, brightness(1))` }
}

// Material paints are consumed by backgrounds and shapes. Apply a backdrop
// filter to the painted box only, leaving its text and other content sharp.
// Saturating before the blur matches SwiftUI where two backdrop colours meet.
// `contrast` moves the backdrop towards grey first, because CSS clamps between
// filters where SwiftUI mostly does not; `brightness` gives thin materials back
// the range that costs. The neutral tint then puts white, black and grey
// backdrops where SwiftUI has them in each color scheme.
const material = (adjust: string, light: string, dark: string) => ({
  background: `light-dark(${light}, ${dark})`,
  "backdrop-filter": `${adjust} blur(46px)`,
})
const materialPaints: ReadonlyMap<string, Readonly<Record<string, string>>> = new Map([
  ["-mun-ultra-thin-material", material("contrast(0.76) saturate(1.7) brightness(1.1)", "#f4f4f449", "#14141456")],
  ["-mun-thin-material", material("contrast(0.68) saturate(1.8) brightness(1.1)", "#fdfdfd5f", "#0b0b0b61")],
  ["-mun-regular-material", material("contrast(0.6) saturate(1.9) brightness(1.1)", "#ffffff78", "#0b0b0b72")],
  ["-mun-thick-material", material("contrast(0.6) saturate(2.1)", "#fdfdfda0", "#1f1f1f8e")],
  ["-mun-ultra-thick-material", material("contrast(0.4) saturate(2.1)", "#f8f8f8c1", "#13131391")],
])

function alignmentCSSPosition(value: unknown, fallback = "center"): string {
  switch (value) {
    case "leading": return "left center"
    case "trailing": return "right center"
    case "top": return "center top"
    case "bottom": return "center bottom"
    case "topLeading": return "left top"
    case "topTrailing": return "right top"
    case "bottomLeading": return "left bottom"
    case "bottomTrailing": return "right bottom"
    case "center": return "center"
    default: return fallback
  }
}

/** Event-handler prop names (`onClick`, `onpointerdown`). Hot in prop diffs, so avoid a regex. */
export function isEventPropName(key: string): boolean {
  if (key.length < 3 || key.charCodeAt(0) !== 111 || key.charCodeAt(1) !== 110) return false
  const code = key.charCodeAt(2)
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122)
}

export { classNameOf }

export function alignmentCSSPlace(value: unknown, fallback = "center"): string {
  switch (value) {
    case "leading": return "center start"
    case "trailing": return "center end"
    case "top": return "start center"
    case "bottom": return "end center"
    case "topLeading": return "start start"
    case "topTrailing": return "start end"
    case "bottomLeading": return "end start"
    case "bottomTrailing": return "end end"
    default: return fallback
  }
}


function finite(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback
}

function point(value: unknown, second?: unknown): { x: number; y: number } {
  if (typeof value === "number") return { x: finite(value, 0), y: finite(second, 0) }
  if (value && typeof value === "object") {
    const candidate = value as { x?: unknown; y?: unknown; width?: unknown; height?: unknown }
    return { x: finite(candidate.x ?? candidate.width, 0), y: finite(candidate.y ?? candidate.height, 0) }
  }
  return { x: 0, y: 0 }
}

function fontWeight(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) return String(value)
  const weights: Record<string, string> = { ultraLight: "100", thin: "200", light: "300", regular: "400", medium: "500", semibold: "600", bold: "700", heavy: "800", black: "900" }
  return typeof value === "string" ? weights[value] ?? value : "inherit"
}

function fontFamilyForDesign(value: unknown): string | undefined {
  if (value === "serif") return "ui-serif, Georgia, serif"
  if (value === "rounded") return "ui-rounded, system-ui, sans-serif"
  if (value === "monospaced") return "ui-monospace, SFMono-Regular, Menlo, monospace"
  if (value === "default") return "system-ui, -apple-system, sans-serif"
  return undefined
}

// The percentages at which the browser gives San Francisco the widths of `Font.Width`.
function fontStretchForWidth(value: unknown): string | undefined {
  if (value === "compressed") return "48%"
  if (value === "condensed") return "60%"
  if (value === "standard") return "100%"
  if (value === "expanded") return "133%"
  return undefined
}

function blendMode(value: unknown): string {
  const aliases: Record<string, string> = { colorDodge: "color-dodge", colorBurn: "color-burn", softLight: "soft-light", hardLight: "hard-light", plusDarker: "darken", plusLighter: "plus-lighter" }
  return typeof value === "string" ? aliases[value] ?? value : "normal"
}

const htmlAttributeAliases: Readonly<Record<string, string>> = Object.freeze({
  allowFullScreen: "allowfullscreen",
  autoFocus: "autofocus",
  autoPlay: "autoplay",
  className: "class",
  contentEditable: "contenteditable",
  formNoValidate: "formnovalidate",
  htmlFor: "for",
  itemScope: "itemscope",
  noModule: "nomodule",
  noValidate: "novalidate",
  playsInline: "playsinline",
  readOnly: "readonly",
  spellCheck: "spellcheck",
  tabIndex: "tabindex",
  xlinkHref: "xlink:href",
  xmlLang: "xml:lang",
  xmlSpace: "xml:space",
  // SVG presentation attributes are kebab-case in the DOM; the view layer uses camelCase like React.
  strokeWidth: "stroke-width",
  strokeLinecap: "stroke-linecap",
  strokeLinejoin: "stroke-linejoin",
  fillRule: "fill-rule",
  clipRule: "clip-rule",
  vectorEffect: "vector-effect",
})

const booleanHtmlAttributes = new Set([
  "allowfullscreen", "async", "autofocus", "autoplay", "checked", "controls", "default", "defer",
  "disabled", "formnovalidate", "hidden", "inert", "ismap", "itemscope", "loop", "multiple", "muted",
  "nomodule", "novalidate", "open", "playsinline", "readonly", "required", "reversed", "selected",
])

/** dragenter minus dragleave per `.dropDestination` element, so its children do not toggle `isTargeted`. */
const dragDepth = new WeakMap<object, number>()
const enumeratedBooleanAttributes = new Set(["contenteditable", "draggable", "spellcheck", "translate"])

// DOM createElement/setAttribute validate names against the XML Name production.
const htmlNamePattern = /^(?:[:A-Z_a-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u02FF\u0370-\u037D\u037F-\u1FFF\u200C-\u200D\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD]|[\u{10000}-\u{EFFFF}])(?:[:A-Z_a-z\-.0-9\u00B7\u0300-\u036F\u203F-\u2040\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u02FF\u0370-\u037D\u037F-\u1FFF\u200C-\u200D\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD]|[\u{10000}-\u{EFFFF}])*$/u

export function assertHtmlName(value: string, kind: "tag" | "attribute"): string {
  if (!htmlNamePattern.test(value)) throw new TypeError(`Invalid HTML ${kind} name: ${JSON.stringify(value)}`)
  return value
}

export function htmlAttributeName(key: string): string {
  return Object.hasOwn(htmlAttributeAliases, key) ? htmlAttributeAliases[key] : key
}

export function isBooleanHtmlAttribute(name: string): boolean {
  return booleanHtmlAttributes.has(name.toLowerCase())
}

export function isEnumeratedBooleanAttribute(name: string): boolean {
  return enumeratedBooleanAttributes.has(name.toLowerCase())
}

const escapeNeeded = /[&<>"]/
const attributeEscapeNeeded = /[&<>"']/

export function escape(value: unknown): string {
  const text = String(value)
  // Most text and attribute values have nothing to escape; skip the four
  // full-string scans and their intermediate strings in that case.
  if (!escapeNeeded.test(text)) return text
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
}

/**
 * The tag of the box a frame or View-valued background/overlay draws: a
 * `<div>`, or the tag core asked for on a list row's outermost box (`<li>`),
 * marked with data-mun-tag so the reset sheet keeps its pixels.
 */
export function wrapperHost(modifier: ViewModifierNode): { readonly tag: string; readonly props: Record<string, string> } {
  const tag = modifier.wrapperTag
  return tag && tag !== "div" ? { tag, props: { "data-mun-tag": "div", ...layoutBox } } : { tag: "div", props: layoutBox }
}

/** Marks an element that only places its content, so its empty area takes no clicks (hit-testing.ts). */
export const layoutBox: Record<string, string> = { "data-mun-box": "" }

const transparent = /^(?:|transparent|#00000000)$/

/** Whether authored CSS gives a stack something to click or scroll. */
function drawsOrScrolls(style: Record<string, unknown>): boolean {
  const paint = style.background ?? style.backgroundColor ?? style["background-color"] ?? style.backgroundImage ?? style["background-image"]
    ?? style.overflow ?? style.overflowY ?? style["overflow-y"] ?? style.overflowX ?? style["overflow-x"]
  return paint !== undefined && paint !== null && paint !== "visible" && !transparent.test(String(paint))
}

/** Layers share the base View's size; decorative content must not size its grid. */
export function layerStyles(modifier: ViewModifierNode): { wrapper: Record<string, string>; layer: Record<string, string>; content?: Record<string, string> } {
  const proposal = modifier.arguments[2] as { width?: boolean; height?: boolean } | undefined
  return {
    wrapper: { display: "inline-grid", position: "relative", ...(proposal?.width ? { width: "100%" } : {}), ...(proposal?.height ? { height: "100%" } : {}) },
    // The layer rectangle never intercepts input; an overlay's own content does
    // (like SwiftUI hit testing), so a full-size decorative overlay cannot block the base.
    layer: { position: "absolute", inset: "0", display: "grid", "place-items": alignmentCSSPlace(modifier.arguments[1]), "pointer-events": "none" },
    ...(modifier.name === "overlay" ? { content: { "pointer-events": "var(--mun-hit-testing, auto)" } } : {}),
  }
}

/** A CSS radius for `.buttonBorderShape(_:)`; `initial` leaves the shape to the button style. */
function buttonBorderRadius(value: unknown): string {
  if (typeof value === "number") return `${Math.max(0, value)}px`
  return value === "capsule" ? "999px" : value === "circle" ? "50%" : value === "roundedRectangle" ? "6px" : "initial"
}

/** Room for the moved glyphs below (or above) them. In a line of raw HTML, `vertical-align` moves them. */
function baselineOffsetStyle(offset: number): Record<string, string> {
  return {
    "border-width": `${Math.max(0, -offset)}px 0px ${Math.max(0, offset)}px`,
    "border-style": "solid",
    "border-color": "transparent",
    "vertical-align": `${offset}px`,
  }
}

/** A line over the content that takes no space: inside the edge, or (`share` 2) centred on it. */
function outlineStyle(paint: unknown, width: unknown, share: 1 | 2): Record<string, string> {
  const line = layoutLength((width ?? 1) as Parameters<typeof layoutLength>[0]) ?? "1px"
  // hit-testing.ts sets the variable on a focused element, whose focus ring is an outline too.
  return { outline: `var(--mun-focus-ring, ${line} solid ${String(paint)})`, "outline-offset": `calc(${line} / -${share})` }
}

/**
 * A shape at a fixed ratio inside the offered size. `cqh` is the height of the frame around it, which
 * `planModifiers` makes a container; without one it is the viewport's, and the width alone decides.
 */
function shapeFitStyle(ratio: number): Record<string, string> {
  return { "aspect-ratio": String(ratio), width: `min(100%, calc(100cqh * ${ratio}))`, height: "auto", "place-self": "center" }
}

/** `planModifiers` says what casts the shadow: the glyphs, whatever is drawn, or (by default) the box. */
function shadowStyle(modifier: ViewModifierNode): Record<string, string> {
  const [color, radius, x, y, caster] = modifier.arguments
  // SwiftUI's radius is the deviation of the blur, and so is that of `drop-shadow()`. The other two take twice that.
  const blur = Math.max(0, finite(radius, 0)) * (caster === "drawing" ? 1 : 2)
  const shadow = `${finite(x, 0)}px ${finite(y, 0)}px ${blur}px ${String(color)}`
  return caster === "text" ? { "text-shadow": shadow }
    : caster === "drawing" ? { filter: `drop-shadow(${shadow})` }
    : { "box-shadow": shadow }
}

function addedBrightness(amount: number): string {
  const [first, second, third] = brightnessFactors(amount)
  // All three are always written, so any two values can be animated.
  return `brightness(${first}) contrast(${second}) brightness(${third})`
}

export function styleOf(modifier: ViewModifierNode, includeAnimationFallback = true): Record<string, string> {
  const value = modifier.arguments[0]
  let style: Record<string, string>
  switch (modifier.name) {
    case "padding": style = Object.fromEntries(Object.entries(paddingStyle(value, modifier.arguments[1])).map(([key, item]) => [cssPropertyName(key), item])); break
    case "margin": style = { margin: layoutLength(value) ?? "" }; break
    case "gap": style = { gap: layoutLength(value) ?? "" }; break
    case "font": {
      const font = String(value)
      // The `font` shorthand resets the digit style, so it comes second.
      style = font.endsWith(tabularDigitsMark) ? { font, "font-variant-numeric": "tabular-nums" } : { font }
      break
    }
    case "fontSize": style = { "font-size": layoutLength(value) ?? "" }; break
    case "bold": style = { "font-weight": value === false ? "normal" : "700" }; break
    case "fontWeight": style = { "font-weight": fontWeight(value) }; break
    case "fontDesign": style = { "font-family": fontFamilyForDesign(value) ?? "" }; break
    case "fontWidth": style = { "font-stretch": fontStretchForWidth(value) ?? "" }; break
    case "italic": style = { "font-style": value === false ? "normal" : "italic" }; break
    case "underline": style = value === false ? { "text-decoration-line": "none" } : { "text-decoration-line": "underline", "text-decoration-style": String(modifier.arguments[1] ?? "solid"), ...(modifier.arguments[2] ? { "text-decoration-color": String(modifier.arguments[2]) } : {}) }; break
    case "strikethrough": style = value === false ? { "text-decoration-line": "none" } : { "text-decoration-line": "line-through", "text-decoration-style": String(modifier.arguments[1] ?? "solid"), ...(modifier.arguments[2] ? { "text-decoration-color": String(modifier.arguments[2]) } : {}) }; break
    case "monospaced": style = value === false ? {} : { "font-family": "ui-monospace, SFMono-Regular, Menlo, monospace" }; break
    case "monospacedDigit": style = { "font-variant-numeric": "tabular-nums" }; break
    case "kerning": style = { "font-kerning": "normal", "letter-spacing": `${finite(value, 0)}px` }; break
    case "tracking": style = { "letter-spacing": `${finite(value, 0)}px` }; break
    case "baselineOffset": style = baselineOffsetStyle(finite(value, 0)); break
    // The spacing goes between the lines only: the box ends at the text of the first and last line.
    case "lineSpacing": style = { "line-height": `calc(1.2em + ${finite(value, 0)}px)`, "text-box": "trim-both text" }; break
    case "lineLimit": {
      const { least, most: lines } = lineLimits(value, modifier.arguments[1])
      // `overflow: hidden` would let a flex parent squash the clamped lines to
      // nothing; a limited Text keeps its line box height like SwiftUI's.
      style = lines ? { display: "-webkit-box", "-webkit-box-orient": "vertical", "-webkit-line-clamp": String(lines), overflow: "hidden", "min-height": least && least > 1 ? `${least}lh` : "min-content" } : { "-webkit-line-clamp": "unset" }
      break
    }
    case "minimumScaleFactor": style = textLayoutStyle(modifier.name, value); break
    case "multilineTextAlignment": {
      const alignment = value === "leading" ? "start" : value === "trailing" ? "end" : "center"
      // Placeholder text is justified; this keeps its last line in place.
      style = { "text-align": alignment, "text-align-last": alignment }
      break
    }
    case "truncationMode": style = textLayoutStyle(modifier.name, value); break
    case "textCase": style = { "text-transform": value === "uppercase" ? "uppercase" : value === "lowercase" ? "lowercase" : "none" }; break
    case "allowsTightening": style = textLayoutStyle(modifier.name, value); break
    case "foreground":
    case "foregroundStyle": {
      const foreground = String(value)
      const gradient = /^(?:repeating-)?(?:linear|radial|conic)-gradient\(/.test(foreground)
      style = { ...(gradient ? { "background-image": foreground, "background-clip": "text", "-webkit-background-clip": "text", color: "transparent" } : { color: foreground }), ...(modifier.arguments[1] !== undefined ? { "--mun-secondary-foreground": String(modifier.arguments[1]) } : {}), ...(modifier.arguments[2] !== undefined ? { "--mun-tertiary-foreground": String(modifier.arguments[2]) } : {}) }
      break
    }
    case "background": style = typeof value === "string" ? materialPaints.get(value) ?? { background: value, "background-position": alignmentCSSPosition(modifier.arguments[1]) } : {}; break
    case "opacity": {
      const opacity = typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1
      style = { opacity: String(opacity) }
      break
    }
    case "scaleEffect": {
      let x = 1
      let y = 1
      if (typeof value === "number" && Number.isFinite(value)) { x = value; y = value }
      else if (value && typeof value === "object") {
        const scale = value as { x?: unknown; y?: unknown; width?: unknown; height?: unknown }
        const rawX = Number(scale.x ?? scale.width ?? 1)
        const rawY = Number(scale.y ?? scale.height ?? 1)
        x = Number.isFinite(rawX) ? rawX : 1
        y = Number.isFinite(rawY) ? rawY : 1
      }
      // Keep transform components on separate CSS channels. This lets scale,
      // rotation and translation run with independent motion plans instead of
      // fighting over one monolithic `transform` string.
      style = {
        scale: x === y ? `${x}` : `${x} ${y}`,
        "transform-origin": alignmentCSSPosition(modifier.arguments[1]),
      }
      break
    }
    case "rotationEffect": {
      const degrees = typeof value === "number" && Number.isFinite(value) ? value : 0
      style = { rotate: `${degrees}deg`, "transform-origin": alignmentCSSPosition(modifier.arguments[1]) }
      break
    }
    case "offset": {
      const second = modifier.arguments[1]
      let x = 0
      let y = 0
      if (typeof value === "number") { x = value; y = typeof second === "number" ? second : 0 }
      else if (value && typeof value === "object") {
        const point = value as { x?: unknown; y?: unknown; width?: unknown; height?: unknown }
        x = Number(point.x ?? point.width ?? 0)
        y = Number(point.y ?? point.height ?? 0)
      }
      style = { translate: `${Number.isFinite(x) ? x : 0}px ${Number.isFinite(y) ? y : 0}px` }
      break
    }
    case "aspectRatio": {
      let ratio = typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined
      if (!ratio && value && typeof value === "object") {
        const size = value as { width?: unknown; height?: unknown }
        const width = finite(size.width, 0); const height = finite(size.height, 0)
        if (width > 0 && height > 0) ratio = width / height
      }
      if (modifier.arguments[2] === "shape") { style = shapeFitStyle(ratio ?? 1); break }
      style = { ...(ratio ? { "aspect-ratio": String(ratio) } : {}), "object-fit": modifier.arguments[1] === "fill" ? "cover" : "contain" }
      break
    }
    case "scaledToFit": style = { "object-fit": "contain", "max-width": "100%", "max-height": "100%" }; break
    case "scaledToFill": style = { "object-fit": "cover", width: "100%", height: "100%" }; break
    case "fixedSize": style = { ...(value !== false ? { width: "max-content", "max-width": "none" } : {}), ...(modifier.arguments[1] !== false ? { height: "max-content" } : {}) }; break
    case "layoutPriority": style = { "flex-shrink": String(2 ** -Math.max(-20, Math.min(20, finite(value, 0)))), "--mun-layout-priority": String(finite(value, 0)) }; break
    case "position": {
      const resolved = point(value, modifier.arguments[1])
      // `planModifiers` puts a frame that takes the offered space around it.
      style = { position: "relative", left: `${resolved.x}px`, top: `${resolved.y}px`, transform: "translate(-50%, -50%)" }
      break
    }
    case "zIndex": style = { "z-index": String(finite(value, 0)) }; break
    case "ignoresSafeArea": style = Object.fromEntries(Object.entries(ignoresSafeAreaStyle(modifier.arguments[1])).map(([key, item]) => [cssPropertyName(key), item])); break
    case "safeAreaPadding": style = Object.fromEntries(Object.entries(safeAreaPaddingStyle(value, modifier.arguments[1])).map(([key, item]) => [cssPropertyName(key), item])); break
    case "gridCellColumns": style = { "grid-column": `span ${Math.max(1, Math.floor(finite(value, 1)))}` }; break
    case "gridCellUnsizedAxes": style = { ...(value === "horizontal" || value === "all" ? { "min-width": "0", width: "auto" } : {}), ...(value === "vertical" || value === "all" ? { "min-height": "0", height: "auto" } : {}) }; break
    case "gridCellAnchor": style = { "place-self": alignmentCSSPlace(value) }; break
    case "gridColumnAlignment": style = { "justify-self": value === "leading" ? "start" : value === "trailing" ? "end" : "center" }; break
    case "transformEffect": {
      const t = value && typeof value === "object" ? value as { a?: unknown; b?: unknown; c?: unknown; d?: unknown; tx?: unknown; ty?: unknown } : {}
      style = { transform: `matrix(${finite(t.a, 1)}, ${finite(t.b, 0)}, ${finite(t.c, 0)}, ${finite(t.d, 1)}, ${finite(t.tx, 0)}, ${finite(t.ty, 0)})` }
      break
    }
    case "projectionEffect": style = { transform: typeof value === "string" ? value : Array.isArray(value) && value.length === 16 ? `matrix3d(${value.map(item => finite(item, 0)).join(",")})` : "" }; break
    case "rotation3DEffect": {
      const axis = modifier.arguments[1] && typeof modifier.arguments[1] === "object" ? modifier.arguments[1] as { x?: unknown; y?: unknown; z?: unknown } : {}
      const perspective = finite(modifier.arguments[4], 1)
      const extent = finite(modifier.arguments[5], NaN)
      const distance = Number.isFinite(extent)
        ? `${Math.max(1, extent / perspective)}px`
        : `max(1px, calc(var(${rotationExtent}, 1000px) / ${perspective}))`
      const anchor = alignmentCSSPosition(modifier.arguments[2], "center center")
      const depth = finite(modifier.arguments[3], 0)
      style = { transform: `${perspective > 0 ? `perspective(${distance}) ` : ""}rotate3d(${finite(axis.x, 0)}, ${finite(axis.y, 0)}, ${finite(axis.z, 1)}, ${finite(value, 0)}deg)`, "transform-origin": depth ? `${anchor === "center" ? "center center" : anchor} ${depth}px` : anchor }
      break
    }
    case "contentShape": style = { ...(modifier.props as { style?: Record<string, string> } | null | undefined)?.style }; break
    case "mask": {
      const props = modifier.props && typeof modifier.props === "object" && "style" in modifier.props ? (modifier.props as { style?: unknown }).style : undefined
      style = props && typeof props === "object" ? Object.fromEntries(Object.entries(props as Record<string, unknown>).map(([key, item]) => [cssPropertyName(key), String(item)])) : {}
      break
    }
    case "clipShape": {
      const props = modifier.props && typeof modifier.props === "object" && "style" in modifier.props ? (modifier.props as { style?: unknown }).style : undefined
      style = props && typeof props === "object" ? Object.fromEntries(Object.entries(props as Record<string, unknown>).map(([key, item]) => [cssPropertyName(key), String(item)])) : {}
      break
    }
    case "fill": style = materialPaints.get(String(value)) ?? { background: String(value) }; break
    // An outline takes no space and follows the corner radius, so it can lie half outside the shape.
    case "stroke": style = { background: "transparent", ...outlineStyle(value, modifier.arguments[1], 2) }; break
    case "strokeBorder": style = { background: "transparent", border: `${layoutLength(modifier.arguments[1] ?? 1) ?? "1px"} solid ${String(value)}`, "box-sizing": "border-box" }; break
    case "clipped": style = { overflow: "hidden" }; break
    case "cornerRadius": // `overflow` would stop a ScrollView from scrolling and let a flex parent squash the View.
      style = { "border-radius": layoutLength(value) ?? "", contain: "paint" }; break
    case "resizable": style = { width: "100%", height: "100%" }; break
    case "border": style = outlineStyle(value, modifier.arguments[1], 1); break
    case "shadow": style = shadowStyle(modifier); break
    case "blur": style = { filter: `blur(${Math.max(0, finite(value, 0))}px)` }; break
    case "brightness": style = { filter: addedBrightness(finite(value, 0)) }; break
    case "contrast": style = { filter: `contrast(${Math.max(0, finite(value, 1))})` }; break
    case "saturation": style = { filter: `saturate(${Math.max(0, finite(value, 1))})` }; break
    case "grayscale": style = { filter: `grayscale(${Math.max(0, Math.min(1, finite(value, 0)))})` }; break
    case "hueRotation": style = { filter: `hue-rotate(${finite(value, 0)}deg)` }; break
    case "colorInvert": style = { filter: "invert(1)" }; break
    case "colorMultiply": style = colorMultiplyStyle(value); break
    case "blendMode": style = { "mix-blend-mode": blendMode(value) }; break
    case "compositingGroup": style = { isolation: "isolate" }; break
    case "drawingGroup": style = { isolation: "isolate", contain: "paint", ...(value === true ? { background: "Canvas" } : {}) }; break
    case "luminanceToAlpha": style = { filter: "var(--mun-luminance-filter, brightness(1))", "--mun-luminance-to-alpha": "1" }; break
    case "tint": style = value == null ? { "accent-color": "auto", "--mun-tint": "initial" } : { "accent-color": String(value), "--mun-tint": String(value) }; break
    case "backgroundStyle": style = { "--mun-background-style": String(value), background: String(value) }; break
    case "dynamicTypeSize": style = textLayoutStyle(modifier.name, value); break
    case "hidden": style = { visibility: "hidden" }; break
    case "allowsHitTesting": // `true` changes nothing, as in SwiftUI: an empty area stays empty.
      style = value === false ? { "pointer-events": "none", "--mun-hit-testing": "none" } : {}; break
    case "pointerStyle": { const cursor = pointerStyleCursor(value); style = cursor === undefined ? {} : { cursor }; break }
    case "preferredColorScheme": style = value === "light" || value === "dark" ? { "color-scheme": String(value) } : { "color-scheme": "inherit" }; break
    case "controlSize": style = { "--mun-control-size": String(value) }; break
    case "buttonBorderShape": style = { "--mun-button-border-shape": buttonBorderRadius(value) }; break
    case "textSelection": { const select = value === "disabled" ? "none" : "text"; style = { "-webkit-user-select": select, "user-select": select }; break }
    case "imageScale": style = { "--mun-image-scale": value === "small" ? "0.8" : value === "large" ? "1.28" : "1" }; break
    case "buttonStyle": style = { "--mun-button-style": String(value) }; break
    case "toggleStyle": style = { "--mun-toggle-style": String(value) }; break
    case "pickerStyle": style = { "--mun-picker-style": String(value) }; break
    case "formStyle": style = { "--mun-form-style": String(value) }; break
    case "textFieldStyle": style = { "--mun-text-field-style": String(value) }; break
    case "textEditorStyle": style = { "--mun-text-editor-style": String(value) }; break
    case "listStyle": style = { "--mun-list-style": String(value) }; break
    case "labelStyle": style = { "--mun-label-style": String(value) }; break
    case "progressViewStyle": style = { "--mun-progress-view-style": String(value) }; break
    case "scrollDisabled": style = value === true ? { overflow: "hidden" } : {}; break
    case "scrollIndicators": style = value === "hidden" ? { "scrollbar-width": "none", "--mun-scroll-indicators": "hidden" } : { "--mun-scroll-indicators": String(value) }; break
    case "scrollBounceBehavior": {
      const axes = modifier.arguments[1] ?? "all"
      const behavior = value === "basedOnSize" || value === "always" ? "auto" : "none"
      style = { ...(axes === "all" || axes === "horizontal" ? { "overscroll-behavior-x": `var(--mun-scroll-bounce-x, ${behavior})` } : {}), ...(axes === "all" || axes === "vertical" ? { "overscroll-behavior-y": `var(--mun-scroll-bounce-y, ${behavior})` } : {}) }
      break
    }
    case "scrollClipDisabled": style = value === false ? {} : { overflow: "visible" }; break
    case "scrollDismissesKeyboard": style = { "--mun-scroll-dismisses-keyboard": String(value) }; break
    case "listRowInsets": style = Object.fromEntries(Object.entries(paddingStyle(value, modifier.arguments[1])).map(([key, item]) => [cssPropertyName(key), item])); break
    case "listRowBackground": style = typeof value === "string" ? { background: value } : {}; break
    case "listRowSeparator": style = value === "hidden" ? { "border-block-style": "none" } : value === "visible" ? { "border-block-style": "solid" } : {}; break
    case "listSectionSeparator": style = value === "hidden" ? { "border-block-style": "none" } : value === "visible" ? { "border-block-style": "solid" } : {}; break
    case "symbolRenderingMode": style = { "--mun-symbol-rendering-mode": value == null ? "automatic" : String(value) }; break
    case "symbolVariant": style = { "--mun-symbol-variant": String(value) }; break
    case "continuousCorners": {
      const smoothing = typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : APPLE_CONTINUOUS_CORNER_SMOOTHING
      style = { "corner-shape": "squircle", "--mun-corner-style": "continuous", "--mun-corner-smoothing": String(smoothing), "--mun-corner-preserve-smoothing": "1" }
      break
    }
    case "frame": {
      style = Object.fromEntries(Object.entries(frameStyle(value && typeof value === "object" ? value : {}, modifier.arguments[1]))
        .map(([key, item]) => [cssPropertyName(key), item ?? ""]))
      break
    }
    case "style": style = typeof value === "object" && value !== null
      ? normalizedStyle(value as Record<string, unknown>)
      : {}
      // The children of a stack do not inherit pointer-events, so an authored value reaches them this way.
      if (style["pointer-events"] === "none" || style["pointer-events"] === "auto") style["--mun-hit-testing"] ??= style["pointer-events"]
      break
    case "animation": {
      const animationStyle = includeAnimationFallback ? animationCSSStyle(value as Animation | null) : undefined
      style = animationStyle ? Object.fromEntries(Object.entries(animationStyle).map(([key, item]) => [cssPropertyName(key), item])) : {}
      break
    }
    default: style = {}
  }
  const transaction = currentRenderTransaction()
  if (includeAnimationFallback && swiftUIAnimatableModifierNames.has(modifier.name) && !transaction.disablesAnimations && transaction.animation) {
    const animationStyle = animationCSSStyle(transaction.animation)
    if (animationStyle) style = { ...style, ...Object.fromEntries(Object.entries(animationStyle).map(([key, item]) => [cssPropertyName(key), item])) }
  }
  return style
}

const longPresses = new WeakMap<object, unknown>()
const longPressFallbackKey = {}

export function propsOf(modifier: ViewModifierNode): Record<string, unknown> {
  const [value] = modifier.arguments
  switch (modifier.name) {
    case "redacted": return value === "placeholder" ? { "data-mun-redaction": "placeholder" } : {}
    case "unredacted": return { "data-mun-redaction": "none" }
    case "symbolRenderingMode": return symbolRenderingProps(value)
    case "controlSize": case "buttonStyle": case "toggleStyle": case "pickerStyle":
    case "formStyle": case "textFieldStyle": case "textEditorStyle": case "listStyle": case "labelStyle": case "progressViewStyle":
      return controlStyleProps(modifier.name, value)
    case "rotation3DEffect":
      return finite(modifier.arguments[4], 1) > 0 && !Number.isFinite(modifier.arguments[5])
        ? { "data-mun-transformable": true, ref: observeRotationExtent }
        : { "data-mun-transformable": true }
    case "scaleEffect": case "rotationEffect": case "offset": case "transformEffect": case "projectionEffect":
      return { "data-mun-transformable": true }
    case "background": case "backgroundStyle":
      return typeof value === "object" && modifier.name === "background" || value == null || transparent.test(String(value)) ? {} : { "data-mun-hit": "" }
    case "fill": return transparent.test(String(value)) ? layoutBox : {}
    case "style": return value && typeof value === "object" && drawsOrScrolls(value as Record<string, unknown>) ? { "data-mun-hit": "" } : {}
    case "contentShape": {
      const path = (modifier.props as { style?: Record<string, unknown> } | null | undefined)?.style?.["--mun-content-shape"]
      return path === undefined ? {} : { "data-mun-hit": path === "inset(0)" ? "" : "shape" }
    }
    case "scrollBounceBehavior": return { "data-mun-scroll-bounce": String(value), "data-mun-scroll-bounce-axes": String(modifier.arguments[1] ?? "all") }
    case "buttonBorderShape": return { "data-mun-button-border-shape": true }
    case "imageScale": return { "data-mun-image-scale": String(value) }
    case "className": return { class: classNameOf(value) }
    case "elementRef": return { ref: value }
    case "keyframeAnimation": {
      const ref = modifier.arguments[2] === false ? undefined : keyframeAnimationRef(value, modifier.arguments[1])
      return ref ? { ref } : {}
    }
    case "withProps": {
      const props = value && typeof value === "object" ? value as Record<string, unknown> : {}
      if (Object.prototype.hasOwnProperty.call(props, "unsafeHTML")) throw new TypeError("unsafeHTML must be supplied to Element, not withProps")
      return props
    }
    case "id": return { "data-mun-id": String(value) }
    case "matchedGeometryEffect": noteMatchedGeometry(); return { "data-mun-matched-geometry": String(value) }
    case "disabled": return value === true ? { disabled: true, inert: true, "aria-disabled": true } : { disabled: false, inert: false, "aria-disabled": false }
    case "onTapGesture": {
      const count = typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : 1
      const action = modifier.arguments[1]
      if (typeof action !== "function") return {}
      if (count === 1) return { onClick: action }
      if (count === 2) return { onDoubleClick: action }
      return { onClick(event: { detail?: number }) { if (event?.detail === count) action() } }
    }
    case "onLongPressGesture": {
      const duration = Math.max(0, finite(value, 0.5)) * 1000
      const distance = Math.max(0, finite(modifier.arguments[1], 10))
      const action = modifier.arguments[2]
      const changed = modifier.arguments[3]
      if (typeof action !== "function") return {}
      // The press outlives the handler closures: any state write during the
      // press (including the action itself) re-renders and replaces them. Keep
      // the press on the element so a new render continues the same gesture.
      type Press = { timer?: ReturnType<typeof setTimeout>; originX: number; originY: number; active: boolean; recognized: boolean; changed?: unknown }
      const pressOf = (element: unknown): Press => {
        const key = (element && typeof element === "object" ? element : longPressFallbackKey) as object
        let press = longPresses.get(key) as Press | undefined
        if (!press) longPresses.set(key, press = { originX: 0, originY: 0, active: false, recognized: false })
        press.changed = changed
        return press
      }
      const clear = (press: Press) => {
        if (press.timer !== undefined) clearTimeout(press.timer)
        press.timer = undefined
        if (press.active && typeof press.changed === "function") press.changed(false)
        press.active = false
      }
      const cancel = function (this: unknown) { clear(pressOf(this)) }
      return {
        onPointerDown(this: unknown, event: { clientX?: number; clientY?: number }) {
          const press = pressOf(this)
          clear(press); press.active = true; press.recognized = false
          press.originX = finite(event?.clientX, 0); press.originY = finite(event?.clientY, 0)
          if (typeof changed === "function") changed(true)
          press.timer = setTimeout(() => { press.timer = undefined; press.recognized = true; action() }, duration)
        },
        // Releasing after a recognized long press still produces a browser
        // click. SwiftUI does not also report a tap for that touch.
        onClickCapture(this: unknown, event: { stopImmediatePropagation?: () => void; preventDefault?: () => void }) {
          const press = pressOf(this)
          if (!press.recognized) return
          press.recognized = false
          event?.stopImmediatePropagation?.()
          event?.preventDefault?.()
        },
        onPointerMove(this: unknown, event: { clientX?: number; clientY?: number }) {
          const press = pressOf(this)
          if (!press.active) return
          const dx = finite(event?.clientX, press.originX) - press.originX; const dy = finite(event?.clientY, press.originY) - press.originY
          if (Math.hypot(dx, dy) > distance) clear(press)
        },
        onPointerUp: cancel,
        onPointerCancel: cancel,
        onPointerLeave: cancel,
      }
    }
    case "onHover": return typeof value === "function" ? { onPointerEnter() { value(true) }, onPointerLeave() { value(false) } } : {}
    case "onSubmit": {
      if (typeof value !== "function") return {}
      return {
        onSubmit(event: { preventDefault?: () => void }) { event?.preventDefault?.(); value() },
        // A TextField is a bare input, and browsers only dispatch `submit` for
        // inputs owned by a form. Return in a single-line field is SwiftUI's
        // submit trigger, so handle it here; a field inside a form keeps the
        // browser's implicit submission and is not reported twice.
        onKeyDown(event: { key?: string; isComposing?: boolean; defaultPrevented?: boolean; shiftKey?: boolean; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; target?: unknown }) {
          if (event?.key !== "Enter" || event.isComposing || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
          const target = event.target as { localName?: string; type?: string; form?: unknown } | null | undefined
          if (target?.localName !== "input" || target.form) return
          if (/^(?:button|submit|reset|checkbox|radio|file|image|color|range)$/.test(String(target.type ?? "text"))) return
          // Consumed: a dialog's default button must not also fire.
          ;(event as { preventDefault?: () => void }).preventDefault?.()
          value()
        },
      }
    }
    case "focusable": {
      const changed = modifier.arguments[1]
      return value === false ? { tabIndex: -1 } : { tabIndex: 0, ...(typeof changed === "function" ? { onFocus() { changed(true) }, onBlur() { changed(false) } } : {}) }
    }
    case "draggable": return {
      draggable: true,
      onDragStart(event: { stopPropagation?: () => void; dataTransfer?: { setData?: (type: string, value: string) => void } }) {
        let serialized: string
        try { serialized = typeof value === "string" ? value : JSON.stringify(value) } catch { serialized = String(value) }
        // The innermost draggable owns the drag; an outer one must not overwrite its payload.
        event?.stopPropagation?.()
        event?.dataTransfer?.setData?.("application/x-mun+json", serialized)
        event?.dataTransfer?.setData?.("text/plain", serialized)
      },
    }
    case "dropDestination": {
      // SwiftUI semantics: the innermost destination under the pointer owns the drag (an outer one
      // is neither targeted nor handed the drop), and moving over the destination's own children
      // does not flicker `isTargeted` (enter/leave are counted per element).
      const action = modifier.arguments[1]
      const targeted = modifier.arguments[2]
      if (typeof action !== "function") return {}
      const report = (value: boolean) => { if (typeof targeted === "function") targeted(value) }
      type DragEventLike = { preventDefault?: () => void; stopPropagation?: () => void; currentTarget?: object | null }
      const step = (event: DragEventLike, delta: number) => {
        const element = event?.currentTarget
        if (!element) { report(delta > 0); return }
        const before = dragDepth.get(element) ?? 0
        const after = Math.max(0, before + delta)
        dragDepth.set(element, after)
        if (before === 0 && after > 0) report(true)
        if (before > 0 && after === 0) report(false)
      }
      return {
        onDragEnter(event: DragEventLike) { event?.preventDefault?.(); event?.stopPropagation?.(); step(event, 1) },
        onDragOver(event: DragEventLike) { event?.preventDefault?.(); event?.stopPropagation?.() },
        onDragLeave(event: DragEventLike) { event?.stopPropagation?.(); step(event, -1) },
        onDrop(event: DragEventLike & { clientX?: number; clientY?: number; dataTransfer?: { getData?: (type: string) => string } }) {
          event?.preventDefault?.(); event?.stopPropagation?.()
          if (event?.currentTarget) dragDepth.set(event.currentTarget, 0)
          report(false)
          const raw = event?.dataTransfer?.getData?.("application/x-mun+json") || event?.dataTransfer?.getData?.("text/plain") || ""
          let item: unknown = raw
          // A String destination keeps "123" or "true" as text.
          if (modifier.arguments[0] !== String) try { item = JSON.parse(raw) } catch {}
          // SwiftUI reports the location in the destination's own coordinate space.
          const box = (event?.currentTarget as { getBoundingClientRect?: () => { left: number; top: number } } | null | undefined)?.getBoundingClientRect?.()
          action([item], { x: finite(event?.clientX, 0) - (box?.left ?? 0), y: finite(event?.clientY, 0) - (box?.top ?? 0) })
        },
      }
    }
    case "scrollDismissesKeyboard": return value === "never" ? {} : { onScroll(event: { currentTarget?: Element }) {
      const target = event?.currentTarget
      const active = target?.ownerDocument.activeElement as HTMLElement | null | undefined
      if (active && target?.contains(active) && (active.matches("input,textarea") || active.isContentEditable)) active.blur()
    } }
    case "accessibilityLabel": return { "aria-label": String(value) }
    case "accessibilityHint": return { "aria-description": String(value) }
    case "accessibilityValue": return { "aria-valuetext": String(value) }
    case "accessibilityHidden": return { "aria-hidden": Boolean(value) }
    // SwiftUI: "uniquely identifies the element"; also the id .accessibilityControls refers to.
    case "accessibilityIdentifier": return { "data-accessibility-id": String(value), id: String(value) }
    // Resolved by core when the modifier was applied.
    case "textContentType": case "keyboardType": case "autocorrectionDisabled":
    case "textInputAutocapitalization": case "submitLabel": case "fieldName":
    case "accessibilityAddTraits": case "accessibilityRemoveTraits": return { ...(modifier.props ?? {}) } as Record<string, unknown>
    case "accessibilityExpanded": return { "aria-expanded": value ? "true" : "false" }
    case "accessibilityHasPopup": return { "aria-haspopup": value === false || value == null ? null : value === true ? "true" : String(value) }
    case "accessibilityControls": return { "aria-controls": value == null ? null : String(value) }
    case "help": return { title: value == null ? null : String(value) }
    // The heading and landmark tags are set by core (graph/semantic-tags.ts) on the host itself.
    case "accessibilityHeading": return {}
    case "accessibilityContainer": return value === "note" || value === "group" ? { role: value } : {}
    case "accessibilityLiveRegion": return { role: value === "assertive" ? "alert" : value === "polite" ? "status" : null }
    case "keyboardShortcut": return { "data-mun-action": value === "cancelAction" ? "cancel" : "default" }
    case "accessibilitySortPriority": return { "data-accessibility-sort-priority": String(finite(value, 0)) }
    case "accessibilityElement": return { role: value === "contain" ? "group" : undefined, "data-accessibility-children": String(value ?? "ignore") }
    case "accessibilityAction": return typeof modifier.arguments[1] === "function" ? { "data-accessibility-action": String(value), onClick: modifier.arguments[1] } : {}
    default: return {}
  }
}

export function styleText(value: Record<string, string>): string {
  let result = ""
  for (const key in value) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) continue
    const item = value[key]
    if (item === "undefined" || item === "") continue
    result = result ? `${result};${key}:${item}` : `${key}:${item}`
  }
  return result
}

// Property names come from a small, fixed vocabulary; memoize the kebab-case form.
const cssPropertyNames = new Map<string, string>()

export function cssPropertyName(value: string): string {
  const cached = cssPropertyNames.get(value)
  if (cached !== undefined) return cached
  const name = value.startsWith("--") ? value : value.replace(/[A-Z]/g, character => `-${character.toLowerCase()}`)
  if (cssPropertyNames.size < 4096) cssPropertyNames.set(value, name)
  return name
}

function normalizedStyle(value: Record<string, unknown>): Record<string, string> {
  const result: Record<string, string> = Object.create(null)
  for (const key of Object.keys(value)) {
    const item = value[key]
    if (item === undefined || item === null) continue
    result[cssPropertyName(key)] = String(item)
  }
  return result
}

export function styleAttribute(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null) return typeof value === "string" ? value : undefined
  return styleText(normalizedStyle(value as Record<string, unknown>))
}

/** Modifier props for one element: native-normalized, with a requested input type applied only where it fits. */
export function modifierElementProps(props: Record<string, unknown>, localName: string, currentType: string | null | undefined): Record<string, unknown> {
  return localName.includes("-") ? props : resolveTextType(nativeElementProps(props), localName, currentType)
}

export function nativeElementProps(props: Record<string, unknown>): Record<string, unknown> {
  try {
    const normalized: Record<string, unknown> = {}
    for (const key of Reflect.ownKeys(props)) {
      if (typeof key !== "string") continue
      const descriptor = Object.getOwnPropertyDescriptor(props, key)
      if (!descriptor || !("value" in descriptor)) continue
      const value = descriptor.value
      const primitive = value === undefined || value === null || typeof value === "string" || typeof value === "boolean"
        || (typeof value === "number" && Number.isFinite(value))
      if (primitive
        || (key === "style" && typeof value === "object" && value !== null)
        || (key === "ref" && (typeof value === "object" || typeof value === "function"))
        || (isEventPropName(key) && typeof value === "function")) {
        Object.defineProperty(normalized, key, { ...descriptor, configurable: true })
      }
    }
    return normalized
  } catch {
    return {}
  }
}

export function escapeAttribute(value: unknown): string {
  const text = String(value)
  if (!attributeEscapeNeeded.test(text)) return text
  return escape(text).replaceAll("'", "&#39;")
}

export function normalizedTextAreaValue(value: unknown): string {
  return String(value).replace(/\r\n?/g, "\n")
}

export const rawTextHtmlElements = new Set(["script", "style"])

export function normalizedRawTextValue(tag: string, value: unknown): string {
  const lowerTag = tag.toLowerCase()
  const text = String(value).replace(/\r\n?/g, "\n").replaceAll("\0", "\uFFFD")
  if (new RegExp(`</${lowerTag}`, "i").test(text)) {
    throw new TypeError(`<${lowerTag}> text cannot contain its HTML closing-tag sequence`)
  }
  return text
}

export function domContentContainer(element: Element): Element | DocumentFragment {
  const candidate = element as Element & { readonly content?: DocumentFragment }
  return element.namespaceURI === "http://www.w3.org/1999/xhtml"
    && element.localName.toLowerCase() === "template"
    && candidate.content?.nodeType === 11
    ? candidate.content
    : element
}

export const validTableChildElements = new Set(["caption", "colgroup", "thead", "tbody", "tfoot", "script", "template"])

export const voidHtmlElements = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"])

export interface DomRenderContext {
  readonly document: Document
  readonly experimentalResidentCompute?: boolean
  readonly states: Map<string, { readonly host: unknown; readonly value: Record<string, unknown>; readonly generation?: number }>
  readonly visitedStateIdentities: Set<string>
  /** Measured GeometryReader frames by stable reader key (view identity). */
  readonly geometries: Map<string, GeometryProxy>
  /** Live and candidate GeometryReader wrappers -> reader key. */
  readonly geometryKeys: WeakMap<Element, string>
  /** View boundary stack (outermost first) that rendered each GeometryReader. */
  readonly geometryOwners: Map<string, readonly string[]>
  hydrationProps: WeakMap<Element, Record<string, unknown> | null | undefined>
  readonly domProps: WeakMap<Element, Record<string, unknown>>
  readonly eventListeners: WeakMap<Element, Map<string, EventListener>>
  eventTargetCount: number
  readonly domKeys: WeakMap<Node, string | number | undefined>
  /** What each skippable collection row last rendered. Any other writer must drop the entry. */
  /** Hydrated rows not yet activated (see lazy-rows.ts), and the events that activate them. */
  lazyHydratedRows?: WeakMap<Element, import("./lazy-rows.js").LazyHydratedRow>
  lazyRowEvents?: Set<string>
  /** True while the first render of an empty container builds its detached tree. */
  initialMount?: boolean
  rowMemos: WeakMap<Node, { readonly item: unknown; readonly values: readonly unknown[] }>
  /** Keys and memo values each split collection last computed, by owner and identity. */
  readonly splitRows: Map<string, SplitCollectionRows>
  /** The row nodes each split collection last patched, valid while `rowMemoGeneration` is unchanged. */
  readonly splitNodes: Map<string, { readonly generation: number; readonly nodes: readonly Node[] }>
  /** Bumped whenever remembered rows may have been written by anything but HostPatch. */
  rowMemoGeneration: number
  /** Parents that have ever owned a keyed direct child in this mount. */
  readonly keyedParents: WeakSet<Node>
  hasDomKeys: boolean
  readonly domTags: WeakMap<Element, string>
  readonly lazyRanges: Map<string, LazyViewRange>
  readonly lazyMeasurements: Map<string, number>
  readonly lazySizeIndexes: Map<string, LazyMeasurementIndex>
  readonly lazyItemMetadata: WeakMap<Element, { readonly key: string; readonly index: number }>
  readonly lazyNodes: Map<string, LazyViewNode>
  /** View boundary stack (outermost first) that rendered each lazy container. */
  readonly lazyOwners: Map<string, readonly string[]>
  readonly preservedLazyStatePrefixes: Map<string, Set<string>>
  readonly visitedLazyIdentities: Set<string>
  readonly lazyKeys: WeakMap<Node, string>
  geometryIndex: number
  hasRefs: boolean
  /** Elements whose currently remembered DOM props contain a non-null ref. */
  readonly refElements: Set<Element>
  /** The container's HTML as the server wrote it, while the first pass hydrates it. */
  serverHTML?: string
  hydrating: boolean
  /** SSR state payload adopter, present only until the first render completes. */
  stateAdopter?: { adopt(name: string, state: Record<string, unknown>): void }
  /** Live SSR nodes tentatively reused by the speculative hydration pass. */
  hydrationLiveNodes?: WeakSet<Node>
  stagingEvents: boolean
  stagingProps: boolean
  activeTransaction?: Transaction
}

// Raw markup is a web-only escape hatch. Restrict host contexts to ordinary
// HTML containers; form controls, table/select syntax, SVG and raw-text elements
// have parser-specific ownership and cannot safely share this contract.
const unsafeHtmlHosts = new Set(['div', 'span', 'section', 'article', 'aside', 'main', 'header', 'footer', 'nav', 'blockquote', 'figure', 'figcaption'])
export function validateUnsafeHTML(tag: string, props: Record<string, unknown> | null | undefined, childCount: number): string | undefined {
  const value = props?.unsafeHTML
  if (value == null) return undefined
  if (typeof value !== 'string') throw new TypeError('unsafeHTML must be a string')
  if (childCount) throw new TypeError('unsafeHTML cannot be combined with children')
  if (!unsafeHtmlHosts.has(tag.toLowerCase())) throw new TypeError('unsafeHTML is not supported on this element')
  return value
}

export function safeBoundingRect(element: Element): DOMRect | undefined {
  try { return element.getBoundingClientRect() } catch { return undefined }
}
