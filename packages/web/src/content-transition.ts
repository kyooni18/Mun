import { Animation, type ContentTransition, type SymbolReplacementFallback, type TextTransitionDirection } from "@mun-ui/core/compat"
import { createInterpolator } from "@mun-ui/animation"
import { munMotion, type MotionHandle } from "./element-motion.js"
import { flushStyleWrites } from "./motion.js"
import {
  createSvgPathInterpolator,
  mapSvgPathBetweenViewBoxes,
  matchSvgPathLayers,
  svgPathLength,
  type SvgPathMatchInput,
} from "./path-interpolation.js"

interface ContentRect {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

export interface WebSymbolContentTransitionPlan {
  complete(): void
  cancel(): void
}

export type WebCandidatePropsReader = (element: Element) => Record<string, unknown> | null | undefined

const activeContentTransitions = new WeakMap<Element, { cancel(): void }>()

function normalizedRect(element: Element): ContentRect | undefined {
  try {
    const rect = element.getBoundingClientRect()
    const value = { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
    return Object.values(value).every(Number.isFinite) && value.width > 0 && value.height > 0 ? value : undefined
  } catch {
    return undefined
  }
}

// One live MediaQueryList per window; its .matches tracks the preference.
const reducedMotionQueries = new WeakMap<Window, MediaQueryList | null>()

function reducedMotion(element: Element): boolean {
  try {
    const view = element.ownerDocument.defaultView
    if (!view) return false
    let query = reducedMotionQueries.get(view)
    if (query === undefined) {
      query = view.matchMedia?.("(prefers-reduced-motion: reduce)") ?? null
      reducedMotionQueries.set(view, query)
    }
    return query?.matches === true
  } catch { return false }
}

function replaceActiveTransition(element: Element, next: { cancel(): void } | undefined): void {
  activeContentTransitions.get(element)?.cancel()
  if (next) activeContentTransitions.set(element, next)
  else activeContentTransitions.delete(element)
}

export function cancelWebContentTransition(element: Element): void {
  replaceActiveTransition(element, undefined)
}

function finishTracked(element: Element, handle: MotionHandle, cleanup: () => void): MotionHandle {
  let finished = false
  const finish = () => {
    if (finished) return
    finished = true
    cleanup()
    if (activeContentTransitions.get(element) === tracked) activeContentTransitions.delete(element)
  }
  const tracked: MotionHandle = {
    finished: handle.finished,
    cancel() { handle.cancel(); finish() },
  }
  replaceActiveTransition(element, tracked)
  void handle.finished.then(finish, finish)
  return tracked
}

function fallbackDirection(fallback: SymbolReplacementFallback): number {
  if (fallback === "downUp") return -1
  if (fallback === "upDown") return 1
  return 0
}

function unitProgress(value: number): number {
  return Math.max(0, Math.min(1, value))
}

function stagedString(element: Element, name: string, propsReader?: WebCandidatePropsReader): string | undefined {
  const value = propsReader?.(element)?.[name]
  if (typeof value === "string") return value
  const attribute = element.getAttribute(name)
  return attribute === null ? undefined : attribute
}

function svgLayerMap(root: Element, propsReader?: WebCandidatePropsReader): Map<string, Element> {
  const result = new Map<string, Element>()
  for (const child of root.children) {
    const id = stagedString(child, "data-mun-symbol-layer", propsReader)
    if (id) result.set(id, child)
  }
  return result
}

function isOrdinalLayerId(id: string): boolean {
  return /^layer:\d+$/.test(id)
}

interface SymbolLayerTarget {
  readonly id: string
  readonly d?: string
  readonly fill?: string
  readonly stroke?: string
  readonly strokeWidth?: string
  readonly opacity?: string
  readonly transform?: string
}

function symbolLayerTarget(element: Element, id: string, propsReader?: WebCandidatePropsReader): SymbolLayerTarget {
  return {
    id,
    d: stagedString(element, "d", propsReader),
    fill: stagedString(element, "fill", propsReader),
    stroke: stagedString(element, "stroke", propsReader),
    strokeWidth: stagedString(element, "stroke-width", propsReader) ?? stagedString(element, "strokeWidth", propsReader),
    opacity: stagedString(element, "opacity", propsReader),
    transform: stagedString(element, "transform", propsReader),
  }
}

function fixedSvgOverlay(root: Element, rect: ContentRect): SVGSVGElement | undefined {
  const document = root.ownerDocument
  if (!document.body) return undefined
  const overlay = root.namespaceURI === "http://www.w3.org/2000/svg" && root.localName === "svg"
    ? root.cloneNode(false) as SVGSVGElement
    : document.createElementNS("http://www.w3.org/2000/svg", "svg")
  overlay.removeAttribute("id")
  overlay.removeAttribute("role")
  overlay.removeAttribute("aria-label")
  overlay.setAttribute("aria-hidden", "true")
  overlay.setAttribute("data-mun-symbol-transition-layer", "")
  // Preserve inherited presentation attributes/classes and inline styling from
  // the live symbol. Paths commonly use currentColor or inherit fill/stroke,
  // so recreating a bare <svg> can visibly change the disappearing layer.
  overlay.style.position = "fixed"
  overlay.style.left = `${rect.left}px`
  overlay.style.top = `${rect.top}px`
  overlay.style.width = `${rect.width}px`
  overlay.style.height = `${rect.height}px`
  overlay.style.pointerEvents = "none"
  overlay.style.overflow = "visible"
  overlay.style.zIndex = "2147483645"
  document.body.appendChild(overlay)
  return overlay
}

function startWholeSymbolTransition(
  live: Element,
  oldClone: SVGSVGElement,
  animation: Animation,
  fallback: SymbolReplacementFallback,
): void {
  const style = (live as SVGSVGElement).style
  const oldStyle = oldClone.style
  const previousOpacity = style.opacity
  const previousTransform = style.transform
  const direction = fallbackDirection(fallback)
  const distance = Math.max(4, (normalizedRect(live)?.height ?? 24) * 0.14)
  const handle = munMotion.animate({
    animation,
    onUpdate(raw) {
      const progress = unitProgress(raw)
      style.opacity = String(progress)
      oldStyle.opacity = String(1 - progress)
      if (direction !== 0) {
        style.transform = `translateY(${direction * distance * (1 - raw)}px)`
        oldStyle.transform = `translateY(${-direction * distance * raw}px)`
      }
    },
  })
  finishTracked(live, handle, () => {
    style.opacity = previousOpacity
    style.transform = previousTransform
    oldClone.remove()
  })
}

function startLayerTransition(
  live: Element,
  oldOverlay: SVGSVGElement | undefined,
  enteringIds: ReadonlySet<string>,
  animation: Animation,
  fallback: SymbolReplacementFallback,
): void {
  const layers = svgLayerMap(live)
  const entering = [...enteringIds].map(id => layers.get(id)).filter((value): value is Element => Boolean(value))
  const oldPaths = oldOverlay ? [...oldOverlay.children] as Element[] : []
  if (entering.length === 0 && oldPaths.length === 0) {
    oldOverlay?.remove()
    return
  }
  const direction = fallbackDirection(fallback)
  const distance = Math.max(3, (normalizedRect(live)?.height ?? 24) * 0.11)
  const saved = entering.map(element => {
    const style = (element as SVGElement).style
    const value = { element, opacity: style.opacity, transform: style.transform, transformBox: style.transformBox, transformOrigin: style.transformOrigin }
    style.transformBox = "fill-box"
    style.transformOrigin = "center"
    return value
  })
  for (const element of oldPaths) {
    const style = (element as SVGElement).style
    style.transformBox = "fill-box"
    style.transformOrigin = "center"
  }
  const handle = munMotion.animate({
    animation,
    onUpdate(raw) {
      const progress = unitProgress(raw)
      for (const { element } of saved) {
        const style = (element as SVGElement).style
        style.opacity = String(progress)
        if (direction !== 0) style.transform = `translateY(${direction * distance * (1 - raw)}px)`
      }
      for (const element of oldPaths) {
        const style = (element as SVGElement).style
        style.opacity = String(1 - progress)
        if (direction !== 0) style.transform = `translateY(${-direction * distance * raw}px)`
      }
    },
  })
  finishTracked(live, handle, () => {
    for (const item of saved) {
      const style = (item.element as SVGElement).style
      style.opacity = item.opacity
      style.transform = item.transform
      style.transformBox = item.transformBox
      style.transformOrigin = item.transformOrigin
    }
    oldOverlay?.remove()
  })
}

function pathMorph(from: string | null, to: string | undefined): ((progress: number) => string) | undefined {
  if (!from || !to) return undefined
  try { return createSvgPathInterpolator(from, to) }
  catch { return undefined }
}

function pathInput(element: Element): SvgPathMatchInput | undefined {
  const d = element.getAttribute("d")
  if (!d) return undefined
  return {
    id: element.getAttribute("data-mun-symbol-layer") ?? undefined,
    d,
    fill: element.getAttribute("fill") ?? undefined,
    stroke: element.getAttribute("stroke") ?? undefined,
    strokeWidth: element.getAttribute("stroke-width") ?? undefined,
  }
}

function targetInput(target: SymbolLayerTarget): SvgPathMatchInput | undefined {
  if (!target.d) return undefined
  return { id: target.id, d: target.d, fill: target.fill, stroke: target.stroke, strokeWidth: target.strokeWidth }
}

function colorMixer(from: string | null, to: string | undefined): ((progress: number) => string) | undefined {
  if (!from || !to || from === to || from === "none" || to === "none") return undefined
  try { return createInterpolator(from, to, { type: "color", color: { space: "oklab" } }) as (progress: number) => string }
  catch { return undefined }
}

function numericMixer(from: string | null, to: string | undefined): ((progress: number) => string) | undefined {
  const left = from === null ? Number.NaN : Number(from)
  const right = to === undefined ? Number.NaN : Number(to)
  if (!Number.isFinite(left) || !Number.isFinite(right) || left === right) return undefined
  return progress => String(left + (right - left) * progress)
}

function transformMixer(from: string | null, to: string | undefined): ((progress: number) => string) | undefined {
  if (!from || !to || from === to) return undefined
  try { return createInterpolator(from, to, { type: "transform" }) as (progress: number) => string }
  catch { return undefined }
}

function presentationMorph(source: Element, target: SymbolLayerTarget): (progress: number) => void {
  const fill = colorMixer(source.getAttribute("fill"), target.fill)
  const stroke = colorMixer(source.getAttribute("stroke"), target.stroke)
  const strokeWidth = numericMixer(source.getAttribute("stroke-width"), target.strokeWidth)
  const opacity = numericMixer(source.getAttribute("opacity"), target.opacity)
  const transform = transformMixer(source.getAttribute("transform"), target.transform)
  return progress => {
    if (fill) source.setAttribute("fill", fill(progress))
    if (stroke) source.setAttribute("stroke", stroke(progress))
    if (strokeWidth) source.setAttribute("stroke-width", strokeWidth(progress))
    if (opacity) source.setAttribute("opacity", opacity(progress))
    if (transform) source.setAttribute("transform", transform(progress))
  }
}

function isStrokeOnly(target: SymbolLayerTarget): boolean {
  return Boolean(target.stroke && target.stroke !== "none" && (!target.fill || target.fill === "none"))
}

function presentationKindForElement(element: Element): "stroke" | "fill" | "mixed" {
  const stroke = element.getAttribute("stroke")
  const fill = element.getAttribute("fill")
  const hasStroke = Boolean(stroke && stroke !== "none")
  const hasFill = Boolean(fill && fill !== "none")
  if (hasStroke && hasFill) return "mixed"
  return hasStroke ? "stroke" : "fill"
}

/**
 * Morph unmatched semantic layers instead of fading the entire symbol. This is
 * what makes arbitrary icon packs useful: explicit layer names may differ, but
 * their actual geometry still has a continuous path from old to new.
 */
function startMorphingLayerTransition(
  live: Element,
  oldOverlay: SVGSVGElement | undefined,
  targets: readonly SymbolLayerTarget[],
  animation: Animation,
  fallback: SymbolReplacementFallback,
  allowTopologyDuplication: boolean,
): void {
  const liveLayers = svgLayerMap(live)
  const entering = targets.map(target => liveLayers.get(target.id)).filter((value): value is Element => Boolean(value))
  const oldPaths = oldOverlay ? [...oldOverlay.children] as Element[] : []
  if (entering.length === 0 && oldPaths.length === 0) {
    oldOverlay?.remove()
    return
  }

  const savedEntering = entering.map(element => {
    const style = (element as SVGElement).style
    const saved = {
      element,
      opacity: style.opacity,
      transform: style.transform,
      transformBox: style.transformBox,
      transformOrigin: style.transformOrigin,
    }
    style.opacity = "0"
    style.transformBox = "fill-box"
    style.transformOrigin = "center"
    return saved
  })
  const sourceInputs = oldPaths.map(pathInput)
  const targetInputs = targets.map(targetInput)
  const validSourceIndices = sourceInputs.map((value, index) => value ? index : -1).filter(index => index >= 0)
  const validTargetIndices = targetInputs.map((value, index) => value ? index : -1).filter(index => index >= 0)
  const matches = matchSvgPathLayers(
    validSourceIndices.map(index => sourceInputs[index]!),
    validTargetIndices.map(index => targetInputs[index]!),
  )
  const matchedSources = new Set<number>()
  const matchedTargets = new Set<number>()
  const pairs = matches.map(match => {
    const sourceIndex = validSourceIndices[match.sourceIndex]
    const targetIndex = validTargetIndices[match.targetIndex]
    const source = oldPaths[sourceIndex]
    const target = targets[targetIndex]
    matchedSources.add(sourceIndex)
    matchedTargets.add(targetIndex)
    const morph = pathMorph(source.getAttribute("d"), target.d)
    const style = (source as SVGElement).style
    style.transformBox = "fill-box"
    style.transformOrigin = "center"
    return { source, target, morph, presentation: presentationMorph(source, target), confidence: match.confidence }
  })

  // For unrelated shapes with no semantic common layer, preserve full
  // continuity across topology changes by splitting/merging the closest
  // geometry. When semantic common layers exist, additions/removals should
  // remain additions/removals (e.g. a slash drawing onto Wi-Fi), not steal an
  // unrelated base contour merely to avoid an appearance animation.
  if (allowTopologyDuplication && oldPaths.length > 0) {
    for (let targetIndex = 0; targetIndex < targets.length; targetIndex += 1) {
      if (matchedTargets.has(targetIndex) || !targets[targetIndex].d) continue
      const candidates = oldPaths.map((source, sourceIndex) => ({ source, sourceIndex, input: pathInput(source) })).filter(item => item.input)
      const one = targetInput(targets[targetIndex])
      if (!one || candidates.length === 0) continue
      const best = matchSvgPathLayers(candidates.map(item => item.input!), [one]).sort((a, b) => b.confidence - a.confidence)[0]
      if (!best) continue
      const template = candidates[best.sourceIndex].source
      const duplicate = template.cloneNode(true) as Element
      oldOverlay?.appendChild(duplicate)
      const style = (duplicate as SVGElement).style
      style.transformBox = "fill-box"
      style.transformOrigin = "center"
      const target = targets[targetIndex]
      pairs.push({
        source: duplicate,
        target,
        morph: pathMorph(duplicate.getAttribute("d"), target.d),
        presentation: presentationMorph(duplicate, target),
        confidence: best.confidence,
      })
      matchedTargets.add(targetIndex)
    }
  }

  const disappearing = oldPaths.filter((_path, index) => !matchedSources.has(index))
  const appearing = savedEntering.filter((_item, index) => !matchedTargets.has(index))
  for (const element of disappearing) {
    const style = (element as SVGElement).style
    style.transformBox = "fill-box"
    style.transformOrigin = "center"
  }
  const disappearingStrokes = new Map<Element, number>()
  for (const element of disappearing) {
    const input = pathInput(element)
    if (input && presentationKindForElement(element) === "stroke") {
      try { disappearingStrokes.set(element, Math.max(0.01, svgPathLength(input.d))) }
      catch { /* malformed external paths retain the regular fallback */ }
    }
  }
  const direction = fallbackDirection(fallback)
  const distance = Math.max(3, (normalizedRect(live)?.height ?? 24) * 0.1)

  const handle = munMotion.animate({
    animation,
    onUpdate(raw) {
      const progress = unitProgress(raw)
      // Opacity must remain a legal CSS value, while transforms deliberately
      // consume unclamped spring progress so the visual can overshoot/settle.
      const springScale = Math.max(0.5, 1 + (raw - progress) * 0.28)
      for (const { source, morph, presentation, confidence } of pairs) {
        // Poor correspondence should not extrapolate geometry far enough to
        // invert a concave shape. High-confidence matches retain the full
        // spring overshoot; uncertain matches keep the silhouette monotonic
        // while the wrapper still carries spring energy.
        const geometryProgress = confidence >= 0.55 ? raw : progress
        if (morph) source.setAttribute("d", morph(geometryProgress))
        presentation(progress)
        const style = (source as SVGElement).style
        style.opacity = "1"
        style.transform = `scale(${springScale})`
      }
      for (const element of disappearing) {
        const style = (element as SVGElement).style
        const strokeLength = disappearingStrokes.get(element)
        if (strokeLength !== undefined) {
          style.opacity = "1"
          style.strokeDasharray = String(strokeLength)
          style.strokeDashoffset = String(strokeLength * progress)
          style.transform = ""
        } else {
          style.opacity = String(1 - progress)
          style.transform = direction === 0
            ? `scale(${Math.max(0.8, 1 - raw * 0.12)})`
            : `translateY(${-direction * distance * raw}px) scale(${Math.max(0.8, 1 - raw * 0.08)})`
        }
      }
      for (const { element } of appearing) {
        const style = (element as SVGElement).style
        const target = targets.find(item => item.id === element.getAttribute("data-mun-symbol-layer"))
        if (target && isStrokeOnly(target) && target.d) {
          const length = Math.max(0.01, svgPathLength(target.d))
          style.opacity = "1"
          style.strokeDasharray = String(length)
          style.strokeDashoffset = String(length * (1 - progress))
          style.transform = ""
        } else {
          style.opacity = String(progress)
          style.transform = direction === 0
            ? `scale(${0.88 + raw * 0.12})`
            : `translateY(${direction * distance * (1 - raw)}px) scale(${0.92 + raw * 0.08})`
        }
      }
    },
  })
  finishTracked(live, handle, () => {
    for (const item of savedEntering) {
      const style = (item.element as SVGElement).style
      style.opacity = item.opacity
      style.transform = item.transform
      style.transformBox = item.transformBox
      style.transformOrigin = item.transformOrigin
      style.strokeDasharray = ""
      style.strokeDashoffset = ""
    }
    oldOverlay?.remove()
  })
}

/**
 * Snapshot the disappearing part of a VectorSymbol before reconciliation.
 * Matched layers remain live and are morphed through the attribute-motion lane.
 */
export function prepareWebSymbolContentTransition(
  live: Element,
  candidate: Element,
  transition: ContentTransition,
  animation: Animation | null | undefined,
  candidateProps?: WebCandidatePropsReader,
): WebSymbolContentTransitionPlan | undefined {
  if (transition.descriptor.kind !== "symbolEffect" || !animation || reducedMotion(live)) return undefined
  if (live.getAttribute("data-mun") !== "VectorSymbol" || stagedString(candidate, "data-mun", candidateProps) !== "VectorSymbol") return undefined
  const rect = normalizedRect(live)
  if (!rect) return undefined
  replaceActiveTransition(live, undefined)
  const before = svgLayerMap(live)
  const after = svgLayerMap(candidate, candidateProps)
  const beforeViewBox = live.getAttribute("viewBox") ?? undefined
  const afterViewBox = stagedString(candidate, "viewBox", candidateProps)
  const effect = transition.descriptor.effect.descriptor
  const matchingIds = [...before.keys()].filter(id => after.has(id))
  // Generated ordinal IDs describe source order, not semantic identity. For
  // automatic/magic replacement we therefore morph the complete geometry.
  // Explicit author IDs still preserve true semantic sublayers in-place.
  const common = new Set(
    effect.mode === "magicReplace" || effect.mode === "automatic"
      ? matchingIds.filter(id => !isOrdinalLayerId(id))
      : matchingIds,
  )
  const whole = effect.mode === "wholeSymbol"

  if (whole) {
    const overlay = fixedSvgOverlay(live, rect)
    if (!overlay) return undefined
    for (const child of live.children) overlay.appendChild(child.cloneNode(true))
    let cancelled = false
    return {
      complete() {
        if (cancelled) return
        startWholeSymbolTransition(live, overlay, animation, effect.fallback)
      },
      cancel() { cancelled = true; overlay.remove() },
    }
  }

  const oldOnly = [...before.keys()].filter(id => !common.has(id))
  const newOnlyIds = [...after.keys()].filter(id => !common.has(id))
  const newOnly = new Set(newOnlyIds)
  const morphTargets = newOnlyIds.map(id => {
    const target = symbolLayerTarget(after.get(id)!, id, candidateProps)
    return target.d && beforeViewBox !== afterViewBox
      ? { ...target, d: mapSvgPathBetweenViewBoxes(target.d, afterViewBox, beforeViewBox) }
      : target
  })
  let overlay: SVGSVGElement | undefined
  if (oldOnly.length > 0) {
    overlay = fixedSvgOverlay(live, rect)
    if (overlay) for (const id of oldOnly) overlay.appendChild(before.get(id)!.cloneNode(true))
  }
  let cancelled = false
  return {
    complete() {
      if (cancelled) return
      if (effect.mode === "magicReplace" || effect.mode === "automatic") {
        startMorphingLayerTransition(live, overlay, morphTargets, animation, effect.fallback, common.size === 0)
      } else {
        startLayerTransition(live, overlay, newOnly, animation, effect.fallback)
      }
    },
    cancel() { cancelled = true; overlay?.remove() },
  }
}

function graphemes(value: string): string[] {
  const Segmenter = (Intl as unknown as { Segmenter?: new (locale?: string, options?: { granularity: "grapheme" }) => { segment(value: string): Iterable<{ segment: string }> } }).Segmenter
  if (!Segmenter) return Array.from(value)
  try { return [...new Segmenter(undefined, { granularity: "grapheme" }).segment(value)].map(item => item.segment) }
  catch { return Array.from(value) }
}

function lcsPairs(left: readonly string[], right: readonly string[]): Map<number, number> {
  const rows = left.length + 1
  const columns = right.length + 1
  const table = Array.from({ length: rows }, () => new Uint16Array(columns))
  for (let i = left.length - 1; i >= 0; i -= 1) {
    for (let j = right.length - 1; j >= 0; j -= 1) {
      table[i][j] = left[i] === right[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1])
    }
  }
  const result = new Map<number, number>()
  let i = 0
  let j = 0
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) { result.set(i, j); i += 1; j += 1 }
    else if (table[i + 1][j] >= table[i][j + 1]) i += 1
    else j += 1
  }
  return result
}

const maximumGraphemeMatchingCells = 65_536

function copyTextStyle(source: Element, target: HTMLElement): void {
  try {
    const style = source.ownerDocument.defaultView?.getComputedStyle(source)
    if (!style) return
    target.lang = source.closest("[lang]")?.getAttribute("lang") ?? source.ownerDocument.documentElement.lang
    // Copy computed longhands, including new font axes and engine-specific paint.
    for (let i = 0; i < style.length; i++) {
      const name = style.item(i)
      if (!/^(?:font(?:-|$)|text-|color$|line-height$|letter-spacing$|word-|white-space|direction$|unicode-bidi$|writing-mode$|tab-size$|hyphens$|-webkit-(?:text-|font-))/.test(name)) continue
      if (name === "-webkit-text-fill-color" && style.getPropertyValue(name) === style.color) continue
      const value = style.getPropertyValue(name)
      if (value) target.style.setProperty(name, value)
    }
  } catch { /* detached/synthetic DOM can omit computed styles */ }
}

/**
 * The overlay is fixed at the viewport origin and translated to the host's
 * box every frame, so it follows the host through layout animations, scroll
 * and ancestor transforms instead of staying where the host was at start.
 */
/** The host's on-screen origin, its layout size, and the scale ancestors' transforms apply to it. */
interface HostFrame extends ContentRect { sx: number; sy: number }

/**
 * One layout read of the host. A layout animation on an ancestor (FLIP)
 * scales the host while it plays; the overlay lives outside that ancestor,
 * so it applies the same scale itself. offsetWidth is rounded, so
 * sub-pixel differences count as no scale.
 */
function hostFrame(element: Element): HostFrame | undefined {
  const rect = normalizedRect(element)
  if (!rect) return undefined
  // CSS zoom on <html>/<body> applies to the fixed overlay a second time:
  // rects are in zoomed pixels, the overlay's own px are multiplied again.
  const root = element.ownerDocument.documentElement
  const zoom = root.offsetWidth > 0 ? root.getBoundingClientRect().width / root.offsetWidth : 1
  if (zoom > 0 && Math.abs(zoom - 1) > 0.01 && Math.abs(zoom - 1) < 20) {
    const { offsetWidth, offsetHeight } = element as Partial<HTMLElement>
    const sx = offsetWidth && offsetWidth > 0 ? rect.width / zoom / offsetWidth : 1
    const sy = offsetHeight && offsetHeight > 0 ? rect.height / zoom / offsetHeight : 1
    return { left: rect.left / zoom, top: rect.top / zoom, width: rect.width / zoom / (Math.abs(sx - 1) > 0.01 ? sx : 1), height: rect.height / zoom / (Math.abs(sy - 1) > 0.01 ? sy : 1), sx: Math.abs(sx - 1) > 0.01 ? sx : 1, sy: Math.abs(sy - 1) > 0.01 ? sy : 1 }
  }
  const { offsetWidth, offsetHeight } = element as Partial<HTMLElement>
  const axis = (visual: number, layout: number | undefined) =>
    typeof layout === "number" && layout > 0 && Math.abs(visual - layout) > 1 ? { size: layout, scale: visual / layout } : { size: visual, scale: 1 }
  const x = axis(rect.width, offsetWidth)
  const y = axis(rect.height, offsetHeight)
  // Follow a uniform scale (zoom, a scale effect), never a stretch: glyphs
  // squeezed to fit a box mid-resize read as distortion, not motion.
  if (Math.abs(x.scale - y.scale) > 0.01) return { left: rect.left + (rect.width - x.size) / 2, top: rect.top + (rect.height - y.size) / 2, width: x.size, height: y.size, sx: 1, sy: 1 }
  return { left: rect.left, top: rect.top, width: x.size, height: y.size, sx: x.scale, sy: y.scale }
}

/**
 * The overlay is absolutely positioned in document space, not fixed to the
 * layout viewport: pinch-zoom and scrolling move the page and the overlay
 * together, so the two can never drift apart. Per-frame translation is
 * relative to the document origin, measured once here.
 */
const overlayOrigins = new WeakMap<Element, { x: number; y: number }>()

function documentOffset(overlay: Element, zoom: number): { x: number; y: number } {
  const win = overlay.ownerDocument.defaultView
  const rect = overlay.getBoundingClientRect()
  return { x: rect.left / zoom + (win?.scrollX ?? 0), y: rect.top / zoom + (win?.scrollY ?? 0) }
}

function rootZoom(document: Document): number {
  const root = document.documentElement
  const zoom = root.offsetWidth > 0 ? root.getBoundingClientRect().width / root.offsetWidth : 1
  return zoom > 0 && Math.abs(zoom - 1) > 0.01 && Math.abs(zoom - 1) < 20 ? zoom : 1
}

/** Translation that puts the overlay on `rect` (viewport coordinates) in its document-anchored space. */
function positionOverlay(overlay: HTMLElement, rect: { left: number; top: number }): void {
  const win = overlay.ownerDocument.defaultView
  const origin = overlayOrigins.get(overlay) ?? { x: 0, y: 0 }
  overlay.style.left = `${rect.left + (win?.scrollX ?? 0) - origin.x}px`
  overlay.style.top = `${rect.top + (win?.scrollY ?? 0) - origin.y}px`
}

function makeTextOverlay(element: Element, rect: ContentRect): HTMLDivElement | undefined {
  const document = element.ownerDocument
  if (!document.body) return undefined
  const overlay = document.createElement("div")
  overlay.setAttribute("aria-hidden", "true")
  overlay.setAttribute("data-mun-text-transition-layer", "")
  overlay.style.cssText = `position:absolute;left:0;top:0;width:${rect.width}px;height:${rect.height}px;transform-origin:0 0;pointer-events:none;overflow:visible;z-index:2147483645;`
  copyTextStyle(element, overlay)
  document.body.appendChild(overlay)
  overlayOrigins.set(overlay, documentOffset(overlay, rootZoom(document)))
  positionOverlay(overlay, rect)
  return overlay
}

// `color` stays untouched: the overlay reads it every frame, and a color
// animation that starts mid-transition must start from the visible color.
const concealedProperties = [
  ["text-shadow", "none"],
  ["-webkit-text-stroke-color", "transparent"],
  ["-webkit-text-fill-color", "transparent"],
] as const

interface Concealment {
  /** Re-hides the live text if something rewrote its inline style. */
  enforce(): void
  /** Restores the author's inline values. Runs at most once. */
  reveal(): void
}

/**
 * Hides the live text while the overlay plays. Author values are captured
 * here and refreshed whenever another writer (a style patch, an
 * animation) replaces the concealment mid-flight, so reveal() restores the
 * latest author value, never a stale one or our own transparent override.
 */
function concealLiveText(element: Element): Concealment {
  const style = (element as HTMLElement).style
  const saved = new Map<string, { value: string; priority: string }>()
  const conceal = (name: string, value: string) => {
    saved.set(name, { value: style.getPropertyValue(name), priority: style.getPropertyPriority(name) })
    style.setProperty(name, value, "important")
    // Engines without the property ignore the write; nothing to restore.
    if (style.getPropertyValue(name) !== value) saved.delete(name)
  }
  for (const [name, value] of concealedProperties) conceal(name, value)
  let revealed = false
  return {
    enforce() {
      if (revealed) return
      for (const [name, value] of concealedProperties) {
        if (!saved.has(name)) continue
        if (style.getPropertyValue(name) === value && style.getPropertyPriority(name) === "important") continue
        conceal(name, value)
      }
    },
    reveal() {
      if (revealed) return
      revealed = true
      for (const [name, value] of concealedProperties) {
        const item = saved.get(name)
        if (!item) continue
        // A writer that replaced the override after the last frame owns the value.
        if (style.getPropertyValue(name) !== value || style.getPropertyPriority(name) !== "important") continue
        if (item.value) style.setProperty(name, item.value, item.priority)
        else style.removeProperty(name)
      }
    },
  }
}

function hasRangeGeometry(doc: Document): boolean {
  return typeof doc.createRange?.().getBoundingClientRect === "function"
}

// DOM ranges expose caret positions even inside ligatures. Treat connected
// words as indivisible when cutting windows from a shaped row. Keep digits
// independent in mixed labels such as "오전 7:30" and "6.0 days".
function textPlaces(overlay: HTMLElement, text: string): string[] {
  const parts = graphemes(text)
  if (!hasRangeGeometry(overlay.ownerDocument)) return parts
  const places: string[] = []
  let joining = false
  for (const part of parts) {
    const letter = /[\p{L}\p{M}]/u.test(part)
    if (letter && joining) places[places.length - 1] += part
    else places.push(part)
    joining = letter
  }
  return places
}

/** Grapheme (or whole-string) boxes, relative to a box of `width` laid out with the host's text style. */
function measureTextRow(overlay: HTMLElement, segments: readonly string[], width: number): ContentRect[] {
  // One unbroken text node, measured with ranges: a span per grapheme broke
  // the font's kerning, so glyphs (a colon between digits most visibly) sat
  // a pixel or two off the live text and jumped when the overlay left.
  const doc = overlay.ownerDocument
  if (!hasRangeGeometry(doc)) return measureSpanRow(overlay, segments, width)
  const row = doc.createElement("div")
  row.style.cssText = "position:absolute;inset:0;white-space:pre;"
  const node = doc.createTextNode(segments.join(""))
  row.appendChild(node)
  const previousWidth = overlay.style.width
  overlay.style.width = `${width}px`
  overlay.appendChild(row)
  const base = overlay.getBoundingClientRect()
  // The row itself is the line box. Range ink bounds vary with fallback
  // fonts and leading and must never determine the baseline of a placed row.
  row.style.bottom = "auto"
  const line = row.getBoundingClientRect()
  const range = doc.createRange()
  let offset = 0
  const rects = segments.map(value => {
    range.setStart(node, offset)
    range.setEnd(node, offset + value.length)
    offset += value.length
    const rect = range.getBoundingClientRect()
    return { left: rect.left - base.left, top: line.top - base.top, width: rect.width, height: line.height }
  })
  range.detach?.()
  row.remove()
  overlay.style.width = previousWidth
  return rects
}

function measureSpanRow(overlay: HTMLElement, segments: readonly string[], width: number): ContentRect[] {
  const row = overlay.ownerDocument.createElement("div")
  row.style.cssText = "position:absolute;inset:0;white-space:pre;"
  const spans = segments.map(value => {
    const span = overlay.ownerDocument.createElement("span")
    span.textContent = value
    span.style.display = "inline-block"
    row.appendChild(span)
    return span
  })
  const previousWidth = overlay.style.width
  overlay.style.width = `${width}px`
  overlay.appendChild(row)
  const base = overlay.getBoundingClientRect()
  const rects = spans.map(span => {
    const rect = span.getBoundingClientRect()
    return { left: rect.left - base.left, top: rect.top - base.top, width: rect.width, height: rect.height }
  })
  row.remove()
  overlay.style.width = previousWidth
  return rects
}

/** A row is usable only when every grapheme got a finite box and the row has width. */
function measuredRow(rects: readonly ContentRect[], count: number): boolean {
  if (rects.length !== count) return false
  let width = 0
  for (const rect of rects) {
    if (!Number.isFinite(rect.left) || !Number.isFinite(rect.top) || !Number.isFinite(rect.width) || !Number.isFinite(rect.height)) return false
    width += rect.width
  }
  return count === 0 || width > 0
}

/**
 * LCS matches minus the ones that would read as noise. A lone shared letter
 * that has to travel more than a couple of glyph widths ("Loading" -> "Done"
 * sharing an "n" four places apart) crosses its fading neighbours and piles
 * onto them; it reads better as one letter leaving and another arriving.
 * Matches that belong to a run of consecutive shared graphemes always stay,
 * so a word that moves as a whole still glides.
 */
function stableGraphemePairs(
  oldValues: readonly string[],
  newValues: readonly string[],
  oldLayout: readonly ContentRect[],
  newLayout: readonly ContentRect[],
): Map<number, number> {
  const pairs = lcsPairs(oldValues, newValues)
  const kept = new Map<number, number>()
  for (const [oldIndex, newIndex] of pairs) {
    if (pairs.get(oldIndex - 1) === newIndex - 1 || pairs.get(oldIndex + 1) === newIndex + 1) {
      kept.set(oldIndex, newIndex)
      continue
    }
    const before = oldLayout[oldIndex]
    const after = newLayout[newIndex]
    const reach = 2 * Math.max(before.width, after.width)
    const lineShift = Math.max(before.height, after.height) / 2
    if (Math.abs(after.left - before.left) <= reach && Math.abs(after.top - before.top) <= lineShift) kept.set(oldIndex, newIndex)
  }
  return kept
}

/**
 * A point is either absolute (viewport coordinates at the start, where the
 * old text really was) or relative to the host's box (where the new text
 * lands). Absolute points are converted against the host box read on the
 * first frame, so the old row starts exactly where it was drawn and the new
 * row ends exactly on the live text.
 */
interface TextPoint { readonly x: number; readonly y: number; readonly absolute: boolean }
interface TextLook { readonly opacity: number; readonly scale: number; readonly blur: number }

interface TextGlyphSpec {
  readonly value: string
  /** "leftover": a glyph an interrupted transition was still showing; it clears quickly. */
  readonly place: "out" | "in" | "steady" | "leftover"
  /** Index of the old grapheme this glyph shows (-1: the whole old string). */
  readonly oldKey?: number
  /** Index of the new grapheme this glyph becomes (-1: the whole new string). */
  readonly newKey?: number
  readonly column?: number
  from: TextPoint
  readonly to: TextPoint
  fromLook: TextLook
  readonly toLook: TextLook
  span?: HTMLSpanElement
  lead?: number
  readonly context?: { text: string; before: string; after: string; lead: number; width: number; rowWidth: number }
}

/** What a transition shows right now, handed to the transition that replaces it. */
interface TextHandoffGlyph {
  readonly span: HTMLSpanElement
  readonly lead: number
  readonly newKey?: number
  readonly column?: number
  readonly x: number
  readonly y: number
  readonly look: TextLook
}

interface TrackedTextTransition {
  readonly to: string
  cancel(): void
  handoff(): TextHandoffGlyph[]
}

const solid: TextLook = { opacity: 1, scale: 1, blur: 0 }
const hidden: TextLook = { opacity: 0, scale: 1, blur: 0 }
const look = (opacity: number, scale = 1, blur = 0): TextLook => ({ opacity, scale, blur })
const absolutePoint = (box: ContentRect, rect: ContentRect, dx = 0, dy = 0): TextPoint =>
  ({ x: box.left + rect.left + dx, y: box.top + rect.top + dy, absolute: true })
const relativePoint = (rect: ContentRect, dx = 0, dy = 0): TextPoint => ({ x: rect.left + dx, y: rect.top + dy, absolute: false })

function glyphSpan(overlay: HTMLElement, spec: TextGlyphSpec): HTMLSpanElement {
  const span = overlay.ownerDocument.createElement("span")
  span.style.cssText = "position:absolute;left:0;top:0;white-space:pre;transform-origin:center;"
  span.setAttribute("data-mun-text-place", spec.place)
  const context = spec.context
  if (!context) {
    span.textContent = spec.value
    return span
  }
  const inner = overlay.ownerDocument.createElement("span")
  const ownText = context.text.slice(context.before.length, context.text.length - context.after.length)
  if (/[\p{L}\p{N}]/u.test(ownText)) {
    // Show only this place's own ink. Negative letter-spacing lets a neighbour's
    // glyph overhang into this window; unpainted neighbours keep the shaping but
    // no longer leave a sliver of their edge at the clip boundary. No clip-path:
    // a clip edge inside the blurred element showed as a hairline.
    const ghost = (text: string) => {
      const part = overlay.ownerDocument.createElement("span")
      part.style.color = "transparent"
      part.textContent = text
      return part
    }
    const own = overlay.ownerDocument.createElement("span")
    own.textContent = ownText
    if (context.before) inner.appendChild(ghost(context.before))
    inner.appendChild(own)
    if (context.after) inner.appendChild(ghost(context.after))
    inner.style.cssText = `position:absolute;left:${-context.lead}px;top:0;width:${context.rowWidth}px;white-space:pre`
  } else {
    // Punctuation such as a colon is raised by contextual shaping against its
    // neighbouring digits (New York in WebKit). Splitting the row into inline
    // elements shapes it alone, and it drops. Keep one unbroken text node and
    // clip to the place instead; a colon has no overhanging ink to leak.
    inner.textContent = context.text
    const right = context.rowWidth - context.lead - context.width
    inner.style.cssText = `position:absolute;left:${-context.lead}px;top:0;width:${context.rowWidth}px;white-space:pre;clip-path:inset(-200% ${right}px -200% ${context.lead}px)`
  }
  span.appendChild(inner)
  span.style.width = `${context.width}px`
  span.style.height = "100%"
  return span
}

// Each place exposes only part of a shaped row. Clipping its text-shadow
// would leave a rectangular slice of *every* neighbour's halo. Cast the
// shadow from the assembled ink instead. CSS text-shadow uses a blur radius,
// while drop-shadow takes the Gaussian standard deviation (half the radius).
function moveShadowOutsidePlaces(overlay: HTMLElement): void {
  const shadow = overlay.style.textShadow
  if (!shadow || shadow === "none") return
  const filters = shadow.split(/,(?![^()]*\))/).map(layer => {
    let length = 0
    const args = layer.trim().replace(/-?[\d.]+px/g, value =>
      ++length === 3 ? `${parseFloat(value) / 2}px` : value)
    return `drop-shadow(${args})`
  })
  overlay.style.filter = filters.join(" ")
  if (overlay.style.filter) overlay.style.textShadow = "none"
}

function runTextTransition(
  element: Element,
  overlay: HTMLElement,
  callRect: HostFrame,
  specs: TextGlyphSpec[],
  animation: Animation,
  to: string,
  handoff: readonly TextHandoffGlyph[] | undefined,
): MotionHandle {
  if (specs.some(spec => spec.context)) moveShadowOutsidePlaces(overlay)
  if (handoff) {
    // Continue from what the previous transition shows: shared glyphs start
    // at its current place and look, glyphs it was not showing start hidden,
    // and whatever it showed that has no successor fades out where it is.
    const byKey = new Map<number, TextHandoffGlyph>()
    const leftovers = new Set(handoff)
    const settled = new Set<number>()
    for (const glyph of handoff) if (glyph.newKey !== undefined) byKey.set(glyph.newKey, glyph)
    for (const spec of specs) {
      if (spec.place === "in") continue
      // A place that stopped changing must immediately be sharp, including
      // when its previous incoming digit was still faint and displaced.
      if (spec.place === "steady" && spec.column !== undefined) {
        settled.add(spec.column)
        continue
      }
      const previous = spec.oldKey === undefined ? undefined : byKey.get(spec.oldKey)
      if (previous && leftovers.has(previous)) {
        leftovers.delete(previous)
        spec.from = { x: previous.x, y: previous.y, absolute: true }
        spec.fromLook = previous.look
      } else {
        spec.fromLook = { ...spec.fromLook, opacity: 0 }
      }
    }
    for (const glyph of leftovers) {
      if (glyph.column !== undefined && settled.has(glyph.column)) continue
      if (glyph.look.opacity <= 0.01) continue
      const point = { x: glyph.x, y: glyph.y, absolute: true }
      specs.push({ value: glyph.span.textContent ?? "", place: "leftover", from: point, to: point, fromLook: glyph.look, toLook: { ...glyph.look, opacity: 0 }, span: glyph.span, lead: glyph.lead, column: glyph.column })
    }
  }
  const glyphs = specs.map(spec => {
    const span = spec.span ?? glyphSpan(overlay, spec)
    span.setAttribute("data-mun-text-place", spec.place)
    span.style.left = `${spec.context?.lead ?? spec.lead ?? 0}px`
    overlay.appendChild(span)
    const fades = spec.fromLook.opacity !== spec.toLook.opacity
    const blurs = spec.fromLook.blur !== 0 || spec.toLook.blur !== 0
    return { spec, span, fades, blurs, x0: 0, y0: 0, x1: 0, y1: 0, x: 0, y: 0, current: spec.fromLook }
  })
  let anchor = callRect
  const localize = (rect: HostFrame) => {
    anchor = rect
    for (const glyph of glyphs) {
      const { from, to } = glyph.spec
      glyph.x0 = from.absolute ? (from.x - rect.left) / rect.sx : from.x
      glyph.y0 = from.absolute ? (from.y - rect.top) / rect.sy : from.y
      glyph.x1 = to.absolute ? (to.x - rect.left) / rect.sx : to.x
      glyph.y1 = to.absolute ? (to.y - rect.top) / rect.sy : to.y
    }
  }
  const paint = (raw: number, rect: HostFrame) => {
    anchor = rect
    const progress = unitProgress(raw)
    const scaled = rect.sx !== 1 || rect.sy !== 1
    positionOverlay(overlay, rect)
    overlay.style.transform = scaled ? `scale(${rect.sx}, ${rect.sy})` : ""
    for (const glyph of glyphs) {
      const { fromLook, toLook } = glyph.spec
      const x = glyph.x0 + (glyph.x1 - glyph.x0) * raw
      const y = glyph.y0 + (glyph.y1 - glyph.y0) * raw
      const scale = fromLook.scale + (toLook.scale - fromLook.scale) * raw
      // Leftovers of an interrupted roll clear in the first fifth of the new
      // one; fading over the whole duration stacked ghost digits.
      const fade = glyph.spec.place === "leftover" ? Math.min(1, progress * 5) : progress
      const opacity = fromLook.opacity + (toLook.opacity - fromLook.opacity) * fade
      const blur = Math.max(0, fromLook.blur + (toLook.blur - fromLook.blur) * progress)
      glyph.x = x
      glyph.y = y
      glyph.current = { opacity, scale, blur }
      // Put the measured row origin in layout coordinates. The browser
      // rasterizes it with the same subpixel policy as ordinary inline text.
      const lead = glyph.spec.context?.lead ?? glyph.spec.lead ?? 0
      glyph.span.style.transform = x === lead && y === 0 && scale === 1 ? "" : `translate(${x - lead}px, ${y}px)${scale === 1 ? "" : ` scale(${scale})`}`
      // A glyph at rest drops opacity and filter entirely: either one moves the
      // text into its own layer, rasterized with different antialiasing than
      // the live text, and the hand-back to it would visibly jump.
      if (glyph.fades || opacity !== 1) glyph.span.style.opacity = opacity === 1 ? "" : String(opacity)
      if (glyph.blurs) glyph.span.style.filter = blur === 0 ? "" : `blur(${blur}px)`
    }
  }

  const concealment = concealLiveText(element)
  const liveStyle = element.ownerDocument.defaultView?.getComputedStyle(element)
  localize(callRect)
  paint(0, callRect)

  let started = false
  let anchored = false
  let done = false
  let handle: MotionHandle | undefined
  let landing: number | undefined
  const end = () => {
    if (landing !== undefined) element.ownerDocument.defaultView?.cancelAnimationFrame(landing)
    landing = undefined
    if (done) return
    done = true
    element.ownerDocument.removeEventListener("visibilitychange", onVisibility)
    element.ownerDocument.defaultView?.removeEventListener("pagehide", tracked.cancel)
    concealment.reveal()
    overlay.remove()
    if (activeContentTransitions.get(element) === tracked) activeContentTransitions.delete(element)
  }
  const tracked: TrackedTextTransition = {
    to,
    cancel() { handle?.cancel(); end() },
    handoff() {
      const state = done ? [] : glyphs.map(glyph => ({
        span: glyph.span,
        lead: glyph.spec.context?.lead ?? glyph.spec.lead ?? 0,
        newKey: glyph.spec.newKey,
        column: glyph.spec.column,
        x: anchor.left + glyph.x * anchor.sx,
        y: anchor.top + glyph.y * anchor.sy,
        look: glyph.current,
      }))
      tracked.cancel()
      return state
    },
  }
  const onVisibility = () => {
    if (element.ownerDocument.hidden) tracked.cancel()
  }
  element.ownerDocument.addEventListener("visibilitychange", onVisibility)
  element.ownerDocument.defaultView?.addEventListener("pagehide", tracked.cancel)
  activeContentTransitions.set(element, tracked)
  let pendingRaw: number | undefined
  const frame = () => {
    const raw = pendingRaw
    pendingRaw = undefined
    if (done || landing !== undefined || raw === undefined) return
    // Layout animations ticked after this one queue their writes behind
    // this microtask; apply them first so the read sees this frame.
    flushStyleWrites()
    const rect = element.isConnected ? hostFrame(element) : undefined
    if (!rect) { tracked.cancel(); return }
    if (!anchored) { anchored = true; localize(rect) }
    concealment.enforce()
    // The live color, whether it is set on the host or inherited from an ancestor.
    if (liveStyle) overlay.style.color = liveStyle.color
    paint(raw, rect)
  }
  handle = munMotion.animate({ animation, onUpdate(raw) {
    if (done || landing !== undefined) return
    // A frame delivered while animate() is still starting precedes this
    // pass's layout animations; it keeps the box measured at the call.
    if (!started) { paint(raw, anchor); return }
    // Layout animations of the host or its ancestors step in the same engine
    // tick, possibly after this callback. Reading the box in a microtask runs
    // after every writer of this frame and before it renders, so the overlay
    // never trails the host by a frame.
    if (pendingRaw === undefined) queueMicrotask(frame)
    pendingRaw = raw
  } })
  started = true
  // The pass that changed the text may still invert the host's layout
  // (FLIP) after this call. Re-anchor once it has, so the first rendered
  // frame already sits on the host.
  if (!done && pendingRaw === undefined) {
    pendingRaw = 0
    queueMicrotask(frame)
  }
  // The last engine tick lands near, not on, the target (a spring settles
  // within a threshold, and frames rarely fall on the final instant). Paint
  // the exact final state and let it render once before handing back to the
  // live text, so the swap is pixel-identical instead of a last-frame jump.
  const land = (status: unknown) => {
    const view = element.ownerDocument.defaultView
    if (done || landing !== undefined || status !== "finished" || !view || !element.isConnected) { end(); return }
    pendingRaw = undefined
    paint(1, element.isConnected ? hostFrame(element) ?? anchor : anchor)
    landing = view.requestAnimationFrame(() => { landing = undefined; end() })
  }
  void handle.finished.then(land, end)
  return { finished: handle.finished, cancel: tracked.cancel }
}

/**
 * Per-grapheme replacement for labels and words. Shared graphemes stay on
 * screen and glide to their new box if the layout shifted; only the
 * graphemes that actually changed leave and arrive. With `roll` they roll
 * vertically like odometer places (-1 up, 1 down); without it they fade in
 * place with a slight scale (the `.interpolate` look). Incoming graphemes
 * appear at their final position, outgoing ones leave from where they were.
 * Returns undefined when the text is too long to match or cannot be measured.
 */
function graphemeReplacementSpecs(
  overlay: HTMLElement,
  oldBox: ContentRect,
  newBox: ContentRect,
  from: string,
  to: string,
  roll: number | undefined,
): TextGlyphSpec[] | undefined {
  if (from.length + to.length > 2048 || /[\n\r]/.test(from + to)) return undefined
  const oldValues = textPlaces(overlay, from)
  const newValues = textPlaces(overlay, to)
  // LCS gives stable repeated-grapheme matching, but its matrix is O(n*m).
  // Long prose is better served by a bounded whole-text fallback than by
  // allocating a large table for an effect intended primarily for labels.
  if (oldValues.length * newValues.length > maximumGraphemeMatchingCells) return undefined
  const oldLayout = measureTextRow(overlay, oldValues, oldBox.width)
  const newLayout = measureTextRow(overlay, newValues, newBox.width)
  if (!measuredRow(oldLayout, oldValues.length) || !measuredRow(newLayout, newValues.length)) return undefined
  // Pairs are judged in one frame: both rows relative to their own box.
  const pairs = stableGraphemePairs(oldValues, newValues, oldLayout, newLayout)
  const matchedNew = new Set(pairs.values())
  const lineHeight = newLayout.find(rect => rect && rect.height > 0)?.height ?? newBox.height
  const distance = Math.max(4, lineHeight * 0.9)
  const specs: TextGlyphSpec[] = []
  for (let index = 0; index < oldValues.length; index += 1) {
    const match = pairs.get(index)
    const from = absolutePoint(oldBox, oldLayout[index])
    if (match === undefined) {
      specs.push({
        value: oldValues[index], place: "out", oldKey: index, from,
        to: absolutePoint(oldBox, oldLayout[index], 0, roll === undefined ? 0 : roll * distance),
        fromLook: solid, toLook: roll === undefined ? look(0, 0.88) : hidden,
      })
    } else {
      specs.push({ value: oldValues[index], place: "steady", oldKey: index, newKey: match, from, to: relativePoint(newLayout[match]), fromLook: solid, toLook: solid })
    }
  }
  for (let index = 0; index < newValues.length; index += 1) {
    if (matchedNew.has(index)) continue
    specs.push({
      value: newValues[index], place: "in", newKey: index,
      from: relativePoint(newLayout[index], 0, roll === undefined ? 0 : -roll * distance),
      to: relativePoint(newLayout[index]),
      fromLook: roll === undefined ? look(0, 0.88) : hidden, toLook: solid,
    })
  }
  if (!hasRangeGeometry(overlay.ownerDocument)) return specs
  return shapedPlaces(overlay, specs, from, to, oldLayout, newLayout, oldBox, newBox)
}

/**
 * The magnitude a numeric label shows. Plain numbers parse directly; composite
 * readouts such as "1:00" or "12 345" compare their digits as one integer,
 * which orders equal-shaped timers and grouped counts correctly.
 */
function numericMagnitude(value: string): number {
  const plain = Number(value.replaceAll(",", ""))
  if (value.trim() !== "" && Number.isFinite(plain)) return plain
  const digits = value.replace(/[^0-9]/g, "")
  if (!digits) return Number.NaN
  return (/^\s*[-−]/.test(value) ? -1 : 1) * Number(digits)
}

/** -1 rolls upward (the value grew), 1 rolls downward. */
function numericDirection(from: string, to: string, explicit?: number): number {
  // Recognize adjacent clock wraps in either direction. Bare numbers
  // remain ordinary counters: use countsDown for a cyclic minute field.
  if (explicit === undefined) {
    const wraps = (a: string, b: string) =>
      (a === "12:59" && /^0?1:00$/.test(b)) || (a === "23:59" && /^0?0:00$/.test(b))
    if (wraps(from, to)) return -1
    if (wraps(to, from)) return 1
  }
  const before = numericMagnitude(from)
  const after = explicit ?? numericMagnitude(to)
  if (Number.isFinite(before) && Number.isFinite(after) && before !== after) return after > before ? -1 : 1
  return -1
}

// Digits plus the punctuation numeric readouts are built from: separators,
// signs, time colons, percent and spaces. Anything else (words, currency
// names) keeps the whole-string roll.
const numberLikeText = /^[\p{Nd}\s.,:;'’+\-−/%()]+$/u
const maximumOdometerPlaces = 64

function isNumberLike(value: string): boolean {
  return /\p{Nd}/u.test(value) && numberLikeText.test(value)
}

/**
 * Odometer replacement for numeric readouts: places are aligned from the
 * right (ones with ones, tens with tens), and only places whose character
 * differs roll. Unchanged places and separators stay put, so "0:59" -> "1:00"
 * rolls three digits while the colon holds still, and "9" -> "10" grows a new
 * leading place without the ones place leaving its column.
 */
function odometerSpecs(
  overlay: HTMLElement,
  oldBox: ContentRect,
  newBox: ContentRect,
  from: string,
  to: string,
  direction: number,
): TextGlyphSpec[] | undefined {
  if (from.length + to.length > 2048 || /[\n\r]/.test(from + to)) return undefined
  const oldValues = textPlaces(overlay, from)
  const newValues = textPlaces(overlay, to)
  const places = Math.max(oldValues.length, newValues.length)
  if (places > maximumOdometerPlaces) return undefined
  const oldLayout = measureTextRow(overlay, oldValues, oldBox.width)
  const newLayout = measureTextRow(overlay, newValues, newBox.width)
  const fallbackRect = { left: 0, top: 0, width: 0, height: newBox.height }
  // Keep travel proportional to a single line.
  const lineHeight = newLayout.find(rect => rect && rect.height > 0)?.height ?? newBox.height
  // Blur is applied outside the place window.
  const distance = Math.max(4, lineHeight * 0.6)
  // Scale with the text: a fixed 4px cap was invisible on display-size digits
  // (a 270px clock), so the roll looked unblurred.
  const gone: TextLook = { opacity: 0, scale: 1, blur: Math.min(24, Math.max(2, lineHeight * 0.1)) }
  const specs: TextGlyphSpec[] = []
  for (let place = 0; place < places; place += 1) {
    const oldIndex = oldValues.length - 1 - place
    const newIndex = newValues.length - 1 - place
    const before = oldIndex >= 0 ? oldValues[oldIndex] : undefined
    const after = newIndex >= 0 ? newValues[newIndex] : undefined
    if (before !== undefined && before === after) {
      // Proportional digits can reflow a steady place sideways; it glides to
      // its final column instead of snapping. Monospaced digits never move.
      specs.push({
        column: place, value: after, place: "steady", oldKey: oldIndex, newKey: newIndex,
        from: absolutePoint(oldBox, oldLayout[oldIndex] ?? fallbackRect),
        to: relativePoint(newLayout[newIndex] ?? fallbackRect),
        fromLook: solid, toLook: solid,
      })
      continue
    }
    if (before !== undefined) {
      const rect = oldLayout[oldIndex] ?? fallbackRect
      specs.push({
        column: place, value: before, place: "out", oldKey: oldIndex,
        from: absolutePoint(oldBox, rect), to: absolutePoint(oldBox, rect, 0, direction * distance),
        fromLook: solid, toLook: gone,
      })
    }
    if (after !== undefined) {
      const rect = newLayout[newIndex] ?? fallbackRect
      specs.push({
        column: place, value: after, place: "in", newKey: newIndex,
        from: relativePoint(rect, 0, -direction * distance), to: relativePoint(rect),
        fromLook: gone, toLook: solid,
      })
    }
  }
  if (!hasRangeGeometry(overlay.ownerDocument)) return specs
  return shapedPlaces(overlay, specs, from, to, oldLayout, newLayout, oldBox, newBox)
}

function shapedPlaces(overlay: HTMLElement, specs: TextGlyphSpec[], from: string, to: string,
  oldLayout: ContentRect[], newLayout: ContentRect[], oldBox: ContentRect, newBox: ContentRect): TextGlyphSpec[] {
  return specs.map(spec => {
    const exiting = spec.place === "out"
    const key = exiting ? spec.oldKey : spec.newKey
    const layout = exiting ? oldLayout : newLayout
    const rect = key === undefined ? undefined : layout[key]
    if (!rect || layout.length === 1) return spec
    const places = textPlaces(overlay, exiting ? from : to)
    const before = key === undefined ? "" : places.slice(0, key).join("")
    const after = key === undefined ? "" : places.slice(key + 1).join("")
    return { ...spec, context: { text: exiting ? from : to, before, after, lead: rect.left, width: rect.width,
      rowWidth: exiting ? oldBox.width : newBox.width } }
  })
}

/**
 * Old and new text as two whole-string layers, each placed where the host's
 * text alignment puts it in its own box. The incoming layer starts hidden so
 * it cannot flash before the first motion frame (or during a delay).
 */
function wholeTextSpecs(
  overlay: HTMLElement,
  oldBox: ContentRect,
  newBox: ContentRect,
  from: string,
  to: string,
  exit: { dx?: number; dy?: number; look: TextLook },
  enter: { dx?: number; dy?: number; look: TextLook },
): TextGlyphSpec[] {
  const zero = { left: 0, top: 0, width: 0, height: 0 }
  const [oldRect = zero] = measureTextRow(overlay, [from], oldBox.width)
  const [newRect = zero] = measureTextRow(overlay, [to], newBox.width)
  const safe = (rect: ContentRect) => measuredRow([rect], 1) ? rect : zero
  return [
    {
      value: from, place: "out", oldKey: -1,
      from: absolutePoint(oldBox, safe(oldRect)), to: absolutePoint(oldBox, safe(oldRect), exit.dx, exit.dy),
      fromLook: solid, toLook: exit.look,
    },
    {
      value: to, place: "in", newKey: -1,
      from: relativePoint(safe(newRect), enter.dx, enter.dy), to: relativePoint(safe(newRect)),
      fromLook: enter.look, toLook: solid,
    },
  ]
}

function textPushVector(element: Element, direction: TextTransitionDirection): { x: number; y: number } {
  if (direction === "up") return { x: 0, y: -1 }
  if (direction === "down") return { x: 0, y: 1 }
  let rtl = false
  try { rtl = element.ownerDocument.defaultView?.getComputedStyle(element).direction === "rtl" }
  catch { /* detached/synthetic DOM */ }
  const leading = rtl ? 1 : -1
  return { x: direction === "leading" ? leading : -leading, y: 0 }
}

function textTransitionSpecs(
  element: Element,
  overlay: HTMLElement,
  oldBox: ContentRect,
  newBox: ContentRect,
  from: string,
  to: string,
  descriptor: ContentTransition["descriptor"],
): TextGlyphSpec[] {
  if (descriptor.kind === "numericText") {
    const numeric = isNumberLike(from) && isNumberLike(to)
    // Words have no magnitude: they roll up unless countsDown says otherwise.
    const direction = descriptor.countsDown !== undefined
      ? descriptor.countsDown ? 1 : -1
      : numeric ? numericDirection(from, to, descriptor.value) : -1
    // Anything with digits in it (times, "35%", "6.0 days") rolls by place
    // from the right like an odometer; LCS matching paired unrelated digits
    // and slid them sideways ("12:19" -> "12:20" moved a 2 across).
    const digits = /\d/.test(from) && /\d/.test(to)
    const replaced = numeric || digits
      ? odometerSpecs(overlay, oldBox, newBox, from, to, direction)
      : graphemeReplacementSpecs(overlay, oldBox, newBox, from, to, direction)
    if (replaced) {
      return replaced
    }
    // Graphemes could not be measured (or the text is huge): roll the whole
    // string as one block.
    const distance = Math.max(4, newBox.height * 0.58)
    return wholeTextSpecs(overlay, oldBox, newBox, from, to, { dy: direction * distance, look: hidden }, { dy: -direction * distance, look: hidden })
  }
  if (descriptor.kind === "blurReplace") {
    const radius = descriptor.radius
    return wholeTextSpecs(overlay, oldBox, newBox, from, to, { look: look(0, 1.035, radius) }, { look: look(0, 0.965, radius) })
  }
  if (descriptor.kind === "push") {
    const vector = textPushVector(element, descriptor.direction)
    const distance = Math.max(6, (vector.y === 0 ? newBox.width : newBox.height) * 0.32)
    return wholeTextSpecs(
      overlay, oldBox, newBox, from, to,
      { dx: vector.x * distance, dy: vector.y * distance, look: hidden },
      { dx: -vector.x * distance, dy: -vector.y * distance, look: hidden },
    )
  }
  if (descriptor.kind === "scale") {
    const targetScale = descriptor.scale
    return wholeTextSpecs(overlay, oldBox, newBox, from, to, { look: look(0, targetScale) }, { look: look(0, targetScale) })
  }
  if (descriptor.kind === "interpolate") {
    const interpolated = graphemeReplacementSpecs(overlay, oldBox, newBox, from, to, undefined)
    if (interpolated) return interpolated
  }
  // .opacity, and .interpolate text that is too long to match or cannot be
  // measured: cross-fade the whole string.
  return wholeTextSpecs(overlay, oldBox, newBox, from, to, { look: hidden }, { look: hidden })
}

/** Animate replacement of the single text payload inside a stable Text View. */
export function playWebTextContentTransition(
  element: Element,
  from: string,
  to: string,
  transition: ContentTransition,
  animation: Animation | null | undefined,
  beforeRect?: ContentRect,
): MotionHandle | undefined {
  const descriptor = transition.descriptor
  // The text changed: whatever is playing is either continued below or
  // finished now, so a stale overlay never shows the previous string.
  const previous = activeContentTransitions.get(element) as Partial<TrackedTextTransition> | undefined
  if (descriptor.kind === "identity" || from === to || !animation || reducedMotion(element) || element.ownerDocument.hidden) {
    if (from !== to) replaceActiveTransition(element, undefined)
    return undefined
  }
  // Take over the previous overlay's glyphs before reading styles: the live
  // text is concealed while it plays, and copying its transparent fill is
  // what made a re-triggered Text vanish.
  const rolls = descriptor.kind === "numericText"
  const handoff = previous?.to === from && typeof previous.handoff === "function" ? previous.handoff() : undefined
  replaceActiveTransition(element, undefined)
  const rect = hostFrame(element) ?? (beforeRect && { ...beforeRect, sx: 1, sy: 1 })
  if (!rect) return undefined
  const overlay = makeTextOverlay(element, rect)
  if (!overlay) return undefined
  const oldBox = beforeRect ?? rect
  const specs = textTransitionSpecs(element, overlay, oldBox, rect, from, to, descriptor)
  // Text settles like SwiftUI's default: with no animation chosen the glyphs
  // ride a spring, not an ease-in-out. An explicit animation is kept as is.
  let motion = animation === Animation.default ? Animation.snappy(animation.descriptor.duration * 0.5, 0.2) : animation
  // A roll that interrupts a roll means the value is being scrubbed: land
  // quickly so the readout is legible between changes, not always mid-roll.
  if (motion.descriptor.repeatCount === Infinity) motion = motion.repeatCount(1, false)
  if (rolls && previous) motion = Animation.snappy(0.12)
  return runTextTransition(element, overlay, rect, specs, motion, to, handoff)
}
