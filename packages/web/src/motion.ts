import {
  animate,
  curves,
  createInterpolator,
  motionValue,
  smooth,
  spring,
  timing,
  type AnimationControls,
  type InterpolatorOptions,
  type MotionSpec,
  type MotionValue,
} from "@mun-ui/animation"
import type { Animation } from "@mun-ui/core/compat"
import { compositorMotionPropertyMask, layoutMotionPropertyMask, motionPropertyBit, paintMotionPropertyMask } from "@mun-ui/core/internal/motion-abi"
import { svgPathInterpolatorOptions } from "./path-interpolation.js"

export type StyleValue = unknown

export interface DomStyleMotionChange {
  readonly property: string
  readonly from: StyleValue
  readonly to: StyleValue
  readonly animation: Animation
}

export interface DomLayoutBox {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

const paintMotionPropertyFallback = new Set(["filter", "box-shadow", "text-shadow"])
const layoutMotionPropertyFallback = new Set([
  "word-spacing", "border-width", "border-top-width", "border-right-width", "border-bottom-width", "border-left-width",
  "flex-basis", "grid-template-columns", "grid-template-rows",
])

/** Stable launch lane used by automatic motion batches: compositor -> paint -> layout -> other. */
function motionPropertyPriority(property: string): number {
  const bit = motionPropertyBit(property)
  if (bit !== 0 && (bit & compositorMotionPropertyMask) !== 0) return 0
  if ((bit !== 0 && (bit & paintMotionPropertyMask) !== 0) || paintMotionPropertyFallback.has(property) || property.endsWith("-color")) return 1
  if ((bit !== 0 && (bit & layoutMotionPropertyMask) !== 0) || layoutMotionPropertyFallback.has(property)) return 2
  return 3
}

type MotionRoute =
  | { readonly kind: "scalar"; readonly unit: string; readonly value: number }
  | { readonly kind: "interpolated"; readonly options: InterpolatorOptions }

type MunMotionSpec = MotionSpec & { readonly blendDuration?: number }

interface CompiledMotionPlan {
  /** Public/raw spec retained for compatibility and diagnostics. */
  readonly spec: MunMotionSpec
  readonly delayMs: number
  /** Number of animation iterations. Infinity means repeat forever. */
  readonly repeatCount: number
  readonly autoreverses: boolean
}

interface MotionChannel {
  readonly route: "scalar" | "interpolated" | "native"
  currentStyleValue(): string
  isActive(): boolean
  retarget(to: StyleValue, plan: CompiledMotionPlan): boolean
  /** The value written once the current motion completes (the authored `var()` form of a resolved target). */
  settleAs(value: string | undefined): void
  dispose(): void
}

const compiledMotionPlans = new WeakMap<Animation, CompiledMotionPlan>()
const compiledDescriptorPlans = new Map<string, CompiledMotionPlan>()
const maximumCompiledDescriptorPlans = 128
const activeChannels = new WeakMap<Element, Map<string, MotionChannel>>()
const activeAttributeChannels = new WeakMap<Element, Map<string, AttributeMotionChannel>>()
const pendingStyleWrites = new Map<Element, Map<string, string>>()
const pendingAttributeWrites = new Map<Element, Map<string, string>>()
let styleWriteScheduled = false
let attributeWriteScheduled = false

function queueStyleWrite(element: Element, property: string, value: string): void {
  let writes = pendingStyleWrites.get(element)
  if (!writes) {
    writes = new Map()
    pendingStyleWrites.set(element, writes)
  }
  writes.set(property, value)
  if (styleWriteScheduled) return
  styleWriteScheduled = true
  queueMicrotask(flushStyleWrites)
}

/**
 * Applies this frame's batched style writes now. A reader that must see the
 * frame's layout (a text transition overlay following its host) calls it
 * before measuring; the scheduled flush then finds nothing left to do.
 */
export function flushStyleWrites(): void {
  styleWriteScheduled = false
  if (pendingStyleWrites.size === 0) return
  const batch = [...pendingStyleWrites]
  pendingStyleWrites.clear()
  for (const [target, properties] of batch) {
    const style = (target as Element & { style?: CSSStyleDeclaration }).style
    if (!style) continue
    for (const [name, next] of properties) style.setProperty(name, next)
  }
}

function removePendingStyleWrite(element: Element, property?: string): void {
  const writes = pendingStyleWrites.get(element)
  if (!writes) return
  if (property === undefined) {
    pendingStyleWrites.delete(element)
    return
  }
  writes.delete(property)
  if (writes.size === 0) pendingStyleWrites.delete(element)
}

function queueAttributeWrite(element: Element, name: string, value: string): void {
  let writes = pendingAttributeWrites.get(element)
  if (!writes) {
    writes = new Map()
    pendingAttributeWrites.set(element, writes)
  }
  writes.set(name, value)
  if (attributeWriteScheduled) return
  attributeWriteScheduled = true
  queueMicrotask(() => {
    attributeWriteScheduled = false
    const batch = [...pendingAttributeWrites]
    pendingAttributeWrites.clear()
    for (const [target, attributes] of batch) {
      for (const [name, next] of attributes) target.setAttribute(name, next)
    }
  })
}

function removePendingAttributeWrite(element: Element, name?: string): void {
  const writes = pendingAttributeWrites.get(element)
  if (!writes) return
  if (name === undefined) {
    pendingAttributeWrites.delete(element)
    return
  }
  writes.delete(name)
  if (writes.size === 0) pendingAttributeWrites.delete(element)
}

/**
 * Every channel advances on the animation engine's frame clock, and a document
 * that is not being rendered (background tab, occluded or minimized webview)
 * receives no requestAnimationFrame callbacks. An animated commit started there
 * would leave the DOM at the previous value for as long as the page stays
 * hidden, although the same change without an animation applies at once. With
 * nothing to present, such a change is committed directly instead.
 */
function framesSuspended(element: Element): boolean {
  return element.ownerDocument?.visibilityState === "hidden" && typeof globalThis.requestAnimationFrame === "function"
}

/**
 * A repeatForever loop on the Mun engine costs a frame callback, a style write and a style
 * recalc for as long as it runs. While its element is not rendered (scrolled well out of
 * view, inside `display: none`, or detached without being unmounted) nobody can see it, so
 * the loop is parked at its origin and started again when the element is rendered. One
 * IntersectionObserver per window watches every looping element; without one, loops run.
 */
type RenderedListener = (rendered: boolean) => void
const renderedListeners = new WeakMap<Element, Set<RenderedListener>>()
const renderedState = new WeakMap<Element, boolean>()
const renderObservers = new WeakMap<object, IntersectionObserver>()

function observeRendered(element: Element, listener: RenderedListener): (() => void) | undefined {
  const view = element.ownerDocument?.defaultView as (Window & typeof globalThis) | null | undefined
  const Observer = view?.IntersectionObserver
  if (!view || typeof Observer !== "function") return undefined
  let observer = renderObservers.get(view)
  if (!observer) {
    try {
      observer = new Observer(entries => {
        for (const entry of entries) {
          renderedState.set(entry.target, entry.isIntersecting)
          const listeners = renderedListeners.get(entry.target)
          if (listeners) for (const notify of [...listeners]) notify(entry.isIntersecting)
        }
      }, { rootMargin: "50%" })
    } catch {
      return undefined
    }
    renderObservers.set(view, observer)
  }
  let listeners = renderedListeners.get(element)
  if (!listeners) {
    listeners = new Set()
    renderedListeners.set(element, listeners)
    observer.observe(element)
  }
  listeners.add(listener)
  const watching = listeners
  const watcher = observer
  return () => {
    watching.delete(listener)
    if (watching.size > 0 || renderedListeners.get(element) !== watching) return
    renderedListeners.delete(element)
    renderedState.delete(element)
    watcher.unobserve(element)
  }
}

class LoopVisibility {
  #loop: { readonly to: StyleValue; readonly plan: CompiledMotionPlan } | undefined
  #stop: (() => void) | undefined
  #parked = false

  constructor(
    private readonly element: Element,
    private readonly park: () => void,
    private readonly resume: (to: StyleValue, plan: CompiledMotionPlan) => void,
  ) {}

  /** Records the motion; true when it is a loop whose element is not rendered, so it should wait. */
  track(to: StyleValue, plan: CompiledMotionPlan): boolean {
    if (plan.repeatCount !== Number.POSITIVE_INFINITY) {
      this.release()
      return false
    }
    this.#loop = { to, plan }
    this.#stop ??= observeRendered(this.element, rendered => this.#changed(rendered))
    this.#parked = this.#stop !== undefined && renderedState.get(this.element) === false
    return this.#parked
  }

  #changed(rendered: boolean): void {
    const loop = this.#loop
    if (!loop) return
    if (!rendered && !this.#parked) {
      this.#parked = true
      this.park()
    } else if (rendered && this.#parked) {
      this.#parked = false
      this.resume(loop.to, loop.plan)
    }
  }

  release(): void {
    this.#loop = undefined
    this.#parked = false
    this.#stop?.()
    this.#stop = undefined
  }
}

function channelsFor(element: Element): Map<string, MotionChannel> {
  let channels = activeChannels.get(element)
  if (!channels) {
    channels = new Map()
    activeChannels.set(element, channels)
  }
  return channels
}

function curveFor(kind: Animation["descriptor"]["kind"]): MotionSpec {
  switch (kind) {
    case "linear": return timing({ duration: 0.35, curve: curves.linear })
    case "easeIn": return timing({ duration: 0.35, curve: curves.easeIn })
    case "easeOut": return timing({ duration: 0.35, curve: curves.easeOut })
    case "easeInOut": return timing({ duration: 0.35, curve: curves.easeInOut })
    default: return smooth()
  }
}

function compileMotionPlan(animation: Animation): CompiledMotionPlan {
  const cached = compiledMotionPlans.get(animation)
  if (cached) return cached
  const descriptor = animation.descriptor
  const speed = Number.isFinite(descriptor.speed) && descriptor.speed > 0 ? descriptor.speed : 1
  const duration = Number.isFinite(descriptor.duration) ? Math.max(0, descriptor.duration) / speed : 0.35
  const response = Math.max(0.001, (descriptor.response ?? descriptor.duration) / speed)
  const dampingRatio = descriptor.dampingFraction ?? 0.825
  const blendDuration = Math.max(0, Number.isFinite(descriptor.blendDuration) ? descriptor.blendDuration ?? 0 : 0) / speed
  const delayMs = Math.max(0, Number.isFinite(descriptor.delay) ? descriptor.delay : 0) * 1000 / speed
  const repeatCount = descriptor.repeatCount === Number.POSITIVE_INFINITY
    ? Number.POSITIVE_INFINITY
    : Math.max(1, Math.floor(Number.isFinite(descriptor.repeatCount) ? descriptor.repeatCount! : 1))
  const autoreverses = descriptor.autoreverses ?? true
  // Compiler-hoisted Animation values hit the WeakMap above. This bounded
  // structural cache covers dynamic code that recreates an equivalent immutable
  // descriptor, so easing LUT/spring coefficient compilation is still paid once.
  const descriptorKey = [
    descriptor.kind, duration, response, dampingRatio, blendDuration, delayMs,
    repeatCount, autoreverses ? 1 : 0,
  ].join("|")
  const shared = compiledDescriptorPlans.get(descriptorKey)
  if (shared) {
    compiledDescriptorPlans.delete(descriptorKey)
    compiledDescriptorPlans.set(descriptorKey, shared)
    compiledMotionPlans.set(animation, shared)
    return shared
  }

  const spec: MunMotionSpec = descriptor.kind === "spring"
    ? Object.freeze({ ...spring({ response, dampingRatio }), blendDuration })
    : (() => {
        const base = curveFor(descriptor.kind)
        return base.kind === "timing" ? timing({ duration, curve: base.curve }) : base
      })()
  const plan: CompiledMotionPlan = Object.freeze({
    spec,
    delayMs,
    repeatCount,
    autoreverses,
  })
  compiledMotionPlans.set(animation, plan)
  compiledDescriptorPlans.set(descriptorKey, plan)
  while (compiledDescriptorPlans.size > maximumCompiledDescriptorPlans) {
    const oldest = compiledDescriptorPlans.keys().next().value as string | undefined
    if (oldest === undefined) break
    compiledDescriptorPlans.delete(oldest)
  }
  return plan
}

/** Convert and memoize Mun's SwiftUI-shaped value into a public @mun-ui/animation spec. */
export function motionSpecForAnimation(animation: Animation): MunMotionSpec {
  return compileMotionPlan(animation).spec
}

function isColorProperty(property: string): boolean {
  return property === "color" || property === "background" || property === "background-color" || property === "border-color" || property.endsWith("-color")
}

function parseScalar(value: StyleValue): { readonly value: number; readonly unit: string } | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? { value, unit: "" } : undefined
  if (typeof value !== "string") return undefined
  // A scalar CSS value is one number plus one simple unit. Do not classify
  // compound values such as `17.6px 0px` as a scalar whose unit happens to be
  // `px 0px`: that route carries spring velocity through the first numeric token
  // and can make a rapidly reversed switch thumb keep travelling the old way.
  // Compound numeric CSS belongs to the template interpolator below instead.
  const match = value.trim().match(/^(-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)([A-Za-z%]*)$/i)
  if (!match) return undefined
  const scalar = Number(match[1])
  return Number.isFinite(scalar) ? { value: scalar, unit: match[2] } : undefined
}

function numericCssTemplate(value: string): { readonly parts: readonly string[]; readonly values: readonly number[] } | undefined {
  const pattern = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi
  const parts: string[] = []
  const values: number[] = []
  let cursor = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(value))) {
    parts.push(value.slice(cursor, match.index))
    const number = Number(match[0])
    if (!Number.isFinite(number)) return undefined
    values.push(number)
    cursor = match.index + match[0].length
  }
  if (values.length === 0) return undefined
  parts.push(value.slice(cursor))
  return { parts, values }
}

function numericCssInterpolatorOptions(from: string, to: string): InterpolatorOptions | undefined {
  const left = numericCssTemplate(from)
  const right = numericCssTemplate(to)
  if (!left || !right || left.values.length !== right.values.length || left.parts.length !== right.parts.length) return undefined
  for (let index = 0; index < left.parts.length; index += 1) {
    if (left.parts[index] !== right.parts[index]) return undefined
  }
  return {
    interpolate(_from, _to, progress) {
      let output = left.parts[0]
      for (let index = 0; index < left.values.length; index += 1) {
        const value = left.values[index] + (right.values[index] - left.values[index]) * progress
        const normalized = Math.abs(value) < 1e-10 ? 0 : Math.round(value * 100000) / 100000
        output += `${normalized}${left.parts[index + 1]}`
      }
      return output
    },
  }
}

function interpolatorOptions(property: string, from: StyleValue, to: StyleValue): InterpolatorOptions | undefined {
  if (property === "transform" && typeof from === "string" && typeof to === "string") return { type: "transform" }
  if (isColorProperty(property) && typeof from === "string" && typeof to === "string") return { type: "color", color: { space: "oklab" } }
  // CSS has many numerically-interpolable compound values (translate/scale,
  // border radii, filters, shadows without color changes, background position,
  // etc.). If the token skeleton is stable, interpolate every numeric token in
  // one channel rather than falling back to a discrete jump.
  if (typeof from === "string" && typeof to === "string") return numericCssInterpolatorOptions(from, to)
  return undefined
}

function routeFor(property: string, from: StyleValue, to: StyleValue): MotionRoute | undefined {
  const left = parseScalar(from)
  const right = parseScalar(to)
  if (left && right && left.unit === right.unit) return { kind: "scalar", value: right.value, unit: right.unit }
  const options = interpolatorOptions(property, from, to)
  return options ? { kind: "interpolated", options } : undefined
}

/**
 * `translate` and `scale` take one to three components, and the browser
 * serializes an inline value in its shortest form (`0px 0px` reads back as
 * `0px`, `2 2` as `2`). The value read from the element and the authored target
 * can therefore differ in component count although both are interpolable.
 * Expand both to the same count so they share one numeric template.
 */
function alignTransformComponents(property: string, from: StyleValue, to: StyleValue): readonly [StyleValue, StyleValue] {
  if ((property !== "translate" && property !== "scale") || typeof from !== "string" || typeof to !== "string") return [from, to]
  const left = from.trim().split(/\s+/)
  const right = to.trim().split(/\s+/)
  const count = Math.max(left.length, right.length)
  if (left.length === right.length || count > 3 || left[0] === "none" || right[0] === "none") return [from, to]
  const expand = (parts: string[]) => {
    const expanded = [...parts]
    // A single scale factor applies to both axes; every other omitted component is the identity.
    if (property === "scale" && expanded.length === 1 && count > 1) expanded.push(expanded[0])
    while (expanded.length < count) expanded.push(property === "scale" ? "1" : "0px")
    return expanded.join(" ")
  }
  return [expand(left), expand(right)]
}

function startAfterDelay(delayMs: number, start: () => void): ReturnType<typeof setTimeout> | undefined {
  if (!(delayMs > 0)) {
    start()
    return undefined
  }
  return setTimeout(start, delayMs)
}

/**
 * A cycle that finished without time passing (reduced motion, a zero duration) must not
 * start another one: a repeatForever loop of instant cycles never yields, and the page
 * freezes. Such a loop stops at its first cycle's end value instead.
 */
const motionClock = () => (typeof performance !== "undefined" ? performance.now() : Date.now())
function repeatsInstantly(plan: { repeatCount: number }, started: number): boolean {
  return plan.repeatCount === Number.POSITIVE_INFINITY && motionClock() - started < 1
}

class ScalarMotionChannel implements MotionChannel {
  readonly route = "scalar" as const
  readonly #value: MotionValue
  readonly #unsubscribe: () => void
  #control: AnimationControls | undefined
  #timer: ReturnType<typeof setTimeout> | undefined
  #generation = 0
  #active = false
  #unit: string
  #currentStyle: string
  #loopOrigin: number | undefined
  readonly #visibility: LoopVisibility

  constructor(
    private readonly element: Element,
    private readonly property: string,
    start: number,
    unit: string,
  ) {
    this.#visibility = new LoopVisibility(element, () => this.#park(), (to, plan) => { this.retarget(to, plan) })
    this.#unit = unit
    this.#currentStyle = `${start}${unit}`
    this.#value = motionValue(start)
    this.#unsubscribe = this.#value.subscribeValue(value => {
      this.#currentStyle = `${value}${this.#unit}`
      queueStyleWrite(this.element, this.property, this.#currentStyle)
    }, { emitCurrent: false })
  }

  #settled: string | undefined
  currentStyleValue(): string { return this.#currentStyle }
  isActive(): boolean { return this.#active }
  settleAs(value: string | undefined): void { this.#settled = value }

  retarget(to: StyleValue, plan: CompiledMotionPlan): boolean {
    const target = parseScalar(to)
    if (!target || target.unit !== this.#unit) return false
    const generation = ++this.#generation
    this.#active = true
    if (this.#timer !== undefined) clearTimeout(this.#timer)
    this.#timer = undefined
    this.#loopOrigin = undefined
    if (this.#visibility.track(to, plan)) {
      this.#control?.cancel()
      this.#control = undefined
      return true
    }

    const run = async () => {
      if (generation !== this.#generation) return
      const origin = this.#value.get()
      this.#loopOrigin = origin
      let cycle = 0
      let stopped = false
      let completed = false
      try {
        while (generation === this.#generation && (plan.repeatCount === Number.POSITIVE_INFINITY || cycle < plan.repeatCount)) {
          const reverse = plan.autoreverses && cycle % 2 === 1
          // Calling animate() on the same MotionValue deliberately avoids a
          // pre-cancel here: @mun-ui/animation retargets a live spring in-place and carries
          // its velocity into the new target.
          const started = motionClock()
          this.#control = animate(this.#value, reverse ? origin : target.value, plan.spec)
          const result = await this.#control.finished
          if (generation !== this.#generation || result.status !== "finished") return
          cycle += 1
          if (repeatsInstantly(plan, started)) { stopped = true; break }
          if (!plan.autoreverses
            && (plan.repeatCount === Number.POSITIVE_INFINITY || cycle < plan.repeatCount)) {
            this.#value.set(origin, 0)
          }
        }
        completed = true
      } finally {
        if (generation === this.#generation && (stopped || plan.repeatCount !== Number.POSITIVE_INFINITY)) {
          this.#active = false
          if (completed && this.#settled !== undefined) queueStyleWrite(this.element, this.property, this.#settled)
        }
      }
    }

    // A delayed retarget intentionally leaves the current engine animation
    // running. When the timer fires animate() retargets the same MotionValue
    // from its then-current presentation value/velocity instead of freezing it
    // at request time and later reviving stale velocity.
    this.#timer = startAfterDelay(plan.delayMs, () => {
      this.#timer = undefined
      void run()
    })
    return true
  }

  /** Stops a loop whose element is no longer rendered and leaves it at the loop's origin. */
  #park(): void {
    this.#generation += 1
    if (this.#timer !== undefined) clearTimeout(this.#timer)
    this.#timer = undefined
    this.#control?.cancel()
    this.#control = undefined
    if (this.#loopOrigin !== undefined) this.#value.set(this.#loopOrigin, 0)
  }

  dispose(): void {
    this.#generation += 1
    this.#active = false
    this.#visibility.release()
    if (this.#timer !== undefined) clearTimeout(this.#timer)
    this.#timer = undefined
    this.#control?.cancel()
    this.#control = undefined
    this.#unsubscribe()
    removePendingStyleWrite(this.element, this.property)
  }
}

/**
 * Compositor properties a native loop may own. The platform animates these off the main
 * thread; anything that needs layout or paint stays on the Mun engine.
 */
const nativeLoopProperties = new Set(["opacity", "transform", "translate", "scale", "rotate"])

/**
 * A repeatForever timing-curve loop on a compositor property, handed to the Web Animations
 * API. A JS-driven loop costs a main-thread frame, a style write and a style recalc for as
 * long as it runs, which is the whole time an ambient animation is on screen. A fixed curve
 * has no velocity to carry into a retarget, so nothing is lost by letting the platform run
 * it. Retargeting replaces the loop: the next channel starts from the presented value.
 */
class NativeLoopChannel implements MotionChannel {
  readonly route = "native" as const
  readonly #animation: globalThis.Animation
  readonly #fallback: string

  constructor(private readonly element: Element, private readonly property: string, from: string, to: string, plan: CompiledMotionPlan) {
    const spec = plan.spec as MotionSpec & { readonly duration: number; readonly curve: { readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number } }
    const { x1, y1, x2, y2 } = spec.curve
    this.#fallback = from
    this.#animation = (element as HTMLElement).animate([{ [property]: from }, { [property]: to }], {
      duration: spec.duration * 1000,
      delay: plan.delayMs,
      easing: `cubic-bezier(${x1}, ${y1}, ${x2}, ${y2})`,
      iterations: Number.POSITIVE_INFINITY,
      direction: plan.autoreverses ? "alternate" : "normal",
      fill: "backwards",
    })
  }

  currentStyleValue(): string {
    return computedStyleValue(this.element, this.property) ?? this.#fallback
  }
  isActive(): boolean { return true }
  retarget(): boolean { return false }
  settleAs(): void {}
  dispose(): void {
    this.#animation.cancel()
    removePendingStyleWrite(this.element, this.property)
  }
}

function prefersReducedMotion(element: Element): boolean {
  const view = element.ownerDocument?.defaultView
  try { return view?.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true } catch { return false }
}

/** The native loop for `plan`, or undefined when the Mun engine must run it. */
function nativeLoopChannel(element: Element, property: string, from: StyleValue, to: StyleValue, plan: CompiledMotionPlan): NativeLoopChannel | undefined {
  if (plan.repeatCount !== Number.POSITIVE_INFINITY || plan.spec.kind !== "timing") return undefined
  if (!nativeLoopProperties.has(property) || typeof (element as HTMLElement).animate !== "function") return undefined
  if (!((plan.spec as { duration: number }).duration > 0) || (plan.spec as { curve?: { kind?: string } }).curve?.kind !== "bezier") return undefined
  if ((typeof from !== "string" && typeof from !== "number") || (typeof to !== "string" && typeof to !== "number")) return undefined
  // Reduced motion settles the loop on its target; the Mun engine already does that.
  if (prefersReducedMotion(element)) return undefined
  try { return new NativeLoopChannel(element, property, String(from), String(to), plan) } catch { return undefined }
}

class InterpolatedMotionChannel implements MotionChannel {
  readonly route = "interpolated" as const
  readonly #progress = motionValue(0)
  readonly #unsubscribe: () => void
  #control: AnimationControls | undefined
  #timer: ReturnType<typeof setTimeout> | undefined
  #generation = 0
  #active = false
  #interpolate: (progress: number) => unknown
  #currentStyle: string
  #origin: StyleValue
  #target: StyleValue
  #options: InterpolatorOptions
  #loopOrigin: string | undefined
  readonly #visibility: LoopVisibility

  constructor(
    private readonly element: Element,
    private readonly property: string,
    from: StyleValue,
    to: StyleValue,
    options: InterpolatorOptions,
  ) {
    this.#visibility = new LoopVisibility(element, () => this.#park(), (to, plan) => { this.retarget(to, plan) })
    this.#origin = from
    this.#target = to
    this.#options = options
    this.#interpolate = createInterpolator(from, to, options)
    this.#currentStyle = String(from)
    this.#unsubscribe = this.#progress.subscribeValue(progress => {
      const value = this.#interpolate(progress)
      this.#currentStyle = String(value)
      queueStyleWrite(this.element, this.property, this.#currentStyle)
    }, { emitCurrent: false })
  }

  #settled: string | undefined
  currentStyleValue(): string { return this.#currentStyle }
  isActive(): boolean { return this.#active }
  settleAs(value: string | undefined): void { this.#settled = value }

  retarget(to: StyleValue, plan: CompiledMotionPlan): boolean {
    const options = interpolatorOptions(this.property, this.#currentStyle, to)
    if (!options) return false
    const generation = ++this.#generation
    this.#active = true
    if (this.#timer !== undefined) clearTimeout(this.#timer)
    this.#timer = undefined
    this.#loopOrigin = undefined
    if (this.#visibility.track(to, plan)) {
      this.#control?.cancel()
      this.#control = undefined
      return true
    }

    const run = async () => {
      if (generation !== this.#generation) return
      this.#control?.cancel()
      this.#origin = this.#currentStyle
      this.#loopOrigin = this.#currentStyle
      this.#target = to
      this.#options = options
      try {
        this.#interpolate = createInterpolator(this.#origin, this.#target, this.#options)
      } catch {
        if (generation === this.#generation) this.#active = false
        return
      }
      this.#progress.set(0, 0)
      let cycle = 0
      let stopped = false
      let completed = false
      try {
        while (generation === this.#generation && (plan.repeatCount === Number.POSITIVE_INFINITY || cycle < plan.repeatCount)) {
          const reverse = plan.autoreverses && cycle % 2 === 1
          this.#progress.set(reverse ? 1 : 0, 0)
          const started = motionClock()
          this.#control = animate(this.#progress, reverse ? 0 : 1, plan.spec)
          const result = await this.#control.finished
          if (generation !== this.#generation || result.status !== "finished") return
          cycle += 1
          if (repeatsInstantly(plan, started)) { stopped = true; break }
        }
        completed = true
      } finally {
        if (generation === this.#generation && (stopped || plan.repeatCount !== Number.POSITIVE_INFINITY)) {
          this.#active = false
          if (completed && this.#settled !== undefined) queueStyleWrite(this.element, this.property, this.#settled)
        }
      }
    }

    this.#timer = startAfterDelay(plan.delayMs, () => {
      this.#timer = undefined
      void run()
    })
    return true
  }

  /** Stops a loop whose element is no longer rendered and leaves it at the loop's origin. */
  #park(): void {
    this.#generation += 1
    if (this.#timer !== undefined) clearTimeout(this.#timer)
    this.#timer = undefined
    this.#control?.cancel()
    this.#control = undefined
    const origin = this.#loopOrigin
    if (origin === undefined) return
    this.#currentStyle = origin
    queueStyleWrite(this.element, this.property, origin)
  }

  dispose(): void {
    this.#generation += 1
    this.#active = false
    this.#visibility.release()
    if (this.#timer !== undefined) clearTimeout(this.#timer)
    this.#timer = undefined
    this.#control?.cancel()
    this.#control = undefined
    this.#unsubscribe()
    removePendingStyleWrite(this.element, this.property)
  }
}

interface AttributeMotionChannel {
  currentValue(): string
  isActive(): boolean
  retarget(to: StyleValue, plan: CompiledMotionPlan, options: InterpolatorOptions): boolean
  dispose(): void
}

class InterpolatedAttributeMotionChannel implements AttributeMotionChannel {
  readonly #progress = motionValue(0)
  readonly #unsubscribe: () => void
  #control: AnimationControls | undefined
  #timer: ReturnType<typeof setTimeout> | undefined
  #generation = 0
  #active = false
  #interpolate: (progress: number) => unknown
  #current: string

  constructor(
    private readonly element: Element,
    private readonly name: string,
    from: StyleValue,
    to: StyleValue,
    options: InterpolatorOptions,
  ) {
    this.#interpolate = createInterpolator(from, to, options)
    this.#current = String(from)
    this.#unsubscribe = this.#progress.subscribeValue(progress => {
      this.#current = String(this.#interpolate(progress))
      queueAttributeWrite(this.element, this.name, this.#current)
    }, { emitCurrent: false })
  }

  currentValue(): string { return this.#current }
  isActive(): boolean { return this.#active }

  retarget(to: StyleValue, plan: CompiledMotionPlan, options: InterpolatorOptions): boolean {
    const generation = ++this.#generation
    this.#active = true
    if (this.#timer !== undefined) clearTimeout(this.#timer)
    this.#timer = undefined
    const origin = this.#current
    const target = String(to)
    let interpolate: (progress: number) => unknown
    try { interpolate = createInterpolator(this.#current, to, options) }
    catch { this.#active = false; return false }

    const run = async () => {
      if (generation !== this.#generation) return
      this.#control?.cancel()
      this.#interpolate = interpolate
      this.#progress.set(0, 0)
      let cycle = 0
      let stopped = false
      try {
        while (generation === this.#generation && (plan.repeatCount === Number.POSITIVE_INFINITY || cycle < plan.repeatCount)) {
          const reverse = plan.autoreverses && cycle % 2 === 1
          this.#progress.set(reverse ? 1 : 0, 0)
          const started = motionClock()
          this.#control = animate(this.#progress, reverse ? 0 : 1, plan.spec)
          const result = await this.#control.finished
          if (generation !== this.#generation || result.status !== "finished") return
          cycle += 1
          if (repeatsInstantly(plan, started)) { stopped = true; break }
        }
      } finally {
        if (generation === this.#generation && (stopped || plan.repeatCount !== Number.POSITIVE_INFINITY)) {
          this.#active = false
          const finishesAtOrigin = plan.autoreverses && plan.repeatCount > 1 && plan.repeatCount % 2 === 0
          this.#current = finishesAtOrigin ? origin : target
          queueAttributeWrite(this.element, this.name, this.#current)
        }
      }
    }
    this.#timer = startAfterDelay(plan.delayMs, () => {
      this.#timer = undefined
      void run()
    })
    return true
  }

  dispose(): void {
    this.#generation += 1
    this.#active = false
    if (this.#timer !== undefined) clearTimeout(this.#timer)
    this.#timer = undefined
    this.#control?.cancel()
    this.#control = undefined
    this.#unsubscribe()
    removePendingAttributeWrite(this.element, this.name)
  }
}

function attributeInterpolatorOptions(name: string, from: StyleValue, to: StyleValue): InterpolatorOptions | undefined {
  if (name === "d" && typeof from === "string" && typeof to === "string") {
    try { return svgPathInterpolatorOptions(from, to) }
    catch { return undefined }
  }
  if ((name === "fill" || name === "stroke" || name.endsWith("color")) && typeof from === "string" && typeof to === "string") {
    return { type: "color", color: { space: "oklab" } }
  }
  if (typeof from === "string" || typeof from === "number") {
    if (typeof to === "string" || typeof to === "number") return numericCssInterpolatorOptions(String(from), String(to))
  }
  return undefined
}

function dropAttributeChannel(element: Element, name: string): void {
  const channels = activeAttributeChannels.get(element)
  const channel = channels?.get(name)
  channel?.dispose()
  channels?.delete(name)
  if (channels?.size === 0) activeAttributeChannels.delete(element)
}

/** Stop one animated DOM attribute before a direct patch. */
export function cancelDomAttributeAnimation(element: Element, name: string): void {
  dropAttributeChannel(element, name)
}

/**
 * Animate a DOM attribute through the same Mun animation clock as style motion.
 * SVG path data uses @mun-ui/animation's cubic-normalizing path interpolator and keeps its
 * current presentation value when interrupted and retargeted.
 */
export function animateDomAttribute(
  element: Element,
  name: string,
  from: StyleValue,
  to: StyleValue,
  animation: Animation,
): boolean {
  const running = activeAttributeChannels.get(element)?.get(name)
  const options = attributeInterpolatorOptions(name, running?.isActive() ? running.currentValue() : from, to)
  const plan = compileMotionPlan(animation)
  if (!options || (plan.repeatCount !== Number.POSITIVE_INFINITY && framesSuspended(element))) {
    dropAttributeChannel(element, name)
    return false
  }
  let channels = activeAttributeChannels.get(element)
  if (!channels) {
    channels = new Map()
    activeAttributeChannels.set(element, channels)
  }
  let existing = channels.get(name)
  if (existing && !existing.isActive() && String(from) !== existing.currentValue()) {
    existing.dispose()
    channels.delete(name)
    existing = undefined
  }
  if (existing?.retarget(to, plan, options)) return true
  existing?.dispose()
  try {
    const channel = new InterpolatedAttributeMotionChannel(element, name, existing?.currentValue() ?? from, to, options)
    channels.set(name, channel)
    return channel.retarget(to, plan, options)
  } catch {
    channels.delete(name)
    return false
  }
}

function dropChannel(element: Element, property: string): void {
  const channels = activeChannels.get(element)
  const channel = channels?.get(property)
  channel?.dispose()
  channels?.delete(property)
  if (channels?.size === 0) activeChannels.delete(element)
}

/** Stop one property channel before a direct/remove style patch. */
export function cancelDomStyleAnimation(element: Element, property: string): void {
  dropChannel(element, property)
}

function hasCssVariable(value: StyleValue): boolean {
  return typeof value === "string" && value.includes("var(")
}

function computedStyleValue(element: Element, property: string): string | undefined {
  const view = element.ownerDocument?.defaultView
  if (!view?.getComputedStyle) return undefined
  const style = view.getComputedStyle(element)
  // `background` computes to a whole shorthand the color interpolator cannot read. A plain
  // color background is its background-color; an image or gradient has no color motion.
  if (property === "background") {
    const image = style.getPropertyValue("background-image")
    if (image && image !== "none") return undefined
    return style.getPropertyValue("background-color") || undefined
  }
  return style.getPropertyValue(property) || undefined
}

/**
 * The plain color an inline `background` holds. The shorthand itself reads back
 * with every longhand set beside it (`50% 50% red` once `.background` has placed
 * it), which no color parser accepts. An image or gradient has no color motion.
 */
function inlineBackgroundColor(element: Element): string | undefined {
  const style = (element as HTMLElement).style
  if (!style?.getPropertyValue) return undefined
  const image = style.getPropertyValue("background-image")
  if (image && image !== "none" && image !== "initial") return undefined
  return style.getPropertyValue("background-color") || undefined
}

/**
 * The computed form of `value` for `property` on `element`: applied inline for one style read, then restored.
 * An inline `var()` shorthand with a longhand beside it reads back empty; `authored` restores it then.
 */
function resolvedStyleValue(element: Element, property: string, value: string, authored: StyleValue): string | undefined {
  const style = (element as HTMLElement).style
  if (!style?.setProperty) return undefined
  const previous = style.getPropertyValue(property)
  const priority = style.getPropertyPriority(property)
  const color = property === "background" ? style.getPropertyValue("background-color") : ""
  style.setProperty(property, value)
  const resolved = computedStyleValue(element, property)
  if (previous) style.setProperty(property, previous, priority)
  else if (property === "background" && typeof authored === "string") {
    style.setProperty(property, authored)
    if (color) style.setProperty("background-color", color)
  } else style.removeProperty(property)
  return resolved && !resolved.includes("var(") ? resolved : undefined
}

/**
 * Animate one DOM style value with a precompiled motion plan and a persistent
 * per-property channel. Returns false when the value cannot be interpolated
 * safely, allowing the normal DOM patcher to apply it directly.
 */
const warnedSvgShadow = new WeakSet<Element>()
const registeredVariables = new WeakMap<Document, Set<string>>()

/** Register scalar variables once per document. Existing author definitions win. */
export function registerMotionProperty(document: Document, name: string, initialValue: string): void {
  const css = document.defaultView?.CSS
  if (!css?.registerProperty || !name.startsWith("--")) return
  const scalar = parseScalar(initialValue)
  if (!scalar) return
  const syntax = new Map([["", "<number>"], ["px", "<length>"], ["deg", "<angle>"], ["rad", "<angle>"], ["%", "<percentage>"]]).get(scalar.unit)
  if (!syntax) return
  let names = registeredVariables.get(document)
  if (!names) registeredVariables.set(document, names = new Set())
  if (names.has(name)) return
  try { css.registerProperty({ name, syntax, inherits: true, initialValue }) }
  catch { return }
  names.add(name)
}

function animateDomStyleWithPlan(
  element: Element,
  property: string,
  from: StyleValue,
  to: StyleValue,
  plan: CompiledMotionPlan,
): boolean {
  // A repeat-forever animation has no final value to commit; it keeps its
  // channel and starts with the first frame once the document is shown.
  if (plan.repeatCount !== Number.POSITIVE_INFINITY && framesSuspended(element)) {
    dropChannel(element, property)
    return false
  }
  // A `var()` value has no numeric form to interpolate. Animate between the computed
  // values instead and write the authored value once the motion settles, so a later
  // change to the variable (a theme switch) still applies.
  // Both ends go through computed style so they share one serialization
  // (`transparent` and `var(--scrim)` on `background` both become full shorthands).
  const authored = hasCssVariable(from) || hasCssVariable(to) ? String(to) : undefined
  if (authored !== undefined) {
    const presented = computedStyleValue(element, property)
    const resolved = resolvedStyleValue(element, property, authored, from)
    if (resolved === undefined) return false
    from = presented ?? from
    to = resolved
  } else if (property === "background") {
    if (typeof to === "string" && /(?:gradient|url|image-set|element|cross-fade)\(/i.test(to)) return false
    from = inlineBackgroundColor(element) ?? from
  }
  // Only the color moves. Writing the shorthand on every frame would reset the
  // position, size and clip that belong to the same background.
  const written = property === "background" ? "background-color" : property
  if (property === "text-shadow" && element.querySelectorAll) {
    for (const text of element.querySelectorAll("svg text")) {
      if (computedStyleValue(text, "text-shadow") !== "none" && !warnedSvgShadow.has(text)) {
        warnedSvgShadow.add(text)
        console.warn("Mun: animated text-shadow on SVG text can leave stale glyphs in Safari. Set text-shadow: none on SVG text and use stroke instead.", text)
      }
    }
  }
  const channels = channelsFor(element)
  let existing = channels.get(property)
  // While a channel is running, its presentation value is the authoritative
  // starting point for retargeting. Once it settles, the renderer-provided
  // `from` value wins again so external/direct style patches can resynchronize
  // the persistent channel without an artificial jump.
  if (existing && !existing.isActive() && String(from) !== existing.currentStyleValue()) {
    existing.dispose()
    channels.delete(property)
    existing = undefined
  }
  const [effectiveFrom, target] = alignTransformComponents(property, existing?.isActive() ? existing.currentStyleValue() : from, to)
  if (property.startsWith("--") && parseScalar(effectiveFrom)?.unit === parseScalar(target)?.unit && element.ownerDocument) {
    registerMotionProperty(element.ownerDocument, property, String(effectiveFrom))
  }
  const native = nativeLoopChannel(element, property, effectiveFrom, target, plan)
  if (native) {
    existing?.dispose()
    channels.set(property, native)
    return true
  }
  const route = routeFor(property, effectiveFrom, target)
  if (!route) {
    dropChannel(element, property)
    return false
  }

  const started = (channel: MotionChannel) => { channel.settleAs(authored); return true }
  if (route.kind === "scalar") {
    if (existing?.route === "scalar" && existing.retarget(target, plan)) return started(existing)
    existing?.dispose()
    const start = parseScalar(effectiveFrom)
    if (!start || start.unit !== route.unit) {
      channels.delete(property)
      return false
    }
    const channel = new ScalarMotionChannel(element, property, start.value, start.unit)
    channels.set(property, channel)
    return channel.retarget(target, plan) && started(channel)
  }

  if (existing?.route === "interpolated" && existing.retarget(target, plan)) return started(existing)
  existing?.dispose()
  try {
    const channel = new InterpolatedMotionChannel(element, written, effectiveFrom, target, route.options)
    channels.set(property, channel)
    return channel.retarget(target, plan) && started(channel)
  } catch {
    channels.delete(property)
    return false
  }
}

/** Animate one style property. Kept as the small compatibility surface. */
export function animateDomStyle(
  element: Element,
  property: string,
  from: StyleValue,
  to: StyleValue,
  animation: Animation,
): boolean {
  return animateDomStyleWithPlan(element, property, from, to, compileMotionPlan(animation))
}

/**
 * Launch a whole style diff as one motion batch. Every property keeps its own
 * persistent channel and execution plan, while @mun-ui/animation shares the frame loop and
 * Mun coalesces the resulting DOM writes into one commit batch.
 */
export function animateDomStyles(element: Element, changes: readonly DomStyleMotionChange[]): ReadonlySet<string> {
  const animated = new Set<string>()
  if (changes.length === 0) return animated
  const plans = new Map<Animation, CompiledMotionPlan>()
  const ordered = changes.length < 2
    ? changes
    : changes.map((change, index) => ({ change, index }))
        .sort((left, right) => motionPropertyPriority(left.change.property) - motionPropertyPriority(right.change.property) || left.index - right.index)
        .map(item => item.change)
  for (const change of ordered) {
    let plan = plans.get(change.animation)
    if (!plan) {
      plan = compileMotionPlan(change.animation)
      plans.set(change.animation, plan)
    }
    if (animateDomStyleWithPlan(element, change.property, change.from, change.to, plan)) animated.add(change.property)
  }
  return animated
}

// Inline wrappers share their parent's text flow. Independent layout
// boxes (including the SVG dial) may scale uniformly as a unit.
function hasInlineText(element: Element): boolean {
  return Array.from(element.childNodes ?? []).some(node => {
    if (node.nodeType === 3) return Boolean(node.textContent?.trim())
    if (node.nodeType !== 1 || !node.textContent?.trim()) return false
    const child = node as Element
    if (child.namespaceURI === "http://www.w3.org/2000/svg") return false
    const display = child.ownerDocument.defaultView?.getComputedStyle(child).display
    return (!display || display === "inline" || display === "contents" || display === "inline-block") && hasInlineText(child)
  })
}

/**
 * FLIP-style geometry animation for intrinsic layout changes. Built-in offset,
 * rotation and scale use the independent CSS translate/rotate/scale channels,
 * leaving `transform` available as an internal layout channel. If user code is
 * already occupying transform, the conservative choice is to skip FLIP rather
 * than interfere with it.
 */
export function animateDomLayout(
  element: Element,
  before: DomLayoutBox,
  after: DomLayoutBox,
  animation: Animation,
  mode: "intrinsic" | "matched" = "intrinsic",
): boolean {
  if (![before.left, before.top, before.width, before.height, after.left, after.top, after.width, after.height].every(Number.isFinite)) return false
  if (!(after.width > 0) || !(after.height > 0) || !(before.width > 0) || !(before.height > 0)) return false
  // A size change alone does not imply movement. A fixed leading edge
  // or fixed center anchors that axis; only actual repositioning translates.
  const displacement = (start: number, end: number, oldSize: number, newSize: number) =>
    mode === "intrinsic" && Math.abs(start - end) < 0.01 ? 0 : start - end + (oldSize - newSize) / 2
  const dx = displacement(before.left, after.left, before.width, after.width)
  const dy = displacement(before.top, after.top, before.height, after.height)
  // Scaling a box that holds text squeezes its glyphs, which text never does
  // in SwiftUI: a resized Text lays out again and only moves. Such boxes
  // keep the translate half of FLIP and take their new size at once.
  const nonUniform = Math.abs(before.width / after.width - before.height / after.height) > 0.001
  const textual = mode === "intrinsic" && (hasInlineText(element) || (nonUniform && Boolean(element.textContent?.trim())))
  const sx = textual ? 1 : before.width / after.width
  const sy = textual ? 1 : before.height / after.height
  const moved = Math.abs(dx) >= 0.01 || Math.abs(dy) >= 0.01
  const resized = Math.abs(sx - 1) >= 0.0001 || Math.abs(sy - 1) >= 0.0001
  if (!moved && !resized) return false
  // FLIP writes an inverse offset first; without frames it would never converge.
  if (framesSuspended(element)) return false

  const style = (element as Element & { style?: CSSStyleDeclaration }).style
  if (!style) return false
  const channels = activeChannels.get(element)
  const changes: DomStyleMotionChange[] = []

  // Use the independent CSS translate/scale channels for FLIP. This keeps the
  // user's transform property entirely free and lets an opacity/rotation/scale
  // animation continue with its own curve while layout converges in parallel.
  if (moved) {
    const currentTranslate = style.getPropertyValue("translate").trim()
    if (!channels?.get("translate")?.isActive() && (!currentTranslate || currentTranslate === "none" || currentTranslate === "0px" || currentTranslate === "0px 0px")) {
      const inverse = `${dx}px ${dy}px`
      dropChannel(element, "translate")
      style.setProperty("translate", inverse)
      changes.push({ property: "translate", from: inverse, to: "0px 0px", animation })
    }
  }
  if (resized) {
    const currentScale = style.getPropertyValue("scale").trim()
    if (!channels?.get("scale")?.isActive() && (!currentScale || currentScale === "none" || currentScale === "1" || currentScale === "1 1")) {
      const inverse = `${sx} ${sy}`
      dropChannel(element, "scale")
      style.setProperty("scale", inverse)
      changes.push({ property: "scale", from: inverse, to: "1 1", animation })
    }
  }

  if (changes.length === 0) {
    // Older browsers or applications already owning both independent channels
    // still receive the conservative transform fallback when it is unused.
    const transformChannel = channels?.get("transform")
    const current = style.getPropertyValue("transform").trim()
    if (current && current !== "none" && !transformChannel) return false
    const inverse = `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`
    dropChannel(element, "transform")
    style.setProperty("transform", inverse)
    return animateDomStyleWithPlan(element, "transform", inverse, "none", compileMotionPlan(animation))
  }

  return animateDomStyles(element, changes).size > 0
}

export function cancelDomAnimations(element: Element): void {
  const channels = activeChannels.get(element)
  if (channels) {
    channels.forEach(channel => channel.dispose())
    channels.clear()
    activeChannels.delete(element)
  }
  removePendingStyleWrite(element)
  const attributeChannels = activeAttributeChannels.get(element)
  if (attributeChannels) {
    attributeChannels.forEach(channel => channel.dispose())
    attributeChannels.clear()
    activeAttributeChannels.delete(element)
  }
  removePendingAttributeWrite(element)
}
