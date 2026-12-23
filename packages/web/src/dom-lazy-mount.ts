import { collectLogicalViewIdentities, viewIdentityKey, type LazyViewNode, type LazyViewRange, type Transaction } from "@mun-ui/core/compat"
import { appendDomChild, type DomViewRuntime } from "./dom.js"
import { boundedLazyRange, lazyMeasurementIndex, lazyRangeForElement, lazyScrollParent, lazySpacer, sameLazyRange } from "./dom-lazy.js"
import type { LazyMeasurementIndex } from "./lazy-index.js"
import { safeBoundingRect, type DomRenderContext } from "./shared.js"

/** Virtualized stacks: builds the rows near the viewport, measures them and follows scrolling. */

export function fillLazyStack(
  element: HTMLElement,
  key: string,
  node: LazyViewNode,
  render: (range: LazyViewRange) => Node,
  identity: readonly (string | number)[],
  renderItem: ((index: number) => Node) | undefined,
  context: DomRenderContext,
): void {
  const measurement = lazyMeasurementIndex(context, key, node)
  const requested = context.lazyRanges.get(key) ?? lazyRangeForElement(element, node, measurement)
  const range = boundedLazyRange(requested, node.children.length)
  context.lazyRanges.set(key, range)
  const preserved = new Set<string>()
  node.children.forEach((child, index) => {
    if (index >= range.start && index < range.end) return
    for (const logicalIdentity of collectLogicalViewIdentities(child, [...identity, "lazy", index])) {
      preserved.add(viewIdentityKey(logicalIdentity))
    }
  })
  context.preservedLazyStatePrefixes.set(key, preserved)
  if (range.start > 0) appendDomChild(element, lazySpacer(context, node, measurement.hiddenBeforeSize(range.start), "before"), context)
  if (renderItem) {
    for (let index = range.start; index < range.end; index += 1) {
      const wrapper = context.document.createElement("div")
      wrapper.setAttribute("data-mun-lazy-item", "")
      wrapper.setAttribute("data-mun-lazy-index", String(index))
      wrapper.style.boxSizing = "border-box"
      wrapper.style.flex = "0 0 auto"
      if (node.axis !== "horizontal") wrapper.style.width = "100%"
      context.lazyItemMetadata.set(wrapper, { key, index })
      // Key rows by slot so a scrolling window reuses the row that already
      // shows an index instead of re-diffing every row against its
      // neighbour's content.
      context.domKeys.set(wrapper, `\u0000mun-lazy:${index}`)
      context.hasDomKeys = true
      appendDomChild(wrapper, renderItem(index), context)
      appendDomChild(element, wrapper, context)
    }
  } else {
    appendDomChild(element, render(range), context)
  }
  if (range.end < node.children.length) appendDomChild(element, lazySpacer(context, node, measurement.hiddenAfterSize(range.end), "after"), context)
}

export interface LazyMountHost {
  readonly context: DomRenderContext
  readonly container: Element
  readonly viewRuntime: DomViewRuntime
  readonly isStopped: () => boolean
  readonly requestRootUpdate: (transaction?: Transaction, forceAll?: boolean) => void
}

export type LazyMount = ReturnType<typeof createLazyMount>

/** Keeps the lazy stacks of one mount in step with their scroll containers. */
export function createLazyMount({ context, container, viewRuntime, isStopped, requestRootUpdate }: LazyMountHost) {
  const document = context.document
  let lazyMeasureScheduled = false
  let lazyItemObserver: ResizeObserver | undefined
  const lazyViewportTargets = new Set<EventTarget>()
  const lazyStateRetained = (key: string): boolean => {
    if (context.visitedLazyIdentities.has(key)) return true
    // Not visited: keep it only when an enclosing boundary was reused
    // (rendered this pass without re-running its body).
    const owners = context.lazyOwners.get(key)
    if (!owners || owners.length === 0) return false
    if (owners.some(ownerKey => !viewRuntime.boundaries.has(ownerKey))) return false
    return owners.some(ownerKey => viewRuntime.renderedKeys.has(ownerKey) && viewRuntime.boundaries.get(ownerKey)?.renderedBody === false)
  }
  const pruneLazyState = () => {
    const keys = new Set<string>([
      ...context.lazyNodes.keys(),
      ...context.lazyRanges.keys(),
      ...context.lazyMeasurements.keys(),
      ...context.lazySizeIndexes.keys(),
      ...context.preservedLazyStatePrefixes.keys(),
    ])
    for (const key of keys) {
      if (lazyStateRetained(key)) continue
      context.lazyNodes.delete(key)
      context.lazyOwners.delete(key)
      context.lazyRanges.delete(key)
      context.lazyMeasurements.delete(key)
      context.lazySizeIndexes.delete(key)
      context.preservedLazyStatePrefixes.delete(key)
    }
  }
  const refreshLazyRanges = (changedKeys?: Set<string>, elements?: Iterable<HTMLElement>): boolean => {
    if (context.lazyNodes.size === 0) return false
    let changed = false
    for (const element of elements ?? container.querySelectorAll<HTMLElement>("[data-mun-lazy]")) {
      const key = context.lazyKeys.get(element)
      if (!key) continue
      const node = context.lazyNodes.get(key)
      if (!node) continue
      const measurement = lazyMeasurementIndex(context, key, node)
      const next = lazyRangeForElement(element, node, measurement)
      if (!sameLazyRange(context.lazyRanges.get(key), next)) {
        context.lazyRanges.set(key, next)
        changedKeys?.add(key)
        changed = true
      }
    }
    return changed
  }
  // A changed lazy range only needs the View boundaries that enclose that
  // lazy container to re-render. Marking just that path dirty lets the root
  // pass reuse every unrelated boundary instead of forcing the whole mount
  // to re-render on each scroll-driven range shift.
  const requestLazyRangeUpdate = (changedKeys: ReadonlySet<string>): void => {
    for (const key of changedKeys) {
      for (const ownerKey of context.lazyOwners.get(key) ?? []) {
        const owner = viewRuntime.boundaries.get(ownerKey)
        if (owner) owner.scheduled = true
      }
    }
    requestRootUpdate(undefined, false)
  }
  const scheduleLazyMeasure = () => {
    if (isStopped() || lazyMeasureScheduled) return
    lazyMeasureScheduled = true
    queueMicrotask(() => {
      lazyMeasureScheduled = false
      if (isStopped()) return
      const changedKeys = new Set<string>()
      if (refreshLazyRanges(changedKeys)) requestLazyRangeUpdate(changedKeys)
    })
  }
  // Lazy row measurement runs in two phases. Every rect is read first, then
  // sizes are committed and scroll anchoring is applied once per scroll
  // target. Interleaving a scrollTop write with the next row's rect read
  // forced one synchronous layout per measured row.
  // Scroll and resize can fire many times per frame. Measuring on a
  // microtask per event repeated the rect reads (and possibly a render)
  // for each one; coalesce them into a single measurement per frame.
  let lazyFrameScheduled = false
  const scheduleLazyMeasureOnFrame = () => {
    if (isStopped() || lazyFrameScheduled) return
    const window = document.defaultView
    if (typeof window?.requestAnimationFrame !== "function") {
      scheduleLazyMeasure()
      return
    }
    lazyFrameScheduled = true
    window.requestAnimationFrame(() => {
      lazyFrameScheduled = false
      scheduleLazyMeasure()
    })
  }
  const measureLazyItems = (elements: Iterable<HTMLElement>): boolean => {
    interface PendingLazyMeasurement {
      readonly measurement: LazyMeasurementIndex
      readonly index: number
      readonly size: number
      readonly axis: LazyViewNode["axis"]
      readonly scrollTarget: HTMLElement | Window | undefined
      readonly beforeViewport: boolean
    }
    const pending: PendingLazyMeasurement[] = []
    const parentRects = new Map<HTMLElement, DOMRect | undefined>()
    const window = document.defaultView
    for (const element of elements) {
      const metadata = context.lazyItemMetadata.get(element)
      if (!metadata) continue
      const node = context.lazyNodes.get(metadata.key)
      const measurement = context.lazySizeIndexes.get(metadata.key)
      if (!node || !measurement) continue
      const horizontal = node.axis === "horizontal"
      const elementRect = safeBoundingRect(element)
      let size = horizontal ? elementRect?.width : elementRect?.height
      if (!size || !Number.isFinite(size) || size <= 0) {
        // The wrapper can be temporarily unmeasurable while its rendered
        // child already has a stable intrinsic box. This also keeps lazy
        // measurement useful in lightweight DOM implementations that do
        // not lay wrapper elements out themselves.
        const childRect = element.firstElementChild ? safeBoundingRect(element.firstElementChild) : undefined
        size = horizontal ? childRect?.width : childRect?.height
      }
      if (!size || !Number.isFinite(size) || size <= 0) continue

      // Keep the same logical content under the viewport when an overscan
      // row above it changes height. The normal root pass snapshots this
      // adjusted position and therefore does not undo the correction.
      const containerElement = element.parentElement
      const logicalStart = context.lazyRanges.get(metadata.key)?.start ?? 0
      let scrollTarget: HTMLElement | Window | undefined
      let beforeViewport = false
      if (containerElement) {
        const scrollParent = lazyScrollParent(containerElement, node.axis)
        if (scrollParent) {
          if (!parentRects.has(scrollParent)) parentRects.set(scrollParent, safeBoundingRect(scrollParent))
          const parentRect = parentRects.get(scrollParent)
          const measuredAxis = horizontal
            ? Math.max(elementRect?.width ?? 0, parentRect?.width ?? 0)
            : Math.max(elementRect?.height ?? 0, parentRect?.height ?? 0)
          beforeViewport = measuredAxis > 0
            ? horizontal
              ? (elementRect?.right ?? 0) <= (parentRect?.left ?? 0)
              : (elementRect?.bottom ?? 0) <= (parentRect?.top ?? 0)
            : metadata.index < logicalStart
          scrollTarget = scrollParent
        } else if (window) {
          const measuredAxis = horizontal ? elementRect?.width ?? 0 : elementRect?.height ?? 0
          beforeViewport = measuredAxis > 0
            ? horizontal ? (elementRect?.right ?? 0) <= 0 : (elementRect?.bottom ?? 0) <= 0
            : metadata.index < logicalStart
          scrollTarget = window
        }
      }
      pending.push({ measurement, index: metadata.index, size, axis: node.axis, scrollTarget, beforeViewport })
    }

    let changed = false
    const scrollDeltas = new Map<HTMLElement | Window, { x: number; y: number }>()
    for (const item of pending) {
      const delta = item.measurement.set(item.index, item.size)
      if (Math.abs(delta) < 0.01) continue
      changed = true
      if (!item.beforeViewport || !item.scrollTarget) continue
      let total = scrollDeltas.get(item.scrollTarget)
      if (!total) scrollDeltas.set(item.scrollTarget, total = { x: 0, y: 0 })
      if (item.axis === "horizontal") total.x += delta
      else total.y += delta
    }
    for (const [target, delta] of scrollDeltas) {
      if (target === window) {
        (target as Window).scrollBy(delta.x, delta.y)
      } else {
        const element = target as HTMLElement
        if (delta.x) element.scrollLeft += delta.x
        if (delta.y) element.scrollTop += delta.y
      }
    }
    return changed
  }
  // Observed row -> the lazy slot it was measured for. A row element reused
  // for another slot must be measured again even if it never resizes.
  const observedLazyItems = new Map<HTMLElement, string>()
  const pendingLazyResizeTargets = new Set<HTMLElement>()
  let lazyResizeFlushScheduled = false
  const observeLazyItems = () => {
    if (context.lazyNodes.size === 0) {
      lazyItemObserver?.disconnect()
      observedLazyItems.clear()
      return
    }
    const items = container.querySelectorAll<HTMLElement>("[data-mun-lazy-item]")
    if (typeof ResizeObserver === "undefined") {
      if (measureLazyItems(items)) scheduleLazyMeasure()
      return
    }
    // Measuring can write scroll anchoring and row sizes. Doing that inside the
    // observer callback changes observed boxes in the same delivery, which
    // browsers report as "ResizeObserver loop completed with undelivered
    // notifications". Collect the targets and measure on the next frame.
    lazyItemObserver ??= new ResizeObserver(entries => {
      for (const entry of entries) pendingLazyResizeTargets.add(entry.target as HTMLElement)
      if (lazyResizeFlushScheduled) return
      lazyResizeFlushScheduled = true
      const flush = () => {
        lazyResizeFlushScheduled = false
        const targets = [...pendingLazyResizeTargets]
        pendingLazyResizeTargets.clear()
        if (!isStopped() && measureLazyItems(targets)) scheduleLazyMeasure()
      }
      const frame = document.defaultView?.requestAnimationFrame
      if (frame) frame.call(document.defaultView, flush)
      else setTimeout(flush, 0)
    })
    // Observe only rows that entered and drop rows that left. Disconnecting
    // and re-observing everything made the observer re-deliver (and the
    // engine re-measure) every mounted row after each render pass.
    const current = new Set<HTMLElement>()
    items.forEach(element => {
      current.add(element)
      const metadata = context.lazyItemMetadata.get(element)
      const slot = metadata ? `${metadata.key}\u0000${metadata.index}` : ""
      const observedSlot = observedLazyItems.get(element)
      if (observedSlot === slot) return
      if (observedSlot !== undefined) lazyItemObserver!.unobserve(element)
      observedLazyItems.set(element, slot)
      lazyItemObserver!.observe(element)
    })
    for (const element of observedLazyItems.keys()) {
      if (current.has(element)) continue
      observedLazyItems.delete(element)
      lazyItemObserver.unobserve(element)
    }
  }

  const observeLazyViewport = (elements?: Iterable<HTMLElement>) => {
    const listener = scheduleLazyMeasureOnFrame as EventListener
    if (context.lazyNodes.size === 0) {
      for (const target of lazyViewportTargets) {
        target.removeEventListener("scroll", listener)
        target.removeEventListener("resize", listener)
      }
      lazyViewportTargets.clear()
      return
    }
    const targets = new Set<EventTarget>()
    const window = document.defaultView
    if (window) targets.add(window)
    targets.add(container)
    for (const element of elements ?? container.querySelectorAll<HTMLElement>("[data-mun-lazy]")) {
      const key = context.lazyKeys.get(element)
      const node = key ? context.lazyNodes.get(key) : undefined
      const parent = node ? lazyScrollParent(element, node.axis) : null
      if (parent) targets.add(parent)
    }
    // Detached or replaced scroll parents keep handler references alive
    // until unmount unless pruned on every pass.
    for (const target of [...lazyViewportTargets]) {
      if (targets.has(target)) continue
      lazyViewportTargets.delete(target)
      target.removeEventListener("scroll", listener)
      target.removeEventListener("resize", listener)
    }
    for (const target of targets) {
      if (lazyViewportTargets.has(target)) continue
      target.addEventListener("scroll", listener, { passive: true })
      target.addEventListener("resize", listener)
      lazyViewportTargets.add(target)
    }
  }
  const captureLazyScrollPositions = () => {
    const positions = new Map<HTMLElement, { readonly top: number; readonly left: number }>()
    if (context.lazyNodes.size === 0) return positions
    container.querySelectorAll<HTMLElement>("[data-mun-lazy]").forEach(element => {
      const key = context.lazyKeys.get(element)
      const node = key ? context.lazyNodes.get(key) : undefined
      const parent = node ? lazyScrollParent(element, node.axis) : null
      if (parent && !positions.has(parent)) positions.set(parent, { top: parent.scrollTop, left: parent.scrollLeft })
    })
    return positions
  }
  return {
    captureScrollPositions: captureLazyScrollPositions,
    prune: pruneLazyState,
    requestRangeUpdate: requestLazyRangeUpdate,
    /** Runs after each root pass committed. */
    observe(): void {
      observeLazyItems()
      // Both operations inspect the same committed tree. Reuse the static
      // selector result instead of walking the mount twice on every pass.
      const elements = context.lazyNodes.size > 0
        ? container.querySelectorAll<HTMLElement>("[data-mun-lazy]")
        : undefined
      observeLazyViewport(elements)
      const changedKeys = new Set<string>()
      if (refreshLazyRanges(changedKeys, elements)) requestLazyRangeUpdate(changedKeys)
    },
    dispose(): void {
      lazyItemObserver?.disconnect()
      lazyItemObserver = undefined
      observedLazyItems.clear()
      for (const target of lazyViewportTargets) {
        target.removeEventListener("scroll", scheduleLazyMeasureOnFrame)
        target.removeEventListener("resize", scheduleLazyMeasureOnFrame)
      }
      lazyViewportTargets.clear()
    },
  }
}
