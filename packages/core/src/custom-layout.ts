/**
 * Custom layout containers, the web counterpart of SwiftUI's `Layout` protocol.
 *
 * A layout is two pure functions over measured children:
 *   - `sizeThatFits(proposal, subviews, context)` returns the container size.
 *   - `placeSubviews(bounds, proposal, subviews, context)` places every child.
 *
 * The graph node is an ordinary element tree (container + one slot per child),
 * so SSR, hydration and every renderer (web, React, Vue) share one shape. The
 * server and the first client render show a CSS fallback arrangement (a
 * wrapping row); a ref attaches the DOM engine below, which measures and
 * places the slots synchronously inside the renderer's commit, before paint.
 * See docs/CUSTOM_LAYOUT.md for the full design.
 */
import { isViewNode, keyedCollectionView, viewElement } from "./graph/nodes.js"
import type { ModifiableViewNode, ViewGraphChild, ViewGraphValue, KeyedCollectionViewNode } from "./graph/types.js"
import { munNamedArguments } from "./graph/symbols.js"
import { acceptsProposal } from "./graph/proposal.js"

// ---------------------------------------------------------------------------
// Value types
// ---------------------------------------------------------------------------

/** A parent's size offer. `null`/`undefined` is "unspecified" (ideal size); `Infinity` is "as large as you like". */
export interface ProposedViewSize {
  readonly width?: number | null
  readonly height?: number | null
  /** SwiftUI's `replacingUnspecifiedDimensions(by:)`: unspecified dimensions become `by` (default 10×10). */
  replacingUnspecifiedDimensions(by?: LayoutSize): LayoutSize
}

export interface LayoutSize { readonly width: number; readonly height: number }
export interface LayoutPoint { readonly x: number; readonly y: number }

export interface LayoutBounds extends LayoutSize, LayoutPoint {
  readonly minX: number
  readonly midX: number
  readonly maxX: number
  readonly minY: number
  readonly midY: number
  readonly maxY: number
}

/** A named unit point (`"center"`, `"topLeading"`, …) or explicit fractions of the child's size. */
export type LayoutAnchor = string | LayoutPoint

type ProposalInput = ProposedViewSize | { readonly width?: number | null; readonly height?: number | null } | "unspecified" | "zero" | "infinity" | null | undefined

function makeProposal(width: number | null | undefined, height: number | null | undefined): ProposedViewSize {
  const normalize = (value: number | null | undefined): number | null => (typeof value === "number" && !Number.isNaN(value) ? value : null)
  const w = normalize(width)
  const h = normalize(height)
  return Object.freeze({
    width: w,
    height: h,
    replacingUnspecifiedDimensions(by: LayoutSize = { width: 10, height: 10 }): LayoutSize {
      return { width: w ?? by.width, height: h ?? by.height }
    },
  })
}

function labeled(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object") return undefined
  const marker = Object.getOwnPropertyDescriptor(value, munNamedArguments)
  return marker && "value" in marker && marker.value === true ? value as Record<string, unknown> : undefined
}

/** `ProposedViewSize(width: 100, height: nil)`, plus `.unspecified`, `.zero` and `.infinity`. */
export const ProposedViewSize = Object.assign(
  (widthOrOptions?: number | null | { readonly width?: number | null; readonly height?: number | null }, height?: number | null): ProposedViewSize => {
    if (widthOrOptions !== null && typeof widthOrOptions === "object") return makeProposal(widthOrOptions.width, widthOrOptions.height)
    return makeProposal(widthOrOptions, height)
  },
  {
    unspecified: makeProposal(null, null),
    zero: makeProposal(0, 0),
    infinity: makeProposal(Infinity, Infinity),
  },
)

function toProposal(input: ProposalInput): ProposedViewSize {
  if (input === undefined || input === null || input === "unspecified") return ProposedViewSize.unspecified
  if (input === "zero") return ProposedViewSize.zero
  if (input === "infinity") return ProposedViewSize.infinity
  if (typeof input === "object") return makeProposal(input.width, input.height)
  throw new TypeError(`Invalid ProposedViewSize: ${String(input)}`)
}

const namedAnchors: Readonly<Record<string, LayoutPoint>> = Object.freeze({
  center: { x: 0.5, y: 0.5 },
  leading: { x: 0, y: 0.5 },
  trailing: { x: 1, y: 0.5 },
  top: { x: 0.5, y: 0 },
  bottom: { x: 0.5, y: 1 },
  topLeading: { x: 0, y: 0 },
  topTrailing: { x: 1, y: 0 },
  bottomLeading: { x: 0, y: 1 },
  bottomTrailing: { x: 1, y: 1 },
  zero: { x: 0, y: 0 },
})

function toAnchor(anchor: LayoutAnchor | undefined): LayoutPoint {
  if (anchor === undefined) return namedAnchors.topLeading
  if (typeof anchor === "string") {
    const point = namedAnchors[anchor]
    if (!point) throw new TypeError(`Unknown layout anchor '${anchor}'`)
    return point
  }
  return { x: Number(anchor.x), y: Number(anchor.y) }
}

export function layoutBounds(x: number, y: number, width: number, height: number): LayoutBounds {
  return Object.freeze({ x, y, width, height, minX: x, midX: x + width / 2, maxX: x + width, minY: y, midY: y + height / 2, maxY: y + height })
}

/** One child as a layout sees it. */
export interface LayoutSubview {
  readonly index: number
  /** Measure this child against a proposal. Pure: may be called any number of times. */
  sizeThatFits(proposal?: ProposalInput): LayoutSize
  /** Place this child. `position` is where `anchor` (default `topLeading`) of the child goes. */
  place(position: LayoutPoint | Record<string, unknown>, anchor?: LayoutAnchor, proposal?: ProposalInput): void
}

/** The children of a layout container; `count` mirrors SwiftUI's collection API. */
export interface LayoutSubviews extends ReadonlyArray<LayoutSubview> {
  readonly count: number
}

/**
 * Reserved third argument of both phases. Today it is empty; cache storage,
 * layout values and spacing negotiation will be added here, so they can be
 * introduced without changing either signature.
 */
export interface LayoutContext {
  readonly layoutName: string
}

export interface LayoutImplementation {
  sizeThatFits(proposal: ProposedViewSize, subviews: LayoutSubviews, context: LayoutContext): LayoutSize
  placeSubviews(bounds: LayoutBounds, proposal: ProposedViewSize, subviews: LayoutSubviews, context: LayoutContext): void
}

export type LayoutFactory<Props> = (props: Props) => LayoutImplementation

/** A placed child, as computed by {@link computeLayout}. */
export interface LayoutPlacement {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  /** The proposal the child was placed with (its final size is its answer to it). */
  readonly proposal: ProposedViewSize
}

export interface LayoutResult {
  readonly size: LayoutSize
  readonly bounds: LayoutBounds
  readonly placements: readonly LayoutPlacement[]
}

function finite(value: unknown, what: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new RangeError(`${what} must be a finite number, got ${String(value)}`)
  return value
}

function finiteSize(value: unknown, what: string): LayoutSize {
  if (!value || typeof value !== "object") throw new TypeError(`${what} must return a size { width, height }, got ${String(value)}`)
  const size = value as LayoutSize
  const width = finite(size.width, `${what} width`)
  const height = finite(size.height, `${what} height`)
  if (width < 0 || height < 0) throw new RangeError(`${what} must not be negative (${width}×${height})`)
  return { width, height }
}

/**
 * Run both phases of a layout against a measuring function. This is the whole
 * algorithm and has no DOM dependency, so it is unit-testable and shared by
 * every renderer. Throws (with a descriptive message) when user code throws
 * or returns non-finite geometry; the caller decides how to recover.
 *
 * @param offset Where the container's content box begins and how much room it
 *   offers; the layout's own size is centered horizontally inside `offered`.
 */
export function computeLayout(
  implementation: LayoutImplementation,
  name: string,
  count: number,
  measure: (index: number, proposal: ProposedViewSize) => LayoutSize,
  proposal: ProposedViewSize,
  origin: LayoutPoint = { x: 0, y: 0 },
  offeredWidth: number | null = proposal.width ?? null,
): LayoutResult {
  const context: LayoutContext = Object.freeze({ layoutName: name })
  const cache = new Map<string, LayoutSize>()
  const measureCached = (index: number, input: ProposalInput): LayoutSize => {
    const childProposal = toProposal(input)
    const key = `${index}:${childProposal.width}:${childProposal.height}`
    let size = cache.get(key)
    if (!size) {
      size = measure(index, childProposal)
      cache.set(key, size)
    }
    return size
  }
  const placed = new Array<LayoutPlacement | undefined>(count)
  let placing = false
  const subviews = Object.freeze(Object.defineProperty(
    Array.from({ length: count }, (_, index): LayoutSubview => Object.freeze({
      index,
      sizeThatFits: (input?: ProposalInput) => ({ ...measureCached(index, input) }),
      place(position: LayoutPoint | Record<string, unknown>, anchor?: LayoutAnchor, input?: ProposalInput) {
        if (!placing) throw new Error(`${name}: subviews can only be placed inside placeSubviews`)
        const named = labeled(position)
        const at = (named ? named.at : position) as LayoutPoint
        const resolvedAnchor = toAnchor((named ? named.anchor : anchor) as LayoutAnchor | undefined)
        const childProposal = toProposal((named ? named.proposal : input) as ProposalInput)
        if (!at || typeof at !== "object") throw new TypeError(`${name}: place(at:) needs a point { x, y }`)
        const size = measureCached(index, childProposal)
        const x = finite(at.x, `${name} placement x`) - finite(resolvedAnchor.x, `${name} anchor x`) * size.width
        const y = finite(at.y, `${name} placement y`) - finite(resolvedAnchor.y, `${name} anchor y`) * size.height
        placed[index] = { x, y, width: size.width, height: size.height, proposal: childProposal }
      },
    })),
    "count",
    { value: count, enumerable: false },
  ) as unknown as LayoutSubviews)
  const size = finiteSize(implementation.sizeThatFits(proposal, subviews, context), `${name}.sizeThatFits`)
  const x = origin.x + (offeredWidth !== null && Number.isFinite(offeredWidth) && offeredWidth > size.width ? (offeredWidth - size.width) / 2 : 0)
  const bounds = layoutBounds(x, origin.y, size.width, size.height)
  placing = true
  try {
    implementation.placeSubviews(bounds, proposal, subviews, context)
  } finally {
    placing = false
  }
  // SwiftUI places an unplaced subview at the center of the bounds with an unspecified proposal.
  const placements = placed.map((placement, index) => {
    if (placement) return placement
    const ideal = measureCached(index, ProposedViewSize.unspecified)
    return { x: bounds.midX - ideal.width / 2, y: bounds.midY - ideal.height / 2, width: ideal.width, height: ideal.height, proposal: ProposedViewSize.unspecified }
  })
  return { size, bounds, placements }
}

// ---------------------------------------------------------------------------
// Graph construction
// ---------------------------------------------------------------------------

/** Fallback (server and pre-measurement) spacing of the wrapping-row arrangement. */
const fallbackGap = "8px"

export interface LayoutContainer<Props> {
  (...args: unknown[]): ModifiableViewNode
  readonly layoutName: string
  readonly isMunLayout: true
  /** Instantiate the layout functions directly (tests, composition). */
  implementation(props?: Partial<Props>): LayoutImplementation
}

function isOptionsRecord(value: unknown): value is Record<string, unknown> {
  if (labeled(value)) return true
  if (value === null || typeof value !== "object" || Array.isArray(value) || isViewNode(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function flattenChildren(value: unknown, output: ViewGraphChild[]): void {
  if (typeof value === "function") return flattenChildren((value as () => unknown)(), output)
  if (Array.isArray(value)) {
    for (const item of value) flattenChildren(item, output)
    return
  }
  if (value === null || value === undefined || value === false || value === true) return
  if (isViewNode(value) && value.kind === "fragment") {
    for (const child of value.children) flattenChildren(child, output)
    return
  }
  output.push(value as ViewGraphChild)
}

function slotKey(child: unknown, index: number): string {
  if (isViewNode(child)) {
    const props = (child as { readonly props?: Record<string, unknown> | null }).props
    const key = props && typeof props === "object" ? props.key : undefined
    if (typeof key === "string" || typeof key === "number") return `k:${key}`
  }
  return `i:${index}`
}

function flexFlags(child: unknown): string | undefined {
  const value = child as ViewGraphValue
  const width = acceptsProposal(value, "width", "overlay")
  const height = acceptsProposal(value, "height", "overlay")
  return width || height ? `${width ? "w" : ""}${height ? "h" : ""}` : undefined
}

function slot(child: unknown, key: string): ModifiableViewNode {
  const flex = flexFlags(child)
  return viewElement("div", {
    key,
    "data-mun-layout-slot": "",
    ...(flex ? { "data-mun-layout-flex": flex } : {}),
    style: { boxSizing: "border-box", minWidth: 0, maxWidth: "100%" },
  }, [child as ViewGraphChild])
}

function slotChildren(children: readonly ViewGraphChild[]): ViewGraphChild[] {
  return children.map((child, index) => {
    if (isViewNode(child) && child.kind === "collection") {
      const collection = child as unknown as KeyedCollectionViewNode
      // One slot per row, keyed by the row's own identity, so rows keep their
      // state and order when items are inserted, removed or moved.
      return keyedCollectionView(collection.items, collection.source, collection.key, (item, row, entryKey) => slot(collection.content(item, row, entryKey), `r:${entryKey}`), {
        indexIndependent: collection.indexIndependent,
        ...(collection.readItems ? { readItems: collection.readItems } : {}),
      })
    }
    return slot(child, slotKey(child, index))
  })
}

/**
 * Define a custom layout container.
 *
 * ```ts
 * const Radial = defineLayout("Radial", ({ radius = 80 }) => ({
 *   sizeThatFits: () => ({ width: radius * 2, height: radius * 2 }),
 *   placeSubviews(bounds, _proposal, subviews) { ... },
 * }))
 * Radial({ radius: 60 }, () => [Text("a"), Text("b")])
 * ```
 *
 * In `.mun`, `struct Radial: Layout { ... }` compiles to this call.
 */
export function defineLayout<Props extends Record<string, unknown> = Record<string, unknown>>(name: string, factory: LayoutFactory<Props>): LayoutContainer<Props> {
  if (typeof name !== "string" || !/^[A-Za-z_$][\w$]*$/.test(name)) throw new TypeError(`defineLayout needs an identifier name, got ${String(name)}`)
  if (typeof factory !== "function") throw new TypeError(`defineLayout('${name}') needs a factory function`)
  const container = (...args: unknown[]): ModifiableViewNode => {
    const options = args.length > 0 && isOptionsRecord(args[0]) ? { ...(args.shift() as Record<string, unknown>) } : {}
    const children: ViewGraphChild[] = []
    flattenChildren(args, children)
    const props = Object.freeze(options) as unknown as Props
    // The ref is the only runtime link to the engine. Its identity changes
    // every render; the engine is keyed by element and re-binds in place.
    const ref = layoutRef(name, () => factory(props))
    return viewElement("div", {
      "data-mun": "Layout",
      "data-mun-layout": name,
      ref,
      style: {
        position: "relative",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "flex-start",
        justifyContent: "center",
        gap: fallbackGap,
        width: "100%",
        boxSizing: "border-box",
      },
    }, [
      // Zero-height probe: the engine observes it to learn the offered width
      // without observing (and resizing) the same element it writes to.
      viewElement("div", { key: "__munLayoutProbe", "data-mun-layout-probe": "", "aria-hidden": "true", style: { position: "absolute", left: 0, right: 0, top: 0, height: 0, visibility: "hidden", pointerEvents: "none" } }),
      ...slotChildren(children),
    ])
  }
  return Object.assign(container, {
    layoutName: name,
    isMunLayout: true as const,
    implementation: (props: Partial<Props> = {}) => factory(Object.freeze({ ...props }) as Props),
  })
}

// ---------------------------------------------------------------------------
// DOM engine
// ---------------------------------------------------------------------------

interface Engine {
  readonly container: HTMLElement
  name: string
  create: () => LayoutImplementation
  probe?: HTMLElement
  resize?: ResizeObserver
  mutations?: MutationObserver
  fontListener?: () => void
  loadListener?: (event: Event) => void
  saved: Map<HTMLElement, Map<string, string>>
  lastSignature?: string
  lastOfferedWidth?: number
  pendingDetach?: boolean
  scheduled?: boolean
  passesThisFrame: number
  frameReset?: boolean
  reportedError?: boolean
  warnedLoop?: boolean
  disposed?: boolean
}

const engines = new WeakMap<Element, Engine>()
/** Passes allowed in one frame before further relayout is deferred to the next frame. */
const maxPassesPerFrame = 6

function layoutRef(name: string, create: () => LayoutImplementation): (element: Element | null) => (() => void) | void {
  let attached: Element | null = null
  return (element: Element | null) => {
    if (element === null) {
      // React 18 / Vue style detach.
      if (attached) scheduleDetach(attached)
      attached = null
      return
    }
    attached = element
    attachLayout(element, name, create)
    return () => {
      scheduleDetach(element)
      attached = null
    }
  }
}

function hasDom(element: Element): boolean {
  return typeof window !== "undefined" && element.ownerDocument?.defaultView !== null && typeof (element as HTMLElement).style === "object"
}

function attachLayout(element: Element, name: string, create: () => LayoutImplementation): void {
  if (!hasDom(element)) return
  let engine = engines.get(element)
  if (engine && !engine.disposed) {
    engine.pendingDetach = false
    engine.name = name
    engine.create = create
  } else {
    engine = { container: element as HTMLElement, name, create, saved: new Map(), passesThisFrame: 0 }
    engines.set(element, engine)
    observe(engine)
  }
  // Synchronous: this runs inside the renderer's commit (and hydration), so
  // the measured arrangement is what the first paint shows.
  run(engine)
}

function scheduleDetach(element: Element): void {
  const engine = engines.get(element)
  if (!engine || engine.disposed) return
  engine.pendingDetach = true
  // A re-render detaches the old ref and attaches the new one in the same
  // commit; only a ref that stays detached past the commit is disposed.
  queueMicrotask(() => {
    if (engine.pendingDetach && !engine.disposed) disposeEngine(engine)
  })
}

function disposeEngine(engine: Engine): void {
  engine.disposed = true
  engine.resize?.disconnect()
  engine.mutations?.disconnect()
  if (engine.fontListener) engine.container.ownerDocument?.fonts?.removeEventListener?.("loadingdone", engine.fontListener)
  if (engine.loadListener) engine.container.removeEventListener("load", engine.loadListener, true)
  engines.delete(engine.container)
}

function observe(engine: Engine): void {
  const view = engine.container.ownerDocument.defaultView as (Window & typeof globalThis) | null
  if (!view) return
  const schedule = () => scheduleRun(engine)
  if (typeof view.ResizeObserver === "function") {
    engine.resize = new view.ResizeObserver(entries => {
      for (const entry of entries) {
        const width = entry.contentRect.width
        if (width !== engine.lastOfferedWidth) {
          run(engine)
          return
        }
      }
    })
  }
  if (typeof view.MutationObserver === "function") {
    engine.mutations = new view.MutationObserver(records => {
      if (records.some(record => !isEngineWrite(engine, record))) schedule()
    })
    engine.mutations.observe(engine.container, { childList: true, subtree: true, characterData: true, attributes: true })
  }
  engine.fontListener = schedule
  engine.container.ownerDocument.fonts?.addEventListener?.("loadingdone", engine.fontListener)
  engine.loadListener = schedule
  engine.container.addEventListener("load", engine.loadListener, true)
}

function isEngineWrite(engine: Engine, record: MutationRecord): boolean {
  if (record.type !== "attributes") return false
  const target = record.target as HTMLElement
  if (record.attributeName === "data-mun-layout-error") return target === engine.container
  if (record.attributeName !== "style") return false
  return target === engine.container || target.parentElement === engine.container
}

function scheduleRun(engine: Engine): void {
  if (engine.scheduled || engine.disposed) return
  engine.scheduled = true
  const view = engine.container.ownerDocument.defaultView
  const later = engine.passesThisFrame >= maxPassesPerFrame && view
    ? (callback: () => void) => view.requestAnimationFrame(callback)
    : queueMicrotask
  if (engine.passesThisFrame >= maxPassesPerFrame && !engine.warnedLoop) {
    engine.warnedLoop = true
    console.warn(`Mün: layout '${engine.name}' relaid out ${maxPassesPerFrame} times in one frame; further passes are deferred to the next frame. A child whose size depends on its own placement can cause this.`)
  }
  later(() => {
    engine.scheduled = false
    run(engine)
  })
}

function slotsOf(container: HTMLElement): HTMLElement[] {
  const slots: HTMLElement[] = []
  for (const child of Array.from(container.children)) {
    if (child.hasAttribute("data-mun-layout-slot")) slots.push(child as HTMLElement)
  }
  return slots
}

function write(engine: Engine, element: HTMLElement, property: string, value: string): void {
  let saved = engine.saved.get(element)
  if (!saved) engine.saved.set(element, saved = new Map())
  if (!saved.has(property)) saved.set(property, element.style.getPropertyValue(property))
  if (element.style.getPropertyValue(property) !== value) element.style.setProperty(property, value)
}

function restore(engine: Engine): void {
  for (const [element, saved] of engine.saved) {
    for (const [property, value] of saved) {
      if (value === "") element.style.removeProperty(property)
      else element.style.setProperty(property, value)
    }
  }
  engine.saved.clear()
}

function px(value: number): string {
  return `${Math.round(value * 1000) / 1000}px`
}

function measureSlot(engine: Engine, slot: HTMLElement, proposal: ProposedViewSize): LayoutSize {
  const flex = slot.getAttribute("data-mun-layout-flex") ?? ""
  const width = proposal.width
  const height = proposal.height
  write(engine, slot, "position", "absolute")
  write(engine, slot, "left", "0px")
  write(engine, slot, "top", "0px")
  write(engine, slot, "min-width", "0px")
  if (width === null || width === undefined || width === Infinity) {
    write(engine, slot, "width", "max-content")
    write(engine, slot, "max-width", "none")
  } else if (width === 0) {
    write(engine, slot, "width", "min-content")
    write(engine, slot, "max-width", "none")
  } else if (flex.includes("w")) {
    write(engine, slot, "width", px(width))
    write(engine, slot, "max-width", "none")
  } else {
    write(engine, slot, "width", "max-content")
    write(engine, slot, "max-width", px(width))
  }
  write(engine, slot, "height", height !== null && height !== undefined && Number.isFinite(height) && flex.includes("h") ? px(height) : "auto")
  const rect = slot.getBoundingClientRect()
  return { width: rect.width, height: rect.height }
}

function run(engine: Engine): void {
  if (engine.disposed) return
  const container = engine.container
  const probe = container.querySelector(":scope > [data-mun-layout-probe]") as HTMLElement | null
  if (probe && probe !== engine.probe) {
    if (engine.probe) engine.resize?.unobserve(engine.probe)
    engine.probe = probe
    // Observing before the first pass also covers renderers that set refs before
    // inserting the subtree: the observer fires once the probe is laid out.
    engine.resize?.observe(probe)
  }
  if (!container.isConnected) return
  const view = engine.container.ownerDocument.defaultView
  engine.passesThisFrame += 1
  if (!engine.frameReset && view) {
    engine.frameReset = true
    view.requestAnimationFrame(() => {
      engine.passesThisFrame = 0
      engine.frameReset = false
    })
  }
  const slots = slotsOf(container)
  const computed = view?.getComputedStyle(container)
  const paddingLeft = parseFloat(computed?.paddingLeft ?? "0") || 0
  const paddingTop = parseFloat(computed?.paddingTop ?? "0") || 0
  const paddingBottom = parseFloat(computed?.paddingBottom ?? "0") || 0
  const borderTop = parseFloat(computed?.borderTopWidth ?? "0") || 0
  const borderBottom = parseFloat(computed?.borderBottomWidth ?? "0") || 0
  const offeredWidth = probe ? probe.getBoundingClientRect().width - paddingLeft - (parseFloat(computed?.paddingRight ?? "0") || 0) : container.clientWidth
  engine.lastOfferedWidth = probe ? probe.getBoundingClientRect().width : undefined
  let result: LayoutResult
  try {
    write(engine, container, "display", "block")
    const implementation = engine.create()
    result = computeLayout(
      implementation,
      engine.name,
      slots.length,
      (index, proposal) => measureSlot(engine, slots[index]!, proposal),
      makeProposal(Math.max(0, offeredWidth), null),
      { x: paddingLeft, y: paddingTop },
      Math.max(0, offeredWidth),
    )
  } catch (error) {
    fail(engine, error)
    return
  }
  const signature = JSON.stringify([result.size, result.placements.map(p => [p.x, p.y, p.width, p.height])])
  if (container.hasAttribute("data-mun-layout-error")) container.removeAttribute("data-mun-layout-error")
  engine.reportedError = false
  write(engine, container, "height", px(result.size.height + paddingTop + paddingBottom + borderTop + borderBottom))
  slots.forEach((slot, index) => {
    const placement = result.placements[index]!
    write(engine, slot, "position", "absolute")
    write(engine, slot, "left", px(placement.x))
    write(engine, slot, "top", px(placement.y))
    write(engine, slot, "width", px(placement.width))
    write(engine, slot, "height", px(placement.height))
    write(engine, slot, "max-width", "none")
    write(engine, slot, "min-width", "0px")
    write(engine, slot, "margin", "0px")
  })
  container.setAttribute("data-mun-layout-size", `${round(result.size.width)}x${round(result.size.height)}`)
  engine.lastSignature = signature
  // Our own writes are not external changes.
  engine.mutations?.takeRecords()
}

function round(value: number): number {
  return Math.round(value * 100) / 100
}

function fail(engine: Engine, error: unknown): void {
  // Revert to the CSS fallback arrangement: the rest of the screen keeps working.
  restore(engine)
  engine.container.setAttribute("data-mun-layout-error", error instanceof Error ? error.message : String(error))
  engine.container.removeAttribute("data-mun-layout-size")
  engine.lastSignature = undefined
  if (!engine.reportedError) {
    engine.reportedError = true
    console.error(`Mün: custom layout '${engine.name}' failed; showing the fallback arrangement.`, error)
  }
  engine.mutations?.takeRecords()
}

/** Debug/test helper: the engine attached to a layout container element, if any. */
export function isLayoutAttached(element: Element): boolean {
  const engine = engines.get(element)
  return engine !== undefined && !engine.disposed
}

/** Force a synchronous relayout of a layout container (tests, imperative callers). */
export function relayout(element: Element): void {
  const engine = engines.get(element)
  if (engine && !engine.disposed) run(engine)
}


// ---------------------------------------------------------------------------
// Geometry constructors for layout code (`CGSize(width: 1, height: 2)`)
// ---------------------------------------------------------------------------

function geometryArguments(name: string, keys: readonly string[], args: readonly unknown[]): number[] {
  const record = args.length === 1 ? labeled(args[0]) ?? (isOptionsRecord(args[0]) ? args[0] as Record<string, unknown> : undefined) : undefined
  const values = record ? keys.map(key => record[key] ?? 0) : keys.map((_, index) => args[index] ?? 0)
  return values.map((value, index) => {
    if (typeof value !== "number") throw new TypeError(`${name} ${keys[index]} must be a number`)
    return value
  })
}

/** `CGSize(width:height:)` as a plain `{ width, height }`. */
export function CGSize(...args: unknown[]): LayoutSize {
  const [width, height] = geometryArguments("CGSize", ["width", "height"], args)
  return { width: width!, height: height! }
}

/** `CGPoint(x:y:)` as a plain `{ x, y }`. */
export function CGPoint(...args: unknown[]): LayoutPoint {
  const [x, y] = geometryArguments("CGPoint", ["x", "y"], args)
  return { x: x!, y: y! }
}

/** `CGRect(x:y:width:height:)` with SwiftUI's min/mid/max accessors. */
export function CGRect(...args: unknown[]): LayoutBounds {
  const [x, y, width, height] = geometryArguments("CGRect", ["x", "y", "width", "height"], args)
  return layoutBounds(x!, y!, width!, height!)
}
