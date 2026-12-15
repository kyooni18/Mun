import { Animation } from "@mun-ui/core/compat"
import { animateDomLayout, type DomLayoutBox } from "./motion.js"

/**
 * `.matchedGeometryEffect(id:in:)` on the DOM.
 *
 * Every committed pass records the frame of each element that carries a
 * matched id, in document coordinates so page scroll between passes does not
 * skew it. When a pass removes the element holding an id and another element
 * now holds it (or the renderer reused the node with a new frame), it FLIPs
 * from the frame recorded before the pass.
 * The registry is document-wide: separately mounted roots share namespaces.
 */

const attribute = "data-mun-matched-geometry"

interface MatchedEntry {
  element: Element
  box: DomLayoutBox
}

const registry = new Map<string, MatchedEntry>()

function documentBox(element: Element): DomLayoutBox | undefined {
  const read = (element as Element & { getBoundingClientRect?: () => DOMRect }).getBoundingClientRect
  if (typeof read !== "function") return undefined
  const rect = read.call(element)
  if (!(rect.width > 0) || !(rect.height > 0)) return undefined
  const view = element.ownerDocument?.defaultView
  return { left: rect.left + (view?.scrollX ?? 0), top: rect.top + (view?.scrollY ?? 0), width: rect.width, height: rect.height }
}

function toViewport(box: DomLayoutBox, element: Element): DomLayoutBox {
  const view = element.ownerDocument?.defaultView
  return { left: box.left - (view?.scrollX ?? 0), top: box.top - (view?.scrollY ?? 0), width: box.width, height: box.height }
}

function matchedElements(root: ParentNode | undefined): Element[] {
  if (!root || typeof (root as ParentNode).querySelectorAll !== "function") return []
  const found = [...root.querySelectorAll(`[${attribute}]`)]
  if ((root as Element).nodeType === 1 && (root as Element).hasAttribute?.(attribute)) found.unshift(root as Element)
  return found
}

function sameBox(a: DomLayoutBox, b: DomLayoutBox): boolean {
  return Math.abs(a.left - b.left) < 0.5 && Math.abs(a.top - b.top) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5
}

/** Re-read the frames of registered elements just before a pass mutates the DOM. */
export function snapshotMatchedGeometry(): void {
  for (const [key, entry] of registry) {
    if (!entry.element.isConnected) continue
    const box = documentBox(entry.element)
    if (box) entry.box = box
    else registry.delete(key)
  }
}

/**
 * After a pass commits: animate ids that moved to a new element, then record
 * the current frames. `animation` is the pass's transaction animation; a pass
 * without one (undefined or null) still animates with the default spring, as a matched id is an
 * explicit request for continuity. `disabled` honours disablesAnimations.
 */
export function flushMatchedGeometry(root: ParentNode | undefined, animation: Animation | null | undefined, disabled: boolean): void {
  if (registry.size === 0 && !root) return
  const seen = new Set<string>()
  for (const element of matchedElements(root)) {
    const key = element.getAttribute(attribute)
    if (!key || seen.has(key)) continue
    seen.add(key)
    const after = documentBox(element)
    if (!after) continue
    const previous = registry.get(key)
    // The renderer may reuse one node for both Views (same position, new
    // frame) or replace it; either way the id's frame moved within this pass.
    const continues = previous && (previous.element === element || !previous.element.isConnected)
    if (continues && !disabled && !sameBox(previous.box, after)) {
      animateDomLayout(element, toViewport(previous.box, element), toViewport(after, element), animation ?? Animation.default)
    }
    registry.set(key, { element, box: after })
  }
}

/** Test hook: forget every recorded frame. */
export function resetMatchedGeometry(): void { registry.clear() }
