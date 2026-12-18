import type { ViewGraphValue } from "@mun-ui/core/compat"
import type { CollectionRowShape } from "@mun-ui/core/internal/runtime"
import { isEventPropName, type DomRenderContext } from "./shared.js"
import { domEventName, patchDomProps } from "./props.js"

/**
 * A hydrated collection row whose server DOM matched its compiled shape byte for
 * byte. Nothing in it is activated: its graph, props and listeners are built the
 * first time an event reaches it or an update patches it. Until then the row has
 * no listeners, so dispatching to it before activation would lose the event; a
 * capture listener on the mount container activates it first. Listeners added
 * to the target during capture still run for that same dispatch.
 */
export interface LazyHydratedRow {
  readonly content: (item: unknown, index: number, key: string) => ViewGraphValue
  readonly item: unknown
  readonly index: number
  readonly key: string
}

type GraphElement = { readonly kind: "element"; readonly type: unknown; readonly props: Record<string, unknown> | null; readonly children: readonly unknown[] }
type GraphModified = { readonly kind: "modified"; readonly content: unknown; readonly modifiers: readonly { readonly name: string }[] }

function rowElement(value: unknown): GraphElement | undefined {
  let current = value as GraphModified | GraphElement | null
  while (current && typeof current === "object" && current.kind === "modified") {
    if (!current.modifiers.every(modifier => modifier.name === "keyed" || modifier.name === "id")) return undefined
    current = current.content as GraphModified | GraphElement
  }
  return current && typeof current === "object" && current.kind === "element" ? current : undefined
}

const primitive = (value: unknown) => value === null || value === undefined || ["string", "number", "boolean"].includes(typeof value)

/**
 * Whether a row's graph is exactly its compiled shape plus event handlers, the
 * only props the shape cannot carry. Anything else (refs, lifecycle, views,
 * extra attributes) needs the ordinary hydration path. Collects event names.
 */
export function rowGraphMatchesShape(value: unknown, shape: CollectionRowShape, events: Set<string>): boolean {
  const element = rowElement(value)
  if (!element || element.type !== shape[0]) return false
  const [, attributes, ...children] = shape
  const names = new Set(attributes.map(([name]) => name))
  for (const [key, prop] of Object.entries(element.props ?? {})) {
    if (key === "key" || names.has(key)) continue
    if (isEventPropName(key) && typeof prop === "function") { events.add(domEventName(key)); continue }
    return false
  }
  if (element.children.length !== children.length) return false
  for (let index = 0; index < children.length; index += 1) {
    const child = children[index]
    const graph = element.children[index]
    if (Array.isArray(child)) {
      if (!rowGraphMatchesShape(graph, child as unknown as CollectionRowShape, events)) return false
    } else if (!primitive(graph)) {
      return false
    }
  }
  return true
}

function applyRowGraph(value: unknown, live: Element, context: DomRenderContext): void {
  const element = rowElement(value)
  if (!element) return
  patchDomProps(live, element.props, context)
  let child = live.firstElementChild
  for (const graph of element.children) {
    if (primitive(graph)) continue
    if (!child) return
    applyRowGraph(graph, child, context)
    child = child.nextElementSibling
  }
}

/** Build a lazy row's props and listeners on its server DOM. */
export function activateLazyRow(row: Element, context: DomRenderContext): void {
  const lazy = context.lazyHydratedRows?.get(row)
  if (!lazy) return
  context.lazyHydratedRows!.delete(row)
  // A reconciler that rebuilt the row's props has already activated it.
  if (context.domProps.has(row)) return
  applyRowGraph(lazy.content(lazy.item, lazy.index, lazy.key), row, context)
}

export function installLazyRowActivation(container: Element, context: DomRenderContext): () => void {
  const rows = context.lazyHydratedRows
  const events = context.lazyRowEvents
  if (!rows || !events || events.size === 0) return () => {}
  const listener = (event: Event) => {
    for (let node = event.target as Node | null; node && node !== container; node = node.parentNode) {
      if (rows.has(node as Element)) { activateLazyRow(node as Element, context); return }
    }
  }
  const types = [...events]
  for (const type of types) container.addEventListener(type, listener, true)
  return () => { for (const type of types) container.removeEventListener(type, listener, true) }
}
