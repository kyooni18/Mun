// Split from dom.ts without behavior change.
import { clearDomEvents, patchDomProps, synchronizeDomSelectValue } from "./props.js"
import { disposeContinuousCorners } from "./continuous-corners.js"
import { disposeTextLayout, noteAuthoredText } from "./text-layout.js"
import { disposeVisualEffects } from "./visual-effects.js"
import { disposeBuiltinControls } from "./controls.js"
import { disposeAccessibilityElement } from "./accessibility.js"
import { cancelDomAnimations } from "./motion.js"
import { domContentContainer, type DomRenderContext } from "./shared.js"
import { disposeFocusScope } from "./focus.js"
import { disposeWebPresentation } from "./presentation.js"
import { contentTransitions, loadedContentTransitions } from "./content-transition-loader.js"
import { disposeGPUIslandCanvas } from "./gpu-island-registry.js"
import { resolveMotionState, resolveContentTransitionState, contentAttributeMotionPolicy, intrinsicAttributeMotionPolicy, commitResolvedMotionState, beforeLayoutBox, captureLayoutNeighborhood, captureLayoutChildren, precaptureLayout, withContentAnimation } from "./dom-motion.js"
import { runtimeFor, bindCandidateNode, commitStagedSubtree, canExitWithTransition, beginExitTransition, removeDomNode, bindInsertedSubtree } from "./dom.js"


export function nodeKey(node: Node, context: DomRenderContext): string | number | undefined {
  return context.domKeys.get(node)
}

/**
 * A local boundary pass re-renders one View in place; it cannot change the identity its
 * parent gave the View's root nodes. Those keys come from the parent pass (a ForEach item
 * key, or `[branch, index]` when a keyed conditional branch spans several rows), and the
 * local pass can recompute them differently: a lone row in a keyed branch gets the plain
 * branch key. A keyed parent would then read the row as new, insert it, and remove the
 * live element, dropping hover, focus and any click whose press and release straddled
 * the swap. Roots that line up one-to-one keep the key they already have.
 */
export function inheritBoundaryRootKeys(current: readonly Node[], next: readonly Node[], context: DomRenderContext): void {
  if (current.length !== next.length) return
  for (let index = 0; index < current.length; index += 1) {
    const key = nodeKey(current[index], context)
    if (key !== undefined) context.domKeys.set(next[index], key)
  }
}

export function rangeHasDomKeys(parent: Node, next: ArrayLike<Node>, context: DomRenderContext): boolean {
  if (!context.hasDomKeys) return false
  if (context.keyedParents.has(parent)) return true
  for (let index = 0; index < next.length; index += 1) {
    if (nodeKey(next[index], context) === undefined) continue
    context.keyedParents.add(parent)
    return true
  }
  return false
}

export function longestIncreasingSubsequenceIndices(values: readonly number[]): Set<number> {
  if (values.length === 0) return new Set()
  const predecessors = new Array<number>(values.length).fill(-1)
  const tails: number[] = []
  for (let index = 0; index < values.length; index += 1) {
    let low = 0
    let high = tails.length
    while (low < high) {
      const middle = (low + high) >>> 1
      if (values[tails[middle]] < values[index]) low = middle + 1
      else high = middle
    }
    if (low > 0) predecessors[index] = tails[low - 1]
    tails[low] = index
  }
  const indices = new Set<number>()
  let cursor = tails[tails.length - 1]
  while (cursor !== undefined && cursor >= 0) {
    indices.add(cursor)
    cursor = predecessors[cursor]
  }
  return indices
}

export function appendNodeBatch(parent: Node, nodes: readonly Node[]): void {
  if (nodes.length === 0) return
  const append = (parent as Node & { append?: (...nodes: Node[]) => void }).append
  if (typeof append === "function") {
    const chunkSize = 4096
    for (let index = 0; index < nodes.length; index += chunkSize) {
      append.call(parent, ...nodes.slice(index, index + chunkSize))
    }
    return
  }
  const fragment = parent.ownerDocument?.createDocumentFragment()
  if (!fragment) {
    for (const node of nodes) parent.appendChild(node)
    return
  }
  for (const node of nodes) fragment.appendChild(node)
  parent.appendChild(fragment)
}

export function removeNodeBatch(parent: Node, nodes: readonly Node[], context: DomRenderContext): void {
  if (nodes.length === 0) return
  // Preserve the fast all-at-once path for the overwhelmingly common case.
  // Lifecycle transitions opt individual nodes out of synchronous removal.
  if (!nodes.some(node => canExitWithTransition(node, context))) {
    for (const node of nodes) releaseDomSubtree(node, context)
    const current = parent.childNodes
    let coversParent = current.length === nodes.length
    if (coversParent) {
      for (let index = 0; index < nodes.length; index += 1) {
        if (current[index] !== nodes[index]) {
          coversParent = false
          break
        }
      }
    }
    const replaceChildren = (parent as Node & { replaceChildren?: (...nodes: Node[]) => void }).replaceChildren
    if (coversParent && typeof replaceChildren === "function") {
      replaceChildren.call(parent)
      return
    }
    for (const node of nodes) if (node.parentNode === parent) parent.removeChild(node)
    return
  }
  for (const node of nodes) removeDomNode(parent, node, context)
}

export function reconcileTailAppend(
  parent: Node,
  currentChildren: readonly Node[],
  nextChildren: readonly Node[],
  context: DomRenderContext,
): boolean {
  if (currentChildren.length === 0 || nextChildren.length <= currentChildren.length) return false
  const runtime = runtimeFor(context)
  const currentKeys = new Set<string | number>()
  for (let index = 0; index < currentChildren.length; index += 1) {
    const current = currentChildren[index]
    const next = nextChildren[index]
    const currentKey = nodeKey(current, context)
    const nextKey = nodeKey(next, context)
    const reusable = runtime?.reuseCandidates.get(next)
    if (currentKey !== undefined) currentKeys.add(currentKey)
    if (reusable && reusable !== current) return false
    if ((currentKey !== undefined || nextKey !== undefined) && currentKey !== nextKey) return false
  }
  for (let index = currentChildren.length; index < nextChildren.length; index += 1) {
    const next = nextChildren[index]
    const reusable = runtime?.reuseCandidates.get(next)
    if (reusable?.parentNode) return false
    const key = nodeKey(next, context)
    if (key !== undefined && currentKeys.has(key)) return false
  }
  for (let index = 0; index < currentChildren.length; index += 1) {
    reconcileDomNode(parent, currentChildren[index], nextChildren[index], context)
  }
  const additions = nextChildren.slice(currentChildren.length)
  for (const addition of additions) commitStagedSubtree(addition, context)
  appendNodeBatch(parent, additions)
  for (const addition of additions) bindInsertedSubtree(addition, context)
  return true
}

export function reconcilePureKeyedPermutation(
  parent: Node,
  currentChildren: readonly Node[],
  nextChildren: readonly Node[],
  context: DomRenderContext,
): boolean {
  if (currentChildren.length < 2 || currentChildren.length !== nextChildren.length) return false
  const runtime = runtimeFor(context)
  const keyed = new Map<string | number, Node>()
  const oldIndex = new Map<Node, number>()
  for (let index = 0; index < currentChildren.length; index += 1) {
    const child = currentChildren[index]
    const key = nodeKey(child, context)
    if (key === undefined || keyed.has(key)) return false
    keyed.set(key, child)
    oldIndex.set(child, index)
  }
  const desired: Node[] = []
  const indices: number[] = []
  const seen = new Set<string | number>()
  let alreadyOrdered = true
  let strictlyDescending = true
  for (const next of nextChildren) {
    const key = nodeKey(next, context)
    if (key === undefined || seen.has(key)) return false
    seen.add(key)
    const live = runtime?.reuseCandidates.get(next) ?? keyed.get(key)
    if (!live || live.parentNode !== parent || nodeKey(live, context) !== key) return false
    const index = oldIndex.get(live)
    if (index === undefined) return false
    if (index !== desired.length) alreadyOrdered = false
    if (indices.length > 0 && index >= indices[indices.length - 1]) strictlyDescending = false
    desired.push(live)
    indices.push(index)
  }

  for (let index = 0; index < nextChildren.length; index += 1) {
    reconcileDomNode(parent, desired[index], nextChildren[index], context)
  }
  if (alreadyOrdered) return true

  // A full reverse is common in tables and feeds. Computing an LIS only tells
  // us that every node but one must move, so batch the permutation directly.
  if (strictlyDescending) {
    appendNodeBatch(parent, desired)
    return true
  }

  const stable = longestIncreasingSubsequenceIndices(indices)
  const moveCount = desired.length - stable.size

  // When most rows move, repeatedly editing the live child list can become
  // quadratic in DOM implementations. Move the permutation through a detached
  // fragment so style/layout work is deferred until a single final insertion.
  if (desired.length >= 64 && moveCount * 2 >= desired.length) {
    appendNodeBatch(parent, desired)
    return true
  }

  // Otherwise keep the LIS in place and move only the minimal set of nodes.
  for (let index = desired.length - 1; index >= 0; index -= 1) {
    if (stable.has(index)) continue
    const anchor = index + 1 < desired.length ? desired[index + 1] : null
    if (desired[index].nextSibling !== anchor) parent.insertBefore(desired[index], anchor)
  }
  return true
}

/** Live nodes an incoming candidate subtree will move into place in bindInsertedSubtree(). */
export function reusedLiveNodes(candidate: Node, context: DomRenderContext): Set<Node> | undefined {
  const runtime = runtimeFor(context)
  if (!runtime) return undefined
  let retained: Set<Node> | undefined
  const visit = (node: Node): void => {
    const reusable = runtime.reuseCandidates.get(node)
    if (reusable && reusable !== node) {
      (retained ??= new Set()).add(reusable)
      return
    }
    const content = node.nodeType === 1 ? domContentContainer(node as Element) : node
    for (let child = content.firstChild; child; child = child.nextSibling) visit(child)
  }
  visit(candidate)
  return retained
}

export function releaseDomSubtree(node: Node, context: DomRenderContext, retained?: ReadonlySet<Node>): void {
  // A live View carried into a replacement ancestor keeps its listeners,
  // refs and animations; only the nodes that actually leave are released.
  if (retained?.has(node)) return
  const runtime = runtimeFor(context)
  if (runtime?.stagedReuses.has(node)) return
  const compiledRoot = runtime?.compiledTemplateRoots.get(node)
  if (compiledRoot) runtime?.compiledTemplates.delete(compiledRoot.key)
  if (node.nodeType === 1) {
    const element = node as Element
    if (element.localName === "canvas") disposeGPUIslandCanvas(element as HTMLCanvasElement)
    context.refElements.delete(element)
    if (element.hasAttribute("data-mun-presentation")) disposeWebPresentation(element as HTMLElement)
    loadedContentTransitions()?.cancelWebContentTransition(element)
    cancelDomAnimations(element)
    disposeContinuousCorners(element)
    disposeTextLayout(element)
    disposeVisualEffects(element)
    disposeBuiltinControls(element)
    disposeAccessibilityElement(element)
    disposeFocusScope(element)
    if (context.eventTargetCount > 0) clearDomEvents(element, context)
    for (let child = domContentContainer(element).firstChild; child; child = child.nextSibling) releaseDomSubtree(child, context, retained)
    return
  }
  for (let child = node.firstChild; child; child = child.nextSibling) releaseDomSubtree(child, context, retained)
}

export function replaceDomNode(parent: Node, current: Node, next: Node, context: DomRenderContext): Node {
  const anchor = current.nextSibling
  const exiting = beginExitTransition(parent, current, context)
  if (!exiting) releaseDomSubtree(current, context, reusedLiveNodes(next, context))
  commitStagedSubtree(next, context)
  if (exiting) parent.insertBefore(next, anchor)
  else parent.replaceChild(next, current)
  bindInsertedSubtree(next, context)
  return next
}

/**
 * An element marked `data-mun-host` hands its children to imperative code
 * (a canvas, an SVG scene, a map): updates patch the element itself but
 * never touch what lives inside it. It is SwiftUI's UIViewRepresentable seam.
 */
export function isImperativeHost(node: Node): boolean {
  return node.nodeType === 1 && (node as Element).hasAttribute("data-mun-host")
}

export function reconcileDomChildren(parent: Node, nextChildren: ArrayLike<Node>, context: DomRenderContext): void {
  if (isImperativeHost(parent)) return
  const currentNodes = parent.childNodes
  const keyedChildren = rangeHasDomKeys(parent, nextChildren, context)
  if (currentNodes.length !== nextChildren.length || keyedChildren) captureLayoutChildren(parent, undefined, context)
  if (nextChildren.length === 0) {
    if (currentNodes.length > 0) removeNodeBatch(parent, [...currentNodes], context)
    return
  }
  if (currentNodes.length === 0) {
    const additions = Array.from(nextChildren)
    for (const addition of additions) commitStagedSubtree(addition, context)
    appendNodeBatch(parent, additions)
    for (const addition of additions) bindInsertedSubtree(addition, context)
    return
  }
  // Keyed reconciliation is a property of this sibling range, not of the
  // entire mount. A single keyed ForEach elsewhere must not force every
  // unrelated subtree through WeakMap probes and keyed bookkeeping forever.
  if (!keyedChildren && currentNodes.length === nextChildren.length) {
    // nextChildren is often a live NodeList owned by a detached candidate. If
    // a replacement moves one of those nodes into the live tree, that list
    // shrinks immediately and a direct loop can skip later siblings. Only
    // the candidate side needs a snapshot; replacements keep live length.
    const nextSnapshot = Array.from(nextChildren)
    for (let index = 0; index < nextSnapshot.length; index += 1) {
      reconcileDomNode(parent, currentNodes[index], nextSnapshot[index], context)
    }
    return
  }
  const currentChildren = [...currentNodes]
  const nextArray = Array.from(nextChildren)
  if (reconcileTailAppend(parent, currentChildren, nextArray, context)) return
  if (reconcilePureKeyedPermutation(parent, currentChildren, nextArray, context)) return
  const runtime = runtimeFor(context)
  // Sibling Views of one type can share a key (the same conditional branch
  // in each instance), so every key holds its nodes in order and the n-th
  // candidate with a key claims the n-th live node with it.
  const keyed = new Map<string | number, Node[]>()
  const used = new Set<Node>()
  for (const child of currentChildren) {
    const key = nodeKey(child, context)
    if (key === undefined) continue
    const nodes = keyed.get(key)
    if (nodes) nodes.push(child)
    else keyed.set(key, [child])
  }
  const claimKeyed = (key: string | number): Node | undefined => {
    const nodes = keyed.get(key)
    while (nodes && nodes.length > 0) {
      const node = nodes.shift()!
      if (!used.has(node) && !reserved.has(node)) return node
    }
    return undefined
  }
  // A reuse candidate already names its live node. Keep that node out of the
  // positional pool, or an unkeyed sibling claims it first and both are lost.
  const reserved = new Set<Node>()
  for (const next of nextArray) {
    const reusable = runtime?.reuseCandidates.get(next)
    if (reusable?.parentNode === parent) reserved.add(reusable)
  }
  const unkeyed = currentChildren.filter(child => nodeKey(child, context) === undefined && !reserved.has(child))
  let nextUnkeyed = 0

  // Match every candidate to a live node first, so the order can be fixed
  // with the minimum number of moves: nodes on the longest increasing run of
  // old positions stay put and only the rest are moved. Moving each misplaced
  // node against parent.childNodes[index] relocated O(n) nodes for a single
  // insertion near the front of a keyed range.
  const matched = new Array<Node | undefined>(nextArray.length)
  for (let index = 0; index < nextArray.length; index += 1) {
    const next = nextArray[index]
    const key = nodeKey(next, context)
    const reusable = runtime?.reuseCandidates.get(next)
    const current = reusable && reusable.parentNode ? reusable : key === undefined ? unkeyed[nextUnkeyed++] : claimKeyed(key)
    // A duplicate key must not claim the same live node twice.
    if (current && !used.has(current)) {
      used.add(current)
      matched[index] = current
    }
  }
  placeMatchedChildren(parent, currentChildren, nextArray, matched, null, context)

  const unused: Node[] = []
  for (const child of currentChildren) {
    if (!used.has(child) && child.parentNode === parent) unused.push(child)
  }
  removeNodeBatch(parent, unused, context)
}

/**
 * Orders `matched` live nodes (or newly inserted candidates where nothing
 * matched) before `end`, moving only nodes outside the longest increasing
 * subsequence of their previous positions. Insertion, binding and
 * reconciliation still run in candidate order. Returns the live nodes.
 */
export function placeMatchedChildren(
  parent: Node,
  previousOrder: readonly Node[],
  nextArray: readonly Node[],
  matched: Array<Node | undefined>,
  end: Node | null,
  context: DomRenderContext,
): Node[] {
  const oldIndex = new Map<Node, number>()
  for (let index = 0; index < previousOrder.length; index += 1) oldIndex.set(previousOrder[index], index)
  const sequence: number[] = []
  const sequenceSlots: number[] = []
  for (let index = 0; index < matched.length; index += 1) {
    const live = matched[index]
    const previous = live && live.parentNode === parent ? oldIndex.get(live) : undefined
    if (previous === undefined) continue
    sequence.push(previous)
    sequenceSlots.push(index)
  }
  const stable = new Set<number>()
  for (const position of longestIncreasingSubsequenceIndices(sequence)) stable.add(sequenceSlots[position])

  let anchor: Node | null = end
  for (let index = matched.length - 1; index >= 0; index -= 1) {
    const live = matched[index]
    if (!live) {
      const next = nextArray[index]
      commitStagedSubtree(next, context)
      parent.insertBefore(next, anchor)
      anchor = next
      continue
    }
    if (!stable.has(index) && (live.parentNode !== parent || live.nextSibling !== anchor)) parent.insertBefore(live, anchor)
    anchor = live
  }

  const liveNodes = new Array<Node>(matched.length)
  for (let index = 0; index < matched.length; index += 1) {
    const live = matched[index]
    if (!live) {
      bindInsertedSubtree(nextArray[index], context)
      liveNodes[index] = nextArray[index]
    } else {
      liveNodes[index] = reconcileDomNode(parent, live, nextArray[index], context)
    }
  }
  return liveNodes
}

export function reconcileDomNode(parent: Node, current: Node, next: Node, context: DomRenderContext): Node {
  if (context.rowMemos.delete(current)) context.rowMemoGeneration += 1
  const runtime = runtimeFor(context)
  const stagedReuse = runtime?.reuseCandidates.get(next)
  if (stagedReuse === current && next.nodeType === 8) {
    const resolvedMotion = current.nodeType === 1 ? resolveMotionState(current as Element, next, context) : undefined
    if (current.nodeType === 1) captureLayoutNeighborhood(current as Element, resolvedMotion?.layoutAnimation, context)
    if (runtime?.reuseCandidateBaseProps.has(next) && current.nodeType === 1) {
      patchDomProps(current as Element, runtime.reuseCandidateBaseProps.get(next) ?? undefined, context, resolvedMotion?.policy)
    }
    withContentAnimation(resolvedMotion?.contentAnimation, context, () => runtime?.compiledTemplatePatches.get(next)?.())
    bindCandidateNode(next, current, context)
    if (current.nodeType === 1 && resolvedMotion) commitResolvedMotionState(current as Element, resolvedMotion, context)
    return current
  }
  if (current.nodeType !== next.nodeType) return replaceDomNode(parent, current, next, context)
  if (current.nodeType === 3 && next.nodeType === 3) {
    noteAuthoredText(current, next.nodeValue)
    if (current.nodeValue !== next.nodeValue) {
      const host = current.parentElement
      const contentState = host ? runtime?.contentTransitionStates.get(host) : undefined
      const before = host && contentState ? beforeLayoutBox(host, context) : undefined
      const previousText = current.nodeValue ?? ""
      if (host) captureLayoutNeighborhood(host, undefined, context)
      current.nodeValue = next.nodeValue
      if (host && contentState) {
        contentTransitions()?.playWebTextContentTransition(host, previousText, next.nodeValue ?? "", contentState.transition, contentState.animation, before)
      }
    }
    bindCandidateNode(next, current, context)
    return current
  }
  if (current.nodeType !== 1 || next.nodeType !== 1) return current
  const currentElement = current as Element
  const nextElement = next as Element
  if (currentElement.namespaceURI !== nextElement.namespaceURI || currentElement.tagName !== nextElement.tagName) {
    return replaceDomNode(parent, current, next, context)
  }
  const reusable = runtimeFor(context)?.reuseCandidates.get(next)
  const lazyKey = context.lazyKeys.get(nextElement)
  if (lazyKey) context.lazyKeys.set(currentElement, lazyKey)
  const geometryKey = context.geometryKeys.get(nextElement)
  if (geometryKey !== undefined) {
    context.geometryKeys.set(currentElement, geometryKey)
    if ((currentElement as HTMLElement).dataset.munGeometry !== geometryKey) (currentElement as HTMLElement).dataset.munGeometry = geometryKey
  }
  const lazyItem = context.lazyItemMetadata.get(nextElement)
  if (lazyItem) {
    // Row wrappers carry their slot outside the prop diff. A reused wrapper
    // must take the candidate's slot, or its measurements land on the index
    // it rendered in an earlier pass.
    context.lazyItemMetadata.set(currentElement, lazyItem)
    const index = String(lazyItem.index)
    if (currentElement.getAttribute("data-mun-lazy-index") !== index) currentElement.setAttribute("data-mun-lazy-index", index)
  }
  const resolvedMotion = resolveMotionState(currentElement, nextElement, context)
  const resolvedContentTransition = resolveContentTransitionState(currentElement, nextElement, context)
  const symbolPlan = resolvedContentTransition
    ? contentTransitions()?.prepareWebSymbolContentTransition(
        currentElement,
        nextElement,
        resolvedContentTransition.transition,
        resolvedContentTransition.animation,
        element => context.domProps.get(element),
      )
    : undefined
  captureLayoutNeighborhood(currentElement, resolvedMotion.layoutAnimation, context)
  // The descendants' boxes must predate every write below, their parent's included.
  if (resolvedMotion.contentAnimation && reusable !== current) {
    withContentAnimation(resolvedMotion.contentAnimation, context, () => precaptureLayout(domContentContainer(currentElement).childNodes, context))
  }
  const preserveExternalChildren =
    context.domProps.get(currentElement)?.["data-mun-unmanaged"] === "true" &&
    context.domProps.get(nextElement)?.["data-mun-unmanaged"] === "true" &&
    domContentContainer(nextElement).firstChild === null
  if (context.domProps.get(nextElement)?.unsafeHTML != null && context.domProps.get(currentElement)?.unsafeHTML == null) {
    // innerHTML replaces managed descendants without going through reconciliation.
    // Release their listeners and resources first, even if their serialization
    // happens to equal the incoming markup.
    const content = domContentContainer(currentElement)
    for (const child of [...content.childNodes]) releaseDomSubtree(child, context)
    while (content.firstChild) content.removeChild(content.firstChild)
  }
  patchDomProps(
    currentElement,
    context.domProps.get(nextElement),
    context,
    resolvedMotion.policy,
    contentAttributeMotionPolicy(currentElement, context) ?? intrinsicAttributeMotionPolicy(currentElement, resolvedMotion),
  )
  const nextKey = nodeKey(nextElement, context)
  if (nextKey !== undefined) {
    context.hasDomKeys = true
    context.domKeys.set(currentElement, nextKey)
    if (currentElement.parentNode) context.keyedParents.add(currentElement.parentNode)
  }
  else if (nodeKey(currentElement, context) !== undefined) context.domKeys.delete(currentElement)
  bindCandidateNode(next, current, context)
  commitResolvedMotionState(currentElement, resolvedMotion, context)
  if (resolvedContentTransition && runtime) runtime.contentTransitionStates.set(currentElement, resolvedContentTransition)
  if (reusable === current) withContentAnimation(resolvedMotion.contentAnimation, context, () => runtime?.compiledTemplatePatches.get(next)?.())
  if (reusable !== current && !preserveExternalChildren && context.domProps.get(nextElement)?.unsafeHTML == null) {
    const currentContent = domContentContainer(currentElement)
    const nextContent = domContentContainer(nextElement)
    const currentChildren = currentContent.childNodes
    const nextChildren = nextContent.childNodes
    if (currentChildren.length === 1 && nextChildren.length === 1 && currentChildren[0].nodeType === 3 && nextChildren[0].nodeType === 3) {
      const currentText = currentChildren[0]
      const nextText = nextChildren[0]
      noteAuthoredText(currentText, nextText.nodeValue)
      if (currentText.nodeValue !== nextText.nodeValue) {
        const contentState = runtime?.contentTransitionStates.get(currentElement)
        const before = contentState ? beforeLayoutBox(currentElement, context) : undefined
        const previousText = currentText.nodeValue ?? ""
        captureLayoutNeighborhood(currentElement, resolvedMotion.layoutAnimation, context)
        currentText.nodeValue = nextText.nodeValue
        if (contentState) {
          contentTransitions()?.playWebTextContentTransition(currentElement, previousText, nextText.nodeValue ?? "", contentState.transition, contentState.animation, before)
        }
      }
      bindCandidateNode(nextText, currentText, context)
    } else if (currentChildren.length !== 0 || nextChildren.length !== 0) {
      withContentAnimation(resolvedMotion.contentAnimation, context, () => reconcileDomChildren(currentContent, nextChildren, context))
    }
  }
  symbolPlan?.complete()
  synchronizeDomSelectValue(currentElement, context.domProps.get(nextElement))
  return current
}

export function reconcileDomRange(parent: Node, currentNodes: readonly Node[], nextNodes: readonly Node[], context: DomRenderContext): Node[] {
  const current = currentNodes.filter(node => node.parentNode === parent)
  const keyedRange = rangeHasDomKeys(parent, nextNodes, context)
  if (current.length !== nextNodes.length || keyedRange) captureLayoutChildren(parent, undefined, context)
  if (current.length === 0) {
    for (const next of nextNodes) commitStagedSubtree(next, context)
    appendNodeBatch(parent, nextNodes)
    for (const next of nextNodes) bindInsertedSubtree(next, context)
    return [...nextNodes]
  }
  if (nextNodes.length === 0) {
    removeNodeBatch(parent, current, context)
    return []
  }
  if (!keyedRange && current.length === nextNodes.length) {
    const liveNodes = new Array<Node>(nextNodes.length)
    for (let index = 0; index < nextNodes.length; index += 1) {
      liveNodes[index] = reconcileDomNode(parent, current[index], nextNodes[index], context)
    }
    return liveNodes
  }
  const after = current[current.length - 1].nextSibling
  const keyed = new Map<string | number, Node>()
  const used = new Set<Node>()
  const unkeyed = current.filter(node => nodeKey(node, context) === undefined)
  for (const node of current) {
    const key = nodeKey(node, context)
    if (key !== undefined) keyed.set(key, node)
  }
  let unkeyedIndex = 0
  const runtime = runtimeFor(context)
  const matched = new Array<Node | undefined>(nextNodes.length)
  for (let index = 0; index < nextNodes.length; index += 1) {
    const next = nextNodes[index]
    const reusable = runtime?.reuseCandidates.get(next)
    const key = nodeKey(next, context)
    const live = reusable && reusable.parentNode ? reusable : key === undefined ? unkeyed[unkeyedIndex++] : keyed.get(key)
    if (live && !used.has(live)) {
      used.add(live)
      matched[index] = live
    }
  }
  const liveNodes = placeMatchedChildren(parent, current, nextNodes, matched, after, context)
  const unused: Node[] = []
  for (const node of current) {
    if (!used.has(node) && node.parentNode === parent) unused.push(node)
  }
  removeNodeBatch(parent, unused, context)
  return liveNodes
}
