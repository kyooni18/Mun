// Split from dom.ts without behavior change.
import { noteText } from "./preserved-spaces.js"
import { collectStateReads, isStateRef, subscribeState, viewIdentityKey, withRenderTransaction, type StateRef, type ViewGraphValue } from "@mun-ui/core/compat"
import { isOwnedElement, keyedCollectionChildKey, keyedCollectionEntryKey, keyedCollectionEntries, reactiveIdentity, type KeyedCollectionEntry, type KeyedCollectionViewNode, type StateMutation } from "@mun-ui/core/internal/runtime"
import { applyDomProps, patchDomProps } from "./props.js"
import { isEventPropName, domContentContainer, rawTextHtmlElements, voidHtmlElements, type DomRenderContext } from "./shared.js"
import { flushLayoutMotion } from "./dom-motion.js"
import { type DomViewBoundary, type DomCollectionRow, type DomCollectionInstance, compiledTextSlotValue, type DomViewRuntime, HTML_NS, type FlatKeyedHostRow, type FlatHostRow, type FlatHostPlan, type FlatKeyedHostPlan, createTaggedElement } from "./dom.js"
import { longestIncreasingSubsequenceIndices, appendNodeBatch, removeNodeBatch } from "./dom-reconcile.js"


export const directKeyedPatchUnsafeTags = new Set([
  ...rawTextHtmlElements,
  ...voidHtmlElements,
  "table", "caption", "colgroup", "col", "thead", "tbody", "tfoot", "tr", "td", "th",
  "select", "option", "optgroup", "textarea", "template", "svg", "math",
])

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

export function ordinaryDirectHostTag(type: unknown): type is string {
  return typeof type === "string" && !type.includes("-") && !directKeyedPatchUnsafeTags.has(type.toLowerCase())
}

export function flatKeyedHostRow(value: unknown, allowEvents = false, allowRefs = false): FlatKeyedHostRow | undefined {
  let content = value as ViewGraphValue
  let modifierKey: string | number | undefined
  if (ownGraphKind(content) === "modified") {
    const modifiers = safeGraphArrayValues(ownGraphDataValue(content, "modifiers"))
    if (!modifiers) return undefined
    for (const item of modifiers) {
      if (!item || typeof item !== "object") return undefined
      if (ownGraphDataValue(item, "name") !== "keyed") return undefined
      const arguments_ = safeGraphArrayValues(ownGraphDataValue(item, "arguments"))
      const key = arguments_?.[0]
      if (typeof key !== "string" && typeof key !== "number") return undefined
      modifierKey = key
    }
    content = ownGraphDataValue(content, "content") as ViewGraphValue
  }
  if (ownGraphKind(content) !== "element") return undefined
  const type = ownGraphDataValue(content, "type")
  const propsValue = ownGraphDataValue(content, "props")
  const props = propsValue === null ? null : propsValue && typeof propsValue === "object"
    ? propsValue as Record<string, unknown>
    : undefined
  if (!ordinaryDirectHostTag(type) || props === undefined || !directKeyedPatchPropsSafe(props, allowEvents, allowRefs)) return undefined
  const children = safeGraphArrayValues(ownGraphDataValue(content, "children"))
  if (!children || children.length !== 1) return undefined
  const text = compiledTextSlotValue(children[0])
  if (!text.ok) return undefined
  const propKey = props ? ownGraphDataValue(props, "key") : undefined
  const key = modifierKey ?? (typeof propKey === "string" || typeof propKey === "number" ? propKey : undefined)
  if (key === undefined) return undefined
  return { key, type, props, text: text.value }
}

export function appendFlatKeyedHostRows(value: unknown, rows: FlatKeyedHostRow[], allowEvents = false, allowRefs = false): boolean {
  const array = safeGraphArrayValues(value)
  if (array) {
    for (const item of array) if (!appendFlatKeyedHostRows(item, rows, allowEvents, allowRefs)) return false
    return true
  }
  if (ownGraphKind(value) === "fragment") {
    const children = safeGraphArrayValues(ownGraphDataValue(value, "children"))
    if (!children) return false
    for (const child of children) if (!appendFlatKeyedHostRows(child, rows, allowEvents, allowRefs)) return false
    return true
  }
  const row = flatKeyedHostRow(value, allowEvents, allowRefs)
  if (!row) return false
  rows.push(row)
  return true
}

export function flatHostRow(value: unknown): FlatHostRow | undefined {
  if (ownGraphKind(value) !== "element") return undefined
  const type = ownGraphDataValue(value, "type")
  const propsValue = ownGraphDataValue(value, "props")
  const props = propsValue === null ? null : propsValue && typeof propsValue === "object"
    ? propsValue as Record<string, unknown>
    : undefined
  if (!ordinaryDirectHostTag(type) || props === undefined || !directKeyedPatchPropsSafe(props, true, true)) return undefined
  const propKey = props ? ownGraphDataValue(props, "key") : undefined
  if (typeof propKey === "string" || typeof propKey === "number") return undefined
  const children = safeGraphArrayValues(ownGraphDataValue(value, "children"))
  if (!children || children.length !== 1) return undefined
  const text = compiledTextSlotValue(children[0])
  if (!text.ok) return undefined
  return { type, props, text: text.value }
}

export function appendFlatHostRows(value: unknown, rows: FlatHostRow[]): boolean {
  const array = safeGraphArrayValues(value)
  if (array) {
    for (const item of array) if (!appendFlatHostRows(item, rows)) return false
    return true
  }
  if (ownGraphKind(value) === "fragment") {
    const children = safeGraphArrayValues(ownGraphDataValue(value, "children"))
    if (!children) return false
    for (const child of children) if (!appendFlatHostRows(child, rows)) return false
    return true
  }
  const row = flatHostRow(value)
  if (!row) return false
  rows.push(row)
  return true
}

export function flatHostPlan(value: ViewGraphValue): FlatHostPlan | undefined {
  if (ownGraphKind(value) !== "element") return undefined
  const type = ownGraphDataValue(value, "type")
  const propsValue = ownGraphDataValue(value, "props")
  const props = propsValue === null ? null : propsValue && typeof propsValue === "object"
    ? propsValue as Record<string, unknown>
    : undefined
  if (!ordinaryDirectHostTag(type) || props === undefined || !directKeyedPatchPropsSafe(props, true, true)) return undefined
  const children = safeGraphArrayValues(ownGraphDataValue(value, "children"))
  if (!children) return undefined
  const rows: FlatHostRow[] = []
  for (const child of children) if (!appendFlatHostRows(child, rows)) return undefined
  return rows.length > 0 ? { rootType: type, rootProps: props, rows } : undefined
}

export function flatKeyedHostPlan(value: ViewGraphValue): FlatKeyedHostPlan | undefined {
  if (ownGraphKind(value) !== "element") return undefined
  const type = ownGraphDataValue(value, "type")
  const propsValue = ownGraphDataValue(value, "props")
  const props = propsValue === null ? null : propsValue && typeof propsValue === "object"
    ? propsValue as Record<string, unknown>
    : undefined
  if (!ordinaryDirectHostTag(type) || props === undefined || !directKeyedPatchPropsSafe(props, true, true)) return undefined
  const children = safeGraphArrayValues(ownGraphDataValue(value, "children"))
  if (!children) return undefined
  const rows: FlatKeyedHostRow[] = []
  for (const child of children) if (!appendFlatKeyedHostRows(child, rows, true, true)) return undefined
  if (rows.length === 0) return undefined
  const keys = new Set<string | number>()
  for (const row of rows) {
    if (keys.has(row.key)) return undefined
    keys.add(row.key)
  }
  return { rootType: type, rootProps: props, rows }
}

export interface FlatKeyedCollectionBoundaryPlan {
  readonly rootType: string
  readonly rootProps: Record<string, unknown> | null
  readonly collection: KeyedCollectionViewNode
}

export function flatKeyedCollectionBoundaryPlan(value: ViewGraphValue): FlatKeyedCollectionBoundaryPlan | undefined {
  if (ownGraphKind(value) !== "element") return undefined
  const type = ownGraphDataValue(value, "type")
  const propsValue = ownGraphDataValue(value, "props")
  const props = propsValue === null ? null : propsValue && typeof propsValue === "object"
    ? propsValue as Record<string, unknown>
    : undefined
  if (!ordinaryDirectHostTag(type) || props === undefined || !directKeyedPatchPropsSafe(props)) return undefined
  const children = safeGraphArrayValues(ownGraphDataValue(value, "children"))
  if (!children || children.length !== 1 || ownGraphKind(children[0]) !== "collection") return undefined
  return { rootType: type, rootProps: props, collection: children[0] as KeyedCollectionViewNode }
}

export function directCollectionHostRow(node: KeyedCollectionViewNode, entry: KeyedCollectionEntry): FlatKeyedHostRow | undefined {
  const expectedKey = keyedCollectionChildKey(entry.key, 0)
  const compiled = node.compiled
  if (compiled?.kind === "flat-text-host") {
    if (typeof compiled.hostType === "string" && typeof compiled.evaluateText === "function") {
      if (!ordinaryDirectHostTag(compiled.hostType)) return undefined
      let props: Record<string, unknown> | null
      if (compiled.staticProps === null) props = null
      else if (compiled.staticProps !== undefined) props = compiled.staticProps
      else if (compiled.evaluateProps) props = compiled.evaluateProps(entry.item, entry.index)
      else return undefined
      if (!directKeyedPatchPropsSafe(props)) return undefined
      const text = compiledTextSlotValue(compiled.evaluateText(entry.item, entry.index))
      if (!text.ok) return undefined
      return { key: expectedKey, type: compiled.hostType, props, text: text.value }
    }
    const evaluated = compiled.evaluate(entry.item, entry.index)
    if (!evaluated || typeof evaluated !== "object" || !ordinaryDirectHostTag(evaluated.type)
      || !directKeyedPatchPropsSafe(evaluated.props)) return undefined
    const text = compiledTextSlotValue(evaluated.text)
    if (!text.ok) return undefined
    return { key: expectedKey, type: evaluated.type, props: evaluated.props, text: text.value }
  }
  const row = flatKeyedHostRow(node.content(entry.item, entry.index, entry.key))
  return row?.key === expectedKey ? row : undefined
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

export function collectionEntries(node: KeyedCollectionViewNode, untrackedSource = false): readonly KeyedCollectionEntry[] {
  if (!untrackedSource || !node.readItems) return keyedCollectionEntries(node)
  const items = collectStateReads(() => node.readItems!(), () => undefined)
  return keyedCollectionEntries(node, items)
}

export function collectionSourceIdentity(node: KeyedCollectionViewNode): unknown {
  const source = isStateRef(node.source)
    ? collectStateReads(() => (node.source as StateRef<unknown>).value, () => undefined)
    : node.source
  return reactiveIdentity(source)
}

export function collectionRowItemIdentity(item: unknown): object | undefined {
  const identity = reactiveIdentity(item)
  return identity && typeof identity === "object" ? identity : undefined
}

export function indexCollectionOccurrences(rows: readonly DomCollectionRow[]): Map<string, number> {
  const result = new Map<string, number>()
  for (const row of rows) result.set(row.baseKey, Math.max(result.get(row.baseKey) ?? 0, row.occurrence + 1))
  return result
}

export function appendCollectionRowIndex(
  index: Map<object, DomCollectionRow | Set<DomCollectionRow>>,
  identity: object,
  row: DomCollectionRow,
): void {
  const existing = index.get(identity)
  if (!existing) {
    index.set(identity, row)
    return
  }
  if (existing instanceof Set) {
    existing.add(row)
    return
  }
  if (existing !== row) index.set(identity, new Set([existing, row]))
}

export function removeCollectionRowIndex(
  index: Map<object, DomCollectionRow | Set<DomCollectionRow>>,
  identity: object,
  row: DomCollectionRow,
): void {
  const existing = index.get(identity)
  if (!existing) return
  if (!(existing instanceof Set)) {
    if (existing === row) index.delete(identity)
    return
  }
  existing.delete(row)
  if (existing.size === 0) index.delete(identity)
  else if (existing.size === 1) index.set(identity, existing.values().next().value!)
}

export function indexCollectionRowsByItem(rows: readonly DomCollectionRow[]): Map<object, DomCollectionRow | Set<DomCollectionRow>> {
  const result = new Map<object, DomCollectionRow | Set<DomCollectionRow>>()
  for (const row of rows) {
    const identity = collectionRowItemIdentity(row.item)
    if (!identity) continue
    appendCollectionRowIndex(result, identity, row)
  }
  return result
}

export function replaceIndexedCollectionRow(instance: DomCollectionInstance, previous: DomCollectionRow, next: DomCollectionRow): void {
  if (!instance.rowsByItemDirty) {
    const previousIdentity = collectionRowItemIdentity(previous.item)
    if (previousIdentity) removeCollectionRowIndex(instance.rowsByItem, previousIdentity, previous)
    const nextIdentity = collectionRowItemIdentity(next.item)
    if (nextIdentity) appendCollectionRowIndex(instance.rowsByItem, nextIdentity, next)
  }
  if (!instance.rowsDirty) instance.rows.set(next.entryKey, next)
  instance.order[next.index] = next
}

export function collectionRows(instance: DomCollectionInstance): Map<string, DomCollectionRow> {
  if (instance.rowsDirty) {
    instance.rows = new Map(instance.order.map(row => [row.entryKey, row] as const))
    instance.rowsDirty = false
  }
  return instance.rows
}

export function collectionRowsByItem(instance: DomCollectionInstance): Map<object, DomCollectionRow | Set<DomCollectionRow>> {
  if (instance.rowsByItemDirty) {
    instance.rowsByItem = indexCollectionRowsByItem(instance.order)
    instance.rowsByItemDirty = false
  }
  return instance.rowsByItem
}

export function ensureCollectionStructuralIndexes(instance: DomCollectionInstance): void {
  if (!instance.structuralIndexesDirty) return
  instance.actualKeys = new Set(instance.order.map(row => row.key))
  instance.occurrenceCounts = indexCollectionOccurrences(instance.order)
  instance.structuralIndexesDirty = false
}

export function collectionRawSourceArray(node: KeyedCollectionViewNode): readonly unknown[] | undefined {
  if (!isStateRef(node.source)) return undefined
  const current = collectStateReads(() => (node.source as StateRef<unknown>).value, () => undefined)
  const raw = reactiveIdentity(current)
  try { return Array.isArray(raw) ? raw as readonly unknown[] : undefined } catch { return undefined }
}

export function dataArrayLength(source: readonly unknown[]): number | undefined {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(source, "length")
    return descriptor && "value" in descriptor && Number.isSafeInteger(descriptor.value) && descriptor.value >= 0
      ? descriptor.value as number
      : undefined
  } catch { return undefined }
}

export function dataArrayItem(source: readonly unknown[], index: number): unknown | typeof missingCollectionItem {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(source, String(index))
    return descriptor && "value" in descriptor ? descriptor.value : missingCollectionItem
  } catch { return missingCollectionItem }
}

export const missingCollectionItem = Symbol("mun.collection.missing-item")

export function collectionArrayIndex(property: PropertyKey | undefined): number | undefined {
  if (typeof property === "number") return Number.isSafeInteger(property) && property >= 0 ? property : undefined
  if (typeof property !== "string" || property.length === 0) return undefined
  const index = Number(property)
  return Number.isSafeInteger(index) && index >= 0 && String(index) === property ? index : undefined
}

export interface LocalCollectionPatch {
  readonly previous: DomCollectionRow
  readonly next: DomCollectionRow
  readonly plan: FlatKeyedHostRow
}

/**
 * Fast path for compiler-owned keyed collections. A non-structural array index
 * replacement or direct row-object mutation can be proven and committed
 * without snapshotting or keying the rest of the collection.
 *
 * undefined means the mutation needs the generic collection reconcile; false
 * means the direct DOM capability itself was lost and the owning View boundary
 * should take over.
 */
export function patchLocalCompiledCollectionMutations(
  instance: DomCollectionInstance,
  node: KeyedCollectionViewNode,
  parent: Node,
  mutations: readonly StateMutation[],
  context: DomRenderContext,
): boolean | undefined {
  if (!node.compiled?.evaluateKey || !node.readItems || !isStateRef(node.source) || mutations.length === 0) return undefined
  const source = collectionRawSourceArray(node)
  const length = source ? dataArrayLength(source) : undefined
  if (!source || length !== instance.order.length) return undefined

  const candidates = new Map<string, { readonly row: DomCollectionRow; readonly item: unknown; readonly index: number }>()
  const previousSourceIdentity = instance.sourceIdentity
  const currentSourceIdentity = reactiveIdentity(source)
  for (const mutation of mutations) {
    const target = mutation.target ? reactiveIdentity(mutation.target) : undefined
    if (mutation.kind === "replace") {
      if (!target || !Object.is(target, currentSourceIdentity)) return undefined
      const index = collectionArrayIndex(mutation.property)
      if (index === undefined || index >= length) return undefined
      const item = dataArrayItem(source, index)
      const row = instance.order[index]
      if (item === missingCollectionItem || !row || row.index !== index) return undefined
      candidates.set(row.entryKey, { row, item, index })
      continue
    }
    if (target && Object.is(target, previousSourceIdentity)) {
      if (mutation.kind !== "set" && mutation.kind !== "define") return undefined
      const index = collectionArrayIndex(mutation.property)
      if (index === undefined || index >= length) return undefined
      const item = dataArrayItem(source, index)
      const row = instance.order[index]
      if (item === missingCollectionItem || !row || row.index !== index) return undefined
      candidates.set(row.entryKey, { row, item, index })
      continue
    }
    if (target && typeof target === "object") {
      const rows = collectionRowsByItem(instance).get(target)
      if (!rows) return undefined
      if (rows instanceof Set) {
        if (rows.size === 0) return undefined
        for (const row of rows) candidates.set(row.entryKey, { row, item: row.item, index: row.index })
      } else {
        candidates.set(rows.entryKey, { row: rows, item: rows.item, index: rows.index })
      }
      continue
    }
    return undefined
  }
  if (candidates.size === 0) return undefined

  const staged: LocalCollectionPatch[] = []
  for (const candidate of candidates.values()) {
    const { row, item, index } = candidate
    const resolved = node.key(item, index)
    if (!resolved || resolved.identity !== row.baseKey) return undefined
    const entry: KeyedCollectionEntry = {
      key: row.entryKey,
      baseKey: row.baseKey,
      displayKey: resolved.display,
      occurrence: row.occurrence,
      item,
      index,
    }
    const plan = directCollectionHostRow(node, entry)
    if (!plan || plan.key !== row.key || plan.type.toLowerCase() !== row.type.toLowerCase()) return false
    const content = domContentContainer(row.element)
    if (row.element.parentNode !== parent || row.element.namespaceURI !== HTML_NS
      || content?.childNodes.length !== 1 || content.firstChild !== row.textNode || row.textNode.nodeType !== 3) return false
    staged.push({
      previous: row,
      plan,
      next: {
        entryKey: row.entryKey,
        baseKey: row.baseKey,
        displayKey: resolved.display,
        occurrence: row.occurrence,
        key: plan.key,
        item,
        index,
        type: plan.type,
        props: plan.props,
        textValue: plan.text,
        element: row.element,
        textNode: row.textNode,
      },
    })
  }

  for (const patch of staged) {
    patchDomProps(patch.previous.element, patch.plan.props, context)
    if (patch.previous.textNode.nodeValue !== patch.plan.text) patch.previous.textNode.nodeValue = noteText(patch.plan.text)
    replaceIndexedCollectionRow(instance, patch.previous, patch.next)
  }
  instance.node = node
  instance.sourceIdentity = currentSourceIdentity
  return true
}

/**
 * For a compiler-proven positional key, a same-size replacement cannot
 * reorder the hosts. Keep the strict ForEach snapshot contract for shallow
 * State, and reuse the ownership snapshot when deep State already made one.
 */
function patchIndexedTextReplacement(
  instance: DomCollectionInstance, node: KeyedCollectionViewNode, parent: Node,
  mutations: readonly StateMutation[],
): boolean | undefined {
  const plan = node.compiled
  if (!plan?.keyIsIndex || !plan.evaluateText || plan.staticProps !== null || !plan.hostType
    || !node.readItems || !mutations.length || !mutations.every(m => m.kind === "replace" && m.property === undefined)) return undefined

  const snapshot = mutations[mutations.length - 1].snapshot ?? node.readItems()
  const rows = instance.order
  if (snapshot.length !== rows.length) return undefined
  const guard = instance.indexedGuard
  const trusted = guard?.parent === parent && guard.observer.takeRecords().length === 0
  if (!trusted && guard) {
    guard.observer.disconnect()
    instance.indexedGuard = undefined
  }
  const changed: number[] = []
  const texts: string[] = []
  for (let i = 0; i < rows.length; i++) {
    if (!Object.hasOwn(snapshot, i)) return undefined
    const item = snapshot[i]
    const row = rows[i]
    if (row.index !== i || row.type !== plan.hostType || row.props !== null) return false
    if (!trusted && (row.element.parentNode !== parent || row.element.firstChild !== row.textNode
      || row.textNode.nextSibling || (i > 0 && rows[i - 1].element.nextSibling !== row.element))) return false
    // Primitive equality is sufficient for a pure row-local expression.
    // Objects can change through another owner even with the same identity.
    if ((typeof item === "string" || typeof item === "number") && Object.is(row.item, item)
      && (trusted || row.textNode.nodeValue === row.textValue)) continue
    const text = compiledTextSlotValue(plan.evaluateText(item, i))
    if (!text.ok) return false
    changed.push(i)
    texts.push(text.value)
  }
  // A row evaluator may have triggered a DOM edit. Reconcile instead of
  // trusting detached nodes. Avoid observing our own text writes.
  if (trusted) {
    const dirty = guard.observer.takeRecords().length > 0
    guard.observer.disconnect()
    instance.indexedGuard = undefined
    if (dirty) return false
  }
  for (let j = 0; j < changed.length; j++) {
    const i = changed[j]
    const row = rows[i]
    const text = texts[j]
    if ((trusted ? row.textValue : row.textNode.nodeValue) !== text) row.textNode.nodeValue = noteText(text)
    row.textValue = text
    row.item = snapshot[i]
  }
  const Observer = parent.ownerDocument?.defaultView?.MutationObserver
  if (Observer && rows.length > 1) {
    const observer = guard?.observer ?? new Observer(() => {
      observer.disconnect()
      instance.indexedGuard = undefined
    })
    observer.observe(parent, { childList: true, subtree: true, characterData: true })
    instance.indexedGuard = { parent, observer }
  }
  instance.rowsByItemDirty = true
  instance.sourceIdentity = collectionSourceIdentity(node)
  return true
}

/**
 * Immutable replacement fast path for compiler-owned collections whose key
 * sequence and host shape are unchanged. Validate every row before touching
 * the DOM, then update the persistent rows in place without rebuilding keyed
 * maps, occurrence indexes, or reorder plans.
 */
export function patchStableCompiledCollectionReplacement(
  instance: DomCollectionInstance,
  node: KeyedCollectionViewNode,
  parent: Node,
  mutations: readonly StateMutation[],
  context: DomRenderContext,
): boolean | undefined {
  if (!node.compiled?.evaluateKey || mutations.length !== 1) return undefined
  const mutation = mutations[0]
  const snapshot = mutation.kind === "replace" ? mutation.snapshot : undefined
  if (!snapshot || snapshot.length !== instance.order.length) return undefined
  const sourceIdentity = mutation.target ? reactiveIdentity(mutation.target) : collectionSourceIdentity(node)
  const count = snapshot.length
  const plans = new Array<FlatKeyedHostRow>(count)
  const displays = new Array<string>(count)

  for (let index = 0; index < count; index += 1) {
    if (!Object.prototype.hasOwnProperty.call(snapshot, String(index))) return undefined
    const row = instance.order[index]
    if (!row || row.index !== index || row.element.parentNode !== parent) return false
    const item = snapshot[index]
    const resolved = node.key(item, index)
    if (!resolved || resolved.identity !== row.baseKey) return undefined
    const entry: KeyedCollectionEntry = {
      key: row.entryKey,
      baseKey: row.baseKey,
      displayKey: resolved.display,
      occurrence: row.occurrence,
      item,
      index,
    }
    const plan = directCollectionHostRow(node, entry)
    if (!plan || plan.key !== row.key || plan.type.toLowerCase() !== row.type.toLowerCase()) return false
    const content = domContentContainer(row.element)
    if (row.element.namespaceURI !== HTML_NS || content?.childNodes.length !== 1
      || content.firstChild !== row.textNode || row.textNode.nodeType !== 3) return false
    plans[index] = plan
    displays[index] = resolved.display
  }

  for (let index = 0; index < count; index += 1) {
    const row = instance.order[index]
    const plan = plans[index]
    if (!Object.is(row.props, plan.props)) patchDomProps(row.element, plan.props, context)
    if (row.textNode.nodeValue !== plan.text) row.textNode.nodeValue = noteText(plan.text)
    row.displayKey = displays[index]
    row.item = snapshot[index]
    row.props = plan.props
    row.textValue = plan.text
  }
  instance.rowsByItemDirty = true
  instance.node = node
  instance.sourceIdentity = sourceIdentity
  return true
}

export function removeCollectionRowFromItemIndex(instance: DomCollectionInstance, row: DomCollectionRow): void {
  if (instance.rowsByItemDirty) return
  const identity = collectionRowItemIdentity(row.item)
  if (!identity) return
  removeCollectionRowIndex(instance.rowsByItem, identity, row)
}

export function appendCollectionRowToItemIndex(instance: DomCollectionInstance, row: DomCollectionRow): void {
  if (instance.rowsByItemDirty) return
  const identity = collectionRowItemIdentity(row.item)
  if (!identity) return
  appendCollectionRowIndex(instance.rowsByItem, identity, row)
}

/**
 * Structural fast paths for compiler-proven keyed collections. These handle
 * operations whose exact semantic effect is known from the State mutation
 * journal. Everything else falls through to the generic keyed reconcile.
 */
export function patchStructuralCompiledCollectionMutation(
  instance: DomCollectionInstance,
  node: KeyedCollectionViewNode,
  parent: Node,
  mutations: readonly StateMutation[],
  context: DomRenderContext,
): boolean | undefined {
  if (!node.compiled?.evaluateKey || !node.readItems || !isStateRef(node.source) || mutations.length !== 1) return undefined
  const mutation = mutations[0]
  if (mutation.kind !== "array" || !mutation.target || !Object.is(reactiveIdentity(mutation.target), instance.sourceIdentity)) return undefined
  const source = collectionRawSourceArray(node)
  const length = source ? dataArrayLength(source) : undefined
  if (!source || length === undefined) return undefined

  if (mutation.method === "pop") {
    if (instance.order.length === 0 || length !== instance.order.length - 1) return undefined
    ensureCollectionStructuralIndexes(instance)
    const row = instance.order[instance.order.length - 1]
    if (!row || row.element.parentNode !== parent) return false
    instance.order.pop()
    if (!instance.rowsDirty) instance.rows.delete(row.entryKey)
    instance.actualKeys.delete(row.key)
    const occurrences = instance.occurrenceCounts.get(row.baseKey) ?? 0
    if (occurrences <= 1) instance.occurrenceCounts.delete(row.baseKey)
    else instance.occurrenceCounts.set(row.baseKey, occurrences - 1)
    removeCollectionRowFromItemIndex(instance, row)
    removeNodeBatch(parent, [row.element], context)
    instance.node = node
    return true
  }

  if (mutation.method === "push") {
    const added = mutation.arguments ?? []
    if (added.length === 0) return true
    const start = instance.order.length
    if (start === 0 || length !== start + added.length) return undefined
    ensureCollectionStructuralIndexes(instance)
    const occurrenceDeltas = new Map<string, number>()
    const staged: Array<{ readonly entry: KeyedCollectionEntry; readonly plan: FlatKeyedHostRow; readonly item: unknown }> = []
    const stagedKeys = new Set<string | number>()
    for (let offset = 0; offset < added.length; offset += 1) {
      const index = start + offset
      const item = dataArrayItem(source, index)
      if (item === missingCollectionItem) return undefined
      const resolved = node.key(item, index)
      if (!resolved) return undefined
      const delta = occurrenceDeltas.get(resolved.identity) ?? 0
      const occurrence = (instance.occurrenceCounts.get(resolved.identity) ?? 0) + delta
      occurrenceDeltas.set(resolved.identity, delta + 1)
      const entry: KeyedCollectionEntry = {
        key: keyedCollectionEntryKey(resolved.identity, occurrence),
        baseKey: resolved.identity,
        displayKey: resolved.display,
        occurrence,
        item,
        index,
      }
      const plan = directCollectionHostRow(node, entry)
      if (!plan || instance.actualKeys.has(plan.key) || stagedKeys.has(plan.key)) return false
      stagedKeys.add(plan.key)
      staged.push({ entry, plan, item })
    }
    for (const { entry, plan, item } of staged) {
      const element = createTaggedElement(context, plan.type)
      const textNode = context.document.createTextNode(noteText(plan.text))
      patchDomProps(element, plan.props, context)
      domContentContainer(element)?.appendChild(textNode)
      parent.appendChild(element)
      const row: DomCollectionRow = {
        entryKey: entry.key,
        baseKey: entry.baseKey,
        displayKey: entry.displayKey,
        occurrence: entry.occurrence,
        key: plan.key,
        item,
        index: entry.index,
        type: plan.type,
        props: plan.props,
        textValue: plan.text,
        element,
        textNode,
      }
      instance.order.push(row)
      if (!instance.rowsDirty) instance.rows.set(row.entryKey, row)
      instance.actualKeys.add(row.key)
      appendCollectionRowToItemIndex(instance, row)
      if (entry.occurrence > 0) node.onDuplicateKey?.(entry.displayKey, entry.occurrence)
    }
    for (const [baseKey, delta] of occurrenceDeltas) {
      instance.occurrenceCounts.set(baseKey, (instance.occurrenceCounts.get(baseKey) ?? 0) + delta)
    }
    instance.node = node
    return true
  }

  if (mutation.method === "reverse") {
    const count = instance.order.length
    if (!node.compiled.indexIndependent || length !== count || count < 2) return undefined
    const unique = new Set(instance.order.map(row => row.baseKey))
    if (unique.size !== count) return undefined
    for (let index = 0; index < count; index += 1) {
      const item = dataArrayItem(source, index)
      const expected = instance.order[count - index - 1]
      if (item === missingCollectionItem || !expected || !Object.is(collectionRowItemIdentity(item), collectionRowItemIdentity(expected.item))) return undefined
    }
    instance.order.reverse()
    const desired = new Array<Element>(count)
    for (let index = 0; index < count; index += 1) {
      const row = instance.order[index]
      row.index = index
      desired[index] = row.element
    }
    replaceFlatHostOrder(parent, desired)
    instance.node = node
    return true
  }

  return undefined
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
        if (parent) patched = withRenderTransaction(renderTransaction, () => {
          const local = patchLocalCompiledCollectionMutations(instance, instance.node, parent, pending, context)
          if (local !== undefined) return local
          const indexed = patchIndexedTextReplacement(instance, instance.node, parent, pending)
          if (indexed !== undefined) return indexed
          const stableReplacement = patchStableCompiledCollectionReplacement(instance, instance.node, parent, pending, context)
          if (stableReplacement !== undefined) return stableReplacement
          const structural = patchStructuralCompiledCollectionMutation(instance, instance.node, parent, pending, context)
          return structural ?? patchPersistentCollection(instance, instance.node, parent, pending, context)
        })
      } finally { context.activeTransaction = previousTransaction }
      if (patched) { flushLayoutMotion(context); return }
      runtime.invalidateBoundary?.(instance.ownerKey, renderTransaction, pending)
    })
  })
}

export function materializeDirectCollection(
  node: KeyedCollectionViewNode,
  identity: readonly (string | number)[],
  ownerKey: string,
  context: DomRenderContext,
  runtime: DomViewRuntime,
): Node | undefined {
  const entries = collectionEntries(node, true)
  // An empty runtime-inferred collection has no row shape to prove. Compiler
  // metadata can safely retain an empty executor and accept later appends.
  if (entries.length === 0 && !node.compiled) return undefined
  const plans = new Array<FlatKeyedHostRow>(entries.length)
  for (let index = 0; index < entries.length; index += 1) {
    const row = directCollectionHostRow(node, entries[index])
    if (!row) return undefined
    plans[index] = row
  }

  const key = viewIdentityKey([...identity, "collection-executor"])
  const fragment = context.document.createDocumentFragment()
  const order = new Array<DomCollectionRow>(entries.length)
  context.hasDomKeys = true
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]
    const plan = plans[index]
    const element = createTaggedElement(context, plan.type)
    const textNode = context.document.createTextNode(noteText(plan.text))
    element.appendChild(textNode)
    context.domKeys.set(element, plan.key)
    applyDomProps(element, plan.props, context)
    fragment.appendChild(element)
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
      element,
      textNode,
    }
    order[index] = row
  }
  const instance: DomCollectionInstance = {
    key,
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
  }
  registerDomCollection(runtime, instance)
  subscribeDomCollection(instance, context, runtime)
  return fragment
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

export function collectionMutationEffects(
  instance: DomCollectionInstance,
  node: KeyedCollectionViewNode,
  mutations: readonly StateMutation[],
): { readonly forceAll: boolean; readonly touched: ReadonlySet<string> } {
  const touched = new Set<string>()
  if (mutations.length === 0) return { forceAll: true, touched }

  const previousSource = instance.sourceIdentity
  const nextSource = collectionSourceIdentity(node)
  let itemKeys: Map<object, Set<string>> | undefined
  const keysForItem = (identity: object): Set<string> | undefined => {
    if (!itemKeys) {
      itemKeys = new Map<object, Set<string>>()
      for (const row of instance.order) {
        const rowIdentity = reactiveIdentity(row.item)
        if (!rowIdentity || typeof rowIdentity !== "object") continue
        const keys = itemKeys.get(rowIdentity) ?? new Set<string>()
        keys.add(row.entryKey)
        itemKeys.set(rowIdentity, keys)
      }
    }
    return itemKeys.get(identity)
  }

  let forceAll = false
  for (const mutation of mutations) {
    const target = mutation.target ? reactiveIdentity(mutation.target) : undefined
    const previous = reactiveIdentity(mutation.previous)
    const value = reactiveIdentity(mutation.value)
    if (mutation.kind === "replace"
      && (Object.is(previous, previousSource) || Object.is(value, nextSource))) continue
    if (target && (Object.is(target, previousSource) || Object.is(target, nextSource))) continue
    if (target && typeof target === "object") {
      const keys = keysForItem(target)
      if (keys) {
        keys.forEach(key => touched.add(key))
        continue
      }
    }
    forceAll = true
  }
  return { forceAll, touched }
}

export function sameCollectionItem(left: unknown, right: unknown): boolean {
  return Object.is(reactiveIdentity(left), reactiveIdentity(right))
}

export function patchPersistentCollection(
  instance: DomCollectionInstance,
  node: KeyedCollectionViewNode,
  parent: Node,
  mutations: readonly StateMutation[],
  context: DomRenderContext,
): boolean {
  const currentChildren = [...parent.childNodes]
  if (currentChildren.length !== instance.order.length) return false
  const knownElements = new Set(instance.order.map(row => row.element))
  if (currentChildren.some(child => child.nodeType !== 1 || !knownElements.has(child as Element))) return false
  const oldIndex = new Map<Element, number>()
  currentChildren.forEach((child, index) => oldIndex.set(child as Element, index))

  const replacementSnapshot = mutations.length === 1 && mutations[0]?.kind === "replace"
    ? mutations[0].snapshot
    : undefined
  const entries = replacementSnapshot ? keyedCollectionEntries(node, replacementSnapshot) : keyedCollectionEntries(node)
  const effects = collectionMutationEffects(instance, node, mutations)
  const indexIndependent = node.compiled?.indexIndependent ?? node.indexIndependent
  const desiredActualKeys = new Set<string | number>()
  const planned = new Array<{
    readonly entry: KeyedCollectionEntry
    readonly plan: FlatKeyedHostRow
    readonly previous?: DomCollectionRow
    readonly reuse: boolean
    readonly evaluated: boolean
  }>(entries.length)
  const existingRows = collectionRows(instance)

  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]
    const previous = existingRows.get(entry.key)
    const evaluated = effects.forceAll || !previous
      || !sameCollectionItem(previous.item, entry.item)
      || (!indexIndependent && previous.index !== entry.index)
      || effects.touched.has(entry.key)
    const plan = evaluated
      ? directCollectionHostRow(node, entry)
      : previous && { key: previous.key, type: previous.type, props: previous.props, text: previous.textValue }
    if (!plan || desiredActualKeys.has(plan.key)) return false
    desiredActualKeys.add(plan.key)
    const content = previous ? domContentContainer(previous.element) : undefined
    const reuse = Boolean(previous
      && previous.element.parentNode === parent
      && previous.element.namespaceURI === HTML_NS
      && previous.element.localName.toLowerCase() === plan.type.toLowerCase()
      && content?.childNodes.length === 1
      && content.firstChild === previous.textNode
      && previous.textNode.nodeType === 3)
    planned[index] = { entry, plan, previous, reuse, evaluated }
  }

  const reusedElements = new Set(planned.flatMap(item => item.reuse && item.previous ? [item.previous.element] : []))
  const stale = instance.order.flatMap(row => reusedElements.has(row.element) ? [] : [row.element])
  context.hasDomKeys = true
  context.keyedParents.add(parent)
  removeNodeBatch(parent, stale, context)

  const nextRows = new Map<string, DomCollectionRow>()
  const order = new Array<DomCollectionRow>(planned.length)
  const desired = new Array<Element>(planned.length)
  const existingDesired: Element[] = []
  const existingIndices: number[] = []
  for (let index = 0; index < planned.length; index += 1) {
    const item = planned[index]
    let element: Element
    let textNode: Text
    if (item.reuse && item.previous) {
      element = item.previous.element
      textNode = item.previous.textNode
      existingDesired.push(element)
      existingIndices.push(oldIndex.get(element)!)
    } else {
      element = createTaggedElement(context, item.plan.type)
      textNode = context.document.createTextNode(noteText(item.plan.text))
      element.appendChild(textNode)
    }
    context.domKeys.set(element, item.plan.key)
    if (item.evaluated || !item.reuse) {
      patchDomProps(element, item.plan.props, context)
      if (textNode.nodeValue !== item.plan.text) textNode.nodeValue = noteText(item.plan.text)
    }
    const row: DomCollectionRow = {
      entryKey: item.entry.key,
      baseKey: item.entry.baseKey,
      displayKey: item.entry.displayKey,
      occurrence: item.entry.occurrence,
      key: item.plan.key,
      item: item.entry.item,
      index: item.entry.index,
      type: item.plan.type,
      props: item.plan.props,
      textValue: item.plan.text,
      element,
      textNode,
    }
    nextRows.set(item.entry.key, row)
    order[index] = row
    desired[index] = element
  }

  reorderKnownKeyedChildren(parent, existingDesired, existingIndices)
  let anchor: Node | null = null
  for (let index = desired.length - 1; index >= 0; index -= 1) {
    const element = desired[index]
    if (element.parentNode !== parent) parent.insertBefore(element, anchor)
    anchor = element
  }
  instance.node = node
  instance.sourceIdentity = collectionSourceIdentity(node)
  instance.rows = nextRows
  instance.rowsDirty = false
  instance.order = order
  instance.rowsByItem = new Map()
  instance.rowsByItemDirty = true
  instance.actualKeys = new Set()
  instance.occurrenceCounts = new Map()
  instance.structuralIndexesDirty = true
  return true
}

export function patchKeyedCollectionBoundary(
  boundary: DomViewBoundary,
  value: ViewGraphValue,
  context: DomRenderContext,
  runtime: DomViewRuntime,
): boolean {
  if (context.hydrating || context.activeTransaction?.animation || boundary.children.size > 0
    || boundary.outerModifiers.length > 0 || boundary.currentNodes.length !== 1) return false
  const plan = flatKeyedCollectionBoundaryPlan(value)
  const root = boundary.currentNodes[0]
  if (!plan || root?.nodeType !== 1) return false
  const rootElement = root as Element
  if (rootElement.namespaceURI !== HTML_NS || rootElement.localName.toLowerCase() !== plan.rootType.toLowerCase()) return false
  const instanceKeys = runtime.collectionKeysByOwner.get(boundary.key)
  if (!instanceKeys || instanceKeys.size !== 1) return false
  const instanceKey = instanceKeys.values().next().value as string | undefined
  const instance = instanceKey ? runtime.collections.get(instanceKey) : undefined
  if (!instance) return false
  const parent = domContentContainer(rootElement)
  if (!patchPersistentCollection(instance, plan.collection, parent, boundary.pendingMutations, context)) return false
  patchDomProps(rootElement, plan.rootProps, context)
  return true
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

function hasRowProps(props: Record<string, unknown> | null | undefined): boolean {
  return props != null && Object.getOwnPropertyNames(props).length > 0
}

interface OrderedTextRows {
  readonly root: Element
  readonly types: string[]
  readonly keys?: (string | number)[]
  readonly texts: Text[]
  readonly values: string[]
  readonly observer?: MutationObserver
}

const orderedTextRows = new WeakMap<DomViewBoundary, OrderedTextRows>()

export function discardOrderedTextRows(boundary: DomViewBoundary): void {
  const cache = orderedTextRows.get(boundary)
  if (!cache) return
  cache.observer?.disconnect()
  orderedTextRows.delete(boundary)
}

// Bind the live rows once. Keep only primitives and Text references, never a
// graph or render callback. Without MutationObserver, validate on every pass.
function bindOrderedTextRows(
  root: Element, count: number, context: DomRenderContext, boundary: DomViewBoundary,
): OrderedTextRows | undefined {
  const texts = new Array<Text>(count)
  const values = new Array<string>(count)
  const types = new Array<string>(count)
  let keys: (string | number)[] | undefined
  let seen: Set<string | number> | undefined
  let live = root.firstChild
  for (let i = 0; i < count; i++) {
    if (live?.nodeType !== 1) return undefined
    const element = live as Element
    if (element.namespaceURI !== HTML_NS || !ordinaryDirectHostTag(element.localName)
      || hasRowProps(context.domProps.get(element))) return undefined
    const text = element.firstChild
    if (text?.nodeType !== 3 || text.nextSibling) return undefined
    const key = context.domKeys.get(element)
    if (key !== undefined) {
      if (i === 0) {
        keys = []
        seen = new Set()
      }
      if (!keys || !seen || seen.has(key)) return undefined
      keys.push(key)
      seen.add(key)
    } else if (keys) return undefined
    types[i] = element.localName
    texts[i] = text as Text
    values[i] = text.nodeValue ?? ""
    live = element.nextSibling
  }
  if (live) return undefined
  const Observer = root.ownerDocument.defaultView?.MutationObserver
  const observer = Observer && count > 1 ? new Observer(() => discardOrderedTextRows(boundary)) : undefined
  return { root, types, keys, texts, values, observer }
}

interface TextRowMove {
  readonly index: number
  readonly key: string | number
  readonly next: string
  from: number
  node: Text
  previous: string
}

/** Only the out-of-order positions need a key index. Consuming each
 * position exactly once proves that no key was added, lost or duplicated. */
function resolveTextRowMoves(bound: OrderedTextRows, moves: TextRowMove[]): boolean {
  const positions = new Map<string | number, number>()
  for (const move of moves) positions.set(bound.keys![move.index], move.index)
  for (const move of moves) {
    const from = positions.get(move.key)
    if (from === undefined || bound.types[from] !== bound.types[move.index]) return false
    positions.delete(move.key)
    move.from = from
    move.node = bound.texts[from]
    move.previous = bound.values[from]
  }
  return true
}

function commitTextRowMoves(bound: OrderedTextRows, moves: TextRowMove[]): void {
  const { root, texts, values, keys } = bound
  for (const move of moves) {
    texts[move.index] = move.node
    values[move.index] = move.previous
    keys![move.index] = move.key
  }
  if (moves.length === 2) {
    // A transposition needs one or two moves and no list-wide LIS.
    const first = moves[1].node.parentElement!
    const last = moves[0].node.parentElement!
    const after = last.nextSibling
    const adjacent = first.nextSibling === last
    root.insertBefore(last, first)
    if (!adjacent) root.insertBefore(first, after)
    return
  }
  const indices = texts.map((_, index) => index)
  for (const move of moves) indices[move.index] = move.from
  reorderKnownKeyedChildren(root, texts.map(text => text.parentElement!), indices)
}

/** Validate the whole next shape and key order before any write. */
export function patchOrderedTextRows(boundary: DomViewBoundary, graph: ViewGraphValue, context: DomRenderContext): boolean {
  if (context.hydrating || !isOwnedElement(graph) || !ordinaryDirectHostTag(graph.type) || hasRowProps(graph.props)) return false
  const root = boundary.currentNodes[0] as Element
  if (root.nodeType !== 1 || root.namespaceURI !== HTML_NS || root.localName !== graph.type
    || hasRowProps(context.domProps.get(root)) || context.domKeys.get(root) !== undefined) return false

  const children = graph.children
  const rows = children.length === 1 && !isOwnedElement(children[0]) ? safeGraphArrayValues(children[0]) : children
  if (!rows?.length || !isOwnedElement(rows[0])) return false

  // The observer callback might still be queued behind this State update.
  // Drain pending mutations synchronously before trusting any cached node.
  let cache = orderedTextRows.get(boundary)
  if (cache && (cache.root !== root || cache.texts.length !== rows.length || cache.observer?.takeRecords().length)) {
    discardOrderedTextRows(boundary)
    cache = undefined
  }
  const bound = cache ?? bindOrderedTextRows(root, rows.length, context, boundary)
  if (!bound) return false
  const { types, keys, texts, values, observer } = bound
  const changed: number[] = []
  const next: string[] = []
  let moves: TextRowMove[] | undefined
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (!isOwnedElement(row) || row.type !== types[i] || row.children.length !== 1) return false
    const value = row.children[0]
    if (typeof value !== "string" && typeof value !== "number") return false
    const text = String(value)
    if (keys) {
      if (!row.props || !Object.hasOwn(row.props, "key") || Object.getOwnPropertyNames(row.props).length !== 1) return false
      const key = row.props.key
      if (key !== keys[i]) {
        if (typeof key !== "string" && typeof key !== "number") return false
        ;(moves ??= []).push({ index: i, key, next: text, from: i, node: texts[i], previous: values[i] })
        continue
      }
    } else if (hasRowProps(row.props)) return false
    if (values[i] !== text) {
      changed.push(i)
      next.push(text)
    }
  }
  if (moves) {
    if (!resolveTextRowMoves(bound, moves)) return false
    for (const move of moves) {
      if (move.previous !== move.next) {
        changed.push(move.index)
        next.push(move.next)
      }
    }
  } else if (cache && !changed.length) return true

  // Avoid allocating MutationRecords for our own writes. If a write throws,
  // the partially committed cache must not be reused.
  discardOrderedTextRows(boundary)
  if (moves) commitTextRowMoves(bound, moves)
  for (let i = 0; i < changed.length; i++) {
    const index = changed[i]
    texts[index].nodeValue = noteText(next[i])
    values[index] = next[i]
  }
  if (observer) {
    observer.observe(root, { subtree: true, childList: true, characterData: true })
    orderedTextRows.set(boundary, bound)
  }
  return true
}

export function patchFlatHostBoundary(boundary: DomViewBoundary, value: ViewGraphValue, context: DomRenderContext): boolean {
  if (context.hydrating || context.activeTransaction?.animation || boundary.children.size > 0
    || boundary.outerModifiers.length > 0 || boundary.currentNodes.length !== 1) return false
  const plan = flatHostPlan(value)
  const root = boundary.currentNodes[0]
  if (!plan || root?.nodeType !== 1) return false
  const rootElement = root as Element
  if (rootElement.namespaceURI !== HTML_NS || rootElement.localName.toLowerCase() !== plan.rootType.toLowerCase()) return false
  const parent = domContentContainer(rootElement)
  const currentChildren = parent.childNodes
  if (currentChildren.length !== plan.rows.length) return false

  const matched = new Array<{ readonly live: Element; readonly text: Text }>(plan.rows.length)
  for (let index = 0; index < plan.rows.length; index += 1) {
    const row = plan.rows[index]
    const live = currentChildren[index]
    if (live?.nodeType !== 1) return false
    const element = live as Element
    if (element.namespaceURI !== HTML_NS || element.localName.toLowerCase() !== row.type.toLowerCase()) return false
    const content = domContentContainer(element)
    if (content.childNodes.length !== 1 || content.firstChild?.nodeType !== 3) return false
    matched[index] = { live: element, text: content.firstChild as Text }
  }

  patchDomProps(rootElement, plan.rootProps, context)
  for (let index = 0; index < plan.rows.length; index += 1) {
    const row = plan.rows[index]
    const { live, text } = matched[index]
    patchDomProps(live, row.props, context)
    if (text.nodeValue !== row.text) text.nodeValue = noteText(row.text)
  }
  return true
}

export function patchFlatKeyedHostBoundary(boundary: DomViewBoundary, value: ViewGraphValue, context: DomRenderContext): boolean {
  if (context.hydrating || context.activeTransaction?.animation || boundary.children.size > 0
    || boundary.outerModifiers.length > 0 || boundary.currentNodes.length !== 1) return false
  const plan = flatKeyedHostPlan(value)
  const root = boundary.currentNodes[0]
  if (!plan || root?.nodeType !== 1) return false
  const rootElement = root as Element
  if (rootElement.namespaceURI !== HTML_NS || rootElement.localName.toLowerCase() !== plan.rootType.toLowerCase()) return false
  const parent = domContentContainer(rootElement)
  // The plan already guarantees unique keys. When they match in order,
  // we can validate and patch by position without building reorder indexes.
  const currentChildren: Element[] = []
  let ordered = parent.childNodes.length === plan.rows.length
  for (let child = parent.firstChild; child; child = child.nextSibling) {
    if (child.nodeType !== 1) return false
    if (ordered && context.domKeys.get(child) !== plan.rows[currentChildren.length].key) ordered = false
    currentChildren.push(child as Element)
  }

  const positions = ordered ? undefined : new Map<string | number, number>()
  if (positions) {
    for (let index = 0; index < currentChildren.length; index += 1) {
      const key = context.domKeys.get(currentChildren[index])
      if (key === undefined || positions.has(key)) return false
      positions.set(key, index)
    }
  }

  const matched: Array<{ readonly live: Element; readonly text: Text; readonly position: number } | undefined> = new Array(plan.rows.length)
  for (let index = 0; index < plan.rows.length; index += 1) {
    const row = plan.rows[index]
    const position = positions ? positions.get(row.key) : index
    if (position === undefined) continue
    positions?.delete(row.key)
    const live = currentChildren[position]
    if (live.parentNode !== parent || live.namespaceURI !== HTML_NS
      || live.localName.toLowerCase() !== row.type.toLowerCase()) return false
    const text = live.firstChild
    if (text?.nodeType !== 3 || text.nextSibling) return false
    matched[index] = { live, text: text as Text, position }
  }

  patchDomProps(rootElement, plan.rootProps, context)
  context.hasDomKeys = true
  context.keyedParents.add(parent)
  if (!positions) {
    for (let index = 0; index < matched.length; index += 1) {
      const { live, text } = matched[index]!
      const row = plan.rows[index]
      patchDomProps(live, row.props, context)
      if (text.nodeValue !== row.text) text.nodeValue = noteText(row.text)
    }
    return true
  }
  // Only unmatched positions remain, still in their original DOM order.
  removeNodeBatch(parent, Array.from(positions.values(), index => currentChildren[index]), context)

  const desired: Element[] = new Array(plan.rows.length)
  const existingDesired: Element[] = []
  const existingIndices: number[] = []
  for (let index = 0; index < plan.rows.length; index += 1) {
    const row = plan.rows[index]
    const existing = matched[index]
    let live: Element
    let text: Text
    if (existing) {
      live = existing.live
      text = existing.text
      existingDesired.push(live)
      existingIndices.push(existing.position)
    } else {
      live = createTaggedElement(context, row.type)
      text = context.document.createTextNode(noteText(row.text))
      live.appendChild(text)
    }
    desired[index] = live
    context.domKeys.set(live, row.key)
    patchDomProps(live, row.props, context)
    if (text.nodeValue !== row.text) text.nodeValue = noteText(row.text)
  }

  // First minimize moves among rows that survived the mutation, then insert
  // only genuinely new rows into the gaps. Appends therefore allocate one
  // element + one text node, removals allocate nothing, and reverse keeps the
  // existing high-density reorder path.
  reorderKnownKeyedChildren(parent, existingDesired, existingIndices)
  let anchor: Node | null = null
  for (let index = desired.length - 1; index >= 0; index -= 1) {
    const live = desired[index]
    if (live.parentNode !== parent) parent.insertBefore(live, anchor)
    anchor = live
  }
  return true
}
