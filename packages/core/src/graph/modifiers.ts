import { applyEnvironment } from "../observation.js"
import { focusedSceneValueView } from "../focused-scene.js"
import "../all-features.js"
import { withModifierFeature } from "../deferred-modifiers.js"
import { dialogModifiers, inputModifiers } from "../modifier-features.js"
import type { BindingRef } from "../state.js"
import { lifecycleView, type TaskSignal } from "../lifecycle.js"
import type { HoverPhase, KeyPressPhase } from "../input-events.js"
import { Animation } from "../animation.js"
import type { FrameOptions } from "../layout.js"
import { Transition } from "../transition.js"
import type { ContentTransition } from "../content-transition.js"
import { matchedGeometryKey, type Namespace } from "../identity.js"
import type { MunStyleProperties } from "../html.js"
import { APPLE_CONTINUOUS_CORNER_SMOOTHING } from "../corner-smoothing.js"
import { Font, Color, LinearGradient, shapeStyleCss, type ShapeStyle } from "../style.js"
import { fillCirclePath, isTrimmedCircle, strokeCirclePath, trimCircle, type StrokeStyle } from "./circle-path.js"
import { arrayCheck, snapshotArrayValues } from "./arrays.js"
import { foldTraits, traitList, traitProps } from "./accessibility-traits.js"
import { memberName } from "./semantic-tags.js"
import { frameProposal } from "./proposal.js"
import { resolveBuilderInput } from "./initializers.js"
import { isViewNode, viewElement, viewFragment } from "./nodes.js"
import type { AxisSet, ClassValue, ContentModifier, Length, ModifiableViewNode, Modifiers, OffsetValue, ScaleEffectValue, ViewGraphChild, ViewGraphValue, ViewModifierNode, ViewNode } from "./types.js"

const decoratedNodes = new WeakMap<object, ModifiableViewNode>()

/**
 * `.overlay { }`, `.overlay(alignment: .top) { }`, `.background { }` and
 * `.mask { }` reach the runtime as a ViewBuilder closure in the first, second
 * or (after a defaulted leading slot) third position. Returns its resolved
 * content and the alignment found beside it; undefined for a plain value call.
 */
function builderLayer(arguments_: readonly unknown[]): { readonly content: unknown; readonly alignment: unknown } | undefined {
  const builder = arguments_.find(value => typeof value === "function")
  if (builder === undefined) return undefined
  const views = resolveBuilderInput(builder)
  return {
    content: views.length === 1 ? views[0] : viewFragment(views),
    alignment: arguments_.find(value => typeof value === "string") ?? "center",
  }
}

function namedTransition(name: string): Transition | undefined {
  switch (name) {
    case "identity": return Transition.identity
    case "opacity": return Transition.opacity
    case "scale": return Transition.scale()
    case "blur": return Transition.blur()
    case "slide": return Transition.slide
    default: return undefined
  }
}

/**
 * `Color` and gradients are Views in SwiftUI: they fill the space they are
 * offered. This is the View a ShapeStyle becomes when it is used as one
 * (`Color.red.frame(...)`, `ZStack { Color.black; ... }`, layer content).
 */
export function shapeStyleView(style: Color | LinearGradient): ModifiableViewNode {
  const background = shapeStyleCss(style)
  // `Color.clear` draws nothing, so it takes no clicks either.
  return viewElement("div", { "data-mun": "Color", ...(background === Color.clear.value ? { "data-mun-box": "" } : {}), style: { background, placeSelf: "stretch", minWidth: 0, minHeight: 0 } }, [])
}

export function isShapeStyleValue(value: unknown): value is Color | LinearGradient {
  if (typeof value !== "object" || value === null) return false
  // Graph boundaries receive arbitrary values; a revoked proxy throws on `instanceof`.
  try { return value instanceof Color || value instanceof LinearGradient } catch { return false }
}

/** A ShapeStyle used as layer content fills the layer. */
function layerView(content: unknown): unknown {
  return isShapeStyleValue(content) ? shapeStyleView(content) : content
}

// On a fresh object, assigning an enumerable data property is equivalent to
// defining it once the object is frozen; "__proto__" must still be defined.
function copyDescriptor(clone: Record<PropertyKey, unknown>, key: PropertyKey, descriptor: PropertyDescriptor, value: unknown): void {
  if (descriptor.enumerable && key !== "__proto__") clone[key as string] = value
  else Object.defineProperty(clone, key, { ...descriptor, value })
}

export function snapshotStyleRecord(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value
  const array = arrayCheck(value)
  if (array === true) return value
  if (array === undefined) return Object.freeze({})
  try {
    const prototype = Object.getPrototypeOf(value)
    if (prototype !== Object.prototype && prototype !== null) return Object.freeze({})
    const clone = Object.create(prototype) as Record<PropertyKey, unknown>
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string") continue
      const descriptor = Object.getOwnPropertyDescriptor(value, key)
      if (!descriptor || !("value" in descriptor)) continue
      const item = descriptor.value
      if (item !== undefined && typeof item !== "string" && (typeof item !== "number" || !Number.isFinite(item))) continue
      copyDescriptor(clone, key, descriptor, item)
    }
    return Object.freeze(clone)
  } catch {
    return Object.freeze({})
  }
}

export function snapshotRecord(value: unknown, snapshotStyle = false): unknown {
  if (typeof value !== "object" || value === null) return value
  const array = arrayCheck(value)
  if (array === true) return value
  if (array === undefined) return Object.freeze({})
  try {
    const prototype = Object.getPrototypeOf(value)
    if (prototype !== Object.prototype && prototype !== null) return value
    const clone = Object.create(prototype) as Record<PropertyKey, unknown>
    for (const key of Reflect.ownKeys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key)
      if (!descriptor || !("value" in descriptor)) continue
      copyDescriptor(clone, key, descriptor, snapshotStyle && key === "style" ? snapshotStyleRecord(descriptor.value) : descriptor.value)
    }
    return Object.freeze(clone)
  } catch {
    return Object.freeze({})
  }
}

function snapshotClassValue(value: unknown, seen = new Set<unknown[]>()): unknown {
  const array = arrayCheck(value)
  if (array === undefined) return false
  if (!array) return value
  const values = value as unknown[]
  if (seen.has(values)) return false
  seen.add(values)
  try {
    const length = Object.getOwnPropertyDescriptor(values, "length")
    if (!length || !("value" in length) || !Number.isSafeInteger(length.value) || length.value < 0) return false
    const snapshot: unknown[] = []
    for (let index = 0; index < length.value; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(values, String(index))
      if (descriptor && "value" in descriptor) snapshot.push(snapshotClassValue(descriptor.value, seen))
    }
    return Object.freeze(snapshot)
  } catch {
    return false
  } finally {
    seen.delete(values)
  }
}

function maskShapeDescriptor(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null) return undefined
  const node = value as { kind?: string; content?: unknown; props?: Record<string, unknown> }
  const shape = node.kind === "modified" ? node.content : node
  if (!shape || typeof shape !== "object") return undefined
  const shapeNode = shape as { kind?: string; props?: Record<string, unknown> }
  if (shapeNode.kind !== "element") return undefined
  const name = shapeNode.props?.["data-mun"]
  if (typeof name !== "string") return undefined
  const radius = name === "Circle" ? 50
    : name === "Capsule" ? 50
      : name === "RoundedRectangle"
        ? (() => {
            const value = shapeNode.props?.style && typeof shapeNode.props.style === "object" ? (shapeNode.props.style as Record<string, unknown>).borderRadius : undefined
            const parsed = typeof value === "number" ? value : typeof value === "string" ? Number.parseFloat(value) : 8
            return Number.isFinite(parsed) ? Math.max(0, Math.min(50, parsed)) : 8
          })()
        : undefined
  if (radius === undefined && name !== "Rectangle") return undefined
  const shapeMarkup = name === "Circle"
    ? `<circle cx="50" cy="50" r="50" fill="white"/>`
    : `<rect x="0" y="0" width="100" height="100" rx="${radius ?? 0}" fill="white"/>`
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${shapeMarkup}</svg>`)}")`
}

function maskStyle(value: unknown): Record<string, string> {
  const source = typeof value === "string" ? value : maskShapeDescriptor(value)
  return source ? { mask: source, WebkitMask: source } : {}
}

function clipShapeStyle(value: unknown): Record<string, string> {
  if (typeof value === "string") return { clipPath: value }
  if (typeof value !== "object" || value === null) return {}
  const node = value as { kind?: string; content?: unknown }
  const shape = node.kind === "modified" ? node.content : node
  if (!shape || typeof shape !== "object") return {}
  const shapeNode = shape as { kind?: string; props?: Record<string, unknown> }
  if (shapeNode.kind !== "element") return {}
  const name = shapeNode.props?.["data-mun"]
  if (name === "Circle") return { clipPath: "circle(50%)" }
  if (name === "Ellipse") return { clipPath: "ellipse()" }
  if (name === "Capsule") return { clipPath: "inset(0 round 9999px)" }
  if (name === "Rectangle") return { clipPath: "inset(0)" }
  if (name === "RoundedRectangle") {
    const style = shapeNode.props?.style
    const radius = style && typeof style === "object" ? (style as Record<string, unknown>).borderRadius : 8
    return { clipPath: `inset(0 round ${typeof radius === "number" ? `${radius}px` : String(radius ?? "8px")})` }
  }
  return {}
}

/** `.contentShape(_:)` carries the CSS path of its shape: the renderer turns it into a hit area. */
function contentShapeStyle(value: unknown): Record<string, string> {
  const { clipPath } = clipShapeStyle(value)
  // `circle()` is the largest circle that fits, as in SwiftUI; a percentage is of the box's diagonal.
  return clipPath ? { "--mun-content-shape": clipPath === "circle(50%)" ? "circle()" : clipPath } : {}
}

/** The style a modifier takes from a Shape argument. */
function shapeArgumentStyle(name: string, value: unknown): Record<string, string> {
  return name === "mask" ? maskStyle(value) : name === "clipShape" ? clipShapeStyle(value) : name === "contentShape" ? contentShapeStyle(value) : {}
}

function snapshotModifierArgument(name: string, value: unknown): unknown {
  if (name === "style") return snapshotStyleRecord(value)
  if (name === "frame") return snapshotRecord(value)
  if (name === "className") return snapshotClassValue(value)
  if (name === "withProps") return snapshotRecord(value, true)
  return value
}

function ownDataValue(value: unknown, key: PropertyKey): unknown {
  if (typeof value !== "object" || value === null) return undefined
  try {
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    return descriptor && "value" in descriptor ? descriptor.value : undefined
  } catch {
    return undefined
  }
}

function snapshotModifierNode(value: unknown): ViewModifierNode | undefined {
  const name = ownDataValue(value, "name")
  const arguments_ = ownDataValue(value, "arguments")
  if (typeof name !== "string" || arrayCheck(arguments_) !== true) return undefined
  const props = ownDataValue(value, "props")
  // `ownedModifier` freezes and, for the names that need it, snapshots each value.
  const modifier = ownedModifier(name, snapshotArrayValues(arguments_ as readonly unknown[]))
  if (modifier.props !== undefined || props === undefined) return modifier
  return Object.freeze({ name, arguments: modifier.arguments, props: props === null ? null : snapshotRecord(props, true) as object })
}

function applyContentModifier(node: ViewNode, value: ContentModifier): ModifiableViewNode {
  const content = decorate(node)
  const result = typeof value === "function" ? value(content) : value && typeof value.body === "function" ? value.body(content) : undefined
  if (result === undefined || result === null) throw new TypeError("modifier(_:) expects a function or an object with body(content) that returns a View")
  return decorate(result)
}

const radioPickerStyles = new Set(["segmented", "radioGroup", "inline", "palette"])

/**
 * `.segmented` / `.radioGroup` / `.inline` render a Picker's `<select>` as a
 * native radio group so every option stays visible. It keeps the select's
 * change handler. The group name comes from the option values, so SSR and
 * hydration agree.
 */
function radioPicker(content: ViewNode, style: string): ViewNode {
  if (!radioPickerStyles.has(style) || typeof content !== "object" || content === null) return content
  const node = content as { kind?: string; type?: string; props?: Record<string, unknown>; children?: unknown[] }
  if (node.kind !== "element" || node.type !== "select" || node.props?.["data-mun"] !== "Picker") return content
  const props = node.props
  const onChange = props.onChange as ((event: { target: { value: string } }) => void) | undefined
  const options = (node.children ?? []) as { props?: Record<string, unknown>; children?: unknown[] }[]
  const name = `mun-picker-${String(props["aria-label"] ?? "")}-${options.map(option => String(option.props?.value)).join("|").replace(/[^\w-]/g, "_")}`
  return viewElement("div", {
    "data-mun": "Picker",
    "data-mun-picker-style": style,
    role: "radiogroup",
    ...(props["aria-label"] === undefined ? {} : { "aria-label": props["aria-label"] }),
  }, options.map(option => {
    const value = String(option.props?.value)
    return viewElement("label", {}, [
      viewElement("input", {
        type: "radio",
        name,
        value,
        checked: String(props.value) === value,
        disabled: option.props?.disabled,
        onChange: () => onChange?.({ target: { value } }),
      }, []),
      viewElement("span", {}, (option.children ?? []) as never),
    ])
  }))
}

function applyModifier(content: ViewNode, name: string, arguments_: readonly unknown[]): ModifiableViewNode {
  return appendModifier(content, ownedModifier(name, arguments_))
}

/**
 * A modifier node from a name and an argument list this module or the compiler
 * just built, so neither needs the descriptor checks of `snapshotModifierNode`.
 * Values an author can still change are copied all the same.
 */
function ownedModifier(name: string, authored: readonly unknown[]): ViewModifierNode {
  switch (name) {
    case "style": case "frame": case "className": case "withProps": {
      return Object.freeze({ name, arguments: Object.freeze(authored.map(item => snapshotModifierArgument(name, item))) })
    }
    case "mask": case "clipShape": case "contentShape": {
      const style = shapeArgumentStyle(name, authored[0])
      const arguments_ = Object.freeze([...authored])
      return Object.freeze(Object.keys(style).length > 0
        ? { name, arguments: arguments_, props: Object.freeze({ style: Object.freeze(style) }) }
        : { name, arguments: arguments_ })
    }
    // A frozen list is a snapshot already (`snapshotModifierNode` passes one).
    default: return Object.freeze({ name, arguments: Object.isFrozen(authored) ? authored : Object.freeze([...authored]) })
  }
}

/** `materializeModifiedContent` for the one modifier each step of a chain adds. */
function appendModifier(content: ViewNode, modifier: ViewModifierNode): ModifiableViewNode {
  const chained = content.kind === "modified"
  const modifiers = chained ? [...content.modifiers, modifier] : [modifier]
  return Object.freeze(new ModifiedNode(chained ? content.content : content, Object.freeze(modifiers), modifier))
}

/**
 * Traits resolve against the control they modify and against every earlier
 * trait in the chain (`.isToggle` then `.isSelected` is aria-pressed="true").
 * `.isHeader` is the same as `.accessibilityHeading(.h2)`.
 */
function traitModifier(content: ViewNode, name: "accessibilityAddTraits" | "accessibilityRemoveTraits", traits: unknown): ModifiableViewNode {
  const node = { name, arguments: [traits] }
  const chain = content.kind === "modified" ? content.modifiers : []
  const base = content.kind === "modified" ? content.content : content
  // A user View's traits resolve against its body when it renders (graph/renderer.ts).
  const props = base.kind === "view" ? {} : traitProps(base, foldTraits([...chain, node]))
  const nodes: ViewModifierNode[] = [{ ...node, props }]
  if (name === "accessibilityAddTraits" && traitList(traits).includes("isHeader") && !chain.some(modifier => modifier.name === "accessibilityHeading")) {
    nodes.push({ name: "accessibilityHeading", arguments: ["h2"] })
  }
  return modifiedContent(content, nodes)
}

/**
 * Re-applies trait modifiers written on a user View to the body it rendered,
 * so they resolve against the body's control (`Row().accessibilityAddTraits
 * (.isToggle)` with a Button body is aria-pressed). A body with several roots
 * is returned unchanged.
 */
export function withTraitModifiers(body: ViewGraphValue, traits: readonly ViewModifierNode[]): ViewGraphValue {
  if (!isViewNode(body)) return body
  let node = body as ViewNode
  for (const trait of traits) node = traitModifier(node, trait.name as "accessibilityAddTraits", trait.arguments[0])
  return node
}

// A private brand lets renderers read frozen, constructor-owned fields directly.
// Foreign graphs and proxies (even proxies of these nodes) must still go
// through descriptor inspection. Nested arrays are never implicitly trusted.
export class OwnedElement {
  readonly kind = "element"
  readonly #owned = true
  constructor(
    readonly type: unknown,
    readonly props: Record<string, unknown> | null,
    readonly children: readonly ViewGraphChild[],
  ) {}

  static is(value: unknown): value is OwnedElement {
    return typeof value === "object" && value !== null && #owned in value
  }
}

export const isOwnedElement = OwnedElement.is

// Construct Elements with the shared prototype already installed. Other
// graph kinds share the modifier surface but never receive the private brand.
Reflect.deleteProperty(OwnedElement.prototype, "constructor")
const modifierPrototype = Object.freeze(Object.assign(OwnedElement.prototype, {
  // SwiftUI's parameterless padding uses a platform default rather than zero.
  // Mun uses a deterministic 16 CSS-pixel web default while preserving an
  // explicitly authored zero.
  padding(this: ViewNode, valueOrEdges: unknown = 16, length?: Length) {
    return applyModifier(this, "padding", arguments.length >= 2 ? [valueOrEdges, length] : [valueOrEdges])
  },
  margin(this: ViewNode, value: Length = 0) { return applyModifier(this, "margin", [value]) },
  onAppear(this: ViewNode, action: () => unknown) { return lifecycleView(this, { kind: "appear", action }) },
  onDisappear(this: ViewNode, action: () => unknown) { return lifecycleView(this, { kind: "disappear", action }) },
  /** SwiftUI `.task(id:)`: runs on appear, restarts when `id` changes, and aborts its signal on disappear. */
  task(this: ViewNode, action: (signal: TaskSignal) => unknown, id?: unknown) { return lifecycleView(this, { kind: "task", action, id }) },
  onChange(this: ViewNode, value: unknown, action: (oldValue: unknown, newValue: unknown) => unknown, initial = false) {
    return lifecycleView(this, { kind: "change", value, action, initial })
  },
  /** Runs when no focused control uses the key; the View itself needs no focus. */
  onKeyPress(this: ViewNode, key: string, action: () => unknown, phases?: KeyPressPhase | readonly KeyPressPhase[]) { return withModifierFeature(inputModifiers, this, (input, view) => input.keyPressView(view, key, action, phases)) },
  onContinuousHover(this: ViewNode, action: (phase: HoverPhase) => unknown) { return withModifierFeature(inputModifiers, this, (input, view) => input.continuousHoverView(view, action)) },
  /** `.environment(model)` keys an observable object by its class; `.environment(\\.key, value)` sets a key path. */
  environment(this: ViewNode, keyOrObject: unknown, ...value: unknown[]) {
    if (value.length > 0) applyEnvironment(this, keyOrObject, value[0])
    else applyEnvironment(this, (keyOrObject as object | null)?.constructor, keyOrObject)
    return decorate(this)
  },
  focusedSceneValue(this: ViewNode, key: string, value: unknown) { return focusedSceneValueView(this, key, value) },
  /** SwiftUI `.focused($flag)` / `.focused($field, equals: value)`. */
  focused(this: ViewNode, binding: BindingRef<unknown>, equals?: unknown) { return withModifierFeature(inputModifiers, this, (input, view) => input.focusedView(view, binding, equals)) },
  onExitCommand(this: ViewNode, action: () => unknown) { return withModifierFeature(inputModifiers, this, (input, view) => input.exitCommandView(view, action)) },
  gap(this: ViewNode, value: Length) { return applyModifier(this, "gap", [value]) },
  frame(this: ViewNode, authored: FrameOptions = {}) {
    // JavaScript callers write SwiftUI's `.infinity` as the number Infinity.
    // Left as a number it matched no CSS length and the frame silently did
    // not expand; normalize it to the value the layout already understands.
    let options = authored
    for (const key of ["maxWidth", "maxHeight"] as const) {
      const descriptor = authored && typeof authored === "object" ? Object.getOwnPropertyDescriptor(authored, key) : undefined
      if (descriptor && "value" in descriptor && descriptor.value === Number.POSITIVE_INFINITY) options = { ...options, [key]: "infinity" }
    }
    // A frame with no bound on an axis is as flexible as its content there.
    const proposal = frameProposal(this, options)
    return applyModifier(this, "frame", proposal ? [options, proposal] : [options])
  },
  font(this: ViewNode, value: string | Font) { return applyModifier(this, "font", [String(value)]) },
  fontSize(this: ViewNode, value: Length) { return applyModifier(this, "fontSize", [value]) },
  bold(this: ViewNode, isActive = true) { return applyModifier(this, "bold", [isActive]) },
  fontWeight(this: ViewNode, value: unknown) { return applyModifier(this, "fontWeight", [value]) },
  fontDesign(this: ViewNode, value: unknown) { return applyModifier(this, "fontDesign", [value]) },
  fontWidth(this: ViewNode, value: unknown) { return applyModifier(this, "fontWidth", [value]) },
  italic(this: ViewNode, isActive = true) { return applyModifier(this, "italic", [isActive]) },
  underline(this: ViewNode, isActive = true, pattern = "solid", color: Color | string | null = null) { return applyModifier(this, "underline", [isActive, pattern, color]) },
  strikethrough(this: ViewNode, isActive = true, pattern = "solid", color: Color | string | null = null) { return applyModifier(this, "strikethrough", [isActive, pattern, color]) },
  monospaced(this: ViewNode, isActive = true) { return applyModifier(this, "monospaced", [isActive]) },
  monospacedDigit(this: ViewNode) { return applyModifier(this, "monospacedDigit", []) },
  kerning(this: ViewNode, value: number) { return applyModifier(this, "kerning", [value]) },
  tracking(this: ViewNode, value: number) { return applyModifier(this, "tracking", [value]) },
  baselineOffset(this: ViewNode, value: number) { return applyModifier(this, "baselineOffset", [value]) },
  lineSpacing(this: ViewNode, value: number) { return applyModifier(this, "lineSpacing", [value]) },
  lineLimit(this: ViewNode, value: number | null, reservesSpace = false) { return applyModifier(this, "lineLimit", [value, reservesSpace]) },
  minimumScaleFactor(this: ViewNode, value: number) { return applyModifier(this, "minimumScaleFactor", [value]) },
  multilineTextAlignment(this: ViewNode, value: unknown) { return applyModifier(this, "multilineTextAlignment", [value]) },
  truncationMode(this: ViewNode, value: unknown) { return applyModifier(this, "truncationMode", [value]) },
  textCase(this: ViewNode, value: unknown) { return applyModifier(this, "textCase", [value]) },
  allowsTightening(this: ViewNode, value: boolean) { return applyModifier(this, "allowsTightening", [value]) },
  redacted(this: ViewNode, reason: "placeholder") { return applyModifier(this, "redacted", [reason]) },
  unredacted(this: ViewNode) { return applyModifier(this, "unredacted", []) },
  foreground(this: ViewNode, value: ShapeStyle) { return applyModifier(this, "foreground", [shapeStyleCss(value)]) },
  foregroundStyle(this: ViewNode, primary: ShapeStyle, secondary?: ShapeStyle, tertiary?: ShapeStyle) { return applyModifier(this, "foregroundStyle", [shapeStyleCss(primary), secondary === undefined ? undefined : shapeStyleCss(secondary), tertiary === undefined ? undefined : shapeStyleCss(tertiary)]) },
  background(this: ViewNode, valueOrAlignment: unknown, contentOrAlignment: unknown = "center", trailingContent?: unknown) {
    if (trailingContent !== undefined && isViewNode(trailingContent)) {
      const painted = applyModifier(trailingContent, "fill", [shapeStyleCss(valueOrAlignment as ShapeStyle)])
      return applyModifier(this, "background", [painted, "center", frameProposal(this, undefined)])
    }
    const layer = builderLayer([valueOrAlignment, contentOrAlignment, trailingContent])
    if (layer) {
      // A lone ShapeStyle from the builder paints as a CSS background, exactly like `.background(_:)`.
      const style = layer.content instanceof Color || layer.content instanceof LinearGradient ? shapeStyleCss(layer.content) : layerView(layer.content)
      return applyModifier(this, "background", [style, layer.alignment, frameProposal(this, undefined)])
    }
    const value = valueOrAlignment instanceof Color || valueOrAlignment instanceof LinearGradient
      ? shapeStyleCss(valueOrAlignment)
      : valueOrAlignment
    return applyModifier(this, "background", [value, contentOrAlignment, frameProposal(this, undefined)])
  },

  trim(this: ViewNode, from = 0, to = 1) { return trimCircle(this, from, to) },
  /** `Shape.fill(_:)`: paint the shape with a ShapeStyle (the foreground style by default). */
  fill(this: ViewNode, style: ShapeStyle = "currentColor") {
    const paint = shapeStyleCss(style)
    return isTrimmedCircle(this) ? fillCirclePath(this, paint) : applyModifier(this, "fill", [paint])
  },
  /** `Shape.stroke`: outline the shape instead of filling it. */
  stroke(this: ViewNode, style: ShapeStyle = "currentColor", lineWidth?: Length | StrokeStyle, strokeStyle?: StrokeStyle) {
    const paint = shapeStyleCss(style)
    if (lineWidth !== null && typeof lineWidth === "object") return strokeCirclePath(this, paint, undefined, lineWidth)
    return strokeStyle !== undefined || isTrimmedCircle(this)
      ? strokeCirclePath(this, paint, lineWidth, strokeStyle)
      : applyModifier(this, "stroke", [paint, lineWidth ?? 1])
  },
  /** `InsettableShape.strokeBorder(_:lineWidth:)`: an outline that stays inside the shape's frame. */
  strokeBorder(this: ViewNode, style: ShapeStyle = "currentColor", lineWidth: Length = 1) { return applyModifier(this, "strokeBorder", [shapeStyleCss(style), lineWidth]) },
  overlay(this: ViewNode, value: unknown, alignment: unknown = "center", trailingContent?: unknown) {
    const layer = builderLayer([value, alignment, trailingContent])
    return applyModifier(this, "overlay", layer ? [layerView(layer.content), layer.alignment, frameProposal(this, undefined)] : [layerView(value), alignment, frameProposal(this, undefined)])
  },
  /** `.sheet(isPresented:) { }`: present content in a modal dialog while the binding is true. */
  sheet(this: ViewNode, ...args: unknown[]) { return withModifierFeature(dialogModifiers, this, (dialogs, view) => dialogs.withSheet(view, args)) },
  /** `.alert(_:isPresented:) { actions }`. */
  alert(this: ViewNode, ...args: unknown[]) { return withModifierFeature(dialogModifiers, this, (dialogs, view) => dialogs.withAlert(view, args)) },
  /** `.confirmationDialog(_:isPresented:titleVisibility:) { actions }`, with an optional message builder. */
  confirmationDialog(this: ViewNode, ...args: unknown[]) { return withModifierFeature(dialogModifiers, this, (dialogs, view) => dialogs.withConfirmationDialog(view, args)) },
  /** `.contextMenu { }`: a menu opened by secondary click. */
  contextMenu(this: ViewNode, ...args: unknown[]) { return withModifierFeature(dialogModifiers, this, (dialogs, view) => dialogs.withContextMenu(view, args)) },
  /** `.keyboardShortcut(.defaultAction / .cancelAction)`: Return or Escape in the enclosing dialog presses this button. */
  keyboardShortcut(this: ViewNode, shortcut: unknown) {
    if (shortcut !== "defaultAction" && shortcut !== "cancelAction") throw new TypeError(".keyboardShortcut supports .defaultAction and .cancelAction")
    return applyModifier(this, "keyboardShortcut", [shortcut])
  },
  /** `.tag(_:)` labels a Picker row; it has no effect outside Picker content. */
  tag(this: ViewNode, value: string | number) { return applyModifier(this, "tag", [value]) },
  opacity(this: ViewNode, value: number) { return applyModifier(this, "opacity", [value]) },
  aspectRatio(this: ViewNode, ratio: unknown, contentMode: unknown) { return applyModifier(this, "aspectRatio", [ratio, contentMode]) },
  scaledToFit(this: ViewNode) { return applyModifier(this, "scaledToFit", []) },
  scaledToFill(this: ViewNode) { return applyModifier(this, "scaledToFill", []) },
  fixedSize(this: ViewNode, horizontal = true, vertical = true) { return applyModifier(this, "fixedSize", [horizontal, vertical]) },
  layoutPriority(this: ViewNode, value: number) { return applyModifier(this, "layoutPriority", [value]) },
  position(this: ViewNode, valueOrX: unknown, y?: number) { return applyModifier(this, "position", typeof valueOrX === "number" ? [valueOrX, y ?? 0] : [valueOrX]) },
  zIndex(this: ViewNode, value: number) { return applyModifier(this, "zIndex", [value]) },
  ignoresSafeArea(this: ViewNode, regions = "all", edges: unknown = "all", alignment?: unknown) { return applyModifier(this, "ignoresSafeArea", [regions, edges, alignment]) },
  safeAreaPadding(this: ViewNode, valueOrEdges: unknown = "all", length?: Length) { return applyModifier(this, "safeAreaPadding", arguments.length >= 2 ? [valueOrEdges, length] : [valueOrEdges]) },
  gridCellColumns(this: ViewNode, count: number) { return applyModifier(this, "gridCellColumns", [count]) },
  gridCellUnsizedAxes(this: ViewNode, axes: unknown) { return applyModifier(this, "gridCellUnsizedAxes", [axes]) },
  gridCellAnchor(this: ViewNode, anchor: unknown) { return applyModifier(this, "gridCellAnchor", [anchor]) },
  gridColumnAlignment(this: ViewNode, alignment: unknown) { return applyModifier(this, "gridColumnAlignment", [alignment]) },
  scaleEffect(this: ViewNode, value: ScaleEffectValue, anchor = "center") { return applyModifier(this, "scaleEffect", [value, anchor]) },
  rotationEffect(this: ViewNode, value: number, anchor = "center") { return applyModifier(this, "rotationEffect", [value, anchor]) },
  rotation3DEffect(this: ViewNode, angle: number, axis: unknown, anchor = "center", anchorZ = 0, perspective = 1) {
    // SwiftUI measures perspective relative to the larger dimension of the
    // View at this point in the chain. An explicit two-axis frame gives us
    // that size even in SSR, without asking the browser to lay anything out.
    const previous = this.kind === "modified" ? this.modifiers.at(-1) : undefined
    const frame = previous?.name === "frame" ? previous.arguments[0] as FrameOptions : undefined
    const distance = typeof frame?.width === "number" && typeof frame.height === "number"
      ? Math.max(frame.width, frame.height)
      : undefined
    return applyModifier(this, "rotation3DEffect", [angle, axis, anchor, anchorZ, perspective, distance])
  },
  transformEffect(this: ViewNode, transform: unknown) { return applyModifier(this, "transformEffect", [transform]) },
  projectionEffect(this: ViewNode, transform: unknown) { return applyModifier(this, "projectionEffect", [transform]) },
  offset(this: ViewNode, valueOrX: OffsetValue | number, y?: number) {
    return applyModifier(this, "offset", typeof valueOrX === "number" ? [valueOrX, y ?? 0] : [valueOrX])
  },
  mask(this: ViewNode, value: unknown, alignment: unknown = "center", trailingContent?: unknown) {
    const layer = builderLayer([value, alignment, trailingContent])
    return applyModifier(this, "mask", layer ? [layerView(layer.content), layer.alignment] : [value, alignment])
  },
  clipShape(this: ViewNode, value: ViewNode | string, style?: unknown) { return applyModifier(this, "clipShape", [value, style]) },
  contentShape(this: ViewNode, value: ViewNode | string, eoFill = false) { return applyModifier(this, "contentShape", [value, eoFill]) },
  clipped(this: ViewNode, antialiased = false) { return applyModifier(this, "clipped", [antialiased]) },
  cornerRadius(this: ViewNode, radius: Length, antialiased = true) { return applyModifier(this, "cornerRadius", [radius, antialiased]) },
  resizable(this: ViewNode) { return applyModifier(this, "resizable", []) },
  border(this: ViewNode, style: Color | string, width: Length = 1) { return applyModifier(this, "border", [style, width]) },
  shadow(this: ViewNode, color: Color | string | undefined, radius: number, x = 0, y = 0) { return applyModifier(this, "shadow", [color ?? "rgba(0, 0, 0, 0.33)", radius, x, y]) },
  blur(this: ViewNode, radius: number, opaque = false) { return applyModifier(this, "blur", [radius, opaque]) },
  brightness(this: ViewNode, value: number) { return applyModifier(this, "brightness", [value]) },
  contrast(this: ViewNode, value: number) { return applyModifier(this, "contrast", [value]) },
  saturation(this: ViewNode, value: number) { return applyModifier(this, "saturation", [value]) },
  grayscale(this: ViewNode, value: number) { return applyModifier(this, "grayscale", [value]) },
  hueRotation(this: ViewNode, value: number) { return applyModifier(this, "hueRotation", [value]) },
  colorInvert(this: ViewNode) { return applyModifier(this, "colorInvert", []) },
  colorMultiply(this: ViewNode, value: Color | string) { return applyModifier(this, "colorMultiply", [value]) },
  blendMode(this: ViewNode, value: unknown) { return applyModifier(this, "blendMode", [value]) },
  compositingGroup(this: ViewNode) { return applyModifier(this, "compositingGroup", []) },
  drawingGroup(this: ViewNode, opaque = false, colorMode = "nonLinear") { return applyModifier(this, "drawingGroup", [opaque, colorMode]) },
  luminanceToAlpha(this: ViewNode) { return applyModifier(this, "luminanceToAlpha", []) },
  tint(this: ViewNode, value: Color | string | null) { return applyModifier(this, "tint", [value]) },
  backgroundStyle(this: ViewNode, value: ShapeStyle) { return applyModifier(this, "backgroundStyle", [value]) },
  dynamicTypeSize(this: ViewNode, value: string) { return applyModifier(this, "dynamicTypeSize", [value]) },
  disabled(this: ViewNode, value: boolean) { return applyModifier(this, "disabled", [value]) },
  hidden(this: ViewNode) { return applyModifier(this, "hidden", []) },
  allowsHitTesting(this: ViewNode, value: boolean) { return applyModifier(this, "allowsHitTesting", [value]) },
  onTapGesture(this: ViewNode, countOrAction: number | undefined | (() => void), action?: () => void) {
    return applyModifier(this, "onTapGesture", typeof countOrAction === "function" ? [1, countOrAction] : [countOrAction ?? 1, action])
  },
  onLongPressGesture(this: ViewNode, ...arguments_: unknown[]) {
    // SwiftUI's leading parameters are defaulted, so `.onLongPressGesture { }`
    // and `.onLongPressGesture(minimumDuration: 1) { }` reach here with the
    // action in the first or second slot. Reading the action from a fixed
    // third slot turned those spellings into a gesture that never fired.
    const first = arguments_.findIndex(value => typeof value === "function")
    const leading = first < 0 ? arguments_ : arguments_.slice(0, first)
    const [action, onPressingChanged] = first < 0 ? [] : arguments_.slice(first)
    return applyModifier(this, "onLongPressGesture", [leading[0] ?? 0.5, leading[1] ?? 10, action, onPressingChanged])
  },
  onHover(this: ViewNode, action: (hovering: boolean) => void) { return applyModifier(this, "onHover", [action]) },
  onSubmit(this: ViewNode, action: () => void) { return applyModifier(this, "onSubmit", [action]) },
  focusable(this: ViewNode, isFocusable = true, onFocusChange?: (focused: boolean) => void) { return applyModifier(this, "focusable", [isFocusable, onFocusChange]) },
  id(this: ViewNode, value: string | number) { return applyModifier(this, "id", [value]) },
  preferredColorScheme(this: ViewNode, value: unknown) { return applyModifier(this, "preferredColorScheme", [value]) },
  controlSize(this: ViewNode, value: string) { return applyModifier(this, "controlSize", [value]) },
  /** `.automatic`, `.capsule`, `.circle` and `.roundedRectangle`, or a corner radius from `.roundedRectangle(radius:)`. */
  buttonBorderShape(this: ViewNode, value: string | number) { return applyModifier(this, "buttonBorderShape", [value]) },
  textSelection(this: ViewNode, value: string) { return applyModifier(this, "textSelection", [value]) },
  imageScale(this: ViewNode, value: string) { return applyModifier(this, "imageScale", [value]) },
  /** `.containerRelativeFrame(_:count:span:spacing:alignment:)`: a share of the nearest scroll view, or of the window. */
  containerRelativeFrame(this: ViewNode, axes: AxisSet, count?: number, span?: number, spacing?: number, alignment: FrameOptions["alignment"] = "center") {
    const length = (full: string) => count === undefined ? full : `calc((${full} - ${(count - 1) * (spacing ?? 0)}px) / ${count} * ${span ?? 1} + ${((span ?? 1) - 1) * (spacing ?? 0)}px)`
    const has = (axis: string) => axes === axis || axes === "all" || (Array.isArray(axes) && (axes.includes(axis) || axes.includes("all")))
    const frame = (this as unknown as Modifiers).frame({ ...(has("horizontal") ? { width: length("100cqw") } : {}), ...(has("vertical") ? { height: length("100cqh") } : {}), alignment })
    // The marker makes the enclosing ScrollView a size container; without one the units mean the window.
    return frame.withProps({ "data-mun-container-frame": has("vertical") ? "vertical" : "horizontal" })
  },
  buttonStyle(this: ViewNode, value: string) { return applyModifier(this, "buttonStyle", [value]) },
  toggleStyle(this: ViewNode, value: string) { return applyModifier(this, "toggleStyle", [value]) },
  pickerStyle(this: ViewNode, value: string) { return applyModifier(radioPicker(this, value), "pickerStyle", [value]) },
  formStyle(this: ViewNode, value: string) { return applyModifier(this, "formStyle", [value]) },
  textFieldStyle(this: ViewNode, value: string) { return applyModifier(this, "textFieldStyle", [value]) },
  textEditorStyle(this: ViewNode, value: string) { return applyModifier(this, "textEditorStyle", [value]) },
  listStyle(this: ViewNode, value: string) { return applyModifier(this, "listStyle", [value]) },
  labelStyle(this: ViewNode, value: string) { return applyModifier(this, "labelStyle", [value]) },
  progressViewStyle(this: ViewNode, value: string) { return applyModifier(this, "progressViewStyle", [value]) },
  scrollDisabled(this: ViewNode, value: boolean) { return applyModifier(this, "scrollDisabled", [value]) },
  scrollIndicators(this: ViewNode, value: unknown, axes: unknown = "all") { return applyModifier(this, "scrollIndicators", [value, axes]) },
  scrollBounceBehavior(this: ViewNode, value: string, axes: unknown = "all") { return applyModifier(this, "scrollBounceBehavior", [value, axes]) },
  scrollClipDisabled(this: ViewNode, value = true) { return applyModifier(this, "scrollClipDisabled", [value]) },
  scrollDismissesKeyboard(this: ViewNode, value: string) { return applyModifier(this, "scrollDismissesKeyboard", [value]) },
  listRowInsets(this: ViewNode, valueOrEdges: unknown, length?: Length) { return applyModifier(this, "listRowInsets", arguments.length >= 2 ? [valueOrEdges, length] : [valueOrEdges]) },
  listRowBackground(this: ViewNode, value: unknown) { return applyModifier(this, "listRowBackground", [typeof value === "function" ? (value as () => unknown)() : value, "center", frameProposal(this, undefined)]) },
  listRowSeparator(this: ViewNode, value: unknown, edges = "all") { return applyModifier(this, "listRowSeparator", [value, edges]) },
  listSectionSeparator(this: ViewNode, value: unknown, edges = "all") { return applyModifier(this, "listSectionSeparator", [value, edges]) },
  symbolRenderingMode(this: ViewNode, value: unknown) { return applyModifier(this, "symbolRenderingMode", [value]) },
  symbolVariant(this: ViewNode, value: unknown) { return applyModifier(this, "symbolVariant", [value]) },
  draggable(this: ViewNode, payload: unknown) { return applyModifier(this, "draggable", [payload]) },
  dropDestination(this: ViewNode, payloadType: unknown, action: unknown, isTargeted?: unknown) { return applyModifier(this, "dropDestination", [payloadType, action, isTargeted]) },
  accessibilityLabel(this: ViewNode, value: string) { return applyModifier(this, "accessibilityLabel", [value]) },
  accessibilityHint(this: ViewNode, value: string) { return applyModifier(this, "accessibilityHint", [value]) },
  accessibilityValue(this: ViewNode, value: string) { return applyModifier(this, "accessibilityValue", [value]) },
  accessibilityHidden(this: ViewNode, value: boolean) { return applyModifier(this, "accessibilityHidden", [value]) },
  accessibilityIdentifier(this: ViewNode, value: string) { return applyModifier(this, "accessibilityIdentifier", [value]) },
  accessibilityHeading(this: ViewNode, value = "h2") { return applyModifier(this, "accessibilityHeading", [value]) },
  accessibilitySortPriority(this: ViewNode, value: number) { return applyModifier(this, "accessibilitySortPriority", [value]) },
  accessibilityContainer(this: ViewNode, kind: unknown) { return applyModifier(this, "accessibilityContainer", [memberName(kind) ?? kind]) },
  accessibilityLiveRegion(this: ViewNode, politeness: unknown = "polite") { return applyModifier(this, "accessibilityLiveRegion", [memberName(politeness) ?? politeness]) },
  accessibilityAddTraits(this: ViewNode, traits: unknown) { return traitModifier(this, "accessibilityAddTraits", traits) },
  accessibilityRemoveTraits(this: ViewNode, traits: unknown) { return traitModifier(this, "accessibilityRemoveTraits", traits) },
  // Web-only ARIA state with no SwiftUI equivalent.
  accessibilityExpanded(this: ViewNode, expanded: boolean) { return applyModifier(this, "accessibilityExpanded", [expanded]) },
  accessibilityHasPopup(this: ViewNode, kind: unknown = true) { return applyModifier(this, "accessibilityHasPopup", [kind]) },
  accessibilityControls(this: ViewNode, identifier: string) { return applyModifier(this, "accessibilityControls", [identifier]) },
  help(this: ViewNode, text: string) { return applyModifier(this, "help", [text]) },
  // Mün lowers every bare `.default` to Animation.default; here it means PointerStyle.default.
  pointerStyle(this: ViewNode, style: unknown) { return applyModifier(this, "pointerStyle", [style === Animation.default ? "default" : style == null ? null : memberName(style) ?? style]) },
  // Text input semantics (web): see @mun-ui/web text-input.ts for the attribute tables.
  textContentType(this: ViewNode, value: string | null) { return applyModifier(this, "textContentType", [value]) },
  // Mün lowers every bare `.default` to Animation.default; here it means UIKeyboardType.default.
  keyboardType(this: ViewNode, value: string) { return applyModifier(this, "keyboardType", [(value as unknown) === Animation.default ? "default" : value]) },
  autocorrectionDisabled(this: ViewNode, disable = true) { return applyModifier(this, "autocorrectionDisabled", [disable]) },
  textInputAutocapitalization(this: ViewNode, value: string | null) { return applyModifier(this, "textInputAutocapitalization", [value]) },
  submitLabel(this: ViewNode, value: string) { return applyModifier(this, "submitLabel", [value]) },
  fieldName(this: ViewNode, value: string | null) { return applyModifier(this, "fieldName", [value]) },
  accessibilityElement(this: ViewNode, children = "ignore") { return applyModifier(this, "accessibilityElement", [children]) },
  accessibilityAction(this: ViewNode, kind: string, action: () => void) { return applyModifier(this, "accessibilityAction", [kind, action]) },
  animation(this: ViewNode, animation?: Animation | null, value?: unknown) {
    if (arguments.length === 0) return applyModifier(this, "animation", [])
    if (arguments.length === 1) return applyModifier(this, "animation", [animation ?? null])
    return applyModifier(this, "animation", [animation ?? null, value])
  },
  transition(this: ViewNode, transition: Transition | string) {
    // Implicit-member shorthand reaches the runtime as a name ("opacity"). The
    // renderers only animate a Transition object, so a name used to be a
    // transition that silently never ran.
    const resolved = typeof transition === "string" ? namedTransition(transition) : transition
    if (!resolved || typeof resolved !== "object" || !("descriptor" in resolved)) throw new TypeError(`.transition(_:) requires a Transition, received ${typeof transition === "string" ? JSON.stringify(transition) : typeof transition}`)
    return applyModifier(this, "transition", [resolved])
  },
  contentTransition(this: ViewNode, transition: ContentTransition) { return applyModifier(this, "contentTransition", [transition]) },
  matchedGeometryEffect(this: ViewNode, id: string | number, namespace?: Namespace | string) { return applyModifier(this, "matchedGeometryEffect", [matchedGeometryKey(id, namespace)]) },
  style(this: ViewNode, value: MunStyleProperties) { return applyModifier(this, "style", [value]) },
  className(this: ViewNode, value: ClassValue) { return applyModifier(this, "className", [value]) },
  withProps(this: ViewNode, value: Record<string, unknown>) { return applyModifier(this, "withProps", [value]) },
  keyed(this: ViewNode, value: string | number) { return applyModifier(this, "keyed", [value]) },
  elementRef(this: ViewNode, value: unknown) { return applyModifier(this, "elementRef", [value]) },
  modifier(this: ViewNode, value: ContentModifier) { return applyContentModifier(this, value) },
  continuousCorners(this: ViewNode, smoothing = APPLE_CONTINUOUS_CORNER_SMOOTHING) { return applyModifier(this, "continuousCorners", [smoothing]) },
  keyframeAnimation(this: ViewNode, keyframes: unknown, animation: unknown = null, isActive: unknown = true) { return applyModifier(this, "keyframeAnimation", [keyframes, animation ?? null, isActive !== false]) },
}) as unknown as Modifiers)

type ModifiedNodeConstructor = new (content: ViewNode, modifiers: readonly ViewModifierNode[], last: ViewModifierNode) => ModifiableViewNode

/**
 * Every step of a modifier chain makes one of these. Built with the modifier
 * prototype in place, because changing the prototype of a finished object, as
 * `decorate` does, was the largest cost of a chain.
 */
const ModifiedNode = function (this: Record<string, unknown>, content: ViewNode, modifiers: readonly ViewModifierNode[], last: ViewModifierNode) {
  this.kind = "modified"
  this.content = content
  this.modifiers = modifiers
  this.name = last.name
  this.arguments = last.arguments
} as unknown as ModifiedNodeConstructor
ModifiedNode.prototype = modifierPrototype

// A ShapeStyle value answers View modifiers by first becoming its fill View.
// `Color.opacity(_:)` stays the value method SwiftUI defines (it returns a Color).
for (const style of [Color, LinearGradient]) {
  const prototype = (style as unknown as { prototype: object }).prototype
  for (const name of Object.getOwnPropertyNames(modifierPrototype)) {
    if (name === "constructor" || name in prototype || typeof (modifierPrototype as Record<string, unknown>)[name] !== "function") continue
    Object.defineProperty(prototype, name, {
      configurable: true,
      writable: true,
      value(this: Color | LinearGradient, ...arguments_: unknown[]) {
        return ((shapeStyleView(this) as unknown as Record<string, (...values: unknown[]) => unknown>)[name])(...arguments_)
      },
    })
  }
}

/** Add the shared immutable modifier surface to a graph node. */
export function decorate(node: ViewNode, owned = false): ModifiableViewNode {
  if (!owned) {
    const existing = decoratedNodes.get(node)
    if (existing) return existing
    try {
      // Intrinsic Views may return an already-decorated graph node. Reusing
      // that node is both semantically correct and critical for lazy graph
      // nodes whose enumerable compatibility accessors must not be copied.
      if (Object.getPrototypeOf(node) === modifierPrototype) return node as ModifiableViewNode
    } catch {
      // Reflection-hostile values fall through to the existing defensive path.
    }
  }
  // Internal graph constructors hand us a fresh object that cannot have been
  // decorated before. Mark it in place and return it directly: caching the
  // same frozen object as both key and value only adds two WeakMap writes per
  // transient node (notably every row in a large Element/ForEach tree).
  if (owned && Object.isExtensible(node)) {
    Object.setPrototypeOf(node, modifierPrototype)
    return Object.freeze(node) as ModifiableViewNode
  }
  const existing = decoratedNodes.get(node)
  if (existing) return existing
  const result = Object.assign(Object.create(modifierPrototype), node) as ModifiableViewNode
  const frozen = Object.freeze(result)
  decoratedNodes.set(node, frozen)
  if (frozen !== node) decoratedNodes.set(frozen, frozen)
  return frozen
}

function materializeModifiedContent(content: ViewNode, normalizedIncoming: readonly ViewModifierNode[]): ModifiableViewNode {
  if (normalizedIncoming.length === 0) return decorate(content)
  const normalizedModifiers = Object.freeze(content.kind === "modified"
    ? [...content.modifiers, ...normalizedIncoming]
    : [...normalizedIncoming])
  const finalModifier = normalizedModifiers[normalizedModifiers.length - 1]
  return Object.freeze(new ModifiedNode(content.kind === "modified" ? content.content : content, normalizedModifiers, finalModifier))
}

export function modifiedContent(content: ViewNode, modifier: ViewModifierNode | readonly ViewModifierNode[]): ModifiableViewNode {
  const incoming = arrayCheck(modifier) === true ? snapshotArrayValues(modifier as readonly ViewModifierNode[]) : [modifier]
  const normalizedIncoming: ViewModifierNode[] = []
  for (const item of incoming) {
    const snapshot = snapshotModifierNode(item)
    if (snapshot) normalizedIncoming.push(snapshot)
  }
  return materializeModifiedContent(content, normalizedIncoming)
}

/**
 * Trusted compiler fast path for a statically-known modifier chain. The input
 * uses compact tuples and skips descriptor discovery/shape validation while
 * retaining argument snapshot semantics for mutable records and style values.
 */
export function modifiedContentCompiled(
  content: ViewNode,
  modifiers: readonly (readonly [name: string, arguments: readonly unknown[]])[],
): ModifiableViewNode {
  // `.modifier(_:)` runs a user function over everything applied before it, so
  // it splits the compiled list instead of becoming a renderer-visible node.
  if (modifiers.some(([name]) => name === "modifier")) {
    let current: ViewNode = content
    let run: (readonly [name: string, arguments: readonly unknown[]])[] = []
    const flush = () => {
      if (run.length > 0) current = modifiedContentCompiled(current, run)
      run = []
    }
    for (const entry of modifiers) {
      if (entry[0] !== "modifier") { run.push(entry); continue }
      flush()
      current = applyContentModifier(current, entry[1][0] as ContentModifier)
    }
    flush()
    return decorate(current)
  }
  const normalizedIncoming = modifiers.map(([name, arguments_]) => ownedModifier(name, arguments_))
  return materializeModifiedContent(content, normalizedIncoming)
}

/** Apply a named modifier without coupling the graph to a renderer. */
export function modifier(content: ViewNode, name: string, ...arguments_: readonly unknown[]): ModifiableViewNode {
  return modifiedContent(content, { name, arguments: arguments_ })
}

export function modifierGraphOf(value: ViewNode): readonly ViewModifierNode[] {
  return value.kind === "modified" ? value.modifiers : []
}

/** Internal keyed wrapper used by collection builders. It preserves the same
 * modifier graph shape without installing the public modifier prototype on
 * every transient row node. */
export function keyedContent(content: ViewNode, key: string | number): ViewNode {
  const keyed = Object.freeze({
    name: "keyed",
    arguments: Object.freeze([key]),
  }) as ViewModifierNode
  const modifiers = Object.freeze(content.kind === "modified"
    ? [...content.modifiers, keyed]
    : [keyed])
  return Object.freeze({
    kind: "modified" as const,
    content: content.kind === "modified" ? content.content : content,
    modifiers,
    name: keyed.name,
    arguments: keyed.arguments,
  })
}
