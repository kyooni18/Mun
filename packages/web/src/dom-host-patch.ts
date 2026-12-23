// In-place patching of an updated View body against its mounted DOM.
//
// The live DOM is the retained representation: the new graph is walked beside
// it and only differences are written, so an update costs no candidate nodes
// and no stored virtual tree. Anything this walk does not understand is handled
// locally by rendering that one subtree and reconciling it, or, when even the
// child list cannot be matched, by returning false so the caller reconciles the
// whole body. Both fallbacks start from a consistent DOM because every write
// made here is one the reconciler would also have made.
import { noteText } from "./preserved-spaces.js"
import { viewIdentityKey, type ViewGraphValue, type ViewHostNode } from "@mun-ui/core/compat"
import { keyedCollectionChildKey, keyedCollectionEntries, keyedViewIdentity, reactiveIdentity, reactiveMutationVersion, splitCollectionRows, type SplitCollectionRows, viewTypeIdentity, type KeyedCollectionViewNode } from "@mun-ui/core/internal/runtime"
import { patchDomProps } from "./props.js"
import { noteAuthoredText } from "./features.js"
import { domContentContainer, rawTextHtmlElements, type DomRenderContext } from "./shared.js"
import { bindCandidateNode, bindInsertedSubtree, commitStagedSubtree, compiledTextSlotValue, outputNodes, HTML_NS, type DomViewRuntime } from "./dom.js"
import { reconcileDomRange, removeNodeBatch } from "./dom-reconcile.js"
import { directKeyedPatchPropsSafe, discardDomCollections, ownGraphDataValue, ownGraphKind, registerGenericStateCollection, reorderKnownKeyedChildren, safeGraphArrayValues } from "./dom-collection-base.js"

type Identity = readonly (string | number)[]
type NodeOfKind<Kind> = Extract<ViewGraphValue, { readonly kind: Kind }>

export interface HostPatchHooks {
  /** Materialize a child View. Returns `target` itself when patched in place. */
  view(node: ViewHostNode, identity: Identity, target: Element | undefined): Node
  /** Render one graph subtree into candidate DOM. */
  render(value: ViewGraphValue, identity: Identity): Node
}

interface Path {
  readonly up: Path | Identity
  readonly segment: "array" | "fragment" | "element"
  readonly index: number
}

type Item =
  | { readonly kind: "text"; readonly key: undefined; readonly text: string; readonly value: ViewGraphValue; readonly path: Path | Identity }
  | { readonly kind: "element"; readonly key: string | number | undefined; readonly type: string; readonly props: Record<string, unknown> | null; readonly children: readonly unknown[]; readonly value: ViewGraphValue; readonly path: Path | Identity }
  | { readonly kind: "view"; readonly key: string | number | undefined; readonly node: ViewHostNode; readonly value: ViewGraphValue; readonly path: Path | Identity }
  | { readonly kind: "opaque"; readonly key: string | number | undefined; readonly value: ViewGraphValue; readonly path: Path | Identity }
  | MemoItem
  | RowRange

/** A collection row that is only built if its item or a rendered value changed. */
interface MemoItem {
  readonly kind: "memo"
  readonly key: string
  readonly item: unknown
  readonly values: readonly unknown[]
  readonly expand: () => Item
  readonly value: ViewGraphValue
  readonly path: Path | Identity
}

function sameValues(left: readonly unknown[], right: readonly unknown[]): boolean {
  if (left.length !== right.length) return false
  for (let index = 0; index < left.length; index += 1) if (!Object.is(left[index], right[index])) return false
  return true
}

/** The row's rendered values, or undefined when they cannot prove it unchanged. */
export function rowMemoValues(node: KeyedCollectionViewNode, item: unknown, index: number): readonly unknown[] | undefined {
  const values = node.memo?.(item, index)
  // An object could be mutated in place and still compare as unchanged.
  return values?.every(value => value === null || (typeof value !== "object" && typeof value !== "function")) ? values : undefined
}

/** The child list cannot be matched; the caller reconciles the whole body. */
const unsupported = Symbol("mun.host-patch.unsupported")

function identityOf(path: Path | Identity): (string | number)[] {
  const segments: Path[] = []
  let current = path
  while (!Array.isArray(current)) {
    segments.push(current as Path)
    current = (current as Path).up
  }
  const identity = [...current as Identity]
  for (let index = segments.length - 1; index >= 0; index -= 1) identity.push(segments[index].segment, segments[index].index)
  return identity
}

// Their DOM shape or value semantics differ from the graph: parser-owned
// content, form value synchronization or a foreign namespace.
const reconciledTags = new Set([...rawTextHtmlElements, "select", "option", "optgroup", "textarea", "template", "svg", "math"])
// The renderer wraps direct rows and cells of a table in implicit groups.
const tableGroups = new Set(["caption", "colgroup", "thead", "tbody", "tfoot"])

function patchableTag(type: unknown): type is string {
  return typeof type === "string" && type === type.toLowerCase() && !type.includes("-") && !reconciledTags.has(type)
}

// Graph nodes are read the way the core traversal reads them. Only arrays the
// author supplied are snapshotted.
function elementItem(value: ViewGraphValue, key: string | number | undefined, path: Path | Identity): Item {
  const { type, props, children } = value as NodeOfKind<"element">
  const ownKey = props ? ownGraphDataValue(props, "key") : undefined
  const resolvedKey = key ?? (typeof ownKey === "string" || typeof ownKey === "number" ? ownKey : undefined)
  return patchableTag(type) && directKeyedPatchPropsSafe(props ?? null, true, true)
    ? { kind: "element", key: resolvedKey, type, props: props ?? null, children, value, path }
    : { kind: "opaque", key: resolvedKey, value, path }
}

type RowEntry = { readonly item: unknown; readonly index: number; readonly key: string }

/**
 * Consecutive rows whose item, key and values are the previous render's, at the
 * nodes that render wrote. While those nodes are still the live children, in
 * order, there is nothing to visit. Otherwise it expands into its memo rows.
 */
class RowRange {
  readonly kind = "range"
  readonly key = undefined
  // A range is consumed by patchChildren before anything reads it as one item.
  get value(): ViewGraphValue { throw unsupported }
  get path(): Path | Identity { throw unsupported }

  constructor(
    private readonly patch: HostPatch,
    private readonly node: KeyedCollectionViewNode,
    private readonly split: SplitCollectionRows,
    private readonly identity: Identity,
    private readonly sink: Node[],
    /** The node of every row in the previous render, of which this range covers `start` to `end`. */
    private readonly nodes: readonly Node[],
    private readonly start: number,
    private readonly end: number,
  ) {}

  get last(): Node { return this.nodes[this.end - 1] }

  /** The live node after the range, or false when the range is not in place. */
  follow(live: Node | null): Node | null | false {
    const { nodes, end } = this
    for (let index = this.start; index < end; index += 1) {
      if (!live || live !== nodes[index]) return false
      live = live.nextSibling
    }
    return live
  }

  rows(): MemoRow[] {
    return this.split.entries.slice(this.start, this.end).map(entry => {
      return new MemoRow(this.patch, this.node, entry, keyedCollectionChildKey(entry.key, 0), this.split.values[entry.index], this.identity, this.sink)
    })
  }
}

/** One memo row per collection item on every update, so it allocates only itself until expanded. */
class MemoRow implements MemoItem {
  readonly kind = "memo"
  readonly item: unknown
  private expanded: Item | undefined

  constructor(
    private readonly patch: HostPatch,
    private readonly node: KeyedCollectionViewNode,
    private readonly entry: RowEntry,
    readonly key: string,
    readonly values: readonly unknown[],
    private readonly identity: Identity,
    /** Where a split collection collects the node this row ends up at. */
    readonly sink?: Node[],
  ) {
    // A row keeps its identity whether it arrives raw or behind a State proxy.
    this.item = reactiveIdentity(entry.item)
  }

  get index(): number { return this.entry.index }
  get path(): Path { return { up: this.identity, segment: "fragment", index: this.entry.index } }
  get value(): ViewGraphValue { return this.expand().value }

  expand(): Item {
    if (this.expanded) return this.expanded
    const built: Item[] = []
    const { entry } = this
    this.patch.flatten(this.node.content(entry.item, entry.index, entry.key), this.path, built)
    if (built.length !== 1 || built[0].key !== this.key) throw unsupported
    return this.expanded = built[0]
  }
}

class HostPatch {
  visitedViews = false
  /** Row nodes of split collections, recorded once the whole patch succeeds. */
  readonly splitNodes: [key: string, nodes: Node[]][] = []

  constructor(
    private readonly context: DomRenderContext,
    private readonly runtime: DomViewRuntime,
    private readonly ownerKey: string,
    private readonly hooks: HostPatchHooks,
  ) {}

  /** Flatten a child value into one item per DOM node it renders. */
  flatten(value: unknown, path: Path | Identity, items: Item[]): void {
    const kind = ownGraphKind(value)
    if (kind === undefined) {
      const array = safeGraphArrayValues(value)
      if (array) {
        for (let index = 0; index < array.length; index += 1) this.flatten(array[index], { up: path, segment: "array", index }, items)
        return
      }
      const text = compiledTextSlotValue(value)
      if (!text.ok) throw unsupported
      items.push({ kind: "text", key: undefined, text: text.value, value: value as ViewGraphValue, path })
      return
    }
    const graph = value as ViewGraphValue
    if (kind === "element") {
      items.push(elementItem(graph, undefined, path))
    } else if (kind === "view") {
      items.push({ kind: "view", key: undefined, node: graph as ViewHostNode, value: graph, path })
    } else if (kind === "fragment") {
      const { children } = graph as NodeOfKind<"fragment">
      for (let index = 0; index < children.length; index += 1) this.flatten(children[index], { up: path, segment: "fragment", index }, items)
    } else if (kind === "collection") {
      const node = graph as KeyedCollectionViewNode
      const identity = identityOf(path)
      registerGenericStateCollection(node, identity, this.ownerKey, this.context, this.runtime)
      const cacheKey = node.split && `${this.ownerKey}\u0000${viewIdentityKey(identity)}`
      const previous = cacheKey ? this.context.splitRows.get(cacheKey) : undefined
      const split = cacheKey ? splitCollectionRows(node, previous, reactiveMutationVersion()) : undefined
      if (split) {
        this.context.splitRows.set(cacheKey!, split)
        const recorded = this.context.splitNodes.get(cacheKey!)
        const nodes = previous && recorded?.generation === this.context.rowMemoGeneration ? recorded.nodes : undefined
        // Recorded again only if this patch completes.
        this.context.splitNodes.delete(cacheKey!)
        // Rows in a range keep their node; every other row overwrites its own.
        const count = split.entries.length
        const sink = nodes ? nodes.slice(0, count) : new Array<Node>(count)
        sink.length = count
        this.splitNodes.push([cacheKey!, sink])
        const row = (index: number) => {
          const entry = split.entries[index]
          items.push(new MemoRow(this, node, entry, keyedCollectionChildKey(entry.key, 0), split.values[index], identity, sink))
        }
        let start = 0
        const closeRange = (end: number) => {
          if (end > start) items.push(new RowRange(this, node, split, identity, sink, nodes!, start, end))
          start = end + 1
        }
        if (nodes && split.changed) {
          for (const index of split.changed) {
            closeRange(index)
            row(index)
          }
          closeRange(count)
          return
        }
        for (let index = 0; index < count; index += 1) {
          // Reused values are the previous array itself, so identity proves the row unchanged.
          if (nodes && index < previous!.values.length && previous!.values[index] === split.values[index]
            && previous!.entries[index].key === split.entries[index].key) continue
          closeRange(index)
          row(index)
        }
        closeRange(count)
        return
      }
      if (cacheKey) this.context.splitRows.delete(cacheKey)
      for (const entry of keyedCollectionEntries(node)) {
        const values = rowMemoValues(node, entry.item, entry.index)
        if (values) {
          items.push(new MemoRow(this, node, entry, keyedCollectionChildKey(entry.key, 0), values, identity))
        } else {
          this.flatten(node.content(entry.item, entry.index, entry.key), { up: identity, segment: "fragment", index: entry.index }, items)
        }
      }
    } else if (kind === "modified") {
      this.flattenModified(graph, path, items)
    } else {
      throw unsupported
    }
  }


  private flattenModified(value: ViewGraphValue, path: Path | Identity, items: Item[]): void {
    const { modifiers, content } = value as NodeOfKind<"modified">
    let key: string | number | undefined
    let keys: (string | number)[] | undefined
    let onlyKeys = true
    for (const modifier of modifiers) {
      const { name } = modifier
      if (name !== "keyed" && name !== "id") {
        onlyKeys = false
        continue
      }
      const argument = modifier.arguments[0]
      if (typeof argument !== "string" && typeof argument !== "number") throw unsupported
      key = argument
      ;(keys ??= []).push(argument)
    }
    if (!onlyKeys) {
      // The generic renderer applies these modifiers, including their keys.
      items.push({ kind: "opaque", key, value, path })
      return
    }
    const kind = ownGraphKind(content)
    if (kind !== "element" && kind !== "view") throw unsupported
    let contentPath: Path | Identity = path
    if (keys) {
      let identity: Identity = identityOf(path)
      for (const argument of keys) identity = keyedViewIdentity(identity, argument)
      contentPath = identity
    }
    items.push(kind === "element"
      ? elementItem(content, key, contentPath)
      : { kind: "view", key, node: content as ViewHostNode, value: content, path: contentPath })
  }

  /** The live root of an already mounted single-root child View. */
  private viewRoot(item: Item & { kind: "view" }): Node | undefined {
    const identity = identityOf(item.path)
    identity.push("view-type", viewTypeIdentity(item.node.host, item.node.name), "view", item.node.name)
    const boundary = this.runtime.boundaries.get(viewIdentityKey(identity))
    if (!boundary || boundary.host !== item.node.host) return undefined
    if (boundary.currentNodes.length !== 1) throw unsupported
    return boundary.currentNodes[0]
  }

  private matches(item: Item, live: Node): boolean {
    const liveKey = this.context.domKeys.get(live)
    if (item.kind === "view") {
      return this.viewRoot(item) === live && (item.key === undefined || item.key === liveKey)
    }
    return item.key === liveKey
  }

  patchableElement(item: Item & { kind: "element" }, live: Node): live is Element {
    if (live.nodeType !== 1) return false
    const element = live as Element
    if (element.namespaceURI !== HTML_NS || element.localName !== item.type) return false
    const runtime = this.runtime
    // Motion, transition and compiled-template bindings are maintained by the
    // reconciler; a node carrying any of them is left to it.
    if (runtime.motionStates.has(element) || runtime.transitionStates.has(element)
      || runtime.contentTransitionStates.has(element) || runtime.compiledTemplateRoots.has(element)
      || runtime.compiledTemplateNodes.has(element) || this.context.lazyKeys.has(element)) return false
    const previous = this.context.domProps.get(element)
    return !previous || (previous.unsafeHTML === undefined && previous["data-mun-unmanaged"] === undefined)
  }

  patchElement(element: Element, item: Item & { kind: "element" }): void {
    patchDomProps(element, item.props, this.context)
    // Most elements hold exactly one string. Skip flattening and matching.
    if (item.children.length === 1) {
      const child = item.children[0]
      const live = element.firstChild
      if ((typeof child === "string" || typeof child === "number") && live && live.nodeType === 3
        && !live.nextSibling && !this.context.domKeys.has(live)) {
        const text = String(child)
        noteAuthoredText(live as Text, text)
        if (live.nodeValue !== text) live.nodeValue = noteText(text)
        return
      }
    }
    const items: Item[] = []
    for (let index = 0; index < item.children.length; index += 1) {
      this.flatten(item.children[index], { up: item.path, segment: "element", index }, items)
    }
    if (item.type === "table" && items.some(child => child.kind !== "element" || !tableGroups.has(child.type))) throw unsupported
    this.patchChildren(domContentContainer(element), items)
  }

  /** Reconcile one freshly rendered subtree over one live node. */
  private replace(parent: Node, live: Node, candidate: Node): Node {
    const nodes = outputNodes(candidate)
    if (nodes.length !== 1) throw unsupported
    const previous = live.previousSibling
    reconcileDomRange(parent, [live], nodes, this.context)
    const result = previous ? previous.nextSibling : parent.firstChild
    if (!result) throw unsupported
    return result
  }

  private remember(item: Item, node: Node): void {
    if (item.kind !== "memo") return
    this.context.rowMemos.set(node, { item: item.item, values: item.values })
    if (item instanceof MemoRow && item.sink) item.sink[item.index] = node
  }

  private patchItem(parent: Node, item: Item, live: Node): Node {
    if (item.kind === "memo") {
      const previous = this.context.rowMemos.get(live)
      if (previous && previous.item === item.item && sameValues(previous.values, item.values)) {
        if (item instanceof MemoRow && item.sink) item.sink[item.index] = live
        return live
      }
      const node = this.patchItem(parent, item.expand(), live)
      this.remember(item, node)
      return node
    }
    if (item.kind === "text") {
      if (live.nodeType === 3 && !(live.parentElement && this.runtime.contentTransitionStates.has(live.parentElement))) {
        noteAuthoredText(live as Text, item.text)
        if (live.nodeValue !== item.text) live.nodeValue = noteText(item.text)
        return live
      }
    } else if (item.kind === "element") {
      if (this.patchableElement(item, live)) {
        this.patchElement(live, item)
        return live
      }
    } else if (item.kind === "view" && live.nodeType === 1 && this.viewRoot(item) === live) {
      this.visitedViews = true
      const output = this.hooks.view(item.node, identityOf(item.path), live as Element)
      if (output !== live) return this.replace(parent, live, output)
      bindCandidateNode(live, live, this.context)
      return live
    }
    if (item.kind !== "text") this.visitedViews = true
    return this.replace(parent, live, this.hooks.render(item.value, identityOf(item.path)))
  }

  patchChildren(parent: Node, items: readonly Item[]): void {
    // Unchanged structure, by far the most common update: patch in order.
    let live = parent.firstChild
    let aligned = 0
    while (aligned < items.length && live) {
      const item = items[aligned]
      if (item.kind === "range") {
        const after = item.follow(live)
        if (after === false) break
        live = after as ChildNode | null
      } else if (this.matches(item, live)) {
        live = live.nextSibling
      } else {
        break
      }
      aligned += 1
    }
    if (aligned === items.length && !live) {
      let node = parent.firstChild
      for (const item of items) {
        if (item.kind === "range") {
          node = item.last.nextSibling
          continue
        }
        const next: ChildNode | null = node!.nextSibling
        this.patchItem(parent, item, node!)
        node = next
      }
      return
    }
    if (items.some(item => item.kind === "range")) {
      items = items.flatMap(item => item.kind === "range" ? item.rows() : [item])
    }

    const keyed = new Map<string | number, { readonly node: Node; readonly index: number }>()
    const unkeyed: { readonly node: Node; readonly index: number }[] = []
    const current = [...parent.childNodes]
    for (let index = 0; index < current.length; index += 1) {
      const node = current[index]
      // Exit transitions reorder and retain siblings; leave that to the reconciler.
      if (this.runtime.transitionStates.has(node)) throw unsupported
      const key = this.context.domKeys.get(node)
      if (key === undefined) unkeyed.push({ node, index })
      else if (keyed.has(key)) throw unsupported
      else keyed.set(key, { node, index })
    }

    const seen = new Set<string | number>()
    const matched = new Array<{ readonly node: Node; readonly index: number } | undefined>(items.length)
    let unkeyedCursor = 0
    for (let position = 0; position < items.length; position += 1) {
      const item = items[position]
      const key = item.key
      if (key === undefined) {
        const entry = unkeyed[unkeyedCursor]
        if (!entry) throw unsupported
        matched[position] = entry
        unkeyedCursor += 1
        continue
      }
      if (seen.has(key)) throw unsupported
      seen.add(key)
      const entry = keyed.get(key)
      if (entry && this.matches(item, entry.node)) matched[position] = entry
    }
    if (unkeyedCursor !== unkeyed.length) throw unsupported

    const retained = new Set<Node>()
    for (const entry of matched) if (entry) retained.add(entry.node)
    removeNodeBatch(parent, current.filter(node => !retained.has(node)), this.context)

    const desired = new Array<Node>(items.length)
    const inserted: Node[] = []
    const existing: Node[] = []
    const existingIndices: number[] = []
    for (let position = 0; position < items.length; position += 1) {
      const entry = matched[position]
      if (entry) {
        const node = this.patchItem(parent, items[position], entry.node)
        desired[position] = node
        existing.push(node)
        existingIndices.push(entry.index)
      } else {
        this.visitedViews = true
        const next = items[position]
        const source = next.kind === "memo" ? next.expand() : next
        const nodes = outputNodes(this.hooks.render(source.value, identityOf(source.path)))
        if (nodes.length !== 1) throw unsupported
        commitStagedSubtree(nodes[0], this.context)
        this.remember(next, nodes[0])
        desired[position] = nodes[0]
        inserted.push(nodes[0])
      }
    }

    reorderKnownKeyedChildren(parent, existing, existingIndices)
    let anchor: Node | null = null
    for (let position = desired.length - 1; position >= 0; position -= 1) {
      const node = desired[position]
      if (node.parentNode !== parent) parent.insertBefore(node, anchor)
      anchor = node
    }
    for (const node of inserted) bindInsertedSubtree(node, this.context)
  }
}

export type HostPatchResult = "patched" | "unsupported" | "unsupported-after-views"

/**
 * Patch a View body onto its single mounted root element. The root must stay
 * the same element; a body that changes its root type is left to the caller.
 */
export function patchHostBody(
  root: Node,
  graph: ViewGraphValue,
  identity: Identity,
  ownerKey: string,
  context: DomRenderContext,
  runtime: DomViewRuntime,
  hooks: HostPatchHooks,
): HostPatchResult {
  if (context.hydrating || context.activeTransaction?.animation || ownGraphKind(graph) !== "element") return "unsupported"
  const item = elementItem(graph, undefined, identity)
  const patch = new HostPatch(context, runtime, ownerKey, hooks)
  if (item.kind !== "element" || !patch.patchableElement(item, root)) return "unsupported"
  discardDomCollections(runtime, ownerKey)
  try {
    patch.patchElement(root, item)
    for (const [key, nodes] of patch.splitNodes) context.splitNodes.set(key, { generation: context.rowMemoGeneration, nodes })
    return "patched"
  } catch (error) {
    if (error !== unsupported) throw error
    return patch.visitedViews ? "unsupported-after-views" : "unsupported"
  }
}
