import { frameProposal } from "./proposal.js"
import type { CompiledTemplateValue, ViewGraphValue, ViewModifierNode } from "./types.js"

/**
 * Where a modifier chain needs a second box.
 *
 * SwiftUI wraps the View once per modifier. A renderer here merges a chain into
 * the style of one element, which draws the same picture as long as CSS paints
 * the merged properties in the written order: content, padding, background and
 * border, filter, clip, opacity, transform, scale, rotate, translate. The stage
 * below is what the current outermost element already carries. A modifier that
 * CSS would draw inside something the stage holds (`.background(.red).padding()`)
 * gets a `box` modifier in front of it, which every renderer draws as a plain
 * wrapper. A chain whose order does not matter comes back unchanged.
 */
const PAINT = 1 << 0
const BORDER = 1 << 1
const SHADOW = 1 << 2
const CLIP = 1 << 3
const SHAPE = 1 << 4
const FADE = 1 << 5
const FILTER = 1 << 6
const MOVE = 1 << 7
const TURN = 1 << 8
const SCALE = 1 << 9
const MATRIX = 1 << 10
/** A transform around another point than the centre. */
const ANCHOR = 1 << 11
/** A View-valued background or overlay, which covers the padding of its wrapper. */
const LAYER = 1 << 12
const GRADIENT_TEXT = 1 << 13
const PAD = 1 << 14
const PAD_WIDTH = 1 << 15
const PAD_HEIGHT = 1 << 16
/** The frame gives this axis a length, or fills it. */
const BOUND_WIDTH = 1 << 17
const BOUND_HEIGHT = 1 << 18
const FILL_WIDTH = 1 << 19
const FILL_HEIGHT = 1 << 20
const CONTENT_BOX = 1 << 21
/** Set inside: SwiftUI keeps the innermost foreground style. */
const FOREGROUND = 1 << 22
/** A class or layout style places this element, so a box around it would not be placed. */
const AUTHORED = 1 << 23
/** The outermost element is a frame, layer or box rather than the View's own host. */
const WRAPPED = 1 << 24
const INLINE = 1 << 25
/** The chain holds a box, so a direct patch of the host cannot reach all of it. */
const BOXED = 1 << 26
/** The host of `.onAppear` and the like is `display: contents`, which draws nothing itself. */
const CONTENTS = 1 << 27
/** A `.contentShape`: what follows must not grow or move the hit area. */
const HIT = 1 << 28
/** A hit area other than the whole box, which a background after it adds to. */
const HIT_SHAPE = 1 << 29
/** Redaction scopes must have separate roots when both are on one view. */
const REDACTION = 1 << 30
/** A shape at a fixed ratio, which needs to know the height of the frame around it. */
const RATIO = 1 << 31

const TRANSFORM = TURN | SCALE | MATRIX
const FILLS = FILL_WIDTH | FILL_HEIGHT

enum Kind { Plain, Padding, Background, Foreground, Text, Frame, Layer, Turn, Scale, Matrix3D, Style, Props, Hit, Shadow, Position, Ratio }

interface Rule {
  readonly kind: Kind
  readonly adds: number
  /** Boxes when the stage holds one of these. */
  readonly after: number
  /** Combines with the same modifier already on this element. */
  readonly stacks: number
}

const rules = new Map<string, Rule>()
function rule(names: string, adds: number, after = 0, stacks = 0, kind = Kind.Plain): void {
  const draws = kind !== Kind.Foreground && kind !== Kind.Text && (adds & ~AUTHORED) !== 0
  for (const name of names.split(" ")) rules.set(name, { kind, adds, after: draws ? after | CONTENTS : after, stacks })
}
rule("padding safeAreaPadding", PAD, PAINT | BORDER | SHADOW | CLIP | LAYER | HIT, PAD, Kind.Padding)
rule("background", PAINT, PAINT | FADE | FILTER | CLIP | MOVE | TRANSFORM | GRADIENT_TEXT | HIT_SHAPE, 0, Kind.Background)
rule("backgroundStyle fill strokeBorder", PAINT)
rule("stroke", PAINT | BORDER)
rule("border", BORDER, BORDER | FADE | FILTER | MOVE | TRANSFORM)
// A clip path would cut the shadow off.
rule("shadow", SHADOW, SHAPE, SHADOW, Kind.Shadow)
rule("cornerRadius", CLIP)
rule("clipped", CLIP, MOVE | TRANSFORM | FILTER)
rule("clipShape mask", CLIP | SHAPE, MOVE | TRANSFORM | FILTER | SHAPE)
rule("contentShape", HIT, MOVE | TRANSFORM | HIT, 0, Kind.Hit)
rule("opacity", FADE, 0, FADE)
rule("blendMode", FADE)
rule("blur brightness contrast saturation grayscale hueRotation colorInvert colorMultiply luminanceToAlpha", FILTER)
rule("offset", MOVE, 0, MOVE)
rule("rotationEffect", TURN, MOVE, TURN, Kind.Turn)
rule("scaleEffect", SCALE, MOVE, SCALE, Kind.Scale)
rule("transformEffect projectionEffect", MATRIX, MOVE | TURN | SCALE)
rule("rotation3DEffect", MATRIX, MOVE | TURN | SCALE, 0, Kind.Matrix3D)
// `position` centres itself with a transform, which an earlier turn or scale would move.
rule("position", AUTHORED, TRANSFORM, 0, Kind.Position)
rule("aspectRatio scaledToFit", 0, 0, 0, Kind.Ratio)
rule("margin", AUTHORED)
rule("className", AUTHORED)
rule("resizable scaledToFill", FILLS, 0, 0, Kind.Text)
rule("foreground foregroundStyle", FOREGROUND, 0, 0, Kind.Foreground)
rule("redacted unredacted", REDACTION, REDACTION)
// These describe the text, image or control itself, so they stay with it.
rule("font fontSize bold fontWeight fontDesign fontWidth italic underline strikethrough monospaced monospacedDigit textSelection imageScale buttonBorderShape kerning tracking baselineOffset lineSpacing lineLimit minimumScaleFactor multilineTextAlignment truncationMode textCase allowsTightening contentTransition symbolRenderingMode symbolVariant buttonStyle toggleStyle pickerStyle textFieldStyle textEditorStyle listStyle progressViewStyle controlSize scrollDisabled scrollIndicators scrollBounceBehavior scrollClipDisabled scrollDismissesKeyboard keyboardShortcut", 0, 0, 0, Kind.Text)
rule("frame", 0, 0, 0, Kind.Frame)
rule("overlay listRowBackground", 0, 0, 0, Kind.Layer)
rule("style", 0, 0, 0, Kind.Style)
rule("withProps", 0, 0, 0, Kind.Props)

/** Environment values that only the text itself can use: a frame around it has to pass them on. */
const textLayoutNames = new Set(["baselineOffset", "lineSpacing", "lineLimit", "minimumScaleFactor", "truncationMode", "allowsTightening"])
const offeredSpace: ViewModifierNode = Object.freeze({ name: "frame", arguments: Object.freeze([Object.freeze({ maxWidth: "infinity", maxHeight: "infinity", alignment: "topLeading" }), undefined]) })
const sizeContainer: ViewModifierNode = Object.freeze({ name: "style", arguments: Object.freeze([Object.freeze({ containerType: "size" })]) })

const contentBox: ViewModifierNode = Object.freeze({ name: "style", arguments: Object.freeze([Object.freeze({ boxSizing: "content-box" })]) })
const placingStyle = /^(?:width|height|min|max|flex|display|margin|padding|inset|top|left|right|bottom|overflow|align|justify|grid(?!-?[Aa]rea))/
/** The part of an element's own `style` that places it, as opposed to describing its content. */
const placingHostStyle = /^(?:width|height|flex(?:$|-?[Gg]row|-?[Bb]asis)|margin|inset|top$|left$|right$|bottom$|(?:align|justify|place)-?[Ss]elf|float$)/
const shapes = new Set<unknown>(["Color", "Rectangle", "Circle", "Capsule", "RoundedRectangle", "Ellipse", "UnevenRoundedRectangle"])
const inlineElements = new Set<unknown>(["span", "a", "button", "label", "img", "svg", "input", "select", "textarea", "strong", "em", "b", "i", "small", "code"])

// The outline of the View rendered last. The renderer is depth first, so right
// after a View's body rendered this describes its outermost element: a modifier
// written at the call site has to know what the body ends with.
let stage = 0
let root: ViewGraphValue = null

/** What the outermost element of the last rendered View carries. */
export function renderedStage(): number { return stage }
export function renderedRoot(): ViewGraphValue { return root }
export function setRendered(nextStage: number, nextRoot: ViewGraphValue): void {
  stage = nextStage
  root = nextRoot
}

/** Whether a direct patch of the View's host would miss a box of its body. */
export function stageIsBoxed(value: number): boolean { return (value & BOXED) !== 0 }

/** The stage of a View whose body is this graph, once the body has rendered. */
export function settleRendered(body: ViewGraphValue): void {
  const kind = (body as { readonly kind?: unknown } | null | undefined)?.kind
  if (kind !== "modified" && kind !== "view") setRendered(hostStage(body), body)
}

function elementStage(type: unknown, props: Record<string, unknown> | null | undefined): number {
  if (!props) return 0
  const name = props["data-mun"]
  if (shapes.has(name)) return PAINT
  if (name === "Lifecycle" || name === "KeyPress" || name === "ContinuousHover") return CONTENTS
  if (name !== undefined || typeof type !== "string") return 0
  if (props.className !== undefined || props.class !== undefined || typeof props.style === "string") return AUTHORED
  const style = props.style as Record<string, unknown> | undefined
  if (style?.display === "contents") return CONTENTS
  for (const key in style) {
    if (placingHostStyle.test(key) || (key === "position" && style[key] !== "relative")) return AUTHORED
  }
  return 0
}

/** The stage a View starts with, before any modifier. */
export function hostStage(value: ViewGraphValue): number {
  const node = value as { readonly kind?: unknown; readonly type?: unknown; readonly props?: Record<string, unknown> | null; readonly template?: { readonly root: CompiledTemplateValue } } | null | undefined
  if (node?.kind === "element") return elementStage(node.type, node.props)
  if (node?.kind === "template") return templateStage(node.template!.root)
  return 0
}

export function templateStage(value: CompiledTemplateValue): number {
  return value !== null && typeof value === "object" && value.kind === "element" ? elementStage(value.type, value.props) : 0
}

/** The element that draws a View, below modifiers and hosts that draw nothing. */
function hostElement(value: ViewGraphValue): { readonly kind?: unknown; readonly type?: unknown; readonly props?: Record<string, unknown> | null } | null | undefined {
  let node = value as { readonly kind?: unknown; readonly type?: unknown; readonly content?: unknown; readonly props?: { readonly style?: { readonly display?: unknown } } | null; readonly children?: readonly unknown[]; readonly template?: { readonly root: unknown } } | null | undefined
  while (node && (node.kind === "modified" || node.props?.style?.display === "contents")) {
    node = (node.kind === "modified" ? node.content : node.children?.at(-1)) as typeof node
  }
  if (node?.kind === "template") node = node.template!.root as typeof node
  return node as ReturnType<typeof hostElement>
}

function isInline(value: ViewGraphValue): boolean {
  const node = hostElement(value)
  return node?.kind === "element" && inlineElements.has(node.type)
}

function isText(value: ViewGraphValue): boolean {
  const node = hostElement(value)
  return node?.kind === "element" && node.type === "span" && node.props?.["data-mun"] === undefined
}

/** Controls paint their own box, in the browser's style or the page's. */
const paintedControls = new Set<unknown>(["button", "input", "select", "textarea"])
/** What casts the shadow of the outermost element: see `shadowStyle` in the renderers. */
function shadowCaster(current: number, host: ViewGraphValue, cutsText: boolean): "text" | "drawing" | undefined {
  if (current & (PAINT | CLIP | AUTHORED) && !(current & SHAPE)) return undefined
  if (!cutsText && !(current & (SHADOW | SHAPE | LAYER | FILTER)) && isText(host)) return "text"
  if (!(current & WRAPPED)) {
    const node = hostElement(host)
    if (node?.kind === "element" && paintedControls.has(node.type)) return undefined
  }
  return "drawing"
}

function frameStage(options: unknown, inherited: unknown): number {
  const frame = (options && typeof options === "object" ? options : {}) as Record<string, unknown>
  const flexible = inherited as { width?: unknown; height?: unknown } | undefined
  const axis = (fixed: unknown, least: unknown, ideal: unknown, most: unknown, fills: boolean, bound: number, fill: number): number => {
    if (fixed === undefined && (most === "infinity" || fills)) return fill
    const lengths = [fixed, least, ideal, most].filter(length => length !== undefined && length !== null)
    if (lengths.some(length => typeof length === "string" && /%|v[wh]|fill|fit|stretch/.test(length))) return fill
    return lengths.length > 0 ? bound : 0
  }
  return WRAPPED
    | axis(frame.width, frame.minWidth, frame.idealWidth, frame.maxWidth, flexible?.width === true, BOUND_WIDTH, FILL_WIDTH)
    | axis(frame.height, frame.minHeight, frame.idealHeight, frame.maxHeight, flexible?.height === true, BOUND_HEIGHT, FILL_HEIGHT)
}

const horizontalEdges = new Set<unknown>(["horizontal", "leading", "trailing"])
const verticalEdges = new Set<unknown>(["vertical", "top", "bottom"])

/** The padded axes, and whether both sides of each get the same length. */
function paddedAxes(value: unknown): { readonly axes: number; readonly even: boolean } {
  if (horizontalEdges.has(value)) return { axes: PAD_WIDTH, even: value === "horizontal" }
  if (verticalEdges.has(value)) return { axes: PAD_HEIGHT, even: value === "vertical" }
  if (Array.isArray(value)) {
    let axes = 0
    for (const edge of value) axes |= horizontalEdges.has(edge) ? PAD_WIDTH : verticalEdges.has(edge) ? PAD_HEIGHT : PAD_WIDTH | PAD_HEIGHT
    return { axes, even: false }
  }
  return { axes: PAD_WIDTH | PAD_HEIGHT, even: typeof value !== "object" || value === null }
}

function boxModifier(current: number, host: ViewGraphValue): ViewModifierNode {
  let width = (current & FILL_WIDTH) !== 0
  let height = (current & FILL_HEIGHT) !== 0
  let inline = (current & INLINE) !== 0
  if (!(current & WRAPPED)) {
    const proposal = frameProposal(host, undefined)
    width ||= proposal?.width === true
    height ||= proposal?.height === true
    inline = isInline(host)
  }
  return Object.freeze({ name: "box", arguments: Object.freeze([Object.freeze({ width, height, inline })]) })
}

function stageAfterBox(current: number, box: ViewModifierNode): number {
  const { width, height, inline } = box.arguments[0] as BoxOptions
  return WRAPPED | BOXED | (current & FOREGROUND) | (width ? FILL_WIDTH : 0) | (height ? FILL_HEIGHT : 0) | (inline ? INLINE : 0)
}

function isLength(options: unknown, key: string): boolean {
  return typeof (options as Record<string, unknown> | null | undefined)?.[key] === "number"
}

let plannedStage = 0
/** The stage after the last `planModifiers` call. */
export function stageAfterPlan(): number { return plannedStage }

/**
 * The chain to draw on an element that starts at `current`: the written one, or
 * a copy with boxes added, stacked repeats marked and overridden foreground
 * styles left out. `host` is the View the chain is applied to.
 */
export function planModifiers(modifiers: readonly ViewModifierNode[], current: number, host: ViewGraphValue): readonly ViewModifierNode[] {
  let output: ViewModifierNode[] | undefined
  let firstBox = -1
  let firstFrame = -1
  let cutsText = false
  // One element has one transform origin, so turns and scales share it only around the same point.
  let origin: unknown = current & ANCHOR ? undefined : "center"
  for (let index = 0; index < modifiers.length; index += 1) {
    let item = modifiers[index]!
    const rule = rules.get(item.name)
    if (rule === undefined) {
      if (item.name === "box") current = stageAfterBox(current, item)
      output?.push(item)
      continue
    }
    const value = item.arguments[0]
    let conflict = (current & rule.after) !== 0
    let adds = rule.adds
    let stacks = (current & rule.stacks) !== 0
    let sized = false
    switch (rule.kind) {
      case Kind.Plain: break
      case Kind.Text:
      case Kind.Foreground:
        // These hide what overflows the text, and with it a `text-shadow`.
        if (item.name === "lineLimit" || item.name === "truncationMode") cutsText = true
        if (rule.kind === Kind.Foreground) {
          if (current & FOREGROUND) { output ??= modifiers.slice(0, index); continue }
          if (typeof value === "string" && value.includes("gradient(")) adds |= GRADIENT_TEXT
        }
        if (firstBox >= 0) {
          output!.splice(firstBox, 0, item)
          if (firstFrame >= firstBox) firstFrame += 1
          firstBox += 1
          current |= adds & FOREGROUND
          continue
        }
        if (firstFrame >= 0 && textLayoutNames.has(item.name) && isText(host)) {
          output ??= modifiers.slice(0, index)
          output.splice(firstFrame, 0, item)
          firstFrame += 1
          continue
        }
        break
      case Kind.Shadow: {
        const caster = conflict ? "drawing" : shadowCaster(current, host, cutsText)
        if (caster) {
          output ??= modifiers.slice(0, index)
          item = Object.freeze({ ...item, arguments: Object.freeze([...item.arguments.slice(0, 4), caster]) })
          stacks = false
          if (caster === "drawing") adds = FILTER
        }
        break
      }
      case Kind.Position: break
      case Kind.Ratio:
        // Without a host (a direct patch) the shape is unknown, and a changed plan sends it to the full render.
        if (current & PAINT && !(current & WRAPPED) && value !== "fill" && item.arguments[1] !== "fill" && (host === null || shapes.has(hostElement(host)?.props?.["data-mun"]))) {
          output ??= modifiers.slice(0, index)
          output.push(Object.freeze({ name: "aspectRatio", arguments: Object.freeze([item.name === "scaledToFit" ? 1 : value, "fit", "shape"]) }))
          current |= RATIO
          continue
        }
        if (item.name === "scaledToFit" && firstBox >= 0) {
          output!.splice(firstBox, 0, item)
          if (firstFrame >= firstBox) firstFrame += 1
          firstBox += 1
          continue
        }
        break
      case Kind.Frame:
        if (firstFrame < 0) firstFrame = output?.length ?? index
        if (current & RATIO && isLength(value, "width") && isLength(value, "height")) {
          output ??= modifiers.slice(0, index)
          output.push(item, sizeContainer)
        } else output?.push(item)
        current = frameStage(value, item.arguments[1]) | (current & (FOREGROUND | BOXED))
        continue
      case Kind.Background:
      case Kind.Layer:
        if (value == null) { output?.push(item); continue }
        if (typeof value === "string") { if (rule.kind === Kind.Layer) { output?.push(item); continue } break }
        {
          const proposal = item.arguments[2] as { readonly width?: boolean; readonly height?: boolean } | undefined
          current = WRAPPED | LAYER | INLINE | (current & (FOREGROUND | BOXED)) | (proposal?.width ? FILL_WIDTH : 0) | (proposal?.height ? FILL_HEIGHT : 0)
        }
        output?.push(item)
        continue
      case Kind.Padding: {
        if (current & (TRANSFORM | BOUND_WIDTH | BOUND_HEIGHT | FILLS)) {
          const { axes, even } = paddedAxes(value)
          adds |= axes
          if (current & TRANSFORM && (!even || current & ANCHOR)) conflict = true
          const padded = current | axes
          const bounded = (axes & PAD_WIDTH && current & BOUND_WIDTH) || (axes & PAD_HEIGHT && current & BOUND_HEIGHT)
          const filled = (padded & PAD_WIDTH && current & FILL_WIDTH) || (padded & PAD_HEIGHT && current & FILL_HEIGHT)
          if ((bounded || current & CONTENT_BOX) && filled) conflict = true
          else if (bounded && !(current & CONTENT_BOX)) sized = true
        }
        break
      }
      case Kind.Turn:
      case Kind.Scale:
      case Kind.Matrix3D: {
        const anchor = item.arguments[rule.kind === Kind.Matrix3D ? 2 : 1] ?? "center"
        const depth = rule.kind === Kind.Matrix3D ? item.arguments[3] : undefined
        if (anchor !== "center" || depth) adds |= ANCHOR
        if (current & TRANSFORM && (anchor !== origin || depth)) conflict = true
        origin = depth ? undefined : anchor
        if (rule.kind === Kind.Scale && current & TURN && value !== null && typeof value === "object") conflict = true
        break
      }
      case Kind.Style: {
        if (value === null || typeof value !== "object") break
        const style = value as Record<string, unknown>
        for (const key in style) {
          if (key === "boxSizing") { if (style[key] === "content-box") adds |= CONTENT_BOX }
          else if (placingStyle.test(key) || (key === "position" && style[key] !== "relative")) adds |= AUTHORED
        }
        break
      }
      case Kind.Hit: {
        const path = (item.props as { readonly style?: Record<string, unknown> } | null | undefined)?.style?.["--mun-content-shape"]
        if (path !== "inset(0)") adds |= HIT_SHAPE
        break
      }
      case Kind.Props: {
        const props = value as Record<string, unknown> | null | undefined
        if (props && typeof props === "object" && (props.className !== undefined || props.class !== undefined || props.style !== undefined)) adds |= AUTHORED
        break
      }
    }
    if (conflict && !(current & AUTHORED)) {
      const box = boxModifier(current, host)
      output ??= modifiers.slice(0, index)
      if (firstBox < 0) firstBox = output.length
      output.push(box)
      current = stageAfterBox(current, box)
      stacks = false
      sized = false
    }
    if (sized) {
      output ??= modifiers.slice(0, index)
      output.push(contentBox)
      adds |= CONTENT_BOX
    }
    if (stacks && !item.stacked) {
      output ??= modifiers.slice(0, index)
      item = Object.freeze({ ...item, stacked: true })
    }
    output?.push(item)
    current |= adds
    if (rule.kind === Kind.Position) {
      output ??= modifiers.slice(0, index + 1)
      output.push(offeredSpace)
      current = frameStage(offeredSpace.arguments[0], undefined) | BOXED | (current & FOREGROUND)
    }
  }
  plannedStage = current
  return output ?? modifiers
}

/** The chain of a View whose host is known without rendering it. */
export function planStaticModifiers(content: ViewGraphValue, modifiers: readonly ViewModifierNode[]): readonly ViewModifierNode[] {
  const kind = (content as { readonly kind?: unknown } | null | undefined)?.kind
  return kind === "element" || kind === "template" ? planModifiers(modifiers, hostStage(content), content) : modifiers
}

export interface BoxOptions { readonly width: boolean; readonly height: boolean; readonly inline: boolean }

/** How the parent places the content is how it has to place the box. */
const placement = ["gridArea", "gridColumn", "justifySelf", "placeSelf", "zIndex", "flexShrink", "--mun-layout-priority"]

/** The style of a `box`. `read` returns a style of the content's own element. */
export function boxStyle(modifier: ViewModifierNode, read: (property: string) => unknown): Record<string, string> {
  const { width, height, inline } = modifier.arguments[0] as BoxOptions
  const style: Record<string, string> = { boxSizing: "border-box", display: inline ? "inline-grid" : "grid" }
  if (width) { style.width = "100%"; style.minWidth = "0px"; style.gridTemplateColumns = "minmax(0, 1fr)" }
  if (height) { style.height = "100%"; style.minHeight = "0px"; style.gridTemplateRows = "minmax(0, 1fr)" }
  for (const property of placement) {
    const value = read(property)
    if (value !== undefined && value !== null && value !== "") style[property] = String(value)
  }
  if (style.placeSelf === "stretch") { style.minWidth = "0px"; style.minHeight = "0px" }
  // A text that may be cut has to be able to shrink inside the box too.
  else if (read("overflow") === "hidden") style.minWidth = "0px"
  return style
}

const lengthSum = (left: string, right: string): string => {
  const pixels = /^-?\d*\.?\d+(?:px)?$/
  if (pixels.test(left) && pixels.test(right)) return `${Number((parseFloat(left) + parseFloat(right)).toFixed(4))}px`
  return `calc(${left} + ${right})`
}

const sides = ["Top", "Right", "Bottom", "Left"]

/** Splits a one to four value `padding` this module or `paddingStyle` wrote. */
function paddingSides(value: unknown): string[] | undefined {
  if (value === undefined || value === null || value === "") return undefined
  const parts = String(value).match(/(?:[^\s()]+(?:\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))?)+/g) ?? []
  const [top = "0px", right = top, bottom = top, left = right] = parts
  return [top, right, bottom, left]
}

/**
 * A repeated modifier on one element continues from the value already there:
 * paddings and offsets add up, turns add, scales and opacities multiply and
 * shadows collect. `read` returns the current style of the element; `kebab`
 * selects the spelling of the property names.
 */
export function stackStyle(style: Record<string, unknown>, read: (property: string) => unknown, kebab: boolean): void {
  const name = (side: string) => kebab ? `padding-${side.toLowerCase()}` : `padding${side}`
  const added = paddingSides(style.padding)
  if (added || sides.some(side => style[name(side)] !== undefined)) {
    const current = paddingSides(read("padding"))
    const totals = sides.map((side, index) => {
      const before = read(name(side)) ?? current?.[index]
      const next = style[name(side)] ?? added?.[index]
      if (next === undefined) return before === undefined ? undefined : String(before)
      return before === undefined || before === "" ? String(next) : lengthSum(String(before), String(next))
    })
    const whole = current !== undefined || added !== undefined
    if (whole) {
      const [top, right, bottom, left] = totals.map(total => total ?? "0px")
      style.padding = top === right && top === bottom && top === left ? top : `${top} ${right} ${bottom} ${left}`
    }
    sides.forEach((side, index) => {
      if (read(name(side)) !== undefined || style[name(side)] !== undefined) {
        if (totals[index] !== undefined) style[name(side)] = totals[index]
      }
    })
  }
  const combine = (property: string, join: (current: string, next: string) => string): void => {
    const next = style[property]
    const current = read(property)
    if (next === undefined || current === undefined || current === null || current === "") return
    style[property] = join(String(current), String(next))
  }
  const pairs = (join: (left: string, right: string) => string) => (current: string, next: string): string => {
    const [x, y] = current.split(" ")
    const [nextX, nextY] = next.split(" ")
    return `${join(x!, nextX!)} ${join(y ?? x!, nextY ?? nextX!)}`
  }
  combine("translate", pairs(lengthSum))
  combine("rotate", (current, next) => `${Number((parseFloat(current) + parseFloat(next)).toFixed(6))}deg`)
  combine("scale", (current, next) => {
    const product = pairs((left, right) => String(Number((Number(left) * Number(right)).toFixed(6))))(current, next)
    const [x, y] = product.split(" ")
    return x === y ? x! : product
  })
  combine("opacity", (current, next) => String(Number((Number(current) * Number(next)).toFixed(6))))
  // The first shadow in a CSS list is the one on top.
  combine(kebab ? "box-shadow" : "boxShadow", (current, next) => `${current}, ${next}`)
}

/**
 * CSS applies the last function of a `transform` first, so an outer modifier goes
 * in front. The centring translate of `.position` stays outermost.
 */
export function composeTransform(current: string, next: string): string {
  return current.startsWith("translate(-50%") ? `${current} ${next}` : `${next} ${current}`
}

/** The style of an element after one more modifier, for renderers that keep camel-case style objects. */
export function joinStyles(current: Record<string, unknown>, next: Record<string, unknown> | undefined, stacked: boolean): Record<string, unknown> {
  if (!next) return current
  const added = { ...next }
  if (stacked) stackStyle(added, property => current[property], false)
  if (current.transform && added.transform) added.transform = composeTransform(String(current.transform), String(added.transform))
  if (current.filter && added.filter) {
    // The filter template reads its values from variables, but each drop shadow is a function of its own.
    const before = String(current.filter), after = String(added.filter)
    const cast = before.indexOf(" drop-shadow("), next = after.indexOf(" drop-shadow(")
    if (cast >= 0) added.filter = next < 0 ? after + before.slice(cast) : after.slice(0, next) + before.slice(cast) + after.slice(next)
  }
  return { ...current, ...added }
}
