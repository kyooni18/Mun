// The Vite plugin replaces this with the features an app mentions.
import "./all-features.js"
import { markMountRoot, noteHTML, noteText, releaseMountRoot } from "./preserved-spaces.js"
import {
  collectLogicalViewIdentities,
  collectStateReads,
  edgeInsetsFromCss,
  frameStyle,
  isStateRef,
  renderViewNode,
  subscribeState,
  viewIdentityKey,
  withRenderTransaction,
  zeroGeometry,
  type MunRenderer,
  type CompiledTemplateDescriptor,
  type CompiledTemplateValue,
  type GeometryProxy,
  type LazyViewNode,
  type LazyViewRange,
  type StateRef,
  Transaction,
  Animation,
  type ContentTransition,
  type Transition,
  type ViewGraphValue,
  type ViewHostNode,
  type ViewModifierNode,
} from "@mun-ui/core/compat"
import {
  keyedCollectionChildKey,
  keyedCollectionEntryKey,
  keyedCollectionEntries,
  reactiveIdentity,
  sameEnvironment,
  withFocusedScene,
  renderViewNodeAt,
  boxStyle,
  composeTransform,
  planModifiers,
  renderedRoot,
  renderedStage,
  setRendered,
  settleRendered,
  stackStyle,
  stageAfterPlan,
  stageIsBoxed,
  templateStage,
  type KeyedCollectionEntry,
  type KeyedCollectionViewNode,
  type CompiledPatchValues,
  type GPUIslandViewNode,
  type StateMutation, viewTypeIdentity } from "@mun-ui/core/internal/runtime"
import { compositorMotionPropertyMask, layoutMotionPropertyMask, motionPropertyBit, paintMotionPropertyMask } from "@mun-ui/core/internal/motion-abi"
import { sceneForMount } from "./focused-scene.js"
import type { FocusedSceneContext } from "@mun-ui/core/internal/runtime"
import { htmlRenderer } from "./html-renderer.js"
import { activateReusedHydratedTree, hydratedPropsMatch, hydrateNode } from "./hydration.js"
import { installLazyRowActivation, rowGraphMatchesShape } from "./lazy-rows.js"
import { compileHtmlRow, primitiveRowValues, type HtmlRowWriter } from "./row-html.js"
import { applyDomProps, clearDomEvents, combineDomRefs, commitStagedDomProps, domRefs, patchDomProps, setDomRef, synchronizeDomSelectValue, type DomAttributeMotionPolicy, type DomStyleMotionPolicy } from "./props.js"
import { activateWebPresentation, animateDomLayout, cancelDomAnimations, disposeBuiltinControls, disposeContinuousCorners, disposeTextLayout, disposeVisualEffects, disposeWebPresentation, flushMatchedGeometry, motionFeature, noteAuthoredText, snapshotMatchedGeometry } from "./features.js"
import { installColorScheme } from "./color-scheme.js"
import { installHitTesting } from "./hit-testing.js"
import { disposeAccessibilityElement } from "./accessibility.js"
import type { DomLayoutBox } from "./motion.js"
import { recordMunBoundaryDisposed, recordMunBoundaryRender, recordMunRuntimeEvent, munDevtoolsEnabled } from "./devtools.js"
import { classNameOf, isEventPropName, cssPropertyName, domContentContainer, layoutBox, modifierElementProps, normalizedRawTextValue, layerStyles, propsOf, wrapperHost, rawTextHtmlElements, styleOf, validTableChildElements, voidHtmlElements, validateUnsafeHTML, type DomRenderContext } from "./shared.js"
import { disposeFocusScope } from "./focus.js"
import { LazyMeasurementIndex, lazyViewportOffset } from "./lazy-index.js"
import type { WebTransitionPlayback } from "./transition.js"
import { contentTransitions, preloadContentTransitions } from "./content-transition-loader.js"
import { applyPatchLocation, visitPatchIndices, definePatchIR, type PatchIR } from "./patch-ir.js"
import { readStatePayload, StateAdopter, type MunStatePayload } from "./state-payload.js"
import { seedQueryCache } from "@mun-ui/core/internal/runtime"
import { setGPUIslandCanvasDisposer } from "./gpu-island-registry.js"

let gpuIslandRuntime: Promise<typeof import("./gpu-island.js")> | undefined
import { contentMotionProperty, recordMotionProperty, takePendingMotionProperties, clearPendingMotionProperties, recordMotionStyleProperties, animationDomainArguments, recordAnimationDomain, recordCompiledAutoAnimationDomain, copyMotionRenderState, resolveMotionRenderState, resolveMotionState, resolveContentTransitionState, contentAttributeMotionPolicy, intrinsicAttributeMotionPolicy, commitResolvedMotionState, beforeLayoutBox, precaptureLayout, captureLayoutNeighborhood, captureLayoutChildren, clearLayoutCaptures, flushLayoutMotion, withContentAnimation } from "./dom-motion.js"
import { runCommitHooks } from "@mun-ui/core/internal/commit"
import { onHotUpdate } from "@mun-ui/core/internal/hot"
import { directCollectionHostRow, disposeDomCollection, discardDomCollections, registerDomCollection, collectionEntries, collectionSourceIdentity, subscribeDomCollection, materializeDirectCollection, registerGenericStateCollection, discardOrderedTextRows, patchOrderedTextRows, patchKeyedCollectionBoundary, patchFlatHostBoundary, patchFlatKeyedHostBoundary } from "./dom-collections.js"
import { patchHostBody, rowMemoValues, type HostPatchHooks } from "./dom-host-patch.js"
import { safeBoundingRect, invalidateLazyScrollParents, lazyScrollParent, lazyMeasurementIndex, lazyRangeForElement, boundedLazyRange, sameLazyRange, lazySpacer } from "./dom-lazy.js"
import { nodeKey, inheritBoundaryRootKeys, releaseDomSubtree, reconcileDomChildren, reconcileDomNode, reconcileDomRange } from "./dom-reconcile.js"
import { appendNodeBatch, removeNodeBatch } from "./dom-reconcile.js"
export { longestIncreasingSubsequenceIndices, appendNodeBatch, removeNodeBatch } from "./dom-reconcile.js"

export interface DomViewBoundary {
  readonly key: string
  identity: readonly (string | number)[]
  host: unknown
  node: ViewHostNode
  render: (props?: Record<string, unknown>) => Node
  resolvedProps: Record<string, unknown>
  dependencies: Set<StateRef<unknown>>
  readonly subscriptions: Map<StateRef<unknown>, () => void>
  readonly children: Set<string>
  readonly nextChildren: Set<string>
  currentNodes: Node[]
  nextNodes: Node[]
  outerModifiers: ViewModifierNode[]
  parentKey?: string
  /** Cached tree depth used to order dirty boundaries parent-first. */
  depth: number
  pendingTransaction?: Transaction
  readonly pendingMutations: StateMutation[]
  readonly pendingDependencies: Set<StateRef<unknown>>
  compiledPatchPlan?: NonNullable<ViewHostNode["compiledBody"]>
  compiledPatchIndices?: Map<StateRef<unknown>, number[]>
  compiledPatchDirty?: Uint32Array
  scheduled: boolean
  mounted: boolean
  localSafe: boolean
  renderedBody: boolean
  /** What the body's outermost element carries (core graph/modifier-boxes.ts). */
  stage: number
  stageRoot: ViewGraphValue
  /** The call site draws a box around this View. */
  boxed: boolean
}

interface DomCompiledTemplateInstance {
  readonly template: CompiledTemplateDescriptor
  roots: Node[]
  /** Static root props captured before any outer modifiers are staged. */
  readonly rootProps: readonly (Record<string, unknown> | null)[]
  readonly textSlots: Array<Text | undefined>
  /** Live DOM ranges produced by compiler-proven generic View slots. */
  readonly viewSlots: Array<Node[] | undefined>
  /** Stable pre-order host-node table addressed by compiler Patch IR. */
  nodes: Node[]
  /** Last renderer-committed values, used to refine compiler candidate bits. */
  patchValues?: unknown[]
  /** Reused compiler scratch storage for dependency-narrowed patch evaluation. */
  patchScratch?: unknown[]
  patchChanges?: { indices: number[]; values: unknown[] }
}

interface DomCompiledTemplateBinding {
  readonly key: string
  readonly index: number
}

export interface DomCollectionRow {
  readonly entryKey: string
  readonly baseKey: string
  displayKey: string
  readonly occurrence: number
  readonly key: string | number
  item: unknown
  index: number
  readonly type: string
  props: Record<string, unknown> | null
  textValue: string
  readonly element: Element
  readonly textNode: Text
}

export interface DomCollectionInstance {
  readonly key: string
  readonly ownerKey: string
  node: KeyedCollectionViewNode
  sourceIdentity: unknown
  rows: Map<string, DomCollectionRow>
  /** Build the keyed row lookup only when generic reconciliation needs it. */
  rowsDirty?: boolean
  order: DomCollectionRow[]
  indexedGuard?: { readonly parent: Node; readonly observer: MutationObserver }
  rowsByItem: Map<object, DomCollectionRow | Set<DomCollectionRow>>
  /** Rebuild the item-identity index only when a later nested mutation needs it. */
  rowsByItemDirty?: boolean
  actualKeys: Set<string | number>
  occurrenceCounts: Map<string, number>
  /** Build structural key/occurrence indexes only when append/remove needs them. */
  structuralIndexesDirty?: boolean
  pendingTransaction?: Transaction
  readonly pendingMutations: StateMutation[]
  scheduled: boolean
  unsubscribe?: () => void
}

export interface DomAnimationDomain {
  /** undefined selects Mun's property-aware automatic timing. */
  readonly animation: Animation | null | undefined
  readonly trigger: unknown
  readonly automatic: boolean
  readonly propertyMask: number
  readonly properties: readonly string[]
}

export interface DomMotionRenderState {
  pendingPropertyMask: number
  pendingProperties?: Set<string>
  readonly domains: DomAnimationDomain[]
  /** True when this state only describes modifiers layered onto a reused View. */
  readonly partial: boolean
}

interface DomTransitionState {
  readonly transition: Transition
  readonly animation?: Animation | null
}

export interface DomContentTransitionState {
  readonly transition: ContentTransition
  readonly animation?: Animation | null
}

interface DomHydrationReuseState {
  next?: Node
  readonly ancestors: Node[]
  failed: boolean
  readonly elements: Set<Element>
  readonly pendingCollections: DomCollectionInstance[]
}

const directCompiledBodyModifierNames = new Set([
  "padding", "margin", "gap", "font", "fontSize", "bold",
  "foreground", "foregroundStyle", "opacity",
  "fontWeight", "fontDesign", "fontWidth", "italic", "underline", "strikethrough", "monospaced", "monospacedDigit", "textSelection",
  "kerning", "tracking", "baselineOffset", "lineSpacing", "lineLimit", "minimumScaleFactor", "multilineTextAlignment", "truncationMode", "textCase", "allowsTightening",
  "scaleEffect", "rotationEffect", "offset", "aspectRatio", "scaledToFit", "scaledToFill", "fixedSize", "layoutPriority", "position", "zIndex",
  "clipShape", "clipped", "cornerRadius", "resizable", "border", "shadow", "blur", "brightness", "contrast", "saturation", "grayscale", "hueRotation", "colorInvert", "colorMultiply", "blendMode", "compositingGroup", "drawingGroup", "luminanceToAlpha", "tint",
  "hidden", "allowsHitTesting", "preferredColorScheme", "controlSize", "scrollDisabled", "scrollIndicators", "scrollBounceBehavior", "scrollClipDisabled", "scrollDismissesKeyboard",
  "accessibilityLabel", "accessibilityHint", "accessibilityValue", "accessibilityHidden", "accessibilityIdentifier", "accessibilitySortPriority",
  "style", "className", "animation", "animationAuto",
])

export function compiledTextSlotValue(value: unknown): { readonly ok: true; readonly value: string } | { readonly ok: false } {
  if (value === null || value === undefined || typeof value === "boolean") return { ok: true, value: "" }
  if (typeof value === "string" || typeof value === "number" || typeof value === "bigint") return { ok: true, value: String(value) }
  return { ok: false }
}

const textOnlyTemplates = new WeakMap<CompiledTemplateDescriptor, boolean>()

function isTextOnlyTemplate(template: CompiledTemplateDescriptor): boolean {
  const cached = textOnlyTemplates.get(template)
  if (cached !== undefined) return cached
  const result = template.slotKinds.length === template.slotCount && template.slotKinds.every(kind => kind === "text")
  textOnlyTemplates.set(template, result)
  return result
}

const compiledTemplatePatchPrograms = new WeakMap<object, PatchIR>()

function patchProgram(template: CompiledTemplateDescriptor): PatchIR | undefined {
  if (!template.patchIR) return undefined
  let program = compiledTemplatePatchPrograms.get(template)
  if (!program) {
    program = definePatchIR(template.patchIR.locations)
    compiledTemplatePatchPrograms.set(template, program)
  }
  return program
}

function templateNodeTable(output: Node): Node[] {
  const nodes: Node[] = []
  const visit = (node: Node): void => {
    nodes.push(node)
    const content = node.nodeType === 1 ? domContentContainer(node as Element) : node
    for (let child = content.firstChild; child; child = child.nextSibling) visit(child)
  }
  for (const root of outputNodes(output)) visit(root)
  return nodes
}

const fullPatchDirtyMasks = new WeakMap<PatchIR, Uint32Array>()

function fullPatchCandidates(program: PatchIR, values: readonly unknown[]): CompiledPatchValues {
  let dirty = fullPatchDirtyMasks.get(program)
  if (!dirty) {
    dirty = new Uint32Array(program.dirtyWordCount)
    dirty.fill(0xffff_ffff)
    const remainder = program.locations.length & 31
    if (remainder !== 0) dirty[dirty.length - 1] = (2 ** remainder - 1) >>> 0
    fullPatchDirtyMasks.set(program, dirty)
  }
  return { dirty, values }
}

function rebuildCompiledPatchIndices(
  boundary: DomViewBoundary,
  plan: NonNullable<ViewHostNode["compiledBody"]>,
  program: PatchIR,
): void {
  const mappings = plan.patchDependencyIndices
  boundary.compiledPatchPlan = plan
  boundary.compiledPatchIndices = new Map()
  boundary.compiledPatchDirty = new Uint32Array(program.dirtyWordCount)
  if (!mappings) return
  for (const [propName, indices] of Object.entries(mappings)) {
    const dependency = boundary.resolvedProps[propName]
    if (!isStateRef(dependency) || !boundary.dependencies.has(dependency)) continue
    // Aliased State props contribute to the same list. One shared bitset
    // deduplicates their locations without a full-width mask per State.
    let slots = boundary.compiledPatchIndices.get(dependency)
    if (!slots) boundary.compiledPatchIndices.set(dependency, slots = [])
    for (const index of indices) {
      if (Number.isSafeInteger(index) && index >= 0 && index < program.locations.length) slots.push(index)
    }
  }
}

/** Resolve pending State identities to one renderer-owned reusable Patch IR mask. */
function dependencyPatchCandidates(
  boundary: DomViewBoundary,
  plan: NonNullable<ViewHostNode["compiledBody"]>,
  program: PatchIR,
): Uint32Array | undefined {
  if (!plan.evaluatePatch || !plan.patchDependencyIndices || boundary.pendingDependencies.size === 0) return undefined
  if (boundary.compiledPatchPlan !== plan || !boundary.compiledPatchIndices || !boundary.compiledPatchDirty) {
    rebuildCompiledPatchIndices(boundary, plan, program)
  }
  const dirty = boundary.compiledPatchDirty!
  dirty.fill(0)
  for (const dependency of boundary.pendingDependencies) {
    const slots = boundary.compiledPatchIndices!.get(dependency)
    if (!slots?.length) return undefined
    for (const index of slots) dirty[index >>> 5] |= 1 << (index & 31)
  }
  return dirty
}

function applyCompiledPatch(
  instance: DomCompiledTemplateInstance,
  program: PatchIR,
  candidate: CompiledPatchValues,
  context: DomRenderContext,
): boolean {
  if (!(candidate.dirty instanceof Uint32Array)
    || candidate.dirty.length !== program.dirtyWordCount
    || candidate.values.length !== program.locations.length) return false
  const previous = instance.patchValues
  const changes = instance.patchChanges ?? { indices: [], values: [] }
  instance.patchChanges = undefined
  const { indices, values } = changes
  visitPatchIndices(candidate.dirty, program.locations.length, index => {
    const value = candidate.values[index]
    // A hole after a first sparse update means "not committed", even if
    // the next value is undefined.
    if (previous && Object.is(previous[index], value) && (value !== undefined || Object.hasOwn(previous, index))) return
    indices.push(index)
    values.push(value)
  })
  if (indices.length) {
    // Compiled text patches bypass the reconciler, so Text views with a
    // .contentTransition would just swap their string. Note each animated
    // host's old text and box before the patch, then play the transition.
    const runtime = runtimeFor(context)
    let transitions: { host: Element; from: string; before: ReturnType<typeof beforeLayoutBox> }[] | undefined
    if (runtime) for (const index of indices) {
      const location = program.locations[index]!
      if (location.kind !== "text") continue
      const node = instance.nodes[location.node]
      const host = node?.parentElement
      if (!node || !host || !runtime.contentTransitionStates.has(host)) continue
      ;(transitions ??= []).push({ host, from: node.nodeValue ?? "", before: beforeLayoutBox(host, context) })
    }
    // A throwing sink may already have written earlier locations. Discard
    // stale cache data on failure, and publish values only after success.
    instance.patchValues = undefined
    for (let i = 0; i < indices.length; i++) {
      applyPatchLocation(instance.nodes, program.locations[indices[i]], values[i])
    }
    if (transitions) for (const { host, from, before } of transitions) {
      const to = host.textContent ?? ""
      if (to === from) continue
      const state = resolveContentTransitionState(host, host, context)
      if (state) contentTransitions()?.playWebTextContentTransition(host, from, to, state.transition, state.animation, before)
    }
    for (let i = 0; i < indices.length; i++) {
      const index = indices[i]
      const location = program.locations[index]!
      if (location.kind === "text" || location.kind === "child-range") continue
      const node = instance.nodes[location.node]
      if (!node || node.nodeType !== 1) continue
      const element = node as Element
      const remembered = cloneStoredDomProps(context.domProps.get(element)) ?? {}
      if (location.kind === "style") {
        const style = remembered.style && typeof remembered.style === "object"
          ? { ...remembered.style as Record<string, unknown> }
          : {}
        if (values[i] == null || values[i] === false) delete style[location.key]
        else style[location.key] = values[i]
        remembered.style = style
      } else if (location.kind === "class") {
        remembered.class = element.getAttribute("class") ?? ""
      } else if (values[i] == null || values[i] === false) {
        delete remembered[location.key]
      } else {
        remembered[location.key] = values[i]
      }
      context.domProps.set(element, remembered)
      const rootIndex = instance.roots.indexOf(element)
      if (rootIndex >= 0) (instance.rootProps as Array<Record<string, unknown> | null>)[rootIndex] = cloneStoredDomProps(remembered)
    }
    const committed = previous ?? new Array<unknown>(program.locations.length)
    for (let i = 0; i < indices.length; i++) committed[indices[i]] = values[i]
    instance.patchValues = committed
    indices.length = values.length = 0
  }
  instance.patchChanges = changes
  return true
}

export interface DomViewRuntime {
  readonly boundaries: Map<string, DomViewBoundary>
  readonly nodeKeys: WeakMap<Node, Set<string>>
  readonly reuseCandidates: WeakMap<Node, Node>
  /** Live nodes this pass will carry over. Releasing an old ancestor must not disconnect them. */
  readonly stagedReuses: Set<Node>
  readonly collections: Map<string, DomCollectionInstance>
  readonly collectionKeysByOwner: Map<string, Set<string>>
  /** Baseline props for compiler-template identity carriers. */
  readonly reuseCandidateBaseProps: WeakMap<Node, Record<string, unknown> | null>
  readonly compiledTemplates: Map<string, DomCompiledTemplateInstance>
  readonly compiledTemplateRoots: WeakMap<Node, DomCompiledTemplateBinding>
  readonly compiledTemplateTextSlots: WeakMap<Node, DomCompiledTemplateBinding>
  readonly compiledTemplateViewSlots: WeakMap<Node, DomCompiledTemplateBinding>
  readonly compiledTemplateNodes: WeakMap<Node, DomCompiledTemplateBinding>
  readonly compiledTemplatePatches: WeakMap<Node, () => void>
  /** Per-render animation domains attached by .animation(_:value:). */
  readonly motionStates: WeakMap<Node, DomMotionRenderState>
  readonly transitionStates: WeakMap<Node, DomTransitionState>
  readonly contentTransitionStates: WeakMap<Node, DomContentTransitionState>
  readonly enteredTransitions: WeakSet<Node>
  readonly exitTransitions: Map<Node, WebTransitionPlayback>
  readonly animationsDisabled: () => boolean
  transitionLayer?: HTMLElement
  /** Geometry reads are collected before a mutation and committed as one FLIP batch. */
  readonly layoutSnapshots: Map<Element, { readonly before: DomLayoutBox; animation: Animation }>
  /** Last animation used to snapshot one sibling neighborhood in this pass. */
  readonly layoutNeighborhoodAnimations: Map<Node, Animation>
  /** Boxes read in one batch before an animated pass starts writing (null = unmeasurable). */
  readonly layoutPrecapture: Map<Element, DomLayoutBox | null>
  readonly stack: string[]
  renderedKeys: Set<string>
  passVisitedStates: Set<string>
  readonly rootChildren: Set<string>
  readonly rootNextChildren: Set<string>
  forceAll: boolean
  replayingModifiers: boolean
  suppressCollectionDirect: boolean
  hydrationReuse?: DomHydrationReuseState
  boundaryRootKey?: string
  invalidateBoundary?: (key: string, transaction: Transaction | undefined, mutations: readonly StateMutation[]) => void
  materializeView?: (
    node: ViewHostNode,
    render: (props?: Record<string, unknown>) => Node,
    identity: readonly (string | number)[],
    force?: boolean,
  ) => Node
}

const domViewRuntimes = new WeakMap<DomRenderContext, DomViewRuntime>()
const hydrationVirtualRoots = new WeakMap<Node, readonly Node[]>()
export const emptyMotionProperties = Object.freeze([]) as readonly string[]

export function runtimeFor(context: DomRenderContext): DomViewRuntime | undefined {
  return domViewRuntimes.get(context)
}

function shallowRecordEqual(left: Record<string, unknown>, right: Record<string, unknown>): boolean {
  if (left === right) return true
  const leftKeys = Object.keys(left)
  const rightKeys = Object.keys(right)
  if (leftKeys.length !== rightKeys.length) return false
  for (const key of leftKeys) {
    if (!Object.prototype.hasOwnProperty.call(right, key) || !Object.is(left[key], right[key])) return false
  }
  return true
}

export function outputNodes(output: Node): Node[] {
  const virtual = hydrationVirtualRoots.get(output)
  if (virtual) return [...virtual]
  return output.nodeType === 11 ? [...output.childNodes] : [output]
}

function directChildNodes(parent: Node): Node[] {
  const nodes: Node[] = []
  for (let child = parent.firstChild; child; child = child.nextSibling) nodes.push(child)
  return nodes
}

// Server markup is usually embedded with formatting around it
// (`<div id="app">\n  ${html}\n</div>`). Those edge text nodes are not part of
// the rendered output, and leaving them makes the first hydration attempt
// fail and replace the whole server tree. Only whitespace-only text at the
// container's edges is dropped; a genuine mismatch still falls back to a
// clean client render.
function trimHydrationContainerWhitespace(container: Node): void {
  const isBlank = (node: Node | null): node is Text => node !== null && node.nodeType === 3 && !/\S/.test(node.nodeValue ?? "")
  while (isBlank(container.firstChild)) container.removeChild(container.firstChild)
  while (isBlank(container.lastChild)) container.removeChild(container.lastChild)
}

/** Elements the HTML parser drops unless it starts inside a table (or a template). */
const tableParts = new Set(["caption", "col", "colgroup", "tbody", "td", "tfoot", "th", "thead", "tr"])

function descendHydrationPostorder(node: Node, reuse: DomHydrationReuseState): Node {
  let current = node
  while (true) {
    const content = current.nodeType === 1 ? domContentContainer(current as Element) : current
    const child = content.firstChild
    if (!child) return current
    reuse.ancestors.push(current)
    current = child
  }
}

function advanceHydrationPostorder(node: Node, reuse: DomHydrationReuseState): Node | undefined {
  if (node.nextSibling) return descendHydrationPostorder(node.nextSibling, reuse)
  return reuse.ancestors.pop()
}

function nextHydrationNode(runtime: DomViewRuntime | undefined): Node | undefined {
  const reuse = runtime?.hydrationReuse
  if (!reuse) return undefined
  const node = reuse.next
  if (!node) reuse.failed = true
  else reuse.next = advanceHydrationPostorder(node, reuse)
  return node
}

function hydrationChildrenMatch(element: Element, children: readonly Node[]): boolean {
  const content = domContentContainer(element)
  let live = content.firstChild
  for (const child of children) {
    const virtual = hydrationVirtualRoots.get(child)
    if (virtual) {
      for (const node of virtual) {
        if (live !== node) return false
        live = live.nextSibling
      }
      continue
    }
    if (child.nodeType === 11) {
      for (let node = child.firstChild; node; node = node.nextSibling) {
        if (live !== node) return false
        live = live.nextSibling
      }
      continue
    }
    if (live !== child) return false
    live = live.nextSibling
  }
  return live === null
}

function addBoundaryKey(node: Node, key: string, runtime: DomViewRuntime): void {
  const keys = runtime.nodeKeys.get(node) ?? new Set<string>()
  keys.add(key)
  runtime.nodeKeys.set(node, keys)
}

function markBoundaryOutput(output: Node, key: string, runtime: DomViewRuntime): void {
  outputNodes(output).forEach(node => addBoundaryKey(node, key, runtime))
}

export function bindCandidateNode(candidate: Node, live: Node, context: DomRenderContext): void {
  const runtime = runtimeFor(context)
  if (!runtime) return
  if (candidate !== live && candidate.nodeType === 1) context.refElements.delete(candidate as Element)

  // Compiled-template bindings are renderer metadata just like View-boundary
  // identities. Transfer them before the boundary early-return so text-only
  // templates also work outside defineView() boundaries and during hydration.
  const rootBinding = runtime.compiledTemplateRoots.get(candidate)
  if (rootBinding) {
    const instance = runtime.compiledTemplates.get(rootBinding.key)
    if (instance && rootBinding.index < instance.roots.length) instance.roots[rootBinding.index] = live
    runtime.compiledTemplateRoots.set(live, rootBinding)
  }
  const slotBinding = runtime.compiledTemplateTextSlots.get(candidate)
  if (slotBinding && live.nodeType === 3) {
    const instance = runtime.compiledTemplates.get(slotBinding.key)
    if (instance && slotBinding.index < instance.textSlots.length) instance.textSlots[slotBinding.index] = live as Text
    runtime.compiledTemplateTextSlots.set(live, slotBinding)
  }
  const viewSlotBinding = runtime.compiledTemplateViewSlots.get(candidate)
  if (viewSlotBinding) {
    const instance = runtime.compiledTemplates.get(viewSlotBinding.key)
    const nodes = instance?.viewSlots[viewSlotBinding.index]
    if (instance && nodes) {
      const position = nodes.indexOf(candidate)
      if (position >= 0 && candidate !== live) {
        // The slot array is owned by the instance (outputNodes returns a fresh
        // copy), so replace in place instead of copying the whole slot per node.
        nodes[position] = live
      }
    }
    runtime.compiledTemplateViewSlots.set(live, viewSlotBinding)
  }
  const nodeBinding = runtime.compiledTemplateNodes.get(candidate)
  if (nodeBinding) {
    const instance = runtime.compiledTemplates.get(nodeBinding.key)
    if (instance && nodeBinding.index < instance.nodes.length) instance.nodes[nodeBinding.index] = live
    runtime.compiledTemplateNodes.set(live, nodeBinding)
  }
  const candidateMotion = runtime.motionStates.get(candidate)
  if (candidateMotion && live.nodeType === 1) {
    runtime.motionStates.set(live, {
      pendingPropertyMask: candidateMotion.pendingPropertyMask,
      pendingProperties: candidateMotion.pendingProperties?.size ? new Set(candidateMotion.pendingProperties) : undefined,
      domains: candidateMotion.domains.map(domain => ({ ...domain, properties: domain.properties.length > 0 ? [...domain.properties] : emptyMotionProperties })),
      partial: false,
    })
  }
  const candidateTransition = runtime.transitionStates.get(candidate)
  if (candidateTransition && live.nodeType === 1) runtime.transitionStates.set(live, candidateTransition)
  const candidateContentTransition = runtime.contentTransitionStates.get(candidate)
  if (candidateContentTransition && live.nodeType === 1) runtime.contentTransitionStates.set(live, candidateContentTransition)

  const candidateKeys = runtime.nodeKeys.get(candidate)
  if (!candidateKeys || candidateKeys.size === 0) return
  const liveKeys = runtime.nodeKeys.get(live) ?? new Set<string>()
  for (const key of candidateKeys) {
    liveKeys.add(key)
    const boundary = runtime.boundaries.get(key)
    // commitViewPass already canonicalizes nextNodes through a Set. Avoid an
    // O(n) includes() probe for every root of a wide fragment here; doing both
    // made a boundary with n output nodes pay O(n^2) merely to deduplicate.
    if (boundary) boundary.nextNodes.push(live)
  }
  runtime.nodeKeys.set(live, liveKeys)
}

export function commitStagedSubtree(node: Node, context: DomRenderContext): void {
  if (node.nodeType === 1) commitStagedDomProps(node as Element, context)
  const content = node.nodeType === 1 ? domContentContainer(node as Element) : node
  // Prop activation does not structurally mutate this detached subtree, so a
  // live indexed walk is safe and avoids allocating one child-array per leaf.
  for (let index = 0; index < content.childNodes.length; index += 1) {
    commitStagedSubtree(content.childNodes[index], context)
  }
  if (node.nodeType === 1) synchronizeDomSelectValue(node as Element, context.domProps.get(node as Element))
}

function activateDomPresentation(node: Node): void {
  if (node.nodeType !== 1) return
  const element = node as HTMLElement
  if (!element.hasAttribute("data-mun-presentation")) return
  queueMicrotask(() => {
    if (!element.isConnected) return
    activateWebPresentation(element)
  })
}

// SwiftUI only animates an insertion relative to an earlier state of the
// hierarchy, so the views that make up a container's first tree appear in
// place. Skipping playback here also avoids a forced style read, a Web
// Animation, two listeners and a timer per transitioned element on mount.
let mountingInitialTree = false

function activateDomTransition(node: Node, context: DomRenderContext): void {
  if (node.nodeType !== 1) return
  const runtime = runtimeFor(context)
  if (!runtime || runtime.enteredTransitions.has(node)) return
  const state = runtime.transitionStates.get(node)
  if (!state) return
  runtime.enteredTransitions.add(node)
  if (mountingInitialTree || runtime.animationsDisabled()) return
  if (state.transition.descriptor.insertion.length === 0) return
  // An enclosing .animation(_:value:) chooses the timing while its content is reconciled.
  motionFeature.runtime?.playWebTransition(node as Element, state.transition, true, context.activeTransaction?.animation ?? state.animation)
}

function ensureTransitionLayer(context: DomRenderContext): HTMLElement | undefined {
  const runtime = runtimeFor(context)
  if (!runtime) return undefined
  if (runtime.transitionLayer?.isConnected) return runtime.transitionLayer
  const body = context.document.body
  if (!body) return undefined
  const layer = context.document.createElement("div")
  layer.setAttribute("data-mun-transition-layer", "")
  layer.setAttribute("aria-hidden", "true")
  layer.style.cssText = "position:fixed;inset:0;pointer-events:none;overflow:visible;z-index:2147483646;contain:layout style;"
  body.appendChild(layer)
  runtime.transitionLayer = layer
  return layer
}

export function canExitWithTransition(node: Node, context: DomRenderContext): boolean {
  if (node.nodeType !== 1) return false
  const runtime = runtimeFor(context)
  const state = runtime?.transitionStates.get(node)
  return Boolean(runtime && motionFeature.runtime && !runtime.animationsDisabled() && !context.activeTransaction?.disablesAnimations && state && state.transition.descriptor.removal.length > 0 && context.document.body)
}

export function beginExitTransition(parent: Node, node: Node, context: DomRenderContext): boolean {
  if (!canExitWithTransition(node, context) || node.parentNode !== parent) return false
  const runtime = runtimeFor(context)
  const state = runtime?.transitionStates.get(node)
  const motion = motionFeature.runtime
  if (!runtime || !state || !motion) return false
  if (runtime.exitTransitions.has(node)) return true
  const layer = ensureTransitionLayer(context)
  if (!layer) return false

  const element = node as HTMLElement
  const rect = safeBoundingRect(element)
	// Native dialog/popover elements live in the browser top layer. Moving the
	// live presentation into our transition layer can either make it disappear
	// immediately (closed dialog) or leave native top-layer state attached to a
	// node that is no longer part of reconciliation. Animate a visual clone for
	// presentation exits and release the live node immediately instead. Normal
	// elements keep using the live node so local DOM state is preserved during
	// their exit animation.
	const isPresentation = element.hasAttribute("data-mun-presentation")
	const transitionElement = isPresentation ? element.cloneNode(true) as HTMLElement : element
	if (isPresentation) {
		releaseDomSubtree(node, context)
		if (node.parentNode === parent) parent.removeChild(node)
	}
	layer.appendChild(transitionElement)
  if (rect) {
		transitionElement.style.position = "fixed"
		transitionElement.style.left = `${rect.left}px`
		transitionElement.style.top = `${rect.top}px`
		if (rect.width > 0) transitionElement.style.width = `${rect.width}px`
		if (rect.height > 0) transitionElement.style.height = `${rect.height}px`
		transitionElement.style.margin = "0"
		transitionElement.style.pointerEvents = "none"
		transitionElement.style.setProperty("--mun-hit-testing", "none")
		transitionElement.style.boxSizing = "border-box"
  }

	// The exit belongs to the transaction that removes the view (SwiftUI semantics), not to
	// the one captured when it last rendered.
	const playback = motion.playWebTransition(transitionElement, state.transition, false, context.activeTransaction?.animation ?? state.animation, () => {
    runtime.exitTransitions.delete(node)
		try {
			if (!isPresentation) releaseDomSubtree(node, context)
		} finally {
			try { transitionElement.parentNode?.removeChild(transitionElement) } catch { /* detached during teardown */ }
      if (runtime.transitionLayer && runtime.transitionLayer.childNodes.length === 0) {
        try { runtime.transitionLayer.remove() } catch { /* detached */ }
        runtime.transitionLayer = undefined
      }
    }
  })
  runtime.exitTransitions.set(node, playback)
  return true
}

export function removeDomNode(parent: Node, node: Node, context: DomRenderContext): void {
  if (beginExitTransition(parent, node, context)) return
  releaseDomSubtree(node, context)
  if (node.parentNode === parent) parent.removeChild(node)
}

export function bindInsertedSubtree(node: Node, context: DomRenderContext): void {
  const runtime = runtimeFor(context)
  const reusable = runtime?.reuseCandidates.get(node)
  if (reusable && reusable !== node && node.parentNode) {
    // A reused View may be carried through a newly-created ancestor. Patch any
    // staged outer modifiers onto the original root, then move that live node
    // into the candidate position instead of committing a clone/placeholder.
    if (node.nodeType === 1 && reusable.nodeType === 1) {
      reconcileDomNode(reusable.parentNode ?? node.parentNode, reusable, node, context)
    }
    const parent = node.parentNode
    parent.replaceChild(reusable, node)
    bindCandidateNode(node, reusable, context)
    bindInsertedSubtree(reusable, context)
    return
  }
  if (node.parentNode && nodeKey(node, context) !== undefined) context.keyedParents.add(node.parentNode)
  bindCandidateNode(node, node, context)
  // An unbuilt shaped row holds only plain attributes and text; it binds like
  // a lazily hydrated row, once its first event or patch builds it.
  if (context.lazyHydratedRows?.has(node as Element)) return
  // commitStagedSubtree() has already activated props (including events) for
  // every newly inserted descendant. This phase only binds runtime metadata;
  // walking props again would repeat event-map work for every live element.
  const content = node.nodeType === 1 ? domContentContainer(node as Element) : node
  // Sibling pointers rather than childNodes, which allocates a live list for
  // every node, leaves included.
  if (mountingInitialTree) {
    for (let child = content.firstChild; child; child = child.nextSibling) bindInsertedSubtree(child, context)
  } else if (content.firstChild) {
    // Reused candidates may replace themselves while binding, so snapshot.
    for (const child of [...content.childNodes]) bindInsertedSubtree(child, context)
  }
  activateDomPresentation(node)
  activateDomTransition(node, context)
}

function bindInitialTree(nodes: readonly Node[], context: DomRenderContext): void {
  const previous = mountingInitialTree
  mountingInitialTree = true
  try {
    for (const node of nodes) bindInsertedSubtree(node, context)
  } finally {
    mountingInitialTree = previous
  }
}

function bindHydratedSubtree(candidate: Node, live: Node, context: DomRenderContext): void {
  bindCandidateNode(candidate, live, context)
  const candidateContent = candidate.nodeType === 1 ? domContentContainer(candidate as Element) : candidate
  const liveContent = live.nodeType === 1 ? domContentContainer(live as Element) : live
  let candidateChild = candidateContent.firstChild
  let liveChild = liveContent.firstChild
  while (candidateChild && liveChild) {
    bindHydratedSubtree(candidateChild, liveChild, context)
    candidateChild = candidateChild.nextSibling
    liveChild = liveChild.nextSibling
  }
}

function copyCandidateMetadata(source: Node, target: Node, context: DomRenderContext): void {
  const runtime = runtimeFor(context)
  const props = source.nodeType === 1 ? context.domProps.get(source as Element) : undefined
  if (props && target.nodeType === 1) {
    context.domProps.set(target as Element, {
      ...props,
      ...(props.style && typeof props.style === "object" ? { style: { ...(props.style as Record<string, unknown>) } } : {}),
    })
  }
  const key = context.domKeys.get(source)
  if (key !== undefined) context.domKeys.set(target, key)
  if (source.nodeType === 1 && target.nodeType === 1) {
    const tag = context.domTags.get(source as Element)
    if (tag !== undefined) context.domTags.set(target as Element, tag)
    const lazyKey = context.lazyKeys.get(source)
    if (lazyKey !== undefined) context.lazyKeys.set(target, lazyKey)
    const lazyItem = context.lazyItemMetadata.get(source as Element)
    if (lazyItem) context.lazyItemMetadata.set(target as Element, lazyItem)
    const geometryKey = context.geometryKeys.get(source as Element)
    if (geometryKey !== undefined) context.geometryKeys.set(target as Element, geometryKey)
  }
  if (runtime) {
    const boundaryKeys = runtime.nodeKeys.get(source)
    if (boundaryKeys) runtime.nodeKeys.set(target, new Set(boundaryKeys))
    const rootBinding = runtime.compiledTemplateRoots.get(source)
    if (rootBinding) runtime.compiledTemplateRoots.set(target, rootBinding)
    const slotBinding = runtime.compiledTemplateTextSlots.get(source)
    if (slotBinding) runtime.compiledTemplateTextSlots.set(target, slotBinding)
    const viewSlotBinding = runtime.compiledTemplateViewSlots.get(source)
    if (viewSlotBinding) runtime.compiledTemplateViewSlots.set(target, viewSlotBinding)
    const nodeBinding = runtime.compiledTemplateNodes.get(source)
    if (nodeBinding) runtime.compiledTemplateNodes.set(target, nodeBinding)
    copyMotionRenderState(source, target, runtime)
    const transition = runtime.transitionStates.get(source)
    if (transition) runtime.transitionStates.set(target, transition)
    const contentTransition = runtime.contentTransitionStates.get(source)
    if (contentTransition) runtime.contentTransitionStates.set(target, contentTransition)
    runtime.reuseCandidates.set(target, source)
    runtime.stagedReuses.add(source)
  }
}

function reusableBoundaryCandidate(current: Node, context: DomRenderContext): Node {
  // Unchanged View boundaries only need an identity carrier while their parent
  // is staged. A comment avoids cloning real DOM nodes and their attributes.
  const candidate = context.document.createComment("mun-reuse")
  copyCandidateMetadata(current, candidate, context)
  return candidate
}

function cloneStoredDomProps(value: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!value) return null
  const style = value.style && typeof value.style === "object" ? value.style as Record<string, unknown> : undefined
  return { ...value, ...(style ? { style: { ...style } } : {}) }
}

function reusableCompiledTemplateCandidate(
  current: Node,
  baseProps: Record<string, unknown> | null,
  context: DomRenderContext,
): Node {
  const candidate = reusableBoundaryCandidate(current, context)
  runtimeFor(context)?.reuseCandidateBaseProps.set(candidate, cloneStoredDomProps(baseProps))
  return candidate
}

function reusableBoundaryOutput(boundary: DomViewBoundary, context: DomRenderContext): Node {
  if (boundary.currentNodes.length === 1) return reusableBoundaryCandidate(boundary.currentNodes[0], context)
  const fragment = context.document.createDocumentFragment()
  for (const current of boundary.currentNodes) fragment.appendChild(reusableBoundaryCandidate(current, context))
  return fragment
}

function promoteReusableCandidate(candidate: Node, context: DomRenderContext): Node {
  const runtime = runtimeFor(context)
  const live = runtime?.reuseCandidates.get(candidate)
  if (candidate.nodeType !== 8 || !live || live.nodeType !== 1) return candidate
  const element = live as Element
  const promoted = context.document.createElementNS(element.namespaceURI, element.localName)
  copyCandidateMetadata(live, promoted, context)
  if (runtime?.reuseCandidateBaseProps.has(candidate)) {
    const baseProps = runtime.reuseCandidateBaseProps.get(candidate) ?? null
    if (baseProps) context.domProps.set(promoted, cloneStoredDomProps(baseProps)!)
    else context.domProps.delete(promoted)
  }
  const patch = runtime?.compiledTemplatePatches.get(candidate)
  if (patch) runtime?.compiledTemplatePatches.set(promoted, patch)
  if (candidate.parentNode) candidate.parentNode.replaceChild(promoted, candidate)
  return promoted
}

function promoteReusableContent(content: Node, context: DomRenderContext): Node {
  if (content.nodeType === 8) return promoteReusableCandidate(content, context)
  if (content.nodeType !== 11) return content
  for (const child of [...content.childNodes]) promoteReusableCandidate(child, context)
  return content
}

/**
 * Several modifiers can listen to one DOM event on the same element:
 * `.onHover` and `.onLongPressGesture` both need pointerleave, and
 * `.onTapGesture` on a Button shares click with the Button's action. An element
 * keeps one listener per event, so a later modifier used to replace the earlier
 * handler silently. Compose them instead, inner (earlier) handler first.
 */
function composeModifierEvents(previous: Record<string, unknown> | null | undefined, incoming: Record<string, unknown>): Record<string, unknown> {
  if (!previous) return incoming
  let composed: Record<string, unknown> | undefined
  for (const key in incoming) {
    const next = incoming[key]
    const before = previous[key]
    if (typeof next !== "function" || typeof before !== "function" || before === next || !isEventPropName(key)) continue
    composed ??= { ...incoming }
    composed[key] = function (this: unknown, event: unknown) {
      (before as (event: unknown) => void).call(this, event)
      ;(next as (event: unknown) => void).call(this, event)
    }
  }
  return composed ?? incoming
}

function mergeReusableCandidateProps(
  previous: Record<string, unknown> | null,
  incoming: Record<string, unknown>,
): Record<string, unknown> | null {
  const before = previous ?? {}
  const previousStyle = before.style && typeof before.style === "object" ? before.style as Record<string, unknown> : undefined
  const nextStyle = incoming.style && typeof incoming.style === "object" ? incoming.style as Record<string, unknown> : undefined
  const merged: Record<string, unknown> = {
    ...before,
    ...incoming,
    ...(nextStyle ? { style: { ...(previousStyle ?? {}), ...nextStyle } } : {}),
  }
  const hasClass = Object.prototype.hasOwnProperty.call(incoming, "class") || Object.prototype.hasOwnProperty.call(incoming, "className")
  if (hasClass) {
    const beforeClass = classNameOf(before.class ?? before.className)
    const incomingClass = classNameOf(incoming.class ?? incoming.className)
    const combined = [beforeClass, incomingClass].filter(Boolean).join(" ")
    delete merged.className
    if (combined) merged.class = combined
    else delete merged.class
  }
  return Object.keys(merged).length > 0 ? merged : null
}

/**
 * Stage non-structural modifier changes directly on a compiler-template reuse
 * carrier. The live DOM is not mutated until reconciliation succeeds, but we
 * avoid allocating a shallow clone merely to carry the next props snapshot.
 */
// transform and filter are function lists: an outer modifier must join what
// inner modifiers already produced instead of replacing it.
const composableStyleProperties = ["transform", "filter"] as const

function stackComposableStyles(style: Record<string, unknown>, modifier: ViewModifierNode, remembered: unknown, element?: Element): void {
  if (modifier.stacked) stackStyle(style, property => (remembered as Record<string, unknown> | null | undefined)?.[property], true)
  for (const property of composableStyleProperties) {
    const value = style[property]
    if (typeof value !== "string") continue
    const current = remembered && typeof remembered === "object"
      ? (remembered as Record<string, unknown>)[property]
      : (element as Element & { readonly style?: CSSStyleDeclaration } | undefined)?.style?.[property]
    if (typeof current === "string" && current && current !== "none") {
      style[property] = property === "transform" ? composeTransform(current, value) : `${current} ${value}`
    }
  }
}

function stageReusableModifierPatch(
  content: Node,
  modifier: ViewModifierNode,
  extraProps: Record<string, unknown>,
  baseStyle: Record<string, unknown> | undefined,
  context: DomRenderContext,
): boolean {
  if (modifier.name === "frame" || modifier.name === "box" || modifier.name === "keyed" || modifier.name === "withProps" || extraProps.ref !== undefined) return false
  const runtime = runtimeFor(context)
  if (!runtime) return false
  const candidates = content.nodeType === 8
    ? [content]
    : content.nodeType === 11
      ? [...content.childNodes]
      : []
  if (candidates.length === 0) return false

  const targets: Array<{ readonly candidate: Node; readonly live: Element; readonly props: Record<string, unknown> | null }> = []
  for (const candidate of candidates) {
    const live = runtime.reuseCandidates.get(candidate)
    if (candidate.nodeType !== 8 || live?.nodeType !== 1 || !runtime.reuseCandidateBaseProps.has(candidate)) return false
    targets.push({ candidate, live: live as Element, props: runtime.reuseCandidateBaseProps.get(candidate) ?? null })
  }

  for (const { candidate, live, props: previous } of targets) {
    const style = baseStyle ? { ...baseStyle } : undefined
    if (style) stackComposableStyles(style, modifier, previous?.style)
    const props = { ...extraProps, ...(style ? { style } : {}) }
    const appliedProps = composeModifierEvents(previous, modifierElementProps(props, live.localName, live.getAttribute("type")))
    runtime.reuseCandidateBaseProps.set(candidate, mergeReusableCandidateProps(previous, appliedProps))
  }
  return true
}


function markUnsafeViewAncestors(context: DomRenderContext): void {
  const runtime = runtimeFor(context)
  if (!runtime) return
  for (const key of runtime.stack) {
    const boundary = runtime.boundaries.get(key)
    if (boundary) boundary.localSafe = false
  }
}

function retainBoundaryStateTree(key: string, context: DomRenderContext, runtime: DomViewRuntime): void {
  const boundary = runtime.boundaries.get(key)
  if (!boundary) return
  context.visitedStateIdentities.add(key)
  runtime.passVisitedStates.add(key)
  for (const child of boundary.children) retainBoundaryStateTree(child, context, runtime)
}

function updateBoundaryDepth(boundary: DomViewBoundary, parentKey: string | undefined, runtime: DomViewRuntime): void {
  const parent = parentKey ? runtime.boundaries.get(parentKey) : undefined
  const depth = parent ? parent.depth + 1 : 0
  if (boundary.parentKey === parentKey && boundary.depth === depth) return

  boundary.parentKey = parentKey
  boundary.depth = depth
  // A reparented boundary carries its mounted descendants with it. Refresh
  // their cached depths once here rather than making every scheduler flush
  // walk each descendant's ancestor chain.
  const pending = [...boundary.children]
  while (pending.length > 0) {
    const child = runtime.boundaries.get(pending.pop()!)
    if (!child || child.parentKey !== boundary.key) continue
    child.depth = boundary.depth + 1
    for (const descendant of child.children) pending.push(descendant)
  }
}

export const HTML_NS = "http://www.w3.org/1999/xhtml"
const SVG_NS = "http://www.w3.org/2000/svg"

export interface FlatKeyedHostRow {
  readonly key: string | number
  readonly type: string
  readonly props: Record<string, unknown> | null
  readonly text: string
}

export interface FlatHostRow {
  readonly type: string
  readonly props: Record<string, unknown> | null
  readonly text: string
}

export interface FlatHostPlan {
  readonly rootType: string
  readonly rootProps: Record<string, unknown> | null
  readonly rows: readonly FlatHostRow[]
}

export interface FlatKeyedHostPlan {
  readonly rootType: string
  readonly rootProps: Record<string, unknown> | null
  readonly rows: readonly FlatKeyedHostRow[]
}

export function createTaggedElement(context: DomRenderContext, tag: string, namespace = HTML_NS): Element {
  const lower = tag.toLowerCase()
  const actualNamespace = namespace === SVG_NS || lower === "svg" ? SVG_NS : HTML_NS
  const element = actualNamespace === SVG_NS
    ? context.document.createElementNS(SVG_NS, tag)
    : context.document.createElement(tag)
  if (tag !== tag.toLowerCase()) context.domTags.set(element, tag)
  return element
}

function childNamespace(parent: Element): string {
  return parent.namespaceURI === SVG_NS && parent.localName.toLowerCase() !== "foreignobject" ? SVG_NS : HTML_NS
}

function copyRawAttributes(source: Element, target: Element): void {
  for (const attribute of [...source.attributes]) {
    if (attribute.namespaceURI) target.setAttributeNS(attribute.namespaceURI, attribute.name, attribute.value)
    else target.setAttribute(attribute.name, attribute.value)
  }
}

function normalizeChildNamespace(child: Element, parent: Element, context: DomRenderContext): Element {
  const tag = context.domTags.get(child) ?? child.localName
  const expectedParentNamespace = childNamespace(parent)
  const desiredNamespace = expectedParentNamespace === SVG_NS || tag.toLowerCase() === "svg" ? SVG_NS : HTML_NS
  if (desiredNamespace === SVG_NS && context.domProps.get(child)?.unsafeHTML != null) throw new TypeError("unsafeHTML is not supported in SVG namespace")
  if (child.namespaceURI === desiredNamespace) return child

  const replacement = createTaggedElement(context, tag, desiredNamespace)
  copyRawAttributes(child, replacement)
  const props = context.domProps.get(child)
  if (props) applyDomProps(replacement, props, context)
  const hydrationProps = context.hydrationProps.get(child)
  if (hydrationProps !== undefined) context.hydrationProps.set(replacement, hydrationProps)
  context.domKeys.set(replacement, context.domKeys.get(child))
  const lazyKey = context.lazyKeys.get(child)
  if (lazyKey) context.lazyKeys.set(replacement, lazyKey)
  for (const nested of [...domContentContainer(child).childNodes]) {
    appendDomChild(domContentContainer(replacement), nested, context)
  }
  return replacement
}

function appendDomChild(parent: Node, child: Node, context: DomRenderContext): void {
  if (context.hydrating && context.hydrationLiveNodes?.has(child)) return
  if (child.nodeType === 11) {
    // DocumentFragment insertion already moves all of its children in one DOM
    // operation. Flatten only when an SVG parent needs per-element namespace
    // normalization; ordinary HTML/fragment parents can take the fragment as-is.
    if (parent.nodeType !== 1 || childNamespace(parent as Element) === HTML_NS) {
      parent.appendChild(child)
      return
    }
    for (const nested of [...child.childNodes]) appendDomChild(parent, nested, context)
    return
  }
  const normalized = parent.nodeType === 1 && child.nodeType === 1
    ? normalizeChildNamespace(child as Element, parent as Element, context)
    : child
  parent.appendChild(normalized)
}

function rawTextContent(tag: string, children: readonly Node[]): string {
  let content = ""
  const append = (node: Node): void => {
    if (node.nodeType === 3) {
      content += node.nodeValue ?? ""
      return
    }
    if (node.nodeType === 11) {
      for (const child of node.childNodes) append(child)
      return
    }
    throw new TypeError(`<${tag.toLowerCase()}> only accepts text children`)
  }
  children.forEach(append)
  return normalizedRawTextValue(tag, content)
}

function flattenedDomChildren(children: readonly Node[]): Node[] {
  return children.flatMap(child => child.nodeType === 11
    ? flattenedDomChildren([...child.childNodes])
    : [child])
}

function appendElementChildren(element: Element, tag: string, children: readonly Node[], context: DomRenderContext): void {
  const content = domContentContainer(element)
  if (element.namespaceURI !== HTML_NS || tag.toLowerCase() !== "table") {
    children.forEach(child => appendDomChild(content, child, context))
    return
  }
  let implicitGroup: { readonly kind: "row" | "column" | "cell"; readonly parent: Element } | undefined
  for (const child of flattenedDomChildren(children)) {
    const childTag = child.nodeType === 1 && (child as Element).namespaceURI === HTML_NS
      ? (child as Element).localName.toLowerCase()
      : undefined
    const kind = childTag === "tr" ? "row" : childTag === "col" ? "column" : childTag === "td" || childTag === "th" ? "cell" : undefined
    if (!kind) {
      implicitGroup = undefined
      const isWhitespace = child.nodeType === 3 && !(child.nodeValue ?? "").trim()
      if (!isWhitespace && (!childTag || !validTableChildElements.has(childTag))) {
        throw new TypeError("<table> only accepts table sections, rows, columns, cells, scripts, templates, or whitespace")
      }
      appendDomChild(content, child, context)
      continue
    }
    if (implicitGroup?.kind !== kind) {
      const wrapper = createTaggedElement(context, kind === "column" ? "colgroup" : "tbody")
      appendDomChild(content, wrapper, context)
      const parent = kind === "cell" ? createTaggedElement(context, "tr") : wrapper
      if (kind === "cell") appendDomChild(wrapper, parent, context)
      implicitGroup = { kind, parent }
    }
    appendDomChild(implicitGroup.parent, child, context)
  }
}

function createDomRenderer(context: DomRenderContext, scene?: FocusedSceneContext): MunRenderer<Node> {
  const runtime = runtimeFor(context)
  const renderFragment = (children: readonly Node[]): Node => {
    const fragment = context.document.createDocumentFragment()
    if (runtime?.hydrationReuse) {
      hydrationVirtualRoots.set(fragment, children.flatMap(outputNodes))
      return fragment
    }
    children.forEach(child => appendDomChild(fragment, child, context))
    return fragment
  }
  // Rows built here are what the patcher finds mounted on the first update, so
  // remember their inputs now. A row that later fails hydration is replaced by
  // the reconciler, which drops the record with the write.
  const recordRowMemo = (node: Parameters<NonNullable<typeof rowMemoValues>>[0], entry: { readonly item: unknown; readonly index: number }, row: Node): void => {
    const values = node.memo && row.nodeType === 1 ? rowMemoValues(node, entry.item, entry.index) : undefined
    if (values) context.rowMemos.set(row, { item: reactiveIdentity(entry.item), values })
  }

  const renderValue = (value: unknown): Node => {
    const text = value === null || value === undefined || value === false ? "" : String(value)
    const reuse = runtime?.hydrationReuse
    if (reuse) {
      const live = nextHydrationNode(runtime)
      if (live?.nodeType === 3) {
        context.hydrationLiveNodes?.add(live)
        if ((live.nodeValue ?? "") !== text) reuse.failed = true
        return live
      }
      reuse.failed = true
    }
    return context.document.createTextNode(noteText(text))
  }
  const renderElement = (type: unknown, props: Record<string, unknown> | null, children: readonly Node[]): Node => {
    const tag = typeof type === "string" ? type : "div"
    validateUnsafeHTML(tag, props, children.length)
    const reuse = runtime?.hydrationReuse
    if (reuse) {
      const live = nextHydrationNode(runtime)
      const reusable = typeof type === "string"
        && live?.nodeType === 1
        && (live as Element).namespaceURI === HTML_NS
        && (live as Element).localName.toLowerCase() === tag.toLowerCase()
      if (reusable) {
        const element = live as Element
        context.hydrationLiveNodes?.add(element)
        reuse.elements.add(element)
        if (tag !== tag.toLowerCase()) context.domTags.set(element, tag)
        applyDomProps(element, props, context)
        if (!hydrationChildrenMatch(element, children)) reuse.failed = true
        return element
      }
      reuse.failed = true
      const placeholder = createTaggedElement(context, tag)
      applyDomProps(placeholder, props, context)
      return placeholder
    }
    const element = createTaggedElement(context, tag)
    applyDomProps(element, props, context)
    const hasTextAreaValue = element.namespaceURI === HTML_NS
      && tag.toLowerCase() === "textarea"
      && props?.value !== undefined
      && props.value !== null
    if (hasTextAreaValue && context.stagingProps && !context.hydrating) {
      element.textContent = String(props?.value).replace(/\r\n?/g, "\n")
    }
    const isRawText = element.namespaceURI === HTML_NS && rawTextHtmlElements.has(tag.toLowerCase())
    if (isRawText) {
      element.textContent = rawTextContent(tag, children)
    } else if (!voidHtmlElements.has(tag.toLowerCase()) && !hasTextAreaValue) {
      appendElementChildren(element, tag, children, context)
    }
    synchronizeDomSelectValue(element, props)
    return element
  }
  const renderHydratedCompiledCollection = (
    node: KeyedCollectionViewNode,
    identity: readonly (string | number)[],
    ownerKey: string | undefined,
  ): Node | undefined => {
    const reuse = runtime?.hydrationReuse
    if (!reuse || node.compiled?.kind !== "flat-text-host") return undefined
    const entries = collectionEntries(node, Boolean(ownerKey))
    const plans = new Array<FlatKeyedHostRow>(entries.length)
    for (let index = 0; index < entries.length; index += 1) {
      const plan = directCollectionHostRow(node, entries[index])
      if (!plan) return undefined
      plans[index] = plan
    }

    const roots = new Array<Node>(entries.length)
    const track = Boolean(ownerKey && isStateRef(node.source) && node.compiled.evaluateKey)
    const order = track ? new Array<DomCollectionRow>(entries.length) : undefined
    context.hasDomKeys = entries.length > 0 || context.hasDomKeys
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index]
      const plan = plans[index]
      const textNode = renderValue(plan.text)
      const element = renderElement(plan.type, plan.props, [textNode])
      if (element.nodeType !== 1 || textNode.nodeType !== 3) reuse.failed = true
      context.domKeys.set(element, plan.key)
      roots[index] = element
      if (order && element.nodeType === 1 && textNode.nodeType === 3) {
        const row: DomCollectionRow = {
          entryKey: entry.key,
          baseKey: entry.baseKey,
          displayKey: entry.displayKey,
          occurrence: entry.occurrence,
          key: plan.key,
          item: entry.item,
          index: entry.index,
          type: plan.type,
          props: plan.props,
          textValue: plan.text,
          element: element as Element,
          textNode: textNode as Text,
        }
        order[index] = row
      }
    }

    if (order && ownerKey && order.length === entries.length) {
      reuse.pendingCollections.push({
        key: viewIdentityKey([...identity, "collection-executor"]),
        ownerKey,
        node,
        sourceIdentity: collectionSourceIdentity(node),
        rows: new Map(),
        rowsDirty: true,
        order,
        rowsByItem: new Map(),
        rowsByItemDirty: true,
        actualKeys: new Set(),
        occurrenceCounts: new Map(),
        structuralIndexesDirty: true,
        pendingMutations: [],
        scheduled: false,
      })
    }
    return renderFragment(roots)
  }
  /**
   * Hydrates memoized, compiler-shaped rows without building them. The first
   * row hydrates normally and proves the shape covers every prop but event
   * handlers. Each later row is kept only if its server HTML equals the SSR row
   * writer's output; it is then skipped by the hydration cursor and activated on
   * its first event or patch (lazy-rows.ts). Any other row hydrates normally.
   */
  const renderLazyHydratedRows = (node: KeyedCollectionViewNode, renderEntry: (entry: ReturnType<typeof keyedCollectionEntries>[number]) => Node): Node => {
    const reuse = runtime!.hydrationReuse!
    const children: Node[] = []
    const entries = keyedCollectionEntries(node)
    const memo = node.memo
    const shape = node.shape
    let write: HtmlRowWriter | undefined
    // A row's DOM key is its entry key plus a fixed child suffix.
    let keySuffix: string | undefined
    const events = new Set<string>()
    // Compare in the page's server HTML, which is serialized once, rather than
    // call `outerHTML` per row. `offset` is where the next live row starts, or -1.
    let html = ""
    let offset = -1
    // The last row of a run kept as it is. The cursor steps past the whole run
    // at once instead of walking into and out of every row.
    let kept: Node | undefined
    const stepPastKept = () => {
      if (kept) reuse.next = advanceHydrationPostorder(kept, reuse)
      kept = undefined
    }
    for (const entry of entries) {
      const previous = children.at(-1)
      const live = previous?.nextSibling
      if (write && live && live.nodeType === 1 && context.lazyHydratedRows) {
        const values = memo!(entry.item, entry.index)
        const expected = primitiveRowValues(values) ? write(values) : undefined
        // A serialized element is never a prefix of another one, so a match at the offset is this row.
        if (expected !== undefined && (offset >= 0 ? html.startsWith(expected, offset) : (live as Element).outerHTML === expected)) {
          if (offset >= 0) offset += expected.length
          // The cursor is inside this row: drop the row's ancestors and step past it.
          const depth = kept ? -1 : reuse.ancestors.lastIndexOf(live)
          if (kept || depth >= 0 || reuse.next === live) {
            if (depth >= 0) reuse.ancestors.length = depth
            kept = live
            if (keySuffix !== undefined) context.domKeys.set(live, entry.key + keySuffix)
            context.rowMemos.set(live, { item: reactiveIdentity(entry.item), values })
            context.lazyHydratedRows.set(live as Element, { content: node.content, item: entry.item, index: entry.index, key: entry.key })
            children.push(live)
            continue
          }
        }
      }
      stepPastKept()
      const row = renderEntry(entry)
      recordRowMemo(node, entry, row)
      if (offset >= 0) offset = row === live ? offset + (row as Element).outerHTML.length : -1
      if (children.length === 0 && memo && shape && row.nodeType === 1 && entries.length > 1
        && rowGraphMatchesShape(node.content(entry.item, entry.index, entry.key), shape, events)) {
        const key = context.domKeys.get(row)
        if (key === undefined || (typeof key === "string" && key.startsWith(entry.key))) {
          keySuffix = key === undefined ? undefined : key.slice(entry.key.length)
          write = compileHtmlRow(shape)
          context.lazyHydratedRows ??= new WeakMap()
          context.lazyRowEvents ??= new Set()
          for (const event of events) context.lazyRowEvents.add(event)
          const first = (row as Element).outerHTML
          html = context.serverHTML ?? ""
          const start = html.indexOf(first)
          // Found twice, it could be another list's row.
          if (start >= 0 && html.indexOf(first, start + 1) < 0) offset = start + first.length
        }
      }
      children.push(row)
    }
    stepPastKept()
    return renderFragment(children)
  }
  /**
   * Initial mount of memoized, compiler-shaped rows: the first row renders
   * normally and proves the shape (as in lazy hydration); the rest are parsed
   * from the SSR row writer's HTML in one template and left unbuilt until their
   * first event or patch. Rows with non-primitive values render normally.
   */
  const renderShapedRows = (node: KeyedCollectionViewNode, renderEntry: (entry: ReturnType<typeof keyedCollectionEntries>[number]) => Node): Node | undefined => {
    const entries = keyedCollectionEntries(node)
    const memo = node.memo
    const shape = node.shape
    if (!memo || !shape || entries.length < 2 || typeof shape[0] !== "string") return undefined
    const fragment = context.document.createDocumentFragment()
    const first = renderEntry(entries[0])
    recordRowMemo(node, entries[0], first)
    const events = new Set<string>()
    const key = context.domKeys.get(first)
    const shaped = first.nodeType === 1 && (first as Element).namespaceURI === HTML_NS
      && (key === undefined || (typeof key === "string" && key.startsWith(entries[0].key)))
      && rowGraphMatchesShape(node.content(entries[0].item, entries[0].index, entries[0].key), shape, events)
    appendDomChild(fragment, first, context)
    if (!shaped) {
      for (let index = 1; index < entries.length; index += 1) {
        const row = renderEntry(entries[index])
        recordRowMemo(node, entries[index], row)
        appendDomChild(fragment, row, context)
      }
      return fragment
    }
    const keySuffix = key === undefined ? undefined : (key as string).slice(entries[0].key.length)
    const write = compileHtmlRow(shape)
    const rows = context.lazyHydratedRows ??= new WeakMap()
    context.lazyRowEvents ??= new Set()
    for (const event of events) context.lazyRowEvents.add(event)
    let html = ""
    let pending: { readonly entry: (typeof entries)[number]; readonly values: readonly unknown[] }[] = []
    const flush = () => {
      if (pending.length === 0) return
      // Browsers have a much faster parser for simple HTML, but not inside a
      // <template>. Only parts of a table need one: a <div> would drop them.
      const template = tableParts.has(shape[0] as string) ? context.document.createElement("template") : undefined
      const holder = template ?? context.document.createElement("div")
      holder.innerHTML = noteHTML(html)
      const content = template ? template.content : holder
      if (content.childNodes.length === pending.length) {
        let element = content.firstChild as Element
        for (const { entry, values } of pending) {
          if (keySuffix !== undefined) context.domKeys.set(element, entry.key + keySuffix)
          context.rowMemos.set(element, { item: reactiveIdentity(entry.item), values })
          rows.set(element, { content: node.content, item: entry.item, index: entry.index, key: entry.key })
          const next = element.nextSibling as Element
          fragment.appendChild(element)
          element = next
        }
      } else {
        // The parser did not produce one element per row: build them instead.
        for (const { entry } of pending) {
          const row = renderEntry(entry)
          recordRowMemo(node, entry, row)
          appendDomChild(fragment, row, context)
        }
      }
      html = ""
      pending = []
    }
    for (let index = 1; index < entries.length; index += 1) {
      const entry = entries[index]
      const values = memo(entry.item, entry.index)
      if (primitiveRowValues(values)) {
        html += write(values)
        pending.push({ entry, values })
        continue
      }
      flush()
      const row = renderEntry(entry)
      recordRowMemo(node, entry, row)
      appendDomChild(fragment, row, context)
    }
    flush()
    if (keySuffix !== undefined) context.hasDomKeys = true
    return fragment
  }
  type DomTemplateFactory = (renderSlot: (index: number) => Node) => Node
  const templateFactories = new WeakMap<object, DomTemplateFactory>()
  const compileTemplate = (value: CompiledTemplateValue): DomTemplateFactory => {
    if (value !== null && typeof value === "object") {
      if (value.kind === "slot") {
        const index = value.index
        return renderSlot => renderSlot(index)
      }
    if (value.kind === "fragment") {
      const children = value.children.map(compileTemplate)
      return renderSlot => renderFragment(children.map(child => child(renderSlot)))
      }
      if (value.kind === "element") {
        const type = value.type
        const props = value.props
        const children = value.children.map(compileTemplate)
        return renderSlot => renderElement(type, props, children.map(child => child(renderSlot)))
      }
    }
    const text = value === null || value === undefined || value === false || value === true ? "" : String(value)
    return () => renderValue(text)
  }
  let renderer!: MunRenderer<Node>

  const recordDirectModifiers = (content: Node, modifier: ViewModifierNode): void => {
    if (!runtime || runtime.replayingModifiers || modifier.name === "frame" || modifier.name === "box") return
    const seen = new Set<string>()
    for (const node of outputNodes(content)) {
      const keys = runtime.nodeKeys.get(node)
      if (!keys) continue
      for (const key of keys) {
        if (seen.has(key)) continue
        seen.add(key)
        const boundary = runtime.boundaries.get(key)
        if (boundary) boundary.outerModifiers.push(modifier)
      }
    }
  }

  /** One plain wrapper; it takes over what the parent looks for on its child. */
  const renderBox = (content: Node, modifier: ViewModifierNode): Element => {
    const style = (runtime?.reuseCandidateBaseProps.get(content) ?? context.domProps.get(content as Element))?.style as Record<string, unknown> | undefined
    const host = wrapperHost(modifier)
    for (const key of runtime?.nodeKeys.get(content) ?? []) {
      const boundary = runtime!.boundaries.get(key)
      if (boundary) boundary.boxed = true
    }
    const box = renderElement(host.tag, {
      ...host.props,
      style: boxStyle(modifier, property => style?.[property] ?? style?.[cssPropertyName(property)]),
    }, [content]) as Element
    const key = context.domKeys.get(content)
    if (key !== undefined) context.domKeys.set(box, key)
    const transition = runtime?.transitionStates.get(content)
    if (transition) runtime!.transitionStates.set(box, transition)
    return box
  }

  const applyModifier = (content: Node, modifier: ViewModifierNode, renderArgument?: (index: number) => Node): Node => {
    recordDirectModifiers(content, modifier)
    if (modifier.name === "animationAuto") {
      recordCompiledAutoAnimationDomain(content, modifier.arguments, context)
      return content
    }
    if (modifier.name === "animation") {
      recordAnimationDomain(content, modifier.arguments, context)
      return content
    }
    if (modifier.name === "transition") {
      const transition = modifier.arguments[0]
      if (runtime && transition && typeof transition === "object" && "descriptor" in transition) {
        const state: DomTransitionState = {
          transition: transition as Transition,
          animation: context.activeTransaction?.animation,
        }
        motionFeature.preload()
        for (const node of outputNodes(content)) {
          if (node.nodeType === 1) runtime.transitionStates.set(node, state)
        }
      }
      return content
    }
    if (modifier.name === "contentTransition") {
      const transition = modifier.arguments[0]
      recordMotionStyleProperties(content, [contentMotionProperty], context)
      if (runtime && transition && typeof transition === "object" && "descriptor" in transition) {
        const state: DomContentTransitionState = {
          transition: transition as ContentTransition,
          animation: context.activeTransaction?.animation,
        }
        void preloadContentTransitions()
        for (const node of outputNodes(content)) {
          if (node.nodeType === 1) runtime.contentTransitionStates.set(node, state)
        }
      }
      return content
    }
    if (modifier.name === "keyed" || modifier.name === "id") {
      const key = typeof modifier.arguments[0] === "string" || typeof modifier.arguments[0] === "number"
        ? modifier.arguments[0]
        : undefined
      if (key === undefined) return content
      context.hasDomKeys = true
      const nodes = outputNodes(content)
      for (let index = 0; index < nodes.length; index += 1) {
        // A keyed fragment can expose several sibling DOM nodes. Sharing one
        // key makes reconciliation reuse the same live node for every child.
        context.domKeys.set(nodes[index], nodes.length === 1 ? key : JSON.stringify([key, index]))
      }
      return content
    }
    if (modifier.name === "box") {
      if (content.nodeType !== 11) return renderBox(content, modifier)
      // Several roots (a Group, a ForEach) get one box each.
      for (const node of [...content.childNodes]) {
        if (node.nodeType === 8 && !runtime?.reuseCandidates.has(node)) continue
        const next = node.nextSibling
        const box = renderBox(node, modifier)
        content.insertBefore(box, next)
      }
      return content
    }
    if (modifier.name === "frame") {
      const host = wrapperHost(modifier)
      const wrapper = renderElement(
        host.tag,
        { ...host.props, style: frameStyle(modifier.arguments[0] && typeof modifier.arguments[0] === "object" ? modifier.arguments[0] : {}, modifier.arguments[1]) },
        [content],
      ) as Element
      recordMotionStyleProperties(wrapper, Object.keys(styleOf(modifier, false)), context)
      return wrapper
    }
    if ((modifier.name === "background" || modifier.name === "overlay" || modifier.name === "listRowBackground")
      && typeof modifier.arguments[0] !== "string" && modifier.arguments[0] != null && renderArgument) {
      const layer = renderArgument(0)
      const styles = layerStyles(modifier)
      const host = wrapperHost(modifier)
      const wrapper = renderElement(host.tag, { ...host.props, style: styles.wrapper }, []) as Element
      const layerWrapper = renderElement("div", { ...(styles.content ? {} : layoutBox), style: styles.layer }, [styles.content ? renderElement("div", { style: { display: "contents", ...styles.content } }, [layer]) : layer])
      // A flex container blockifies its content. As a plain block, a nested
      // inline-grid layer wrapper sat on a text baseline and the line's
      // descender made the layered View taller than its content. Over a
      // background it is positioned: the layer is, and would paint on top.
      const contentWrapper = renderElement("div", { ...layoutBox, style: { gridArea: "1 / 1", display: "flex", minWidth: 0, minHeight: 0, ...(modifier.name === "overlay" ? {} : { position: "relative" }) } }, [content])
      if (modifier.name !== "overlay") {
        appendDomChild(wrapper, layerWrapper, context)
        appendDomChild(wrapper, contentWrapper, context)
      } else {
        appendDomChild(wrapper, contentWrapper, context)
        appendDomChild(wrapper, layerWrapper, context)
      }
      return wrapper
    }
    const extraStyle = styleOf(modifier, false)
    const extraProps = propsOf(modifier)
    if (Object.keys(extraProps).length === 0 && Object.keys(extraStyle).length === 0) return content
    const baseStyle = Object.keys(extraStyle).length > 0 || extraProps.style
      ? { ...extraStyle, ...(extraProps.style && typeof extraProps.style === "object" ? extraProps.style : {}) }
      : undefined
    if (baseStyle) recordMotionStyleProperties(content, Object.keys(baseStyle).map(cssPropertyName), context)
    if ((Object.keys(extraProps).length > 0 || baseStyle)
      && stageReusableModifierPatch(content, modifier, extraProps, baseStyle, context)) return content
    if (Object.keys(extraProps).length > 0 || baseStyle) content = promoteReusableContent(content, context)
    const nodes = outputNodes(content)
    nodes.forEach(node => {
      if (node.nodeType !== 1) return
      const element = node as Element
      const style = baseStyle ? { ...baseStyle } as Record<string, unknown> : undefined
      if (style) stackComposableStyles(style, modifier, context.domProps.get(element)?.style, element)
      const props: Record<string, unknown> = { ...extraProps, ...(style ? { style } : {}) }
      if (props.ref !== undefined && modifier.name !== "withProps") props.ref = combineDomRefs(context.domProps.get(element)?.ref, props.ref)
      const appliedProps = composeModifierEvents(context.domProps.get(element), modifierElementProps(props, element.localName, element.getAttribute("type")))
      if (Object.keys(appliedProps).length > 0) applyDomProps(element, appliedProps, context)
    })
    return content
  }

  const renderInScene = <T>(render: () => T): T => scene ? withFocusedScene(scene, render) : render()

  const materializeView = (
    node: ViewHostNode,
    render: (props?: Record<string, unknown>) => Node,
    identity: readonly (string | number)[],
    force = false,
    patchTarget?: Element,
  ): Node => {
    const key = viewIdentityKey(identity)
    context.visitedStateIdentities.add(key)
    runtime?.passVisitedStates.add(key)
    let entry = context.states.get(key)
    const generation = (node.host as { hotGeneration?: number } | undefined)?.hotGeneration ?? 0
    if (!entry || entry.host !== node.host) {
      const value = node.state?.(node.props) ?? {}
      context.stateAdopter?.adopt(node.name, value)
      entry = { host: node.host, value, generation }
      context.states.set(key, entry)
    } else if ((entry.generation ?? 0) !== generation) {
      // Hot replacement swapped this View's definition: State that is still
      // declared keeps its value, new State starts from its initializer.
      // Nodes built before the update carry the old state factory; the type
      // holds the current one.
      const current = (node.host as { definition?: { state?: (props: Record<string, unknown>) => Record<string, unknown> } }).definition?.state
      const fresh = (current ? current(node.props) : node.state?.(node.props)) ?? {}
      const value: Record<string, unknown> = {}
      for (const name of Object.keys(fresh)) value[name] = Object.hasOwn(entry.value, name) ? entry.value[name] : fresh[name]
      entry = { host: node.host, value, generation }
      context.states.set(key, entry)
    }
    const resolvedProps = { ...node.props, ...entry.value }
    if (!runtime) return renderInScene(() => render(resolvedProps))

    const parentKey = runtime.stack.at(-1)
    if (!force || runtime.boundaryRootKey !== key) {
      if (parentKey) runtime.boundaries.get(parentKey)?.nextChildren.add(key)
      else runtime.rootNextChildren.add(key)
    }

    let boundary = runtime.boundaries.get(key)
    if (!boundary || boundary.host !== node.host) {
      if (boundary) {
        boundary.subscriptions.forEach(unsubscribe => unsubscribe())
        boundary.subscriptions.clear()
        discardOrderedTextRows(boundary)
      }
      boundary = {
        key,
        identity: [...identity],
        host: node.host,
        node,
        render,
        resolvedProps,
        dependencies: new Set(),
        subscriptions: new Map(),
        children: new Set(),
        nextChildren: new Set(),
        currentNodes: [],
        nextNodes: [],
        outerModifiers: [],
        parentKey,
        pendingMutations: [],
        pendingDependencies: new Set(),
        depth: 0,
        scheduled: false,
        mounted: false,
        localSafe: true,
        renderedBody: true,
        stage: 0,
        stageRoot: null,
        boxed: false,
      }
      runtime.boundaries.set(key, boundary)
    }

    const canReuse = !force
      && !runtime.forceAll
      && boundary.mounted
      && !boundary.scheduled
      && boundary.host === node.host
      && shallowRecordEqual(boundary.resolvedProps, resolvedProps)
      && sameEnvironment(boundary.node?.render, node.render)
      && boundary.currentNodes.length > 0
      && boundary.currentNodes.every(current => current.parentNode !== null)

    boundary.host = node.host
    boundary.identity = [...identity]
    boundary.node = node
    boundary.render = render
    // Even a swap of two already-known State refs changes their slot mapping.
    if (boundary.resolvedProps !== resolvedProps) {
      boundary.compiledPatchIndices = undefined
      boundary.compiledPatchPlan = undefined
    }
    boundary.resolvedProps = resolvedProps
    updateBoundaryDepth(boundary, parentKey, runtime)
    boundary.nextNodes = []
    boundary.nextChildren.clear()
    runtime.renderedKeys.add(key)

    if (canReuse) {
      boundary.renderedBody = false
      boundary.children.forEach(child => boundary!.nextChildren.add(child))
      boundary.children.forEach(child => retainBoundaryStateTree(child, context, runtime))
      boundary.outerModifiers = []
      boundary.boxed = false
      const output = reusableBoundaryOutput(boundary, context)
      markBoundaryOutput(output, key, runtime)
      setRendered(boundary.stage, boundary.stageRoot)
      return output
    }

    const previousOuterModifiers = force ? [...boundary.outerModifiers] : []
    if (!force) {
      boundary.outerModifiers = []
      boundary.boxed = false
    }
    boundary.renderedBody = true
    boundary.localSafe = true
    const declared = node.dependencies
      ? collectStateReads(() => node.dependencies!(resolvedProps), () => undefined)
      : undefined
    const dependencies = new Set<StateRef<unknown>>(declared ?? [])
    const observedDependencies = new Set<StateRef<unknown>>()
    runtime.stack.push(key)
    let output: Node
    try {
      output = withRenderTransaction(boundary.pendingTransaction, () => collectStateReads(
        () => renderInScene(() => {
          // A locally-updated, modifier-free View whose body is one ordinary
          // host element containing a stable keyed text-row set can patch the
          // bound live nodes directly. Evaluate the graph once, validate the
          // complete shape before touching the DOM, and retain the generic
          // renderer/reconciler as the exact fallback for every other case.
          const target = patchTarget ?? (force && boundary.currentNodes.length === 1 ? boundary.currentNodes[0] : undefined)
          if (target && previousOuterModifiers.length === 0 && !context.activeTransaction?.animation) {
            const graph = node.render(resolvedProps)
            settleRendered(graph)
            const orderedText = force && boundary.children.size === 0 && patchOrderedTextRows(boundary, graph, context)
            if (!orderedText) discardOrderedTextRows(boundary)
            if (orderedText || (force && boundary.children.size === 0
              && (patchKeyedCollectionBoundary(boundary, graph, context, runtime)
                || patchFlatKeyedHostBoundary(boundary, graph, context)
                || patchFlatHostBoundary(boundary, graph, context)))) {
              context.rowMemos = new WeakMap()
              context.rowMemoGeneration += 1
              boundary.pendingMutations.length = 0
              return reusableBoundaryOutput(boundary, context)
            }
            const patched = patchHostBody(target, graph, [...identity, "body"], key, context, runtime, hostPatchHooks)
            if (patched === "patched") {
              settleRendered(graph)
              boundary.pendingMutations.length = 0
              return patchTarget ?? reusableBoundaryOutput(boundary, context)
            }
            // A previously proven collection may leave its capability set.
            // Drop the executor before the generic renderer takes ownership;
            // collection() is suppressed during this candidate pass so it
            // cannot retain detached nodes produced for reconciliation.
            discardDomCollections(runtime, boundary.key)
            const forcedAll = runtime.forceAll
            // Child Views the abandoned patch already visited must render
            // again, not be reused, so this pass records their complete graph.
            if (patched === "unsupported-after-views") runtime.forceAll = true
            runtime.suppressCollectionDirect = true
            try {
              const output = renderViewNodeAt(graph, renderer, [...identity, "body"])
              settleRendered(graph)
              return output
            } finally {
              runtime.suppressCollectionDirect = false
              runtime.forceAll = forcedAll
            }
          }
          discardOrderedTextRows(boundary)
          return render(resolvedProps)
        }),
        dependency => {
          observedDependencies.add(dependency)
          if (!(declared && node.dependenciesComplete === true)) dependencies.add(dependency)
        },
      ))
    } finally {
      runtime.stack.pop()
    }
    // Compiler-generated struct metadata conservatively declares every
    // @State field. A persistent collection below this boundary can own one
    // of those States directly; keeping the parent subscribed would defeat
    // the collection executor and rerender the whole View on every row
    // mutation. Only subtract a declared dependency when the collection has
    // actually registered its own State subscription and the body did not
    // independently read that State during this render.
    if (declared && runtime.collectionKeysByOwner.has(key)) {
      for (const collectionKey of runtime.collectionKeysByOwner.get(key) ?? []) {
        const collection = runtime.collections.get(collectionKey)
        const source = collection?.node.source
        if (isStateRef(source) && !observedDependencies.has(source)) dependencies.delete(source)
      }
    }
    const stage = renderedStage()
    // The modifiers at the call site were planned around the old body. Its
    // parent has to plan them again before anything is committed.
    if (force && stage !== boundary.stage && (boundary.boxed || previousOuterModifiers.length > 0)) {
      boundary.localSafe = false
      runtime.forceAll = true
    }
    boundary.stage = stage
    boundary.stageRoot = renderedRoot()
    boundary.dependencies = dependencies
    boundary.scheduled = false
    boundary.pendingTransaction = undefined
    boundary.pendingMutations.length = 0
    boundary.pendingDependencies.clear()
    markBoundaryOutput(output, key, runtime)

    if (force && previousOuterModifiers.length > 0) {
      runtime.replayingModifiers = true
      try {
        for (const modifier of previousOuterModifiers) output = applyModifier(output, modifier)
      } finally {
        runtime.replayingModifiers = false
      }
      boundary.outerModifiers = previousOuterModifiers
      markBoundaryOutput(output, key, runtime)
    }
    return output
  }

  runtime && Object.assign(runtime, { materializeView })

  const hostPatchHooks: HostPatchHooks = {
    view(node, identity, patchTarget) {
      const viewIdentity = [...identity, "view-type", viewTypeIdentity(node.host, node.name), "view", node.name]
      return materializeView(
        node,
        (props = node.props) => {
          const body = node.render(props)
          const output = renderViewNodeAt(body, renderer, [...viewIdentity, "body"])
          settleRendered(body)
          return output
        },
        viewIdentity,
        false,
        patchTarget,
      )
    },
    render(value, identity) {
      // Rows rendered during a patch are reconciled or moved by the patch, so
      // collections inside them must not take direct DOM ownership.
      const suppressed = runtime!.suppressCollectionDirect
      runtime!.suppressCollectionDirect = true
      try {
        return renderViewNodeAt(value, renderer, identity)
      } finally {
        runtime!.suppressCollectionDirect = suppressed
      }
    },
  }

  renderer = {
    element(type, props, ...children) {
      return renderElement(type, props, children)
    },
    fragment(children) {
      return renderFragment(children)
    },
    value(value) {
      return renderValue(value)
    },
    gpuIsland(node: GPUIslandViewNode) {
      const canvas = renderElement("canvas", {
        ...(node.options.width === undefined ? {} : { width: node.options.width }),
        ...(node.options.height === undefined ? {} : { height: node.options.height }),
        ...(node.options.class === undefined ? {} : { class: node.options.class }),
        ...(node.options.style === undefined ? {} : { style: node.options.style }),
        ...(node.options.ariaLabel === undefined ? {} : { "aria-label": node.options.ariaLabel }),
        "data-mun-gpu-island": node.ir.id,
        "data-mun-gpu-kind": node.ir.kind,
        "data-mun-gpu-owner": "direct-web",
        "data-mun-gpu-readback": "forbidden",
        "data-mun-gpu-fallback": node.ir.fallback,
      }, [])
      if (canvas.nodeType === 1 && (canvas as Element).localName === "canvas") {
        // The island runtime is loaded on first use; a canvas disposed before
        // it arrives is never started.
        const element = canvas as HTMLCanvasElement
        const experimentalResidentCompute = context.experimentalResidentCompute === true
          || node.options.experimentalResidentCompute === true
        let cancelled = false
        setGPUIslandCanvasDisposer(element, () => { cancelled = true })
        void (gpuIslandRuntime ??= import("./gpu-island.js")).then(runtime => {
          if (!cancelled) runtime.mountParticleFieldGPUIslandCanvas(element, node, { experimentalResidentCompute })
        })
      }
      return canvas
    },
    template(node, renderSlot, identity) {
      let factory = templateFactories.get(node.template)
      if (!factory) {
        factory = compileTemplate(node.template.root)
        templateFactories.set(node.template, factory)
      }

      const key = viewIdentityKey([...identity, "compiled-template"])
      const textOnly = isTextOnlyTemplate(node.template)
      const previous = runtime?.compiledTemplates.get(key)
      const program = patchProgram(node.template)

      // Compiler-proven text-only templates do not need their immutable host
      // tree rebuilt on every evaluation. Render only the dynamic primitive
      // slots, carry the existing roots through reconciliation as tiny comment
      // identities, and patch the bound live Text nodes in place. Static
      // zero-slot templates take this path too and allocate no candidate DOM.
      if (runtime && textOnly && previous?.template === node.template
        && previous.roots.length > 0
        && previous.roots.every(root => root.parentNode !== null)
        && previous.textSlots.length === node.template.slotCount
        && previous.textSlots.every(slot => slot?.parentNode !== null)) {
        const nextText = new Array<string>(node.template.slotCount)
        let valid = true
        for (let index = 0; index < node.template.slotCount; index += 1) {
          // The compiler proved this slot came from Text's primitive value
          // initializer. Read the graph slot directly instead of materializing a
          // throwaway Text node just to discover the next text payload.
          const slot = compiledTextSlotValue(node.slots[index])
          if (!slot.ok) {
            valid = false
            break
          }
          nextText[index] = slot.value
        }
        if (valid) {
          let patched = false
          const patch = () => {
            if (patched) return
            patched = true
            if (program) applyCompiledPatch(previous, program, fullPatchCandidates(program, nextText), context)
            else for (let index = 0; index < nextText.length; index += 1) {
                const live = previous.textSlots[index]
                if (live && live.nodeValue !== nextText[index]) live.nodeValue = noteText(nextText[index])
              }
          }
          if (previous.roots.length === 1) {
            const candidate = reusableCompiledTemplateCandidate(previous.roots[0], previous.rootProps[0] ?? null, context)
            runtime.compiledTemplatePatches.set(candidate, patch)
            return candidate
          }
          const fragment = context.document.createDocumentFragment()
          for (let index = 0; index < previous.roots.length; index += 1) {
            const candidate = reusableCompiledTemplateCandidate(previous.roots[index], previous.rootProps[index] ?? null, context)
            runtime.compiledTemplatePatches.set(candidate, patch)
            fragment.appendChild(candidate)
          }
          return fragment
        }
      }

      const renderedSlots = new Array<Node | undefined>(node.template.slotCount)
      const slotNodes = new Array<Text | undefined>(node.template.slotCount)
      const viewSlotNodes = new Array<Node[] | undefined>(node.template.slotCount)
      const renderCachedSlot = (index: number): Node => {
        const cached = renderedSlots[index]
        if (cached) return cached
        const slot = renderSlot(index)
        renderedSlots[index] = slot
        if (runtime && node.template.slotKinds[index] === "text" && slot.nodeType === 3) {
          slotNodes[index] = slot as Text
          runtime.compiledTemplateTextSlots.set(slot, { key, index })
        } else if (runtime && node.template.slotKinds[index] === "view") {
          const nodes = outputNodes(slot)
          viewSlotNodes[index] = nodes
          for (const root of nodes) runtime.compiledTemplateViewSlots.set(root, { key, index })
        }
        return slot
      }
      const output = factory(renderCachedSlot)
      if (runtime) {
        const roots = outputNodes(output)
        const nodes = templateNodeTable(output)
        const rootProps = roots.map(root => root.nodeType === 1
          ? cloneStoredDomProps(context.domProps.get(root as Element))
          : null)
        const instance: DomCompiledTemplateInstance = { template: node.template, roots: [...roots], rootProps, textSlots: slotNodes, viewSlots: viewSlotNodes, nodes }
        runtime.compiledTemplates.set(key, instance)
        roots.forEach((root, index) => runtime.compiledTemplateRoots.set(root, { key, index }))
        nodes.forEach((item, index) => runtime.compiledTemplateNodes.set(item, { key, index }))
      }
      return output
    },
    collection(node, renderEntry, identity) {
      const ownerKey = runtime?.stack.at(-1)
      const owner = ownerKey ? runtime?.boundaries.get(ownerKey) : undefined
      const canTrackCollection = Boolean(runtime && ownerKey && owner
        && !context.hydrating && !context.stagingProps && !context.stagingEvents)
      if (canTrackCollection && runtime && ownerKey && owner) {
        if (!runtime.suppressCollectionDirect && !owner.mounted && owner.currentNodes.length === 0) {
          const direct = materializeDirectCollection(node, identity, ownerKey, context, runtime)
          if (direct) return direct
        }
        // Candidate fallback rendering suppresses direct DOM ownership, but a
        // compiler-isolated State source still needs a fresh invalidation
        // subscription after the previous executor is discarded.
        registerGenericStateCollection(node, identity, ownerKey, context, runtime)
      }
      if (runtime?.hydrationReuse) {
        const direct = renderHydratedCompiledCollection(node, identity, ownerKey)
        if (direct) return direct
        return renderLazyHydratedRows(node, renderEntry)
      }
      if (context.initialMount) {
        const shaped = renderShapedRows(node, renderEntry)
        if (shaped) return shaped
      }
      const fragment = context.document.createDocumentFragment()
      for (const entry of keyedCollectionEntries(node)) {
        const row = renderEntry(entry)
        recordRowMemo(node, entry, row)
        appendDomChild(fragment, row, context)
      }
      return fragment
    },
    lazy(node, render, identity, renderItem) {
      markUnsafeViewAncestors(context)
      const key = viewIdentityKey(identity)
      context.visitedLazyIdentities.add(key)
      context.lazyNodes.set(key, node)
      context.lazyOwners.set(key, runtime ? [...runtime.stack] : [])
      const element = context.document.createElement("div")
      applyDomProps(element, node.props, context)
      context.lazyKeys.set(element, key)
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
      return element
    },
    modifier(content, modifier, renderArgument) {
      return applyModifier(content, modifier, renderArgument)
    },
    view(node, render, identity) {
      return materializeView(node, render, identity)
    },
    geometry(_node, render, identity) {
      markUnsafeViewAncestors(context)
      const index = context.geometryIndex++
      // Key readers by view identity when the core renderer provides it. A
      // render-order index only stays coherent when every reader is visited,
      // which forced each geometry change through a whole-mount re-render.
      const key = identity ? viewIdentityKey(identity) : `#${index}`
      const wrapper = context.document.createElement("div")
      wrapper.dataset.mun = "GeometryReader"
      wrapper.dataset.munGeometry = key
      wrapper.style.boxSizing = "border-box"
      // SwiftUI's GeometryReader takes all the space it is offered, and its
      // content never holds it open. The height resolves only under a definite
      // height; elsewhere (a scrolling page) the reader hugs its content.
      wrapper.style.width = "100%"
      wrapper.style.height = "100%"
      wrapper.style.minWidth = "0px"
      wrapper.style.minHeight = "0px"
      context.geometryKeys.set(wrapper, key)
      context.geometryOwners.set(key, runtime ? [...runtime.stack] : [])
      appendDomChild(wrapper, render(context.geometries.get(key) ?? zeroGeometry), context)
      return wrapper
    },
  }
  return renderer
}

type SafeAreaInsets = GeometryProxy["safeAreaInsets"]

/**
 * env(safe-area-inset-*) is a property of the viewport, not of a reader, so
 * one probe read per measurement pass serves every GeometryReader.
 */
function measureSafeAreaInsets(document: Document, persistentProbe?: HTMLElement): SafeAreaInsets {
  const view = document.defaultView
  if (!view?.getComputedStyle || !document.body) return zeroGeometry.safeAreaInsets
  const probe = persistentProbe ?? document.createElement("div")
  const ownsProbe = persistentProbe === undefined
  let measured = false
  probe.style.cssText = "position:fixed;inset:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)"
  try {
    if (!probe.parentNode) document.body.appendChild(probe)
    const style = view.getComputedStyle(probe)
    const insets = edgeInsetsFromCss({ top: style.paddingTop, right: style.paddingRight, bottom: style.paddingBottom, left: style.paddingLeft })
    measured = true
    return insets
  } catch {
    // Geometry is still useful when CSSOM access is unavailable (sandboxed or
    // synthetic documents). Safe-area measurement is optional, not fatal.
    return zeroGeometry.safeAreaInsets
  } finally {
    if (ownsProbe || !measured) {
      try { probe.remove() } catch { /* detached/synthetic DOM cleanup is best-effort */ }
    }
  }
}

function geometryFromElement(element: Element, safeAreaInsets: () => SafeAreaInsets): GeometryProxy {
  const rect = safeBoundingRect(element)
  if (!rect) return zeroGeometry
  const frame = { x: rect.x, y: rect.y, width: rect.width, height: rect.height, top: rect.top, right: rect.right, bottom: rect.bottom, left: rect.left }
  return { frame, size: { width: rect.width, height: rect.height }, safeAreaInsets: safeAreaInsets() }
}

function sameGeometry(left: GeometryProxy, right: GeometryProxy): boolean {
  return left.frame.x === right.frame.x
    && left.frame.y === right.frame.y
    && left.frame.width === right.frame.width
    && left.frame.height === right.frame.height
    && left.safeAreaInsets.top === right.safeAreaInsets.top
    && left.safeAreaInsets.right === right.safeAreaInsets.right
    && left.safeAreaInsets.bottom === right.safeAreaInsets.bottom
    && left.safeAreaInsets.left === right.safeAreaInsets.left
}

export interface WebMountOptions {
  readonly hydrate?: boolean
  readonly disablesAnimations?: boolean | (() => boolean)
  /** Opt in to experimental Resident Compute WASM/Worker/GPU paths. */
  readonly experimentalResidentCompute?: boolean | Readonly<{ enabled?: boolean; gpu?: boolean }>
  /**
   * SSR state payload to adopt on hydrate. Omitted: read `#mun-state` from the
   * document. `null`: ignore any payload and recompute defaults.
   */
  readonly state?: MunStatePayload | null
}

export function mount(value: ViewGraphValue, container: Element, options: WebMountOptions = {}): () => void {
  const experimentalResidentCompute = options.experimentalResidentCompute === true
    || (typeof options.experimentalResidentCompute === "object"
      && options.experimentalResidentCompute.enabled === true
      && options.experimentalResidentCompute.gpu !== false)
  let stopped = false
  let lazyRowCleanup = () => {}
  let scheduled = false
  let pendingTransaction: Transaction | undefined
  const animationsDisabled = (): boolean => typeof options.disablesAnimations === "function"
    ? options.disablesAnimations()
    : options.disablesAnimations === true
  const hostTransaction = (transaction: Transaction | undefined): Transaction | undefined => {
    if (!animationsDisabled()) return transaction
    return new Transaction({
      animation: transaction?.animation ?? null,
      disablesAnimations: true,
      isContinuous: transaction?.isContinuous ?? false,
    })
  }
  const subscriptions = new Map<StateRef<unknown>, () => void>()
  const syncSubscriptions = (dependencies: Set<StateRef<unknown>>, schedule: (transaction: Transaction) => void) => {
    for (const [dependency, unsubscribe] of subscriptions) {
      if (dependencies.has(dependency)) continue
      unsubscribe()
      subscriptions.delete(dependency)
    }
    for (const dependency of dependencies) {
      if (subscriptions.has(dependency)) continue
      subscriptions.set(dependency, subscribeState(dependency, schedule))
    }
  }
  const document = container.ownerDocument
  const canMaterializeDOM = typeof document?.createElement === "function" && typeof (container as Element & { replaceChildren?: unknown }).replaceChildren === "function"

  if (canMaterializeDOM) {
    installColorScheme(document)
    installHitTesting(document)
    if (!options.hydrate) markMountRoot(container)
    const context: DomRenderContext = {
      document,
      experimentalResidentCompute,
      states: new Map(),
      visitedStateIdentities: new Set(),
      geometries: new Map(),
      geometryKeys: new WeakMap(),
      geometryOwners: new Map(),
      hydrationProps: new WeakMap(),
      domProps: new WeakMap(),
      eventListeners: new WeakMap(),
      eventTargetCount: 0,
      domKeys: new WeakMap(),
      rowMemos: new WeakMap(),
      splitRows: new Map(),
      splitNodes: new Map(),
      rowMemoGeneration: 0,
      keyedParents: new WeakSet(),
      hasDomKeys: false,
      domTags: new WeakMap(),
      lazyRanges: new Map(),
      lazyMeasurements: new Map(),
      lazySizeIndexes: new Map(),
      lazyItemMetadata: new WeakMap(),
      lazyNodes: new Map(),
      lazyOwners: new Map(),
      preservedLazyStatePrefixes: new Map(),
      visitedLazyIdentities: new Set(),
      lazyKeys: new WeakMap(),
      geometryIndex: 0,
      hasRefs: false,
      refElements: new Set(),
      hydrating: false,
      stagingEvents: true,
      stagingProps: true,
      activeTransaction: undefined,
    }
    if (options.hydrate) {
      const payload = options.state === undefined ? readStatePayload(document) : options.state ?? undefined
      if (payload) {
        if (payload.data) seedQueryCache(payload.data)
        context.stateAdopter = new StateAdopter(payload)
      }
    }
    const viewRuntime: DomViewRuntime = {
      boundaries: new Map(),
      nodeKeys: new WeakMap(),
      reuseCandidates: new WeakMap(),
      stagedReuses: new Set(),
      reuseCandidateBaseProps: new WeakMap(),
      compiledTemplates: new Map(),
      compiledTemplateRoots: new WeakMap(),
      compiledTemplateTextSlots: new WeakMap(),
      compiledTemplateViewSlots: new WeakMap(),
      compiledTemplateNodes: new WeakMap(),
      compiledTemplatePatches: new WeakMap(),
      collections: new Map(),
      collectionKeysByOwner: new Map(),
      motionStates: new WeakMap(),
      transitionStates: new WeakMap(),
      contentTransitionStates: new WeakMap(),
      enteredTransitions: new WeakSet(),
      exitTransitions: new Map(),
      animationsDisabled,
      layoutSnapshots: new Map(),
      layoutPrecapture: new Map(),
      layoutNeighborhoodAnimations: new Map(),
      stack: [],
      renderedKeys: new Set(),
      passVisitedStates: new Set(),
      rootChildren: new Set(),
      rootNextChildren: new Set(),
      forceAll: false,
      replayingModifiers: false,
      suppressCollectionDirect: false,
    }
    domViewRuntimes.set(context, viewRuntime)
    const scene = sceneForMount(container)
    const renderer = createDomRenderer(context, scene)
    let activeRefs = new Map<Element, Map<unknown, () => void>>()
    let geometryScheduled = false
    let lazyMeasureScheduled = false
    let lazyItemObserver: ResizeObserver | undefined
    const lazyViewportTargets = new Set<EventTarget>()
    const lazyViewportCleanups: Array<() => void> = []
    let hasMounted = false
    let update: () => void
    // Reuse one hidden safe-area probe for every GeometryReader in this mount.
    // Appending/removing a probe per reader forces avoidable style/layout work.
    const geometryProbe = document.createElement("div")
    geometryProbe.style.cssText = "position:fixed;inset:0;visibility:hidden;pointer-events:none"

    const collectPreservedStatePrefixes = (): Set<string> => {
      const result = new Set<string>()
      for (const prefixes of context.preservedLazyStatePrefixes.values()) {
        for (const prefix of prefixes) result.add(prefix)
      }
      return result
    }
    const isPreservedStateKey = (key: string, prefixes: ReadonlySet<string>): boolean => {
      if (prefixes.has(key)) return true
      // View identity keys are segment-delimited with '|'. Probe the few
      // segment boundaries in this key instead of comparing against every
      // offscreen lazy-row prefix. This turns cleanup from O(states * hidden
      // rows) into O(states * identity depth).
      for (let separator = key.indexOf("|"); separator >= 0; separator = key.indexOf("|", separator + 1)) {
        if (prefixes.has(key.slice(0, separator))) return true
      }
      return false
    }
    const disposeBoundary = (key: string, preserveState = false, preservedPrefixes?: ReadonlySet<string>): void => {
      const boundary = viewRuntime.boundaries.get(key)
      if (!boundary) {
        if (!preserveState) context.states.delete(key)
        return
      }
      for (const child of [...boundary.children]) {
        const preserveChild = preserveState || Boolean(preservedPrefixes && isPreservedStateKey(child, preservedPrefixes))
        disposeBoundary(child, preserveChild, preservedPrefixes)
      }
      boundary.subscriptions.forEach(unsubscribe => unsubscribe())
      boundary.subscriptions.clear()
      discardOrderedTextRows(boundary)
      boundary.pendingMutations.length = 0
      discardDomCollections(viewRuntime, key)
      boundary.scheduled = false
      boundary.currentNodes = []
      viewRuntime.boundaries.delete(key)
      recordMunBoundaryDisposed(key)
      if (!preserveState) context.states.delete(key)
    }
    const beginViewPass = (boundaryRootKey?: string): void => {
      viewRuntime.renderedKeys = new Set()
      viewRuntime.passVisitedStates = new Set()
      viewRuntime.boundaryRootKey = boundaryRootKey
      viewRuntime.stagedReuses.clear()
      if (!boundaryRootKey) viewRuntime.rootNextChildren.clear()
    }
    const scheduledBoundaryUpdates = new Set<DomViewBoundary>()
    let boundaryFlushScheduled = false
    let updateBoundary!: (boundary: DomViewBoundary) => void
    const flushBoundaryUpdates = (): void => {
      boundaryFlushScheduled = false
      if (stopped || scheduledBoundaryUpdates.size === 0) return
      const batch = [...scheduledBoundaryUpdates]
      scheduledBoundaryUpdates.clear()
      recordMunRuntimeEvent("boundaryFlushes")
      // Parent-first processing lets one ancestor reconciliation absorb all of
      // its dirty descendants instead of running N independent microtasks.
      // Cached depth preserves the parent-first order without allocating a
      // cycle-detection Set and walking every boundary's ancestors per flush.
      batch.sort((left, right) => left.depth - right.depth)
      for (const boundary of batch) {
        if (!boundary.scheduled) continue
        updateBoundary(boundary)
      }
      if (scheduledBoundaryUpdates.size > 0 && !boundaryFlushScheduled) {
        boundaryFlushScheduled = true
        queueMicrotask(flushBoundaryUpdates)
      }
    }
    const enqueueBoundaryUpdate = (boundary: DomViewBoundary): void => {
      scheduledBoundaryUpdates.add(boundary)
      if (boundaryFlushScheduled || stopped) return
      boundaryFlushScheduled = true
      queueMicrotask(flushBoundaryUpdates)
    }

    const requestRootUpdate = (transaction?: Transaction, forceAll = true): void => {
      if (transaction || animationsDisabled()) pendingTransaction = hostTransaction(transaction)
      if (forceAll) viewRuntime.forceAll = true
      if (scheduled || stopped) return
      scheduled = true
      recordMunRuntimeEvent("rootRequests")
      queueMicrotask(() => update())
    }
    const syncBoundarySubscriptions = (boundary: DomViewBoundary): void => {
      for (const [dependency, unsubscribe] of boundary.subscriptions) {
        if (boundary.dependencies.has(dependency)) continue
        unsubscribe()
        boundary.subscriptions.delete(dependency)
      }
      for (const dependency of boundary.dependencies) {
        if (boundary.subscriptions.has(dependency)) continue
        boundary.subscriptions.set(dependency, subscribeState(dependency, (transaction, batch) => {
          recordMunRuntimeEvent("boundaryInvalidations")
          boundary.pendingTransaction = hostTransaction(transaction)
          boundary.pendingMutations.push(...batch.mutations)
          boundary.pendingDependencies.add(dependency)
          if (boundary.scheduled || stopped) return
          boundary.scheduled = true
          if (!boundary.mounted || boundary.currentNodes.length === 0) {
            recordMunRuntimeEvent("rootEscalations")
            // A View that currently renders no DOM has no stable local range
            // to patch. Schedule the root pass immediately so a single state
            // microtask can materialize the newly-visible branch. Force the
            // pass because an unchanged mounted ancestor could otherwise be
            // reused before traversal reaches this empty descendant.
            requestRootUpdate(transaction, true)
            return
          }
          if (!boundary.localSafe) {
            recordMunRuntimeEvent("rootEscalations")
            // The owning boundary itself must be re-evaluated at the root so
            // geometry/lazy indexes stay globally coherent, but unaffected
            // child View boundaries can still be reused.
            requestRootUpdate(transaction, false)
            return
          }
          enqueueBoundaryUpdate(boundary)
        }))
      }
    }
    const commitViewPass = (rootPass: boolean): void => {
      const staged = [...viewRuntime.stagedReuses]
      viewRuntime.stagedReuses.clear()
      // A candidate that never reached the tree leaves its live node detached.
      for (const node of staged) if (node.parentNode === null) releaseDomSubtree(node, context)
      const preservedPrefixes = collectPreservedStatePrefixes()
      for (const key of viewRuntime.renderedKeys) {
        const boundary = viewRuntime.boundaries.get(key)
        if (!boundary) continue
        // Reused boundaries keep the same live node range, dependency set, and
        // child boundary graph. Their parent/key metadata was already updated
        // during materialization, so rebuilding Sets and resyncing subscribers
        // here is pure list-size-proportional bookkeeping.
        if (!boundary.renderedBody) continue
        const uniqueNodes = [...new Set(boundary.nextNodes)]
        boundary.currentNodes = uniqueNodes
        boundary.mounted = boundary.currentNodes.length > 0 && boundary.currentNodes.some(node => node.parentNode !== null)
        syncBoundarySubscriptions(boundary)
        if (boundary.renderedBody) {
          for (const child of [...boundary.children]) {
            if (boundary.nextChildren.has(child)) continue
            disposeBoundary(child, isPreservedStateKey(child, preservedPrefixes), preservedPrefixes)
          }
          boundary.children.clear()
          boundary.nextChildren.forEach(child => boundary.children.add(child))
        }
      }
      if (rootPass) {
        for (const child of [...viewRuntime.rootChildren]) {
          if (viewRuntime.rootNextChildren.has(child)) continue
          disposeBoundary(child, isPreservedStateKey(child, preservedPrefixes), preservedPrefixes)
        }
        viewRuntime.rootChildren.clear()
        viewRuntime.rootNextChildren.forEach(child => viewRuntime.rootChildren.add(child))
      }
      viewRuntime.boundaryRootKey = undefined
    }
    const refElementBelongsToMount = (element: Element): boolean => {
      if (container.contains(element)) return true
      // HTMLTemplateElement.content is a detached DocumentFragment by DOM
      // design, so container.contains() is false for a live ref inside a
      // mounted template. Refs are normally sparse; inspect only template
      // content roots rather than returning to a whole-tree element scan.
      const pending = [...container.querySelectorAll<HTMLTemplateElement>("template")]
      const seen = new Set<HTMLTemplateElement>()
      while (pending.length > 0) {
        const template = pending.pop()!
        if (seen.has(template)) continue
        seen.add(template)
        if (template.content.contains(element)) return true
        pending.push(...template.content.querySelectorAll<HTMLTemplateElement>("template"))
      }
      return false
    }
    const commitRefs = () => {
      if (!context.hasRefs && activeRefs.size === 0) return
      const desired = new Map<Element, ReadonlySet<unknown>>()
      for (const element of context.refElements) {
        if (!refElementBelongsToMount(element)) {
          context.refElements.delete(element)
          continue
        }
        const reference = context.domProps.get(element)?.ref
        if (reference !== undefined && reference !== null) desired.set(element, new Set(domRefs(reference)))
      }
      // Detach before attaching: a View whose element was replaced gives the same callback
      // to the new one, and a later `ref(null)` for the old one would disconnect it.
      for (const [element, references] of activeRefs) {
        for (const [reference, cleanup] of references) if (!desired.get(element)?.has(reference)) cleanup()
      }
      const next = new Map<Element, Map<unknown, () => void>>()
      for (const [element, references] of desired) {
        const previous = activeRefs.get(element)
        next.set(element, new Map([...references].map(reference => [reference, previous?.get(reference) ?? setDomRef(reference, element)])))
      }
      activeRefs = next
      scene.commit()
    }
    let geometryReadersRendered = false
    // Readers re-measure when their box resizes, not only after a render.
    let geometryObserver: ResizeObserver | undefined
    const observedGeometryReaders = new Set<Element>()
    let geometryMeasureScheduled = false
    const scheduleGeometryMeasure = () => {
      if (stopped || geometryMeasureScheduled) return
      geometryMeasureScheduled = true
      queueMicrotask(() => {
        geometryMeasureScheduled = false
        updateGeometry()
      })
    }
    // Re-render only the View boundaries that enclose a reader whose frame
    // changed; unrelated boundaries are reused by the non-forced root pass.
    let geometryChangedKeys = new Set<string>()
    let geometryPassesThisFrame = 0
    let geometryFrameResetScheduled = false
    const requestGeometryUpdate = () => {
      const changedKeys = geometryChangedKeys
      geometryChangedKeys = new Set()
      if (stopped || changedKeys.size === 0) return
      for (const key of changedKeys) {
        for (const ownerKey of context.geometryOwners.get(key) ?? []) {
          const owner = viewRuntime.boundaries.get(ownerKey)
          if (owner) owner.scheduled = true
        }
      }
      requestRootUpdate(undefined, false)
    }
    const updateGeometry = () => {
      if (context.geometryIndex > 0) geometryReadersRendered = true
      if (stopped || !geometryReadersRendered) return
      let insets: SafeAreaInsets | undefined
      const safeAreaInsets = () => insets ??= measureSafeAreaInsets(document, geometryProbe)
      const seen = new Set<string>()
      const readers = container.querySelectorAll<HTMLElement>('[data-mun="GeometryReader"][data-mun-geometry]')
      readers.forEach(element => {
        const key = context.geometryKeys.get(element) ?? element.dataset.munGeometry
        if (!key || seen.has(key)) return
        seen.add(key)
        const next = geometryFromElement(element, safeAreaInsets)
        const previous = context.geometries.get(key)
        if (!previous || !sameGeometry(previous, next)) {
          context.geometries.set(key, next)
          geometryChangedKeys.add(key)
        }
      })
      if (typeof ResizeObserver !== "undefined") {
        geometryObserver ??= new ResizeObserver(scheduleGeometryMeasure)
        const live = new Set<Element>()
        readers.forEach(element => {
          live.add(element)
          if (observedGeometryReaders.has(element)) return
          observedGeometryReaders.add(element)
          geometryObserver!.observe(element)
        })
        for (const element of observedGeometryReaders) {
          if (live.has(element)) continue
          observedGeometryReaders.delete(element)
          geometryObserver.unobserve(element)
        }
      }
      // Readers removed since the last pass must not leave stale frames or
      // owner paths behind.
      for (const key of [...context.geometries.keys()]) {
        if (seen.has(key)) continue
        context.geometries.delete(key)
        context.geometryOwners.delete(key)
      }
      for (const key of [...context.geometryOwners.keys()]) {
        if (!seen.has(key)) context.geometryOwners.delete(key)
      }
      if (seen.size === 0) geometryReadersRendered = false
      if (geometryChangedKeys.size === 0 || geometryScheduled) return
      geometryScheduled = true
      // Content whose size depends on its own measured frame can oscillate.
      // Allow a few settling passes per frame, then defer to the next frame
      // instead of re-rendering in an unbounded microtask chain.
      const window = document.defaultView
      geometryPassesThisFrame += 1
      if (!geometryFrameResetScheduled && typeof window?.requestAnimationFrame === "function") {
        geometryFrameResetScheduled = true
        window.requestAnimationFrame(() => {
          geometryFrameResetScheduled = false
          geometryPassesThisFrame = 0
        })
      }
      const run = () => {
        geometryScheduled = false
        requestGeometryUpdate()
      }
      if (geometryPassesThisFrame > 4 && typeof window?.requestAnimationFrame === "function") window.requestAnimationFrame(run)
      else queueMicrotask(run)
    }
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
      if (stopped || lazyMeasureScheduled) return
      lazyMeasureScheduled = true
      queueMicrotask(() => {
        lazyMeasureScheduled = false
        if (stopped) return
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
      if (stopped || lazyFrameScheduled) return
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
          if (!stopped && measureLazyItems(targets)) scheduleLazyMeasure()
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
      // The cleanup list mirrors the live target set; the shared listener is
      // removed per remaining target when the mount is disposed.
      lazyViewportCleanups.length = 0
      if (lazyViewportTargets.size > 0) {
        lazyViewportCleanups.push(() => {
          for (const target of lazyViewportTargets) {
            target.removeEventListener("scroll", listener)
            target.removeEventListener("resize", listener)
          }
          lazyViewportTargets.clear()
        })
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
    const patchCompiledBoundary = (boundary: DomViewBoundary, transaction?: Transaction): boolean => {
      const plan = boundary.node.compiledBody
      if (!plan || boundary.node.dependenciesComplete !== true) return false
      // Outer modifiers are applied after the View body. Safe non-structural
      // modifiers can be replayed directly on top of the compiled body plan;
      // anything structural or effectful keeps the conservative generic path.
      const directOuterModifiers = plan.patchesModifiers ? boundary.outerModifiers : []
      if (directOuterModifiers.some(modifier => !directCompiledBodyModifierNames.has(modifier.name))) return false
      const template = plan.template
      const textOnly = isTextOnlyTemplate(template)
      const program = patchProgram(template)
      if (!program && !textOnly) return false

      const templateKey = viewIdentityKey([...boundary.identity, "body", "compiled-template"])
      const instance = viewRuntime.compiledTemplates.get(templateKey)
      if (!instance || instance.template !== template
        || instance.roots.length === 0
        || instance.roots.some(root => root.parentNode === null)
        || (textOnly && instance.textSlots.length !== template.slotCount)
        || (program && instance.nodes.length === 0)) return false

      const sparseDirty = program && !plan.patchesModifiers
        ? dependencyPatchCandidates(boundary, plan, program)
        : undefined
      if (program && sparseDirty && instance.roots.length === 1) {
        // Validate selected sinks and their ancestry before evaluation. A
        // disconnected mount container is legal, so isConnected is insufficient.
        let live = true
        visitPatchIndices(sparseDirty, program.locations.length, index => {
          const location = program.locations[index]
          let node: Node | null = instance.nodes[location.node]
          while (node && node !== instance.roots[0]) node = node.parentNode
          if (!node || (location.kind === "child-range" && !instance.nodes[location.endNode]?.parentNode)) live = false
        })
        if (!live) return false
      } else if ((textOnly && instance.textSlots.some(slot => slot?.parentNode === null))
        || (program && instance.nodes.some(node => node.parentNode === null))) return false

      const previousTransaction = context.activeTransaction
      context.activeTransaction = transaction
      try {
        snapshotMatchedGeometry()
        for (const root of instance.roots) {
          if (root.nodeType === 1) captureLayoutNeighborhood(root as Element, undefined, context)
        }
        const patched = withRenderTransaction(transaction, () => {
          let evaluation: ReturnType<typeof plan.evaluate> | undefined
          let nextText = new Array<string>(0)
          let candidatePatch: CompiledPatchValues | undefined
          if (program && sparseDirty && plan.evaluatePatch) {
            const scratch = instance.patchScratch ?? (instance.patchScratch = new Array(program.locations.length))
            withFocusedScene(scene, () => plan.evaluatePatch!(boundary.resolvedProps, sparseDirty, scratch))
            candidatePatch = { dirty: sparseDirty, values: scratch }
          } else {
            evaluation = withFocusedScene(scene, () => plan.evaluate(boundary.resolvedProps))
            if (!evaluation || typeof evaluation !== "object" || !Array.isArray(evaluation.slots)
              || evaluation.slots.length !== template.slotCount) return false

            nextText = new Array<string>(textOnly ? template.slotCount : 0)
            if (textOnly) for (let index = 0; index < template.slotCount; index += 1) {
                const value = compiledTextSlotValue(evaluation.slots[index])
                if (!value.ok) return false
                nextText[index] = value.value
              }
            candidatePatch = program
              ? evaluation.patch ?? (textOnly && program.locations.length === nextText.length
                ? fullPatchCandidates(program, nextText)
                : undefined)
              : undefined
            if (evaluation.patch !== undefined && !program) return false
          }
          if (program && !candidatePatch) return false

          let nextRootProps: Array<Record<string, unknown> | null> | undefined
          let nextMotionStates: Array<DomMotionRenderState | null> | undefined
          if (plan.patchesModifiers) {
            if (!evaluation) return false
            if (evaluation.modifiers !== undefined && !Array.isArray(evaluation.modifiers)) return false
            nextRootProps = instance.roots.map((root, index) => root.nodeType === 1
              ? cloneStoredDomProps(instance.rootProps[index] ?? null)
              : null)
            nextMotionStates = instance.roots.map(root => root.nodeType === 1
              ? { pendingPropertyMask: 0, domains: [], partial: false }
              : null)

            const mergeModifier = (modifier: ViewModifierNode): void => {
              if (modifier.name === "animationAuto") {
                for (const state of nextMotionStates!) {
                  if (!state) continue
                  state.domains.push({ animation: undefined, trigger: undefined, automatic: true, propertyMask: typeof modifier.arguments[0] === "number" ? modifier.arguments[0] >>> 0 : state.pendingPropertyMask, properties: Array.isArray(modifier.arguments[1]) ? modifier.arguments[1] as string[] : (state.pendingProperties?.size ? [...state.pendingProperties] : emptyMotionProperties) })
                  clearPendingMotionProperties(state)
                }
                return
              }
              if (modifier.name === "animation") {
                const domain = animationDomainArguments(modifier.arguments)
                for (const state of nextMotionStates!) {
                  if (!state) continue
                  state.domains.push({ ...domain, ...takePendingMotionProperties(state) })
                }
                return
              }

              const extraStyle = styleOf(modifier, false)
              const extraProps = propsOf(modifier)
              const motionProperties = Object.keys(extraStyle).map(cssPropertyName)
              for (const state of nextMotionStates!) {
                if (!state) continue
                for (const property of motionProperties) recordMotionProperty(state, property)
              }
              for (let index = 0; index < instance.roots.length; index += 1) {
                const root = instance.roots[index]
                if (root.nodeType !== 1) continue
                const element = root as Element
                const previous = nextRootProps![index]
                const style = Object.keys(extraStyle).length > 0 ? { ...extraStyle } : undefined
                if (style) stackComposableStyles(style, modifier, previous?.style)
                const incoming = { ...extraProps, ...(style ? { style } : {}) }
                const applied = modifierElementProps(incoming, element.localName, element.getAttribute("type"))
                nextRootProps![index] = mergeReusableCandidateProps(previous, applied)
              }
            }

            const bodyModifiers: ViewModifierNode[] = []
            for (const spec of evaluation.modifiers ?? []) {
              if (!Array.isArray(spec) || spec.length !== 2 || typeof spec[0] !== "string"
                || !directCompiledBodyModifierNames.has(spec[0]) || !Array.isArray(spec[1])) return false
              bodyModifiers.push({ name: spec[0], arguments: spec[1] })
            }
            // Boxes live between the template and the body's outermost element,
            // and a changed outline changes how the parent draws its own chain.
            if (stageIsBoxed(boundary.stage)
              || planModifiers(bodyModifiers, templateStage(template.root), template.root as ViewGraphValue) !== bodyModifiers
              || stageAfterPlan() !== boundary.stage) return false
            bodyModifiers.forEach(mergeModifier)
            // Preserve normal modifier precedence: template props → body
            // modifiers → modifiers attached to the View at the call site.
            for (const modifier of directOuterModifiers) mergeModifier(modifier)
          } else if (evaluation?.modifiers !== undefined) {
            return false
          }

          const resolvedRootMotion = instance.roots.map((root, index) => {
            if (root.nodeType !== 1 || !nextMotionStates?.[index]) return undefined
            const resolved = resolveMotionRenderState(root as Element, nextMotionStates[index]!, context, nextRootProps?.[index])
            captureLayoutNeighborhood(root as Element, resolved.layoutAnimation, context)
            return resolved
          })

          if (program) {
            let applied = false
            withContentAnimation(resolvedRootMotion.length === 1 ? resolvedRootMotion[0]?.contentAnimation : undefined, context, () => {
              applied = applyCompiledPatch(instance, program, candidatePatch!, context)
            })
            if (!applied) return false
          } else for (let index = 0; index < nextText.length; index += 1) {
              const live = instance.textSlots[index]
              if (live && live.nodeValue !== nextText[index]) live.nodeValue = noteText(nextText[index])
            }
          if (nextRootProps) {
            for (let index = 0; index < instance.roots.length; index += 1) {
              const root = instance.roots[index]
              if (root.nodeType !== 1) continue
              const resolved = resolvedRootMotion[index]
              patchDomProps(root as Element, nextRootProps[index], context, resolved?.policy)
              if (resolved) commitResolvedMotionState(root as Element, resolved, context)
            }
          }
          return true
        })
        if (!patched) return false
        flushLayoutMotion(context)
        const patchedParent = instance.roots[0]?.parentNode
        runCommitHooks()
        if (patchedParent) flushMatchedGeometry(patchedParent as ParentNode, transaction?.animation, transaction?.disablesAnimations === true)
      } finally {
        context.activeTransaction = previousTransaction
      }
      boundary.scheduled = false
      boundary.pendingTransaction = undefined
      boundary.pendingMutations.length = 0
      boundary.pendingDependencies.clear()
      return true
    }

    updateBoundary = (boundary: DomViewBoundary): void => {
      if (stopped || viewRuntime.boundaries.get(boundary.key) !== boundary || !boundary.scheduled) return
      recordMunRuntimeEvent("boundaryUpdates")
      const profile = munDevtoolsEnabled()
      const startedAt = profile ? performance.now() : 0
      let parentKey = boundary.parentKey
      while (parentKey) {
        const parentBoundary = viewRuntime.boundaries.get(parentKey)
        if (parentBoundary?.scheduled) return
        parentKey = parentBoundary?.parentKey
      }
      const currentNodes = [...boundary.currentNodes]
      const parent = currentNodes[0]?.parentNode
      if (!parent || currentNodes.some(node => node.parentNode !== parent)) {
        boundary.scheduled = false
        recordMunRuntimeEvent("rootEscalations")
        requestRootUpdate(boundary.pendingTransaction, true)
        return
      }
      const renderTransaction = boundary.pendingTransaction
      if (patchCompiledBoundary(boundary, renderTransaction)) {
        recordMunRuntimeEvent("compiledPatches")
        if (profile) recordMunBoundaryRender({
          key: boundary.key,
          name: boundary.node.name,
          parentKey: boundary.parentKey,
          durationMs: performance.now() - startedAt,
          dependencyCount: boundary.dependencies.size,
          nodeCount: boundary.currentNodes.length,
          mode: "compiled",
          element: boundary.currentNodes.find(node => node.nodeType === 1) as Element | undefined,
        })
        return
      }
      context.activeTransaction = renderTransaction
      beginViewPass(boundary.key)
      context.hasRefs = false
      const materialize = viewRuntime.materializeView
      if (!materialize) {
        boundary.scheduled = false
        recordMunRuntimeEvent("rootEscalations")
        requestRootUpdate(renderTransaction, true)
        return
      }
      const output = materialize(boundary.node, boundary.render, boundary.identity, true)
      if (!boundary.localSafe) {
        // A branch introduced GeometryReader/Lazy content that was not present
        // when this boundary was classified. Do not commit with local indexes;
        // rerun it through the root transaction instead.
        // Discard any pre-mutation layout captures from the abandoned local
        // pass. The root pass will take a fresh coherent snapshot.
        clearLayoutCaptures(viewRuntime)
        context.activeTransaction = undefined
        recordMunRuntimeEvent("rootEscalations")
        requestRootUpdate(renderTransaction, false)
        return
      }
      precaptureLayout(currentNodes, context)
      snapshotMatchedGeometry()
      const nextNodes = outputNodes(output)
      inheritBoundaryRootKeys(currentNodes, nextNodes, context)
      reconcileDomRange(parent, currentNodes, nextNodes, context)
      recordMunRuntimeEvent("reconcilePasses")
      flushLayoutMotion(context)
      runCommitHooks()
      flushMatchedGeometry(parent as ParentNode, context.activeTransaction?.animation, context.activeTransaction?.disablesAnimations === true)
      commitViewPass(false)
      commitRefs()
      context.activeTransaction = undefined
      if (profile) recordMunBoundaryRender({
        key: boundary.key,
        name: boundary.node.name,
        parentKey: boundary.parentKey,
        durationMs: performance.now() - startedAt,
        dependencyCount: boundary.dependencies.size,
        nodeCount: boundary.currentNodes.length,
        mode: "reconcile",
        element: boundary.currentNodes.find(node => node.nodeType === 1) as Element | undefined,
      })
    }


    viewRuntime.invalidateBoundary = (key, transaction, mutations) => {
      const boundary = viewRuntime.boundaries.get(key)
      recordMunRuntimeEvent("collectionFallbacks")
      recordMunRuntimeEvent("boundaryInvalidations")
      if (!boundary) {
        recordMunRuntimeEvent("rootEscalations")
        requestRootUpdate(transaction, true)
        return
      }
      boundary.pendingTransaction = hostTransaction(transaction)
      boundary.pendingMutations.push(...mutations)
      // This invalidation route does not carry the originating StateRef, so a
      // compiler sparse mask cannot safely narrow the update.
      boundary.pendingDependencies.clear()
      if (boundary.scheduled || stopped) return
      boundary.scheduled = true
      // Collection fallbacks and direct runtime invalidations share the same
      // parent-first batch as ordinary State subscriptions. This lets one dirty
      // ancestor absorb its descendants instead of creating a microtask/update
      // per fallback boundary in the same turn.
      enqueueBoundaryUpdate(boundary)
    }

    update = () => {
      if (stopped) return
      recordMunRuntimeEvent("rootPasses")
      scheduled = false
      // A root pass owns its before/after geometry snapshot as one atomic
      // unit. Never let a capture from an aborted local pass leak into it.
      clearLayoutCaptures(viewRuntime)
      invalidateLazyScrollParents()
      const scrollPositions = captureLazyScrollPositions()
      context.geometryIndex = 0
      context.hasRefs = false
      context.visitedStateIdentities.clear()
      // Lazy containers inside View boundaries that this pass reuses are not
      // visited again. Their nodes, ranges and preserved offscreen state stay
      // until pruneLazyState() knows whether the owner was reused or dropped.
      context.visitedLazyIdentities.clear()
      beginViewPass()
      const dependencies = new Set<StateRef<unknown>>()
      context.hydrating = Boolean(options.hydrate && !hasMounted)
      const attemptedHydration = context.hydrating
      if (attemptedHydration) {
        trimHydrationContainerWhitespace(container)
        context.serverHTML = container.innerHTML
        markMountRoot(container, context.serverHTML)
      }
      const existingChildren = directChildNodes(container)
      if (attemptedHydration) {
        context.hydrationLiveNodes = new WeakSet<Node>()
        const hydrationReuse: DomHydrationReuseState = {
          ancestors: [],
          failed: false,
          elements: new Set(),
          pendingCollections: [],
        }
        if (container.firstChild) hydrationReuse.next = descendHydrationPostorder(container.firstChild, hydrationReuse)
        viewRuntime.hydrationReuse = hydrationReuse
      } else {
        context.hydrationLiveNodes = undefined
        viewRuntime.hydrationReuse = undefined
      }
      const renderTransaction = hostTransaction(pendingTransaction)
      pendingTransaction = undefined
      context.activeTransaction = renderTransaction
      const directInitialMount = !hasMounted && !options.hydrate && container.childNodes.length === 0
      const previousStagingProps = context.stagingProps
      const previousStagingEvents = context.stagingEvents
      let output: Node
      if (directInitialMount) {
        // There is no live tree to reconcile against. Apply props/events once
        // while constructing the detached tree, then append it directly rather
        // than staging every element and walking the whole subtree again.
        context.stagingProps = false
        context.stagingEvents = false
        context.initialMount = true
      }
      try {
        output = withRenderTransaction(renderTransaction, () => collectStateReads(() => renderViewNode(value, renderer), dependency => dependencies.add(dependency)))
      } finally {
        context.stagingProps = previousStagingProps
        context.stagingEvents = previousStagingEvents
        context.initialMount = false
      }
      const hydrationReuse = viewRuntime.hydrationReuse
      let hydrationReuseMatched = true
      if (hydrationReuse) {
        if (hydrationReuse.failed || hydrationReuse.next !== undefined) hydrationReuseMatched = false
        if (hydrationReuseMatched) {
          for (const element of hydrationReuse.elements) {
            if (hydratedPropsMatch(element, context.domProps.get(element))) continue
            hydrationReuse.failed = true
            hydrationReuseMatched = false
            break
          }
        }
        viewRuntime.hydrationReuse = undefined
        context.hydrationLiveNodes = undefined
      }
      if (attemptedHydration && !hydrationReuseMatched) {
        context.lazyHydratedRows = undefined
        context.lazyRowEvents = undefined
        // Fast live-node reuse is only an optimization. Unsupported props,
        // parser-inserted structure, form controls, SVG, or any other
        // conservative rejection must still get the original identity-
        // preserving candidate hydrator before we consider replacement.
        context.geometryIndex = 0
        context.hasRefs = false
        context.visitedLazyIdentities.clear()
        context.lazyNodes.clear()
        output = withRenderTransaction(renderTransaction, () => collectStateReads(() => renderViewNode(value, renderer), dependency => dependencies.add(dependency)))
      }
      const preservedStatePrefixes = collectPreservedStatePrefixes()
      for (const key of context.states.keys()) {
        if (context.visitedStateIdentities.has(key)) continue
        if (isPreservedStateKey(key, preservedStatePrefixes)) continue
        context.states.delete(key)
      }
      let outputChildren = outputNodes(output)
      const reusedHydration = attemptedHydration
        && hydrationReuseMatched
        && existingChildren.length === outputChildren.length
        && outputChildren.every((child, index) => child === existingChildren[index])
      let hydrated = reusedHydration
      if (reusedHydration) {
        if (hydrationReuse) {
          for (const instance of hydrationReuse.pendingCollections) {
            registerDomCollection(viewRuntime, instance)
            subscribeDomCollection(instance, context, viewRuntime)
          }
        }
        for (const child of existingChildren) {
          activateReusedHydratedTree(child, context, node => bindCandidateNode(node, node, context))
        }
        lazyRowCleanup()
        lazyRowCleanup = installLazyRowActivation(container, context)
      } else {
        // Lazy rows were never built, so the candidate hydrator cannot use them.
        const lazyRows = attemptedHydration && context.lazyHydratedRows !== undefined
        if (lazyRows) {
          context.lazyHydratedRows = undefined
          context.lazyRowEvents = undefined
        }
        hydrated = attemptedHydration && !lazyRows
          && existingChildren.length === outputChildren.length
          && outputChildren.every((child, index) => hydrateNode(child, existingChildren[index], context))
        if (hydrated) {
          outputChildren.forEach((child, index) => bindHydratedSubtree(child, existingChildren[index], context))
        }
      }
      if (attemptedHydration) {
        // Activation has consumed the SSR snapshots. Local State updates can
        // run indefinitely without another root pass, so exit hydration now
        // and release the initial props (including obsolete handler closures).
        context.hydrating = false
        context.serverHTML = undefined
        context.hydrationProps = new WeakMap()
      }
      if (!hydrated) {
        // Ordinary client rendering can reconcile the first candidate tree
        // directly. A failed hydration attempt is the exception: its
        // candidate intentionally skipped event activation, and the partial
        // hydration walk may already have touched live nodes, so materialize
        // one clean client candidate only for that rare fallback path.
        if (attemptedHydration) {
          context.geometryIndex = 0
          context.hasRefs = false
          context.visitedLazyIdentities.clear()
          context.lazyNodes.clear()
          output = withRenderTransaction(renderTransaction, () => collectStateReads(() => renderViewNode(value, renderer), dependency => dependencies.add(dependency)))
          outputChildren = outputNodes(output)
        }
        if (attemptedHydration) {
          // Once structural hydration fails, some live descendants may never
          // have been visited, so their server-only attributes are unknown to
          // the normal prop diff. Reusing that partially inspected tree can
          // preserve stale nodes/attributes. Commit one clean client tree and
          // replace the failed hydration boundary atomically instead.
          for (const child of outputChildren) commitStagedSubtree(child, context)
          removeNodeBatch(container, [...container.childNodes], context)
          appendNodeBatch(container, outputChildren)
          bindInitialTree(outputChildren, context)
        } else if (directInitialMount) {
          appendNodeBatch(container, outputChildren)
          bindInitialTree(outputChildren, context)
          lazyRowCleanup()
          lazyRowCleanup = installLazyRowActivation(container, context)
        } else {
          precaptureLayout(container.childNodes, context)
          snapshotMatchedGeometry()
          reconcileDomChildren(container, outputChildren, context)
        }
      }
      flushLayoutMotion(context)
      runCommitHooks()
      flushMatchedGeometry(container as ParentNode, context.activeTransaction?.animation, context.activeTransaction?.disablesAnimations === true)
      commitViewPass(true)
      for (const [parent, position] of scrollPositions) {
        // Writing an unchanged offset still dispatches scroll work in some
        // engines and schedules another lazy measurement; skip no-ops.
        if (parent.scrollTop !== position.top) parent.scrollTop = position.top
        if (parent.scrollLeft !== position.left) parent.scrollLeft = position.left
      }
      pruneLazyState()
      commitRefs()
      syncSubscriptions(dependencies, transaction => {
        requestRootUpdate(transaction, true)
      })
      updateGeometry()
      observeLazyItems()
      // Both operations inspect the same committed tree. Reuse the static
      // selector result instead of walking the mount twice on every pass.
      const lazyElements = context.lazyNodes.size > 0
        ? container.querySelectorAll<HTMLElement>("[data-mun-lazy]")
        : undefined
      observeLazyViewport(lazyElements)
      const changedLazyKeys = new Set<string>()
      if (refreshLazyRanges(changedLazyKeys, lazyElements)) requestLazyRangeUpdate(changedLazyKeys)
      context.stateAdopter = undefined
      hasMounted = true
      // A geometry/lazy measurement may have queued the next root pass while
      // this one was committing. Keep the force flag for that queued pass;
      // otherwise the top View could be reused and the changed range would
      // never be materialized.
      if (!scheduled) viewRuntime.forceAll = false
      context.activeTransaction = undefined
    }
    update()
    const stopHotUpdates = onHotUpdate(() => requestRootUpdate(undefined, true))
    return () => {
      if (stopped) return
      stopped = true
      stopHotUpdates()
      lazyRowCleanup()
      releaseMountRoot(container)
      let failed = false
      let failure: unknown
      const cleanup = (action: () => void) => {
        try { action() } catch (error) {
          if (!failed) { failed = true; failure = error }
        }
      }
      subscriptions.forEach(unsubscribe => cleanup(unsubscribe))
      subscriptions.clear()
      for (const key of [...viewRuntime.rootChildren]) cleanup(() => disposeBoundary(key))
      viewRuntime.rootChildren.clear()
      viewRuntime.rootNextChildren.clear()
      for (const boundary of viewRuntime.boundaries.values()) {
        boundary.subscriptions.forEach(unsubscribe => cleanup(unsubscribe))
        boundary.subscriptions.clear()
        discardOrderedTextRows(boundary)
      }
      viewRuntime.boundaries.clear()
      for (const key of [...viewRuntime.collections.keys()]) cleanup(() => disposeDomCollection(viewRuntime, key))
      viewRuntime.collections.clear()
      viewRuntime.collectionKeysByOwner.clear()
      clearLayoutCaptures(viewRuntime)
      for (const playback of [...viewRuntime.exitTransitions.values()]) cleanup(playback.cancel)
      viewRuntime.exitTransitions.clear()
      cleanup(() => viewRuntime.transitionLayer?.remove())
      viewRuntime.transitionLayer = undefined
      activeRefs.forEach(references => references.forEach(detach => cleanup(detach)))
      activeRefs.clear()
      cleanup(() => scene.commit())
      cleanup(() => lazyItemObserver?.disconnect())
      lazyItemObserver = undefined
      observedLazyItems.clear()
      lazyViewportCleanups.forEach(action => cleanup(action))
      lazyViewportCleanups.length = 0
      cleanup(() => geometryProbe.remove())
      cleanup(() => geometryObserver?.disconnect())
      observedGeometryReaders.clear()
      for (const child of [...container.childNodes]) cleanup(() => releaseDomSubtree(child, context))
      cleanup(() => (container as Element & { replaceChildren(...nodes: Node[]): void }).replaceChildren())
      if (failed) throw failure
    }
  }

  const renderHTML = htmlRenderer()
  const update = () => {
    if (stopped) return
    scheduled = false
    const dependencies = new Set<StateRef<unknown>>()
    const renderTransaction = hostTransaction(pendingTransaction)
    pendingTransaction = undefined
    const html = withRenderTransaction(renderTransaction, () => collectStateReads(() => renderHTML(value), dependency => dependencies.add(dependency)))
    container.innerHTML = html
    syncSubscriptions(dependencies, transaction => {
      pendingTransaction = hostTransaction(transaction)
      if (scheduled || stopped) return
      scheduled = true
      queueMicrotask(update)
    })
  }
  update()
  return () => {
    if (stopped) return
    stopped = true
    subscriptions.forEach(unsubscribe => unsubscribe())
    subscriptions.clear()
    if (container.innerHTML) container.innerHTML = ""
  }
}
