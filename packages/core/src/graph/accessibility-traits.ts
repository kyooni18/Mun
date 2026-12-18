/**
 * SwiftUI accessibility traits on the web. A trait is a statement about the
 * control it is attached to, so its meaning depends on the host element: a
 * selected toggle Button is `aria-pressed="true"`, a selected Link is
 * `aria-current="page"`. Core resolves traits against the built-in control at
 * modifier time and hands the renderer ready attributes, so SSR and the DOM
 * apply the same thing.
 *
 * Traits with no faithful web meaning are rejected by the compiler (see
 * `webAccessibilityTraits` in api-manifest.ts); a mapped trait on a host where
 * it means nothing (`.isSearchField` on a Button) logs one console warning.
 */
import { webAccessibilityTraits } from "../web-accessibility-traits.js"

type Host = "button" | "link" | "textInput" | "other"

interface TraitState {
  readonly added: Set<string>
  readonly removed: Set<string>
}

/** Mirrors `textTypeProp` in @mun-ui/web text-input.ts: a requested input type. */
const requestedInputType = "data-mun-input-type"
const textLikeTypes = new Set(["text", "email", "url", "tel", "search"])
const selectableRoles = new Set(["tab", "option", "row", "gridcell", "treeitem", "columnheader", "rowheader"])

function hostOf(content: unknown): { host: Host; role?: string } {
  let node = content as { kind?: string; type?: string; props?: Record<string, unknown>; template?: { root?: unknown } } | null
  // A compiled body is a template whose root is the control.
  if (node?.kind === "template") node = (node.template?.root ?? null) as typeof node
  if (node?.kind !== "element") return { host: "other" }
  const role = typeof node.props?.role === "string" ? node.props.role : undefined
  if (node.type === "button") return { host: "button", role }
  if (node.type === "a") return { host: "link", role }
  if (node.type === "input" && textLikeTypes.has(String(node.props?.type ?? "text"))) return { host: "textInput", role }
  return { host: "other", role }
}

/** `.isSelected`, `[.isToggle, .isSelected]` or `[]`. */
export function traitList(value: unknown): readonly string[] {
  if (value == null) return []
  if (Array.isArray(value)) return value.flatMap(traitList)
  return [String(value)]
}

const warned = new Set<string>()
function warn(message: string) {
  if (warned.has(message) || typeof console === "undefined") return
  warned.add(message)
  console.warn(`[Mün] ${message}`)
}

export function isTraitModifier(name: string): boolean {
  return name === "accessibilityAddTraits" || name === "accessibilityRemoveTraits"
}

/** Fold every trait modifier of a chain, in order, into one state. */
export function foldTraits(modifiers: readonly { readonly name: string; readonly arguments: readonly unknown[] }[]): TraitState {
  const added = new Set<string>(), removed = new Set<string>()
  for (const modifier of modifiers) {
    if (!isTraitModifier(modifier.name)) continue
    for (const trait of traitList(modifier.arguments[0])) {
      if (modifier.name === "accessibilityAddTraits") { added.add(trait); removed.delete(trait) } else { removed.add(trait); added.delete(trait) }
    }
  }
  return { added, removed }
}

/**
 * The attributes for the folded trait state on `content`. Every attribute a
 * trait can set appears (null when unset), so a later trait modifier in the
 * same chain overrides an earlier one, and a state change clears stale values.
 */
export function traitProps(content: unknown, state: TraitState): Record<string, unknown> {
  const { host, role } = hostOf(content)
  const { added, removed } = state
  const props: Record<string, unknown> = {}
  const toggle = added.has("isToggle")
  const selected = added.has("isSelected")

  if (toggle && host !== "button") warn(".accessibilityAddTraits(.isToggle) only has a web meaning on a Button (aria-pressed); it is ignored here.")
  if (host === "button") {
    props["aria-pressed"] = toggle ? String(selected) : removed.has("isToggle") ? null : undefined
  }
  if (!(host === "button" && toggle)) {
    if (selected && host === "link") props["aria-current"] = "page"
    else if (selected && role && selectableRoles.has(role)) props["aria-selected"] = "true"
    else if (selected) props["aria-current"] = "true"
    else if (removed.has("isSelected")) {
      if (role && selectableRoles.has(role)) props["aria-selected"] = "false"
      else props["aria-current"] = null
    }
  }
  if (added.has("isModal")) props["aria-modal"] = "true"
  else if (removed.has("isModal")) props["aria-modal"] = null

  if (added.has("isLink")) {
    if (host === "button") props.role = "link"
    else if (host !== "link") warn(".accessibilityAddTraits(.isLink) needs a Button or Link; use Link for navigation. Ignored.")
  }
  if (added.has("isButton")) {
    if (host === "link") props.role = "button"
    else if (host !== "button") warn(".accessibilityAddTraits(.isButton) needs a Button or Link; use Button so it also works from the keyboard. Ignored.")
  }
  if (added.has("isSearchField")) {
    if (host === "textInput") props[requestedInputType] = "search"
    else warn(".accessibilityAddTraits(.isSearchField) only applies to a TextField. Ignored.")
  }
  for (const trait of removed) {
    if (!webAccessibilityTraits.remove.includes(trait as never)) warn(`.accessibilityRemoveTraits(.${trait}) has no web mapping and is ignored.`)
  }
  for (const trait of added) {
    if (!webAccessibilityTraits.add.includes(trait as never)) warn(`.accessibilityAddTraits(.${trait}) has no web mapping and is ignored.`)
  }
  for (const key of Object.keys(props)) if (props[key] === undefined) delete props[key]
  return props
}
