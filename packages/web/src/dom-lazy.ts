// Split from dom.ts without behavior change.
import { type LazyViewNode, type LazyViewRange } from "@mun-ui/core/compat"
import { applyDomProps } from "./props.js"
import { type DomRenderContext } from "./shared.js"
import { LazyMeasurementIndex, lazyViewportOffset } from "./lazy-index.js"


export function safeBoundingRect(element: Element): DOMRect | undefined {
  try { return element.getBoundingClientRect() } catch { return undefined }
}

export function lazyEstimate(node: LazyViewNode): number {
  const value = node.props["data-mun-lazy-estimate"]
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number.parseFloat(value) : Number.NaN
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 44
}

export function lazyOverscan(node: LazyViewNode): number {
  const value = node.props["data-mun-lazy-overscan"]
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number.parseFloat(value) : Number.NaN
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 2
}

// Resolving the scroll parent walks every ancestor through getComputedStyle.
// Overflow only changes when the tree is re-rendered, so results are reused
// until the next root pass bumps the generation. Scroll ticks never pay it.
export let lazyScrollParentGeneration = 0
export const lazyScrollParentCache = new WeakMap<HTMLElement, { readonly generation: number; readonly axis: LazyViewNode["axis"]; readonly parent: HTMLElement | null }>()

export function invalidateLazyScrollParents(): void {
  lazyScrollParentGeneration += 1
}

export function lazyScrollParent(element: HTMLElement, axis: LazyViewNode["axis"]): HTMLElement | null {
  const cached = lazyScrollParentCache.get(element)
  if (cached && cached.generation === lazyScrollParentGeneration && cached.axis === axis
    && (!cached.parent || cached.parent.contains(element))) return cached.parent
  const parent = resolveLazyScrollParent(element, axis)
  // A detached candidate (measured while rendering) has no ancestors yet;
  // caching that null would hide the real scroll parent once it is attached.
  if (element.isConnected) lazyScrollParentCache.set(element, { generation: lazyScrollParentGeneration, axis, parent })
  return parent
}

export function resolveLazyScrollParent(element: HTMLElement, axis: LazyViewNode["axis"]): HTMLElement | null {
  const property = axis === "horizontal" ? "overflowX" : "overflowY"
  let parent = element.parentElement
  while (parent) {
    let overflow = parent.style[property]
    try {
      overflow = parent.ownerDocument.defaultView?.getComputedStyle(parent)?.[property] || overflow
    } catch { /* inaccessible CSSOM: fall back to the inline declaration */ }
    if (overflow === "auto" || overflow === "scroll" || overflow === "overlay") return parent
    parent = parent.parentElement
  }
  return null
}

export function lazyGap(node: LazyViewNode): number {
  const style = node.props.style
  if (!style || typeof style !== "object") return 0
  const raw = (style as Record<string, unknown>).gap
  const parsed = typeof raw === "number" ? raw : typeof raw === "string" ? Number.parseFloat(raw) : Number.NaN
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
}

export function lazyMeasurementIndex(context: DomRenderContext, key: string, node: LazyViewNode): LazyMeasurementIndex {
  const estimate = lazyEstimate(node)
  const gap = lazyGap(node)
  let index = context.lazySizeIndexes.get(key)
  if (!index) {
    index = new LazyMeasurementIndex(node.children.length, estimate, gap)
    context.lazySizeIndexes.set(key, index)
  } else {
    index.configure(node.children.length, estimate, gap)
  }
  return index
}

export function lazyViewportMetrics(element: HTMLElement, node: LazyViewNode): { readonly offset: number; readonly viewport: number } {
  const vertical = node.axis !== "horizontal"
  const rect = safeBoundingRect(element)
  const parent = lazyScrollParent(element, node.axis)
  const window = element.ownerDocument.defaultView
  const elementOffset = vertical ? rect?.top ?? 0 : rect?.left ?? 0
  let offset = -elementOffset
  let viewport = vertical ? window?.innerHeight ?? 800 : window?.innerWidth ?? 1200
  if (parent) {
    const parentRect = safeBoundingRect(parent)
    const parentOffset = vertical ? parentRect?.top ?? 0 : parentRect?.left ?? 0
    // Real layout rects are viewport-relative already, so their difference is
    // the scroll viewport origin in lazy-container coordinates. DOM shims and
    // temporarily unmeasurable layouts often return an all-zero rect even when
    // scrollTop/scrollLeft changed; fall back to the explicit scroll offset in
    // that case instead of pinning virtualization to the first window forever.
    const measuredAxis = vertical
      ? Math.max(rect?.height ?? 0, parentRect?.height ?? 0)
      : Math.max(rect?.width ?? 0, parentRect?.width ?? 0)
    offset = measuredAxis > 0
      ? lazyViewportOffset(parentOffset, elementOffset)
      : vertical ? parent.scrollTop : parent.scrollLeft
    viewport = vertical ? parent.clientHeight : parent.clientWidth
    if (!viewport) viewport = vertical ? window?.innerHeight ?? 800 : window?.innerWidth ?? 1200
  }
  return { offset: lazyViewportOffset(offset, 0), viewport: Math.max(1, viewport) }
}

export function lazyRangeForElement(element: HTMLElement, node: LazyViewNode, index: LazyMeasurementIndex): LazyViewRange {
  const metrics = lazyViewportMetrics(element, node)
  return index.rangeForViewport(metrics.offset, metrics.viewport, lazyOverscan(node))
}

export function boundedLazyRange(range: LazyViewRange, count: number): LazyViewRange {
  const start = Math.max(0, Math.min(count, Math.floor(range.start)))
  const end = Math.max(start, Math.min(count, Math.ceil(range.end)))
  return { start, end }
}

export function sameLazyRange(left: LazyViewRange | undefined, right: LazyViewRange): boolean {
  return left?.start === right.start && left.end === right.end
}

export function lazySpacer(context: DomRenderContext, node: LazyViewNode, size: number, position: "before" | "after"): HTMLElement {
  const spacer = context.document.createElement("div")
  applyDomProps(spacer, {
    "data-mun-lazy-spacer": position,
    "aria-hidden": true,
    style: node.axis === "horizontal"
      ? { width: `${Math.max(0, size)}px`, flex: "0 0 auto" }
      : { height: `${Math.max(0, size)}px`, width: "100%", flex: "0 0 auto" },
  }, context)
  return spacer
}
