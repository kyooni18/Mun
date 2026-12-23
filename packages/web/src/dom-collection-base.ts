import { collectStateReads, isStateRef, subscribeState, viewIdentityKey, type StateRef } from "@mun-ui/core/compat"
import { reactiveIdentity, type KeyedCollectionViewNode } from "@mun-ui/core/internal/runtime"
import type { DomCollectionInstance, DomViewRuntime } from "./dom.js"
import { flushLayoutMotion } from "./dom-motion.js"
import { appendNodeBatch, longestIncreasingSubsequenceIndices } from "./dom-reconcile.js"
import { collectionsFeature } from "./features.js"
import { isEventPropName, type DomRenderContext } from "./shared.js"

/**
 * What the renderer needs of keyed collections in every app: reading a View
 * graph without running accessors, and following a collection's State. The
 * code that patches rows directly is the `collections` feature.
 */

export const directKeyedPatchUnsafeProps = new Set([
  "ref",
  "unsafeHTML",
  "innerHTML",
  "outerHTML",
  "textContent",
  "innerText",
  "dangerouslySetInnerHTML",
])

export function safeGraphArrayValues(value: unknown): readonly unknown[] | undefined {
  try {
    if (!Array.isArray(value)) return undefined
    const length = Object.getOwnPropertyDescriptor(value, "length")
    if (!length || !("value" in length) || !Number.isSafeInteger(length.value) || length.value < 0) return []
    const snapshot = new Array<unknown>(length.value)
    for (let index = 0; index < length.value; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, index)
      snapshot[index] = descriptor && "value" in descriptor ? descriptor.value : undefined
    }
    return snapshot
  } catch {
    return undefined
  }
}

export function ownGraphDataValue(value: unknown, key: PropertyKey): unknown {
  if (!value || typeof value !== "object") return undefined
  try {
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    return descriptor && "value" in descriptor ? descriptor.value : undefined
  } catch {
    return undefined
  }
}

export function ownGraphKind(value: unknown): string | undefined {
  const kind = ownGraphDataValue(value, "kind")
  return typeof kind === "string" ? kind : undefined
}

export function directKeyedPatchPropsSafe(props: Record<string, unknown> | null, allowEvents = false, allowRefs = false): boolean {
  if (!props) return true
  try {
    for (const key of Reflect.ownKeys(props)) {
      if (typeof key !== "string") return false
      const descriptor = Object.getOwnPropertyDescriptor(props, key)
      if (!descriptor || !("value" in descriptor)) return false
      const value = descriptor.value
      if (key === "key" || key === "children") continue
      if (key === "ref") {
        if (allowRefs && (value === undefined || value === null || typeof value === "function" || typeof value === "object")) continue
        return false
      }
      if (key === "__proto__" || directKeyedPatchUnsafeProps.has(key)) return false
      if (key.startsWith("data-mun-")) return false
      if (key === "style") {
        if (!value || typeof value !== "object") {
          if (typeof value !== "string" && value !== undefined && value !== null) return false
          continue
        }
        for (const styleKey of Reflect.ownKeys(value)) {
          if (typeof styleKey !== "string" || styleKey === "__proto__") return false
          const styleDescriptor = Object.getOwnPropertyDescriptor(value, styleKey)
          if (!styleDescriptor || !("value" in styleDescriptor)) return false
          const item = styleDescriptor.value
          if (item !== undefined && item !== null && typeof item !== "string"
            && (typeof item !== "number" || !Number.isFinite(item))) return false
        }
        continue
      }
      if (isEventPropName(key)) {
        if (allowEvents && (value === undefined || value === null || typeof value === "function")) continue
        return false
      }
      const primitive = value === undefined || value === null || typeof value === "string" || typeof value === "boolean"
        || (typeof value === "number" && Number.isFinite(value))
      if (!primitive) return false
    }
    return true
  } catch {
    return false
  }
}

export function disposeDomCollection(runtime: DomViewRuntime, key: string): void {
  const instance = runtime.collections.get(key)
  if (!instance) return
  instance.indexedGuard?.observer.disconnect()
  instance.unsubscribe?.()
  runtime.collections.delete(key)
  const keys = runtime.collectionKeysByOwner.get(instance.ownerKey)
  keys?.delete(key)
  if (keys?.size === 0) runtime.collectionKeysByOwner.delete(instance.ownerKey)
}

export function discardDomCollections(runtime: DomViewRuntime, ownerKey: string): void {
  const keys = runtime.collectionKeysByOwner.get(ownerKey)
  if (!keys) return
  for (const key of [...keys]) disposeDomCollection(runtime, key)
}

export function registerDomCollection(runtime: DomViewRuntime, instance: DomCollectionInstance): void {
  disposeDomCollection(runtime, instance.key)
  runtime.collections.set(instance.key, instance)
  const keys = runtime.collectionKeysByOwner.get(instance.ownerKey) ?? new Set<string>()
  keys.add(instance.key)
  runtime.collectionKeysByOwner.set(instance.ownerKey, keys)
}

export function collectionSourceIdentity(node: KeyedCollectionViewNode): unknown {
  const source = isStateRef(node.source)
    ? collectStateReads(() => (node.source as StateRef<unknown>).value, () => undefined)
    : node.source
  return reactiveIdentity(source)
}

export function subscribeDomCollection(instance: DomCollectionInstance, context: DomRenderContext, runtime: DomViewRuntime): void {
  if (!isStateRef(instance.node.source) || !instance.node.compiled?.evaluateKey) return
  const source = instance.node.source as StateRef<unknown>
  instance.unsubscribe = subscribeState(source, (transaction, batch) => {
    if (runtime.collections.get(instance.key) !== instance) return
    instance.pendingTransaction = transaction
    instance.pendingMutations.push(...batch.mutations)
    if (instance.scheduled) return
    instance.scheduled = true
    queueMicrotask(() => {
      instance.scheduled = false
      if (runtime.collections.get(instance.key) !== instance) return
      const pending = instance.pendingMutations.splice(0)
      const renderTransaction = instance.pendingTransaction
      instance.pendingTransaction = undefined
      const parent = instance.order[0]?.element.parentNode
      const previousTransaction = context.activeTransaction
      context.activeTransaction = renderTransaction
      let patched = false
      try {
        if (parent) patched = collectionsFeature.runtime?.patchPendingCollection(instance, parent, pending, renderTransaction, context) ?? false
      } finally { context.activeTransaction = previousTransaction }
      if (patched) { flushLayoutMotion(context); return }
      runtime.invalidateBoundary?.(instance.ownerKey, renderTransaction, pending)
    })
  })
}

export function registerGenericStateCollection(
  node: KeyedCollectionViewNode,
  identity: readonly (string | number)[],
  ownerKey: string,
  context: DomRenderContext,
  runtime: DomViewRuntime,
): void {
  // Compiler-owned State collections normally stay entirely inside the direct
  // executor. Runtime values can still invalidate that proof (for example a
  // manually supplied descriptor returning an event prop). Keep the source
  // subscription even when rendering the row graph generically, otherwise the
  // compiler's parent-invalidation isolation would leave that fallback stale.
  if (!isStateRef(node.source) || !node.compiled?.evaluateKey) return
  const key = viewIdentityKey([...identity, "collection-executor"])
  const instance: DomCollectionInstance = {
    key,
    ownerKey,
    node,
    sourceIdentity: collectionSourceIdentity(node),
    rows: new Map(),
    order: [],
    rowsByItem: new Map(),
    actualKeys: new Set(),
    occurrenceCounts: new Map(),
    pendingMutations: [],
    scheduled: false,
  }
  registerDomCollection(runtime, instance)
  subscribeDomCollection(instance, context, runtime)
}

export function reorderKnownKeyedChildren(parent: Node, desired: readonly Node[], indices: readonly number[]): void {
  let alreadyOrdered = true
  let strictlyDescending = true
  for (let index = 0; index < indices.length; index += 1) {
    if (indices[index] !== index) alreadyOrdered = false
    if (index > 0 && indices[index] >= indices[index - 1]) strictlyDescending = false
  }
  if (alreadyOrdered) return
  if (strictlyDescending) {
    replaceFlatHostOrder(parent, desired)
    return
  }
  const stable = longestIncreasingSubsequenceIndices(indices)
  const moveCount = desired.length - stable.size
  if (desired.length >= 64 && moveCount * 2 >= desired.length) {
    replaceFlatHostOrder(parent, desired)
    return
  }
  for (let index = desired.length - 1; index >= 0; index -= 1) {
    if (stable.has(index)) continue
    const anchor = index + 1 < desired.length ? desired[index + 1] : null
    if (desired[index].nextSibling !== anchor) parent.insertBefore(desired[index], anchor)
  }
}

export function replaceFlatHostOrder(parent: Node, desired: readonly Node[]): void {
  const replaceChildren = (parent as Node & { replaceChildren?: (...nodes: Node[]) => void }).replaceChildren
  if (typeof replaceChildren !== "function") {
    appendNodeBatch(parent, desired)
    return
  }
  // These callers have already proven every row to be an ordinary direct host
  // with text-only content. Detach once, then reattach the same node objects.
  // Repeatedly moving attached siblings makes live NodeList implementations
  // quadratic; the two-phase move keeps identity/listeners while staying O(n).
  replaceChildren.call(parent)
  appendNodeBatch(parent, desired)
}
