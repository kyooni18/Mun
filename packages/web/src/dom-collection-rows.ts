import { isStateRef, viewIdentityKey } from "@mun-ui/core/compat"
import { keyedCollectionEntries, reactiveIdentity, type KeyedCollectionEntry, type KeyedCollectionViewNode } from "@mun-ui/core/internal/runtime"
import { collectionSourceIdentity } from "./dom-collection-base.js"
import { collectionEntries, directCollectionHostRow } from "./dom-collections.js"
import { advanceHydrationPostorder, appendDomChild, HTML_NS, type DomCollectionRow, type DomViewRuntime, type FlatKeyedHostRow } from "./dom.js"
import { rowGraphMatchesShape } from "./lazy-rows.js"
import { noteHTML } from "./preserved-spaces.js"
import { compileHtmlRow, primitiveRowValues, type HtmlRowWriter } from "./row-html.js"
import type { DomRenderContext } from "./shared.js"

/** The renderer that mounts or hydrates these rows. */
export interface CollectionRowHost {
  readonly context: DomRenderContext
  readonly runtime: DomViewRuntime | undefined
  readonly renderValue: (value: unknown) => Node
  readonly renderElement: (type: unknown, props: Record<string, unknown> | null, children: readonly Node[]) => Node
  readonly renderFragment: (children: readonly Node[]) => Node
  readonly recordRowMemo: (node: KeyedCollectionViewNode, entry: KeyedCollectionEntry, row: Node) => void
}

const tableParts = new Set(["caption", "col", "colgroup", "tbody", "td", "tfoot", "th", "thead", "tr"])

export function renderHydratedCompiledCollection(
  host: CollectionRowHost,
  node: KeyedCollectionViewNode,
  identity: readonly (string | number)[],
  ownerKey: string | undefined,
): Node | undefined {
  const { context, runtime, renderElement, renderFragment, renderValue } = host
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
export function renderLazyHydratedRows(host: CollectionRowHost, node: KeyedCollectionViewNode, renderEntry: (entry: KeyedCollectionEntry) => Node): Node {
  const { context, runtime, recordRowMemo, renderFragment } = host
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
export function renderShapedRows(host: CollectionRowHost, node: KeyedCollectionViewNode, renderEntry: (entry: KeyedCollectionEntry) => Node): Node | undefined {
  const { context, recordRowMemo } = host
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
