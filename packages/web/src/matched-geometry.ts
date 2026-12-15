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
  /** Inherited text styles, so a ghost of a removed element keeps its look. */
  text?: Record<string, string>
}

const inheritedText = ["font", "color", "lineHeight", "letterSpacing", "textAlign", "whiteSpace"] as const
const ghostFadeMs = 220

const registry = new Map<string, MatchedEntry>()

// Frames are viewport rects: continuity is about where the element was on
// screen, and a navigation may restore scroll between snapshot and flush.
function viewportBox(element: Element): DomLayoutBox | undefined {
  const read = (element as Element & { getBoundingClientRect?: () => DOMRect }).getBoundingClientRect
  if (typeof read !== "function") return undefined
  const rect = read.call(element)
  if (!(rect.width > 0) || !(rect.height > 0)) return undefined
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
}

// CSS translate/scale do not apply to inline boxes (a link in a row, say), so
// an inline element animates as inline-block until its channels are back at
// rest; a one-line inline box has the same frame either way.
function transformable(element: Element): void {
  const view = element.ownerDocument?.defaultView
  const style = (element as HTMLElement).style
  if (!view?.getComputedStyle || !style || view.getComputedStyle(element).display !== "inline") return
  const previous = style.getPropertyValue("display")
  style.setProperty("display", "inline-block")
  const started = view.performance?.now?.() ?? Date.now()
  const atRest = () => {
    const computed = view.getComputedStyle(element)
    return ["none", "0px", "0px 0px"].includes(computed.translate || "none") && ["none", "1", "1 1"].includes(computed.scale || "none")
  }
  const settle = () => {
    if (!element.isConnected || (atRest()) || (view.performance?.now?.() ?? Date.now()) - started > 2000) {
      if (previous) style.setProperty("display", previous)
      else style.removeProperty("display")
      return
    }
    view.requestAnimationFrame(settle)
  }
  view.requestAnimationFrame(() => view.requestAnimationFrame(settle))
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

function inheritedTextOf(element: Element): Record<string, string> | undefined {
  const computed = element.ownerDocument?.defaultView?.getComputedStyle?.(element)
  if (!computed) return undefined
  const text: Record<string, string> = {}
  for (const property of inheritedText) text[property] = computed[property]
  return text
}

function reducedMotion(element: Element): boolean {
  try { return element.ownerDocument?.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true } catch { return false }
}

/**
 * Starting box for the FLIP. Scaling width and height separately would
 * stretch text, so the arriving element scales by one factor (the height
 * ratio) and starts with its top-leading corner on the departed frame's.
 */
function uniformStart(before: DomLayoutBox, after: DomLayoutBox): DomLayoutBox {
  const scale = before.height / after.height
  return { left: before.left, top: before.top, width: after.width * scale, height: after.height * scale }
}

/**
 * A copy of the departed element stays on top of the arriving one, follows
 * its frame (which already includes the FLIP transform) and fades out while
 * the arriving element fades in.
 */
function crossfade(departed: MatchedEntry, element: Element): void {
  const view = element.ownerDocument?.defaultView
  const body = element.ownerDocument?.body
  if (!view || !body || typeof view.requestAnimationFrame !== "function") return
  const from = departed.box
  const ghost = departed.element.cloneNode(true) as HTMLElement
  if (!ghost.style) return
  ghost.removeAttribute(attribute)
  ghost.setAttribute("data-mun-matched-ghost", "")
  ghost.setAttribute("aria-hidden", "true")
  ghost.setAttribute("inert", "")
  Object.assign(ghost.style, departed.text ?? {}, {
    position: "fixed", left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px`,
    margin: "0", boxSizing: "border-box", pointerEvents: "none", transformOrigin: "0 0",
    translate: "none", scale: "none", transform: "none", zIndex: "2147483647",
  })
  body.appendChild(ghost)
  ;(element as Element & { animate?: Element["animate"] }).animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: ghostFadeMs, easing: "ease-out" })
  const start = view.performance.now()
  const follow = (now: number): void => {
    const progress = Math.min(1, Math.max(0, (now - start) / ghostFadeMs))
    if (!element.isConnected || progress >= 1) { ghost.remove(); return }
    const rect = element.getBoundingClientRect()
    ghost.style.transform = `translate(${rect.left - from.left}px, ${rect.top - from.top}px) scale(${rect.height / from.height})`
    ghost.style.opacity = String(1 - progress)
    view.requestAnimationFrame(follow)
  }
  follow(start)
}

/** Re-read the frames of registered elements just before a pass mutates the DOM. */
export function snapshotMatchedGeometry(): void {
  for (const [key, entry] of registry) {
    if (!entry.element.isConnected) continue
    const box = viewportBox(entry.element)
    if (!box) { registry.delete(key); continue }
    entry.box = box
    entry.text = inheritedTextOf(entry.element)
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
    const previous = registry.get(key)
    if (previous && previous.element !== element && !previous.element.isConnected && !disabled) transformable(element)
    const after = viewportBox(element)
    if (!after) continue
    // The renderer may reuse one node for both Views (same position, new
    // frame) or replace it; either way the id's frame moved within this pass.
    const continues = previous && (previous.element === element || !previous.element.isConnected)
    if (continues && !disabled && !sameBox(previous.box, after)) {
      const moved = animateDomLayout(element, uniformStart(previous.box, after), after, animation ?? Animation.default, "matched")
      if (moved && previous.element !== element && !reducedMotion(element)) crossfade(previous, element)
    }
    // Text styles are read in snapshotMatchedGeometry, before the next pass
    // can remove the element.
    registry.set(key, { element, box: after, text: previous?.element === element ? previous.text : undefined })
  }
}

/** Test hook: forget every recorded frame. */
export function resetMatchedGeometry(): void { registry.clear() }
