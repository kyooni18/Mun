// Split from dom.ts without behavior change.
import { Animation, Transaction, type ContentTransition } from "@mun-ui/core/compat"
import { compositorMotionPropertyMask, layoutMotionPropertyMask, motionPropertyBit, paintMotionPropertyMask } from "@mun-ui/core/internal/motion-abi"
import { type DomAttributeMotionPolicy, type DomStyleMotionPolicy } from "./props.js"
import { animateDomLayout, motionFeature } from "./features.js"
import type { DomLayoutBox } from "./motion.js"
import { cssPropertyName, type DomRenderContext } from "./shared.js"
import { type DomAnimationDomain, type DomMotionRenderState, type DomContentTransitionState, type DomViewRuntime, emptyMotionProperties, runtimeFor, outputNodes } from "./dom.js"


export const layoutAffectingMotionProperties = new Set([
  "width", "height", "min-width", "min-height", "max-width", "max-height",
  "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
  "margin", "margin-top", "margin-right", "margin-bottom", "margin-left",
  "gap", "row-gap", "column-gap", "font", "font-size", "line-height",
  "letter-spacing", "word-spacing", "border-width", "border-top-width",
  "border-right-width", "border-bottom-width", "border-left-width",
  "flex-basis", "grid-template-columns", "grid-template-rows",
])

// Smart .animation() profiles. They are immutable singletons, so motion-plan
// compilation is cached once and every property channel can share the result.
export const automaticTransformAnimation = Animation.spring(0.3, 0.86)
export const automaticLayoutAnimation = Animation.spring(0.34, 0.9)
export const automaticOpacityAnimation = Animation.easeOut(0.18)
export const automaticColorAnimation = Animation.easeInOut(0.2)
export const automaticDefaultAnimation = Animation.easeInOut(0.22)
export const automaticSymbolContentAnimation = Animation.spring(0.28, 0.86)
export const automaticTextContentAnimation = Animation.easeInOut(0.2)
export const contentMotionProperty = "--mun-content"

export function automaticAnimationForProperty(property: string): Animation {
  if (property === "opacity") return automaticOpacityAnimation
  const bit = motionPropertyBit(property)
  if (bit !== 0 && (bit & compositorMotionPropertyMask) !== 0) return automaticTransformAnimation
  if ((bit !== 0 && (bit & paintMotionPropertyMask) !== 0) || property.endsWith("-color")) return automaticColorAnimation
  if ((bit !== 0 && (bit & layoutMotionPropertyMask) !== 0) || layoutAffectingMotionProperties.has(property)) return automaticLayoutAnimation
  return automaticDefaultAnimation
}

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

export function changedStyleProperties(
  live: Element,
  nextProps: Record<string, unknown> | null | undefined,
  context: DomRenderContext,
): { readonly propertyMask: number; readonly properties?: ReadonlySet<string> } | undefined {
  const previousStyle = context.domProps.get(live)?.style
  const nextStyle = nextProps?.style
  if ((previousStyle === undefined || previousStyle === null) && (nextStyle === undefined || nextStyle === null)) return { propertyMask: 0 }
  if (typeof previousStyle !== "object" || previousStyle === null || typeof nextStyle !== "object" || nextStyle === null) return undefined
  const before = previousStyle as Record<string, unknown>
  const after = nextStyle as Record<string, unknown>
  let propertyMask = 0
  let changed: Set<string> | undefined
  const record = (key: string) => {
    if (Object.is(before[key], after[key])) return
    const property = cssPropertyName(key)
    const bit = motionPropertyBit(property)
    if (bit) propertyMask = (propertyMask | bit) >>> 0
    else (changed ??= new Set()).add(property)
  }
  for (const key of Object.keys(before)) record(key)
  for (const key of Object.keys(after)) if (!Object.prototype.hasOwnProperty.call(before, key)) record(key)
  return { propertyMask, properties: changed }
}

export function motionDomainIsEmpty(domain: DomAnimationDomain): boolean { return domain.propertyMask === 0 && domain.properties.length === 0 }
export function motionDomainContainsProperty(domain: DomAnimationDomain, property: string): boolean {
  const bit = motionPropertyBit(property)
  return bit !== 0 ? (domain.propertyMask & bit) !== 0 : domain.properties.includes(property)
}

/**
 * The nearest `.animation(_:value:)` outside `index` whose value changed. As in
 * SwiftUI, a modifier with an unchanged value leaves the enclosing one in charge.
 */
function enclosingAnimation(domains: readonly DomAnimationDomain[], changed: readonly boolean[], index: number): Animation | null | undefined {
  for (let outer = index + 1; outer < domains.length; outer += 1) {
    if (changed[outer] && !domains[outer].automatic) return domains[outer].animation
  }
  return undefined
}

export function resolveMotionRenderState(
  live: Element,
  nextState: DomMotionRenderState,
  context: DomRenderContext,
  nextProps?: Record<string, unknown> | null,
): ResolvedMotionState {
  const runtime = runtimeFor(context)
  if (!runtime) return {}
  const previous = runtime.motionStates.get(live)
  const previousDomains = previous?.domains ?? []
  const offset = nextState.partial ? Math.max(0, previousDomains.length - nextState.domains.length) : 0
  const comparedPrevious = nextState.partial ? previousDomains.slice(offset) : previousDomains
  // Automatic domains do not need a synthetic trigger. Reconciliation already
  // runs only for a dependency change, and the style patcher filters unchanged
  // values property-by-property. Explicit value domains keep SwiftUI semantics.
  const changed = nextState.domains.map((domain, index) => domain.automatic
    || !Object.is(domain.trigger, comparedPrevious[index]?.trigger))
  const mergedDomains = nextState.partial
    ? [...previousDomains.slice(0, offset), ...nextState.domains]
    : [...nextState.domains]
  const merged: DomMotionRenderState = {
    pendingPropertyMask: nextState.pendingPropertyMask,
    pendingProperties: nextState.pendingProperties?.size ? new Set(nextState.pendingProperties) : undefined,
    domains: mergedDomains.map(domain => ({ ...domain, properties: domain.properties.length > 0 ? [...domain.properties] : emptyMotionProperties })),
    partial: false,
  }
  const changedStyles = changedStyleProperties(live, nextProps, context)

  let layoutAnimation: Animation | null | undefined
  let hasLayoutDecision = false
  for (let index = nextState.domains.length - 1; index >= 0; index -= 1) {
    const domain = nextState.domains[index]
    if (!changed[index]) continue
    const knownLayout = domain.propertyMask & layoutMotionPropertyMask
    const hasChangedLayoutProperty = (knownLayout !== 0 && (changedStyles === undefined || (knownLayout & changedStyles.propertyMask) !== 0))
      || domain.properties.some(property => layoutAffectingMotionProperties.has(property) && (changedStyles === undefined || changedStyles.properties?.has(property) === true))
    if (motionDomainIsEmpty(domain) || hasChangedLayoutProperty) {
      layoutAnimation = domain.animation === undefined ? automaticLayoutAnimation : domain.animation
      hasLayoutDecision = true
      break
    }
    if (domain.automatic) continue
    // The changed layout property may sit inside an inner domain whose own
    // value did not change; this one then animates it.
    const enclosesChangedLayout = changedStyles !== undefined && nextState.domains.some((inner, innerIndex) => innerIndex < index && !changed[innerIndex]
      && ((inner.propertyMask & layoutMotionPropertyMask & changedStyles.propertyMask) !== 0
        || inner.properties.some(property => layoutAffectingMotionProperties.has(property) && changedStyles.properties?.has(property) === true)))
    if (enclosesChangedLayout) {
      layoutAnimation = domain.animation
      hasLayoutDecision = true
      break
    }
  }
  if (!hasLayoutDecision) {
    for (let index = nextState.domains.length - 1; index >= 0; index -= 1) {
      const domain = nextState.domains[index]
      if (!changed[index]) continue
      // An empty domain means the compiler/runtime could not narrow the change
      // to authored style properties. Keep intrinsic-content FLIP in that case,
      // but do not force layout reads for a known compositor/paint-only domain.
      if (!motionDomainIsEmpty(domain)) continue
      layoutAnimation = domain.animation === undefined ? automaticLayoutAnimation : domain.animation
      hasLayoutDecision = true
      break
    }
  }

  const policy: DomStyleMotionPolicy = {
    animationForProperty(property) {
      for (let index = nextState.domains.length - 1; index >= 0; index -= 1) {
        const domain = nextState.domains[index]
        if (!motionDomainContainsProperty(domain, property)) continue
        if (!changed[index]) return enclosingAnimation(nextState.domains, changed, index)
        return domain.animation === undefined ? automaticAnimationForProperty(property) : domain.animation
      }
      return undefined
    },
  }
  let intrinsicAnimation: Animation | null | undefined
  for (let index = nextState.domains.length - 1; index >= 0; index -= 1) {
    const domain = nextState.domains[index]
    if (!changed[index] || !motionDomainIsEmpty(domain)) continue
    intrinsicAnimation = domain.animation === undefined ? automaticSymbolContentAnimation : domain.animation
    break
  }
  // Children sit inside every domain of this element, so the innermost changed
  // one is theirs. A bare .animation() stays scoped to the properties it follows,
  // and a domain the live element did not have yet has no change to animate.
  const contentDomain = nextState.domains.find((domain, index) => changed[index] && !domain.automatic && comparedPrevious[index] !== undefined)
  return { policy, merged, layoutAnimation, intrinsicAnimation, contentAnimation: contentDomain?.animation }
}

/** Reconcile an element's content under the animation its own modifiers chose for it. */
export function withContentAnimation(animation: Animation | null | undefined, context: DomRenderContext, update: () => void): void {
  const transaction = context.activeTransaction
  if (animation === undefined || transaction?.disablesAnimations) return update()
  context.activeTransaction = new Transaction({ animation, isContinuous: transaction?.isContinuous })
  try { update() } finally { context.activeTransaction = transaction }
}

export function resolveMotionState(
  live: Element,
  candidate: Node,
  context: DomRenderContext,
): ResolvedMotionState {
  const runtime = runtimeFor(context)
  const nextState = runtime?.motionStates.get(candidate)
  const nextProps = candidate.nodeType === 1 ? context.domProps.get(candidate as Element) : undefined
  return nextState ? resolveMotionRenderState(live, nextState, context, nextProps) : {}
}

export function automaticContentAnimation(transition: ContentTransition): Animation {
  return transition.descriptor.kind === "symbolEffect" ? automaticSymbolContentAnimation : automaticTextContentAnimation
}

export function resolveContentTransitionState(
  live: Element,
  candidate: Element,
  context: DomRenderContext,
): DomContentTransitionState | undefined {
  const runtime = runtimeFor(context)
  const next = runtime?.contentTransitionStates.get(candidate)
  if (!runtime || !next) return undefined
  if (runtime.animationsDisabled() || context.activeTransaction?.disablesAnimations) {
    return { transition: next.transition, animation: null }
  }
  const nextMotion = runtime.motionStates.get(candidate)
  const previousMotion = runtime.motionStates.get(live)
  if (nextMotion) {
    const previousDomains = previousMotion?.domains ?? []
    const offset = nextMotion.partial ? Math.max(0, previousDomains.length - nextMotion.domains.length) : 0
    const comparedPrevious = nextMotion.partial ? previousDomains.slice(offset) : previousDomains
    for (let index = nextMotion.domains.length - 1; index >= 0; index -= 1) {
      const domain = nextMotion.domains[index]
      if (!motionDomainContainsProperty(domain, contentMotionProperty)) continue
      const changed = domain.automatic || !Object.is(domain.trigger, comparedPrevious[index]?.trigger)
      if (!changed) {
        const enclosing = enclosingAnimation(nextMotion.domains, nextMotion.domains.map((outer, outerIndex) => !Object.is(outer.trigger, comparedPrevious[outerIndex]?.trigger)), index)
        return { transition: next.transition, animation: enclosing === undefined ? context.activeTransaction?.animation ?? null : enclosing }
      }
      return {
        transition: next.transition,
        animation: domain.animation === undefined ? automaticContentAnimation(next.transition) : domain.animation,
      }
    }
  }
  return { transition: next.transition, animation: context.activeTransaction?.animation ?? next.animation }
}

export function contentAttributeMotionPolicy(element: Element, context: DomRenderContext): DomAttributeMotionPolicy | undefined {
  if (!element.hasAttribute("data-mun-symbol-layer")) return undefined
  const parent = element.parentElement
  const state = parent ? runtimeFor(context)?.contentTransitionStates.get(parent) : undefined
  if (!state || state.transition.descriptor.kind !== "symbolEffect" || !state.animation) return undefined
  return {
    animationForAttribute(attribute, from, to) {
      if (Object.is(from, to) || from === undefined || from === null || to === undefined || to === null) return undefined
      return attribute === "d" || attribute === "fill" || attribute === "stroke" || attribute === "stroke-width" || attribute === "opacity"
        ? state.animation
        : undefined
    },
  }
}

export function intrinsicAttributeMotionPolicy(element: Element, resolved: ResolvedMotionState): DomAttributeMotionPolicy | undefined {
  const animation = resolved.intrinsicAnimation
  if (!animation || element.getAttribute("data-mun") !== "Path") return undefined
  return {
    animationForAttribute(attribute, from, to) {
      return attribute === "d" && from !== undefined && from !== null && to !== undefined && to !== null && !Object.is(from, to)
        ? animation
        : undefined
    },
  }
}

export function commitResolvedMotionState(live: Element, resolved: ResolvedMotionState, context: DomRenderContext): void {
  const runtime = runtimeFor(context)
  if (!runtime) return
  if (resolved.merged) runtime.motionStates.set(live, resolved.merged)
}

export function readLayoutBox(element: Element): DomLayoutBox | undefined {
  const read = (element as Element & { getBoundingClientRect?: () => DOMRect }).getBoundingClientRect
  if (typeof read !== "function") return undefined
  const rect = read.call(element)
  const box = { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
  return Object.values(box).every(Number.isFinite) && box.width > 0 && box.height > 0 ? box : undefined
}

export function captureLayoutElement(element: Element, animation: Animation | null | undefined, context: DomRenderContext): void {
  if (element.getAttribute("data-mun-layout-animation") === "none") return
  if (context.activeTransaction?.disablesAnimations) return
  const selected = animation === undefined ? context.activeTransaction?.animation : animation
  if (!selected) return
  const runtime = runtimeFor(context)
  if (!runtime) return
  const existing = runtime.layoutSnapshots.get(element)
  if (existing) {
    // A property-scoped .animation(value:) discovered later in reconciliation
    // is more specific than the surrounding transaction. Keep the first box,
    // but allow the animation plan to be upgraded before commit.
    if (animation !== undefined && animation !== null) existing.animation = animation
    return
  }
  const before = beforeLayoutBox(element, context)
  if (before) runtime.layoutSnapshots.set(element, { before, animation: selected })
}

// Layout captures happen while reconciliation is already writing to earlier
// siblings, so each on-demand getBoundingClientRect forces a synchronous
// layout. An animated pass therefore reads the live range once, up front,
// and captures resolve from that batch. Elements outside it (or beyond the
// cap) still fall back to a direct read.
export const layoutPrecaptureLimit = 3000

export function beforeLayoutBox(element: Element, context: DomRenderContext): DomLayoutBox | undefined {
  const precaptured = runtimeFor(context)?.layoutPrecapture
  if (precaptured?.has(element)) return precaptured.get(element) ?? undefined
  return readLayoutBox(element)
}

export function precaptureLayout(roots: ArrayLike<Node>, context: DomRenderContext): void {
  const transaction = context.activeTransaction
  if (!transaction?.animation || transaction.disablesAnimations) return
  const runtime = runtimeFor(context)
  if (!runtime) return
  const boxes = runtime.layoutPrecapture
  if (boxes.size === 0) {
    // Boxes are only valid for the synchronous pass that read them.
    queueMicrotask(() => boxes.clear())
  }
  const record = (element: Element): boolean => {
    if (boxes.size >= layoutPrecaptureLimit) return false
    if (!boxes.has(element)) boxes.set(element, readLayoutBox(element) ?? null)
    return true
  }
  const stack: Element[] = []
  for (let index = roots.length - 1; index >= 0; index -= 1) {
    const root = roots[index]
    if (root.nodeType === 1) stack.push(root as Element)
  }
  // Neighbourhood captures include the range's parent and its siblings.
  const parent = roots.length > 0 ? roots[0].parentElement : null
  if (parent) {
    record(parent)
    for (const sibling of parent.children) if (!record(sibling)) return
  }
  while (stack.length > 0) {
    const element = stack.pop()!
    if (!record(element)) return
    if (context.domProps.get(element)?.["data-mun-unmanaged"] === "true") continue
    const children = element.children
    for (let index = children.length - 1; index >= 0; index -= 1) stack.push(children[index])
  }
}

export function captureLayoutNeighborhood(element: Element, animation: Animation | null | undefined, context: DomRenderContext): void {
  if (context.activeTransaction?.disablesAnimations) return
  const selected = animation === undefined ? context.activeTransaction?.animation : animation
  if (selected == null) return
  captureLayoutElement(element, animation, context)
  const parent = element.parentElement
  if (!parent) return
  const runtime = runtimeFor(context)
  if (!runtime) return
  // A wide update can touch hundreds or thousands of siblings under the same
  // transaction. The first changed child captures the whole neighborhood;
  // repeating the same scan for every sibling is O(n^2) even though
  // captureLayoutElement already deduplicates each geometry read.
  // Re-scan only when a different animation policy arrives, preserving the
  // existing latest-specific-animation behavior for mixed domains.
  if (runtime.layoutNeighborhoodAnimations.get(parent) === selected) return
  runtime.layoutNeighborhoodAnimations.set(parent, selected)
  // A size change can move siblings without changing their own props. Capture
  // the local sibling set before the mutation so those positional changes can
  // receive the same semantic animation without scanning the whole document.
  for (const sibling of parent.children) captureLayoutElement(sibling, animation, context)
}

export function captureLayoutChildren(parent: Node, animation: Animation | null | undefined, context: DomRenderContext): void {
  if (context.activeTransaction?.disablesAnimations) return
  const selected = animation === undefined ? context.activeTransaction?.animation : animation
  if (selected == null) return
  const runtime = runtimeFor(context)
  if (runtime) runtime.layoutNeighborhoodAnimations.set(parent, selected)
  if (parent.nodeType === 1) captureLayoutElement(parent as Element, animation, context)
  for (const child of parent.childNodes) {
    if (child.nodeType === 1) captureLayoutElement(child as Element, animation, context)
  }
}

export function clearLayoutCaptures(runtime: DomViewRuntime): void {
  runtime.layoutSnapshots.clear()
  runtime.layoutNeighborhoodAnimations.clear()
  runtime.layoutPrecapture.clear()
}

export function flushLayoutMotion(context: DomRenderContext): void {
  const runtime = runtimeFor(context)
  if (!runtime) return
  if (runtime.layoutSnapshots.size === 0) {
    runtime.layoutNeighborhoodAnimations.clear()
    runtime.layoutPrecapture.clear()
    return
  }
  const changed: Array<{ readonly element: Element; readonly before: DomLayoutBox; readonly after: DomLayoutBox; readonly animation: Animation }> = []
  for (const [element, snapshot] of runtime.layoutSnapshots) {
    if (element.getAttribute("data-mun-layout-animation") === "none") continue
    const after = readLayoutBox(element)
    if (!after) continue
    const { before } = snapshot
    const differs = Math.abs(before.left - after.left) >= 0.01
      || Math.abs(before.top - after.top) >= 0.01
      || Math.abs(before.width - after.width) >= 0.01
      || Math.abs(before.height - after.height) >= 0.01
    if (differs) changed.push({ element, before, after, animation: snapshot.animation })
  }
  clearLayoutCaptures(runtime)

  if (changed.length === 1) {
    animateDomLayout(changed[0].element, changed[0].before, changed[0].after, changed[0].animation)
    return
  }
  const changedElements = new Map(changed.map(entry => [entry.element, entry] as const))
  // Siblings share their ancestor chain; remember each ancestor's verdict per
  // animation instead of walking to the document root for every element.
  const coveredByAncestor = new Map<Element, Map<Animation, boolean>>()
  const isCovered = (element: Element, animation: Animation): boolean => {
    const parent = element.parentElement
    if (!parent) return false
    let byAnimation = coveredByAncestor.get(parent)
    const cached = byAnimation?.get(animation)
    if (cached !== undefined) return cached
    const parentChange = changedElements.get(parent)
    const covered = (parentChange !== undefined && parentChange.animation === animation) || isCovered(parent, animation)
    if (!byAnimation) coveredByAncestor.set(parent, byAnimation = new Map())
    byAnimation.set(animation, covered)
    return covered
  }
  for (const entry of changed) {
    // When an ancestor and descendant are being driven by the exact same plan,
    // animating both FLIP transforms would double-apply the same geometric
    // movement. Let the nearest changed ancestor carry that visual delta. A
    // descendant with a different Animation remains independent by design.
    if (!isCovered(entry.element, entry.animation)) animateDomLayout(entry.element, entry.before, entry.after, entry.animation)
  }
}
