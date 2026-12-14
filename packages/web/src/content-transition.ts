import { Animation, type ContentTransition, type SymbolReplacementFallback, type TextTransitionDirection } from "@mun-ui/core/compat"
import { createInterpolator } from "@mun-ui/animation"
import { munMotion, type MotionHandle } from "./element-motion.js"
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
    for (const name of ["font", "font-family", "font-size", "font-weight", "font-style", "letter-spacing", "line-height", "color", "text-align", "text-transform", "direction", "white-space"]) {
      const value = style.getPropertyValue(name)
      if (value) target.style.setProperty(name, value)
    }
  } catch { /* detached/synthetic DOM can omit computed styles */ }
}

function makeTextOverlay(element: Element, rect: ContentRect): HTMLDivElement | undefined {
  const document = element.ownerDocument
  if (!document.body) return undefined
  const overlay = document.createElement("div")
  overlay.setAttribute("aria-hidden", "true")
  overlay.setAttribute("data-mun-text-transition-layer", "")
  overlay.style.cssText = `position:fixed;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;pointer-events:none;overflow:visible;z-index:2147483645;`
  copyTextStyle(element, overlay)
  document.body.appendChild(overlay)
  return overlay
}

function concealLiveText(element: Element): () => void {
  const style = (element as HTMLElement).style
  const properties = ["color", "text-shadow", "-webkit-text-fill-color"] as const
  const previous = properties.map(name => ({
    name,
    value: style.getPropertyValue(name),
    priority: style.getPropertyPriority(name),
  }))
  style.setProperty("color", "transparent", "important")
  style.setProperty("text-shadow", "none", "important")
  style.setProperty("-webkit-text-fill-color", "transparent", "important")
  return () => {
    for (const item of previous) {
      if (item.value) style.setProperty(item.name, item.value, item.priority)
      else style.removeProperty(item.name)
    }
  }
}

function measureGraphemeRow(overlay: HTMLElement, text: string): { spans: HTMLSpanElement[]; rects: ContentRect[] } {
  const row = overlay.ownerDocument.createElement("div")
  row.style.cssText = "position:absolute;inset:0;white-space:pre;"
  const spans = graphemes(text).map(value => {
    const span = overlay.ownerDocument.createElement("span")
    span.textContent = value
    row.appendChild(span)
    return span
  })
  overlay.appendChild(row)
  const base = overlay.getBoundingClientRect()
  const rects = spans.map(span => {
    const rect = span.getBoundingClientRect()
    return { left: rect.left - base.left, top: rect.top - base.top, width: rect.width, height: rect.height }
  })
  row.remove()
  return { spans, rects }
}

function visualGlyph(overlay: HTMLElement, value: string, rect: ContentRect): HTMLSpanElement {
  const span = overlay.ownerDocument.createElement("span")
  span.textContent = value
  span.style.cssText = `position:absolute;left:${rect.left}px;top:${rect.top}px;white-space:pre;transform-origin:center;`
  overlay.appendChild(span)
  return span
}

/**
 * Old and new text as two whole-string layers. The incoming layer starts
 * hidden so it cannot flash at full opacity before the first motion frame
 * (or during an animation delay).
 */
function wholeTextLayers(overlay: HTMLElement, rect: ContentRect, from: string, to: string): [HTMLSpanElement, HTMLSpanElement] {
  const box = { left: 0, top: 0, width: rect.width, height: rect.height }
  const oldSpan = visualGlyph(overlay, from, box)
  const newSpan = visualGlyph(overlay, to, box)
  newSpan.style.opacity = "0"
  return [oldSpan, newSpan]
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
 * Per-grapheme replacement for labels and words. Shared graphemes stay on
 * screen and glide to their new box if the layout shifted; only the
 * graphemes that actually changed leave and arrive. With `roll` they roll
 * vertically like odometer places (-1 up, 1 down); without it they fade in
 * place with a slight scale (the `.interpolate` look). Incoming graphemes
 * appear at their final position, outgoing ones leave from where they were.
 * Returns undefined when the text is too long to match or cannot be measured.
 */
function playGraphemeReplacement(
  element: Element,
  overlay: HTMLElement,
  rect: ContentRect,
  from: string,
  to: string,
  animation: Animation,
  reveal: () => void,
  roll: number | undefined,
): MotionHandle | undefined {
  const oldValues = graphemes(from)
  const newValues = graphemes(to)
  // LCS gives stable repeated-grapheme matching, but its matrix is O(n*m).
  // Long prose is better served by a bounded whole-text fallback than by
  // allocating a large table for an effect intended primarily for labels.
  if (oldValues.length * newValues.length > maximumGraphemeMatchingCells) return undefined
  const oldLayout = measureGraphemeRow(overlay, from).rects
  const newLayout = measureGraphemeRow(overlay, to).rects
  if (!measuredRow(oldLayout, oldValues.length) || !measuredRow(newLayout, newValues.length)) return undefined
  const pairs = stableGraphemePairs(oldValues, newValues, oldLayout, newLayout)
  const matchedNew = new Set(pairs.values())
  const leaving: HTMLSpanElement[] = []
  const entering: HTMLSpanElement[] = []
  const shifting: { glyph: HTMLSpanElement; dx: number; dy: number }[] = []
  for (let index = 0; index < oldValues.length; index += 1) {
    const fromRect = oldLayout[index]
    const glyph = visualGlyph(overlay, oldValues[index], fromRect)
    const match = pairs.get(index)
    if (match === undefined) {
      glyph.setAttribute("data-mun-text-place", "out")
      leaving.push(glyph)
      continue
    }
    glyph.setAttribute("data-mun-text-place", "steady")
    const dx = newLayout[match].left - fromRect.left
    const dy = newLayout[match].top - fromRect.top
    if (dx !== 0 || dy !== 0) shifting.push({ glyph, dx, dy })
  }
  for (let index = 0; index < newValues.length; index += 1) {
    if (matchedNew.has(index)) continue
    const glyph = visualGlyph(overlay, newValues[index], newLayout[index])
    glyph.setAttribute("data-mun-text-place", "in")
    glyph.style.opacity = "0"
    entering.push(glyph)
  }
  const distance = Math.max(4, rect.height * 0.58)
  const handle = munMotion.animate({ animation, onUpdate(raw) {
    const progress = unitProgress(raw)
    const exit = roll === undefined ? `scale(${1 - raw * 0.12})` : `translateY(${roll * distance * raw}px)`
    const enter = roll === undefined ? `scale(${0.88 + raw * 0.12})` : `translateY(${-roll * distance * (1 - raw)}px)`
    for (const glyph of leaving) {
      glyph.style.opacity = String(1 - progress)
      glyph.style.transform = exit
    }
    for (const glyph of entering) {
      glyph.style.opacity = String(progress)
      glyph.style.transform = enter
    }
    for (const { glyph, dx, dy } of shifting) glyph.style.transform = `translate(${dx * raw}px, ${dy * raw}px)`
  } })
  return finishTracked(element, handle, () => { reveal(); overlay.remove() })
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
function playOdometerRoll(
  element: Element,
  overlay: HTMLElement,
  rect: ContentRect,
  from: string,
  to: string,
  direction: number,
  animation: Animation,
  reveal: () => void,
): MotionHandle | undefined {
  if (!isNumberLike(from) || !isNumberLike(to)) return undefined
  const oldValues = graphemes(from)
  const newValues = graphemes(to)
  const places = Math.max(oldValues.length, newValues.length)
  if (places > maximumOdometerPlaces) return undefined
  const oldLayout = measureGraphemeRow(overlay, from).rects
  const newLayout = measureGraphemeRow(overlay, to).rects
  const fallbackRect = { left: 0, top: 0, width: 0, height: rect.height }
  const leaving: HTMLSpanElement[] = []
  const entering: HTMLSpanElement[] = []
  const shifting: { glyph: HTMLSpanElement; dx: number; dy: number }[] = []
  for (let place = 0; place < places; place += 1) {
    const oldIndex = oldValues.length - 1 - place
    const newIndex = newValues.length - 1 - place
    const before = oldIndex >= 0 ? oldValues[oldIndex] : undefined
    const after = newIndex >= 0 ? newValues[newIndex] : undefined
    if (before !== undefined && before === after) {
      const fromRect = oldLayout[oldIndex] ?? fallbackRect
      const toRect = newLayout[newIndex] ?? fallbackRect
      const glyph = visualGlyph(overlay, after, fromRect)
      glyph.setAttribute("data-mun-text-place", "steady")
      // Proportional digits can reflow a steady place sideways; glide it to
      // its final column instead of snapping. Monospaced digits never move.
      const dx = toRect.left - fromRect.left
      const dy = toRect.top - fromRect.top
      if (dx !== 0 || dy !== 0) shifting.push({ glyph, dx, dy })
      continue
    }
    if (before !== undefined) {
      const glyph = visualGlyph(overlay, before, oldLayout[oldIndex] ?? fallbackRect)
      glyph.setAttribute("data-mun-text-place", "out")
      leaving.push(glyph)
    }
    if (after !== undefined) {
      const glyph = visualGlyph(overlay, after, newLayout[newIndex] ?? fallbackRect)
      glyph.setAttribute("data-mun-text-place", "in")
      glyph.style.opacity = "0"
      entering.push(glyph)
    }
  }
  const distance = Math.max(4, rect.height * 0.58)
  const handle = munMotion.animate({ animation, onUpdate(raw) {
    const progress = unitProgress(raw)
    for (const glyph of leaving) {
      glyph.style.opacity = String(1 - progress)
      glyph.style.transform = `translateY(${direction * distance * raw}px)`
    }
    for (const glyph of entering) {
      glyph.style.opacity = String(progress)
      glyph.style.transform = `translateY(${-direction * distance * (1 - raw)}px)`
    }
    for (const { glyph, dx, dy } of shifting) glyph.style.transform = `translate(${dx * raw}px, ${dy * raw}px)`
  } })
  return finishTracked(element, handle, () => { reveal(); overlay.remove() })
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
  if (descriptor.kind === "identity" || from === to || !animation || reducedMotion(element)) return undefined
  const rect = normalizedRect(element) ?? beforeRect
  if (!rect) return undefined
  const overlay = makeTextOverlay(element, rect)
  if (!overlay) return undefined
  replaceActiveTransition(element, undefined)
  const reveal = concealLiveText(element)

  if (descriptor.kind === "numericText") {
    const numeric = isNumberLike(from) && isNumberLike(to)
    // Words have no magnitude: they roll up unless countsDown says otherwise.
    const direction = descriptor.countsDown !== undefined
      ? descriptor.countsDown ? 1 : -1
      : numeric ? numericDirection(from, to, descriptor.value) : -1
    const replaced = numeric
      ? playOdometerRoll(element, overlay, rect, from, to, direction, animation, reveal)
      : playGraphemeReplacement(element, overlay, rect, from, to, animation, reveal, direction)
    if (replaced) return replaced
    // Graphemes could not be measured (or the text is huge): roll the whole
    // string as one block.
    const [oldSpan, newSpan] = wholeTextLayers(overlay, rect, from, to)
    const distance = Math.max(4, rect.height * 0.58)
    const handle = munMotion.animate({ animation, onUpdate(raw) {
      const progress = unitProgress(raw)
      oldSpan.style.opacity = String(1 - progress)
      oldSpan.style.transform = `translateY(${direction * distance * raw}px)`
      newSpan.style.opacity = String(progress)
      newSpan.style.transform = `translateY(${-direction * distance * (1 - raw)}px)`
    } })
    return finishTracked(element, handle, () => { reveal(); overlay.remove() })
  }

  if (descriptor.kind === "blurReplace") {
    const [oldSpan, newSpan] = wholeTextLayers(overlay, rect, from, to)
    const radius = descriptor.radius
    const handle = munMotion.animate({ animation, onUpdate(raw) {
      const progress = unitProgress(raw)
      oldSpan.style.opacity = String(1 - progress)
      oldSpan.style.filter = `blur(${radius * progress}px)`
      oldSpan.style.transform = `scale(${1 + raw * 0.035})`
      newSpan.style.opacity = String(progress)
      newSpan.style.filter = `blur(${radius * (1 - progress)}px)`
      newSpan.style.transform = `scale(${0.965 + raw * 0.035})`
    } })
    return finishTracked(element, handle, () => { reveal(); overlay.remove() })
  }

  if (descriptor.kind === "push") {
    const [oldSpan, newSpan] = wholeTextLayers(overlay, rect, from, to)
    const vector = textPushVector(element, descriptor.direction)
    const distance = Math.max(6, (vector.y === 0 ? rect.width : rect.height) * 0.32)
    const handle = munMotion.animate({ animation, onUpdate(raw) {
      const progress = unitProgress(raw)
      oldSpan.style.opacity = String(1 - progress)
      oldSpan.style.transform = `translate(${vector.x * distance * raw}px, ${vector.y * distance * raw}px)`
      newSpan.style.opacity = String(progress)
      newSpan.style.transform = `translate(${-vector.x * distance * (1 - raw)}px, ${-vector.y * distance * (1 - raw)}px)`
    } })
    return finishTracked(element, handle, () => { reveal(); overlay.remove() })
  }

  if (descriptor.kind === "scale") {
    const [oldSpan, newSpan] = wholeTextLayers(overlay, rect, from, to)
    const targetScale = descriptor.scale
    const handle = munMotion.animate({ animation, onUpdate(raw) {
      const progress = unitProgress(raw)
      oldSpan.style.opacity = String(1 - progress)
      oldSpan.style.transform = `scale(${1 + (targetScale - 1) * raw})`
      newSpan.style.opacity = String(progress)
      newSpan.style.transform = `scale(${targetScale + (1 - targetScale) * raw})`
    } })
    return finishTracked(element, handle, () => { reveal(); overlay.remove() })
  }

  if (descriptor.kind === "interpolate") {
    const interpolated = playGraphemeReplacement(element, overlay, rect, from, to, animation, reveal, undefined)
    if (interpolated) return interpolated
  }

  // .opacity, and .interpolate text that is too long to match or cannot be
  // measured: cross-fade the whole string.
  const [oldSpan, newSpan] = wholeTextLayers(overlay, rect, from, to)
  const handle = munMotion.animate({ animation, onUpdate(raw) {
    const progress = unitProgress(raw)
    oldSpan.style.opacity = String(1 - progress)
    newSpan.style.opacity = String(progress)
  } })
  return finishTracked(element, handle, () => { reveal(); overlay.remove() })
}
