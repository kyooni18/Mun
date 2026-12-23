import type { CompiledTemplateDescriptor, CompiledTemplateValue, ViewGraphValue, ViewModifierNode, ViewNode } from "./types.js"
import { arrayCheck, snapshotArrayValues } from "./arrays.js"
import { isViewNode } from "./nodes.js"
import { outermostWrapper } from "./host-modifiers.js"
import { planStaticModifiers } from "./modifier-boxes.js"
import { inheritEnvironmentScope } from "../observation.js"

/**
 * Semantic host tags. A landmark or heading is the element itself
 * (`<nav>`, `<h2>`), never a `<div role=...>`: the modifier changes the tag
 * of the View's own host element before it is rendered, so SSR and the DOM
 * renderer emit the same tag and hydration adopts it.
 *
 * Only neutral hosts are retagged: a stack's `<div>` and a Text's `<span>`
 * (or a host retagged before). A Button stays a `<button>`.
 */
export const accessibilityContainerTags = Object.freeze({
  main: "main", navigation: "nav", header: "header", footer: "footer", section: "section",
  article: "article", aside: "aside", search: "search", list: "ul", orderedList: "ol", paragraph: "p",
} as const)
/** Containers with no element of their own: a role on the host. */
export const accessibilityContainerRoles = /* @__PURE__ */ Object.freeze({ note: "note", group: "group" } as const)
export const accessibilityHeadingLevels = Object.freeze(["h1", "h2", "h3", "h4", "h5", "h6"] as const)

const neutralHosts = new Set(["div", "span"])

/**
 * A <p> only holds phrasing content: the HTML parser closes it at the first
 * <div>, so SSR markup for a paragraph stack would not hydrate. Only a Text
 * (a <span>) can become a paragraph.
 */
function canHost(original: string, tag: string): boolean {
  return tag === "p" ? original === "span" : neutralHosts.has(original)
}
/** Marks a retagged host with its original tag, for the zero-specificity reset sheet. */
export const semanticTagAttribute = "data-mun-tag"

const warned = new Set<string>()
function warnOnce(message: string): void {
  if (warned.has(message)) return
  warned.add(message)
  console.warn(`[Mün] ${message}`)
}

/** The implicit member a modifier received, as a plain name. */
export function memberName(value: unknown): string | undefined {
  if (typeof value === "string") return value.replace(/^\./, "")
  if (value && typeof value === "object" && typeof (value as { name?: unknown }).name === "string") return (value as { name: string }).name
  return undefined
}

export function headingTag(level: unknown): string {
  const name = memberName(level)
  return name && (accessibilityHeadingLevels as readonly string[]).includes(name) ? name : "h2"
}

/** The tag the modifiers ask for; the last tag modifier in the chain wins. */
export function semanticHostTag(modifiers: readonly ViewModifierNode[]): { readonly tag: string; readonly by: string } | undefined {
  let result: { tag: string; by: string } | undefined
  for (const modifier of modifiers) {
    if (modifier.name === "accessibilityHeading") result = { tag: headingTag(modifier.arguments[0]), by: `.accessibilityHeading(.${headingTag(modifier.arguments[0])})` }
    else if (modifier.name === "accessibilityContainer") {
      const name = memberName(modifier.arguments[0])
      const tag = name && Object.hasOwn(accessibilityContainerTags, name) ? accessibilityContainerTags[name as keyof typeof accessibilityContainerTags] : undefined
      if (tag) result = { tag, by: `.accessibilityContainer(.${name})` }
    }
  }
  return result
}

const retaggedTemplates = new WeakMap<CompiledTemplateDescriptor, Map<string, CompiledTemplateDescriptor | null>>()

function retagTemplateRoot(root: CompiledTemplateValue, tag: string): CompiledTemplateValue | undefined {
  if (root === null || typeof root !== "object" || root.kind !== "element") return undefined
  const original = root.props?.[semanticTagAttribute] ?? root.type
  if (typeof original !== "string" || !canHost(original, tag)) return undefined
  return { ...root, type: tag, props: { ...(root.props ?? {}), [semanticTagAttribute]: original } }
}

function retagTemplate(template: CompiledTemplateDescriptor, tag: string): CompiledTemplateDescriptor | undefined {
  let byTag = retaggedTemplates.get(template)
  if (!byTag) retaggedTemplates.set(template, byTag = new Map())
  if (!byTag.has(tag)) {
    const root = retagTemplateRoot(template.root, tag)
    byTag.set(tag, root ? { ...template, root } : null)
  }
  return byTag.get(tag) ?? undefined
}

/**
 * Returns the node with its host element's tag changed, or undefined when
 * the View has no neutral host of its own (a Button, a Group of several
 * Views, an `if` with no else...).
 */
export function retagHost(value: ViewGraphValue, tag: string, mapChildren?: (child: ViewGraphValue) => ViewGraphValue): ViewGraphValue | undefined {
  if (!isViewNode(value)) {
    if (arrayCheck(value) === true) {
      const items = snapshotArrayValues(value as readonly unknown[]).filter(item => item !== null && item !== undefined && typeof item !== "boolean")
      return items.length === 1 ? retagHost(items[0] as ViewGraphValue, tag, mapChildren) : undefined
    }
    return undefined
  }
  const node = value as ViewNode
  switch (node.kind) {
    case "element": {
      const original = node.props?.[semanticTagAttribute] ?? node.type
      // A List is already a <ul>; .accessibilityContainer(.list) only makes its rows items.
      const same = node.type === tag && mapChildren !== undefined
      if (typeof node.type !== "string" || typeof original !== "string" || !(canHost(original, tag) || same)) return undefined
      return {
        ...node,
        type: tag,
        props: {
          ...(node.props ?? {}),
          ...(same ? {} : { [semanticTagAttribute]: original }),
          // Safari drops list semantics from a list with list-style:none.
          ...(mapChildren ? { role: "list" } : {}),
        },
        children: mapChildren ? node.children.map(child => mapChildren(child as ViewGraphValue)) : node.children,
      } as ViewNode
    }
    case "template": {
      // A compiled body's slots are its dynamic parts, not its children, so a
      // list cannot retag them; the caller falls back to the generic body.
      if (mapChildren) return undefined
      const template = retagTemplate(node.template, tag)
      return template ? { ...node, template } as ViewNode : undefined
    }
    case "modified": {
      // A list item must be the list's direct child, so a row drawn inside a
      // frame or background box makes that outermost box the <li>.
      if (tag === "li" && !mapChildren) {
        const planned = planStaticModifiers(node.content, node.modifiers)
        const outer = outermostWrapper(planned)
        if (outer >= 0) {
          const modifiers = planned.map((modifier, index) => index === outer ? { ...modifier, wrapperTag: tag } : modifier)
          return { ...node, modifiers } as ViewNode
        }
      }
      const content = retagHost(node.content, tag, mapChildren)
      return content === undefined ? undefined : { ...node, content } as ViewNode
    }
    case "view": {
      // The body is retagged each time it renders (a body with no neutral
      // host renders unchanged and warns). The compiled direct-patch plan
      // would bypass render, so it is dropped; the wrapper is memoised so the
      // DOM sees the same render function across rebuilds.
      const { compiledBody: _compiledBody, ...rest } = node
      return { ...rest, render: retaggedRender(node.render, node.name, tag, mapChildren) } as ViewNode
    }
    default:
      return undefined
  }
}

type Render = (props: Record<string, unknown>) => ViewGraphValue
const retaggedRenders = new WeakMap<Render, Map<string, Render>>()
function retaggedRender(render: Render, name: string, tag: string, mapChildren?: (child: ViewGraphValue) => ViewGraphValue): Render {
  let byTag = retaggedRenders.get(render)
  if (!byTag) retaggedRenders.set(render, byTag = new Map())
  const key = mapChildren ? `${tag}+items` : tag
  let wrapped = byTag.get(key)
  if (!wrapped) {
    wrapped = inheritEnvironmentScope(render, (props: Record<string, unknown>) => {
      const body = render(props)
      const retagged = retagHost(body, tag, mapChildren)
      if (retagged === undefined) warnOnce(`${name}'s body has no stack or Text at its root, so it cannot become <${tag}>. Rendered unchanged.`)
      return retagged ?? body
    })
    byTag.set(key, wrapped)
  }
  return wrapped
}

const itemContents = new WeakMap<object, unknown>()

/**
 * The direct children of a list become its items: each child's own host is
 * retagged to <li> (no wrapper box), through arrays, Groups and ForEach.
 */
export function listItems(child: ViewGraphValue): ViewGraphValue {
  if (!isViewNode(child)) {
    if (arrayCheck(child) === true) return snapshotArrayValues(child as readonly unknown[]).map(item => listItems(item as ViewGraphValue)) as ViewGraphValue
    if (child === null || child === undefined || typeof child === "boolean") return child
    warnOnce("A list item must be a View with a stack or Text at its root; bare text was left outside any <li>.")
    return child
  }
  const node = child as ViewNode
  if (node.kind === "fragment") return { ...node, children: node.children.map(item => listItems(item as ViewGraphValue)) } as ViewNode
  if (node.kind === "collection") {
    let content = itemContents.get(node.content) as typeof node.content | undefined
    if (!content) {
      const original = node.content
      content = (item, index, key) => listItems(original(item, index, key))
      itemContents.set(original, content)
    }
    // The compiled row plan creates hosts without content(); use the generic rows.
    const { compiled: _compiled, ...rest } = node
    return { ...rest, content } as ViewNode
  }
  if (node.kind === "modified" && isViewNode(node.content) && (node.content.kind === "collection" || node.content.kind === "fragment")) {
    return { ...node, content: listItems(node.content) } as ViewNode
  }
  const item = retagHost(node, "li")
  if (item === undefined) warnOnce("A list item needs a stack or Text at its root to become <li> (a Button or Link row cannot). Wrap it in an HStack.")
  return item ?? node
}

export function warnNoHost(by: string, tag: string): void {
  warnOnce(tag === "p"
    ? `${by} needs a Text to become <p> (a <p> cannot hold a stack's block content). Ignored.`
    : `${by} needs a stack or Text to become <${tag}>; this View has no element of its own (a Button or Link keeps its tag). Ignored.`)
}
