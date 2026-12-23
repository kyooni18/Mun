import type { Animation } from "@mun-ui/core/compat"
import { styleSelector } from "./control-style-names.js"
import type { DomLayoutBox, DomStyleMotionChange } from "./motion.js"

/**
 * Renderer code that only some apps need: the animation engine, dialogs,
 * menus and a few measured effects. Modifiers are methods on View nodes, so a
 * bundler cannot see which of them an app uses, and importing this code from
 * the renderer would put it in every entry bundle.
 *
 * Each feature is installed by `./features/<name>.js`, and `dom.js` imports
 * all of them. In a client build the Vite plugin replaces that with the ones the
 * app's source mentions. A feature it missed loads on first use: element work
 * waits for it, and an animation that starts before it has loaded is applied
 * without motion.
 */
export class Feature<Runtime extends object> {
  runtime: Runtime | undefined
  private loading = false
  private readonly waiting = new Map<object, (runtime: Runtime) => void>()

  constructor(private readonly load: () => Promise<unknown>) {}

  install(runtime: Runtime): void {
    if (this.runtime) return
    this.runtime = runtime
    const waiting = [...this.waiting.values()]
    this.waiting.clear()
    for (const run of waiting) run(runtime)
  }

  preload(): void {
    if (this.runtime || this.loading) return
    this.loading = true
    this.load().catch(error => {
      // A later use tries again, for example once the network is back.
      this.loading = false
      console.error("[mun] a renderer feature failed to load", error)
    })
  }

  /** Runs once the feature is installed; the latest call per key wins. */
  whenReady(key: object, run: (runtime: Runtime) => void): void {
    if (this.runtime) { run(this.runtime); return }
    this.waiting.set(key, run)
    this.preload()
  }

  forget(key: object): void {
    if (this.waiting.size > 0) this.waiting.delete(key)
  }
}

export type MotionRuntime = typeof import("./features/motion.js").runtime
export type ControlsRuntime = typeof import("./features/controls.js").runtime
export type ControlStylesRuntime = typeof import("./features/control-styles.js").runtime
export type PresentationRuntime = typeof import("./features/presentation.js").runtime
export type CornersRuntime = typeof import("./features/corners.js").runtime
export type EffectsRuntime = typeof import("./features/effects.js").runtime
export type CollectionsRuntime = typeof import("./features/collections.js").runtime
export type TextLayoutRuntime = typeof import("./features/text-layout.js").runtime

// The dynamic imports go through `./lazy/`, because bundlers warn about a
// module that one app imports both ways.
export const motionFeature = /* @__PURE__ */ new Feature<MotionRuntime>(() => import("./lazy/motion.js"))
export const controlsFeature = /* @__PURE__ */ new Feature<ControlsRuntime>(() => import("./lazy/controls.js"))
export const controlStylesFeature = /* @__PURE__ */ new Feature<ControlStylesRuntime>(() => import("./lazy/control-styles.js"))
export const presentationFeature = /* @__PURE__ */ new Feature<PresentationRuntime>(() => import("./lazy/presentation.js"))
export const cornersFeature = /* @__PURE__ */ new Feature<CornersRuntime>(() => import("./lazy/corners.js"))
export const effectsFeature = /* @__PURE__ */ new Feature<EffectsRuntime>(() => import("./lazy/effects.js"))
export const textLayoutFeature = /* @__PURE__ */ new Feature<TextLayoutRuntime>(() => import("./lazy/text-layout.js"))
export const collectionsFeature = /* @__PURE__ */ new Feature<CollectionsRuntime>(() => import("./lazy/collections.js"))

// Motion. Nothing can be running before the runtime is there, so cancelling is
// a no-op, and a change is written directly by the caller.
const nothingAnimated: ReadonlySet<string> = new Set()

export function animateDomStyles(element: Element, changes: readonly DomStyleMotionChange[]): ReadonlySet<string> {
  if (changes.length === 0) return nothingAnimated
  if (motionFeature.runtime) return motionFeature.runtime.animateDomStyles(element, changes)
  motionFeature.preload()
  return nothingAnimated
}

export function animateDomAttribute(element: Element, name: string, from: unknown, to: unknown, animation: Animation): boolean {
  if (motionFeature.runtime) return motionFeature.runtime.animateDomAttribute(element, name, from, to, animation)
  motionFeature.preload()
  return false
}

export function animateDomLayout(element: Element, before: DomLayoutBox, after: DomLayoutBox, animation: Animation): boolean {
  if (motionFeature.runtime) return motionFeature.runtime.animateDomLayout(element, before, after, animation)
  motionFeature.preload()
  return false
}

export function cancelDomStyleAnimation(element: Element, property: string): void { motionFeature.runtime?.cancelDomStyleAnimation(element, property) }
export function cancelDomAttributeAnimation(element: Element, name: string): void { motionFeature.runtime?.cancelDomAttributeAnimation(element, name) }
export function cancelDomAnimations(element: Element): void { motionFeature.runtime?.cancelDomAnimations(element) }

let matchedGeometryUsed = false

/** A View uses `.matchedGeometryEffect`: record its frame as soon as the runtime is there. */
export function noteMatchedGeometry(): void {
  if (matchedGeometryUsed || motionFeature.runtime || typeof document === "undefined") return
  matchedGeometryUsed = true
  motionFeature.whenReady(noteMatchedGeometry, runtime => runtime.flushMatchedGeometry(document, undefined, true))
}

export function snapshotMatchedGeometry(): void { motionFeature.runtime?.snapshotMatchedGeometry() }
export function flushMatchedGeometry(root: ParentNode | undefined, animation: Animation | null | undefined, disabled: boolean): void {
  motionFeature.runtime?.flushMatchedGeometry(root, animation, disabled)
}

type KeyframeRef = (element: Element | null) => (() => void) | undefined
const keyframeRefs = new Map<string, KeyframeRef>()
const KEYFRAME_REF_LIMIT = 512

/**
 * Backs the `keyframeAnimation` modifier: a ref that starts the keyframes on
 * mount and cancels them on unmount. Equal keyframes and timing share one ref
 * identity, so re-rendering an unchanged view keeps the running animation.
 */
export function keyframeAnimationRef(keyframes: unknown, animation: unknown): KeyframeRef | undefined {
  if (keyframes === null || typeof keyframes !== "object") return undefined
  let key: string
  try { key = JSON.stringify([keyframes, (animation as Animation | null | undefined)?.descriptor ?? null]) } catch { return undefined }
  const cached = keyframeRefs.get(key)
  if (cached) return cached
  const ref: KeyframeRef = element => {
    if (!element) return undefined
    const started = {}
    let cancel: (() => void) | undefined
    motionFeature.whenReady(started, runtime => { cancel = runtime.playKeyframes(element, keyframes as Keyframe[] | PropertyIndexedKeyframes, animation) })
    return () => { motionFeature.forget(started); cancel?.() }
  }
  if (keyframeRefs.size >= KEYFRAME_REF_LIMIT) keyframeRefs.delete(keyframeRefs.keys().next().value!)
  keyframeRefs.set(key, ref)
  return ref
}

// Built-in controls with keyboard and focus behavior of their own.
const controlKinds = new Set(["Menu", "ContextMenu", "RadioGroup", "NavigationStack"])

/** Call after committed props; child inspection is deferred until they exist. */
export function syncBuiltinControls(element: Element): void {
  if (controlsFeature.runtime) controlsFeature.runtime.syncBuiltinControls(element)
  else if (controlKinds.has(element.getAttribute("data-mun")!)) controlsFeature.whenReady(element, runtime => runtime.syncBuiltinControls(element))
}
export function disposeBuiltinControls(element: Element): void {
  controlsFeature.forget(element)
  controlsFeature.runtime?.disposeBuiltinControls(element)
}

/** Installs one stylesheet per document, with the first element it has rules for. */
export function syncControlStyles(element: Element): void {
  if (controlStylesFeature.runtime) controlStylesFeature.runtime.syncControlStyles(element)
  else if (element.matches(styleSelector)) controlStylesFeature.whenReady(element.ownerDocument, runtime => runtime.syncControlStyles(element))
}

export function activateWebPresentation(element: HTMLElement): void {
  presentationFeature.whenReady(element, runtime => { if (element.isConnected) runtime.activateWebPresentation(element) })
}
export function disposeWebPresentation(element: HTMLElement): void {
  presentationFeature.forget(element)
  presentationFeature.runtime?.disposeWebPresentation(element)
}

export function syncContinuousCorners(element: Element, style: unknown): void {
  if (cornersFeature.runtime) cornersFeature.runtime.syncContinuousCorners(element, style)
  else if (typeof style === "object" && style !== null && (style as Record<string, unknown>)["--mun-corner-style"] === "continuous") {
    cornersFeature.whenReady(element, runtime => runtime.syncContinuousCorners(element, style))
  } else cornersFeature.forget(element)
}
export function disposeContinuousCorners(element: Element): void {
  cornersFeature.forget(element)
  cornersFeature.runtime?.disposeContinuousCorners(element)
}

function needsEffects(props: Record<string, unknown> | undefined): boolean {
  if (!props) return false
  if (props["data-mun-transformable"] != null || props["data-mun-scroll-bounce"] === "basedOnSize") return true
  const style = props.style
  if (typeof style !== "object" || style === null) return false
  for (const name in style) if (name.startsWith("--mun-color-multiply-color-") || name === "--mun-luminance-to-alpha") return true
  return false
}

export function syncVisualEffects(element: Element, props: Record<string, unknown> | undefined): void {
  if (effectsFeature.runtime) effectsFeature.runtime.syncVisualEffects(element, props)
  else if (needsEffects(props)) effectsFeature.whenReady(element, runtime => runtime.syncVisualEffects(element, props))
  else effectsFeature.forget(element)
}
export function disposeVisualEffects(element: Element): void {
  effectsFeature.forget(element)
  effectsFeature.runtime?.disposeVisualEffects(element)
}

export function syncTextLayout(element: Element, style: unknown): void {
  if (textLayoutFeature.runtime) { textLayoutFeature.runtime.syncTextLayout(element, style); return }
  const props = style as Record<string, unknown> | null | undefined
  if (typeof props === "object" && props !== null
    && ("--mun-minimum-scale-factor" in props || props["--mun-allows-tightening"] === "1" || "--mun-truncation-mode" in props)) {
    textLayoutFeature.whenReady(element, runtime => runtime.syncTextLayout(element, style))
  } else textLayoutFeature.forget(element)
}
export function noteAuthoredText(node: Node, value: string | null): void { textLayoutFeature.runtime?.noteAuthoredText(node, value) }
export function disposeTextLayout(element: Element): void {
  textLayoutFeature.forget(element)
  textLayoutFeature.runtime?.disposeTextLayout(element)
}
