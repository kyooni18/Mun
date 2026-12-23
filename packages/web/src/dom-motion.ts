// Split from dom.ts without behavior change.
import { Transaction, type Animation } from "@mun-ui/core/compat"
import { motionPropertyBit } from "@mun-ui/core/internal/motion-abi"
import { type DomAttributeMotionPolicy, type DomStyleMotionPolicy } from "./props.js"
import { motionFeature } from "./features.js"
import type { DomLayoutBox } from "./motion.js"
import type { DomRenderContext } from "./shared.js"
import { type DomAnimationDomain, type DomMotionRenderState, type DomContentTransitionState, type DomViewRuntime, emptyMotionProperties, runtimeFor, outputNodes } from "./dom.js"


export const contentMotionProperty = "--mun-content"

export function motionStateFor(node: Node, runtime: DomViewRuntime): DomMotionRenderState {
  let state = runtime.motionStates.get(node)
  if (!state) {
    state = { pendingPropertyMask: 0, domains: [], partial: node.nodeType === 8 }
    runtime.motionStates.set(node, state)
  }
  return state
}

export function recordMotionProperty(state: DomMotionRenderState, property: string): void {
  const bit = motionPropertyBit(property)
  if (bit !== 0) state.pendingPropertyMask = (state.pendingPropertyMask | bit) >>> 0
  else (state.pendingProperties ??= new Set()).add(property)
}

export function takePendingMotionProperties(state: DomMotionRenderState): Pick<DomAnimationDomain, "propertyMask" | "properties"> {
  const propertyMask = state.pendingPropertyMask >>> 0
  const properties = state.pendingProperties?.size ? [...state.pendingProperties] : emptyMotionProperties
  state.pendingPropertyMask = 0
  state.pendingProperties?.clear()
  return { propertyMask, properties }
}

export function clearPendingMotionProperties(state: DomMotionRenderState): void {
  state.pendingPropertyMask = 0
  state.pendingProperties?.clear()
}

export function recordMotionStyleProperties(content: Node, properties: readonly string[], context: DomRenderContext): void {
  if (properties.length === 0) return
  const runtime = runtimeFor(context)
  if (!runtime) return
  for (const node of outputNodes(content)) {
    if (node.nodeType !== 1 && node.nodeType !== 8) continue
    const state = motionStateFor(node, runtime)
    for (const property of properties) recordMotionProperty(state, property)
  }
}

export function animationDomainArguments(arguments_: readonly unknown[]): Pick<DomAnimationDomain, "animation" | "trigger" | "automatic" | "propertyMask" | "properties"> {
  const automatic = arguments_.length < 2
  const rawAnimation = arguments_[0]
  const animation = arguments_.length === 0
    ? undefined
    : rawAnimation && typeof rawAnimation === "object"
      ? rawAnimation as Animation
      : null
  return { animation, trigger: arguments_[1], automatic, propertyMask: 0, properties: emptyMotionProperties }
}

export function recordAnimationDomain(content: Node, arguments_: readonly unknown[], context: DomRenderContext): void {
  const runtime = runtimeFor(context)
  if (!runtime) return
  const domain = animationDomainArguments(arguments_)
  if (domain.animation !== null) motionFeature.preload()
  for (const node of outputNodes(content)) {
    if (node.nodeType !== 1 && node.nodeType !== 8) continue
    const state = motionStateFor(node, runtime)
    state.domains.push({ ...domain, ...takePendingMotionProperties(state) })
  }
}

export function recordCompiledAutoAnimationDomain(content: Node, arguments_: readonly unknown[], context: DomRenderContext): void {
  const runtime = runtimeFor(context)
  if (!runtime) return
  motionFeature.preload()
  for (const node of outputNodes(content)) {
    if (node.nodeType !== 1 && node.nodeType !== 8) continue
    const state = motionStateFor(node, runtime)
    state.domains.push({
      animation: undefined,
      trigger: undefined,
      automatic: true,
      propertyMask: typeof arguments_[0] === "number" ? arguments_[0] >>> 0 : state.pendingPropertyMask,
      properties: Array.isArray(arguments_[1]) ? arguments_[1] as string[] : (state.pendingProperties?.size ? [...state.pendingProperties] : emptyMotionProperties),
    })
    clearPendingMotionProperties(state)
  }
}

export function copyMotionRenderState(source: Node, target: Node, runtime: DomViewRuntime): void {
  const state = runtime.motionStates.get(source)
  if (!state) return
  runtime.motionStates.set(target, {
    pendingPropertyMask: state.pendingPropertyMask,
    pendingProperties: state.pendingProperties?.size ? new Set(state.pendingProperties) : undefined,
    domains: state.domains.map(domain => ({ ...domain, properties: domain.properties.length > 0 ? [...domain.properties] : emptyMotionProperties })),
    partial: state.partial,
  })
}

export interface ResolvedMotionState {
  readonly policy?: DomStyleMotionPolicy
  readonly merged?: DomMotionRenderState
  /** undefined inherits the active transaction, null explicitly disables layout motion. */
  readonly layoutAnimation?: Animation | null
  /** Empty animation domains may own intrinsic renderer content such as SVG Path.d. */
  readonly intrinsicAnimation?: Animation | null
  /**
   * The animation an `.animation(_:value:)` on this element gives everything
   * inside it. undefined inherits the active transaction, null disables motion.
   */
  readonly contentAnimation?: Animation | null
}

/** Reconcile an element's content under the animation its own modifiers chose for it. */
export function withContentAnimation(animation: Animation | null | undefined, context: DomRenderContext, update: () => void): void {
  const transaction = context.activeTransaction
  if (animation === undefined || transaction?.disablesAnimations) return update()
  context.activeTransaction = new Transaction({ animation, isContinuous: transaction?.isContinuous })
  try { update() } finally { context.activeTransaction = transaction }
}

const unanimated: ResolvedMotionState = {}

// Resolving and measuring motion is part of the `motion` feature. Until it is
// there changes are written without motion, but `.animation(_:value:)` keeps its
// last value, so a later update animates only when that value changes.
export function resolveMotionRenderState(
  live: Element,
  nextState: DomMotionRenderState,
  context: DomRenderContext,
  nextProps?: Record<string, unknown> | null,
): ResolvedMotionState {
  if (motionFeature.runtime) return motionFeature.runtime.resolveMotionRenderState(live, nextState, context, nextProps)
  return nextState.partial ? unanimated : { merged: nextState }
}

export function resolveMotionState(
  live: Element,
  candidate: Node,
  context: DomRenderContext,
): ResolvedMotionState {
  const runtime = runtimeFor(context)
  const nextState = runtime?.motionStates.get(candidate)
  const nextProps = candidate.nodeType === 1 ? context.domProps.get(candidate as Element) : undefined
  return nextState ? resolveMotionRenderState(live, nextState, context, nextProps) : unanimated
}

export function commitResolvedMotionState(live: Element, resolved: ResolvedMotionState, context: DomRenderContext): void {
  const runtime = runtimeFor(context)
  if (!runtime) return
  if (resolved.merged) runtime.motionStates.set(live, resolved.merged)
}

export function clearLayoutCaptures(runtime: DomViewRuntime): void {
  runtime.layoutSnapshots.clear()
  runtime.layoutNeighborhoodAnimations.clear()
  runtime.layoutPrecapture.clear()
}

export function resolveContentTransitionState(live: Element, candidate: Element, context: DomRenderContext): DomContentTransitionState | undefined {
  return motionFeature.runtime?.resolveContentTransitionState(live, candidate, context)
}

export function contentAttributeMotionPolicy(element: Element, context: DomRenderContext): DomAttributeMotionPolicy | undefined {
  return motionFeature.runtime?.contentAttributeMotionPolicy(element, context)
}

export function intrinsicAttributeMotionPolicy(element: Element, resolved: ResolvedMotionState): DomAttributeMotionPolicy | undefined {
  return motionFeature.runtime?.intrinsicAttributeMotionPolicy(element, resolved)
}

export function beforeLayoutBox(element: Element, context: DomRenderContext): DomLayoutBox | undefined {
  return motionFeature.runtime?.beforeLayoutBox(element, context)
}

export function precaptureLayout(roots: ArrayLike<Node>, context: DomRenderContext): void {
  const transaction = context.activeTransaction
  if (!transaction?.animation || transaction.disablesAnimations) return
  if (motionFeature.runtime) motionFeature.runtime.precaptureLayout(roots, context)
  else motionFeature.preload()
}

export function captureLayoutNeighborhood(element: Element, animation: Animation | null | undefined, context: DomRenderContext): void {
  motionFeature.runtime?.captureLayoutNeighborhood(element, animation, context)
}

export function captureLayoutChildren(parent: Node, animation: Animation | null | undefined, context: DomRenderContext): void {
  motionFeature.runtime?.captureLayoutChildren(parent, animation, context)
}

export function flushLayoutMotion(context: DomRenderContext): void {
  motionFeature.runtime?.flushLayoutMotion(context)
}
