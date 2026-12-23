import type { ViewModifierNode } from "./types.js"

/**
 * Where a modifier's attributes land when the chain has wrapping modifiers.
 *
 * `frame` and a View-valued `background`/`overlay` put a new box around the
 * View. Every renderer applies a chain in order, so an attribute written after
 * such a modifier used to land on the outer box: `Button { }.padding(4)
 * .background(.red).accessibilityAddTraits(.isToggle)` put aria-pressed on a
 * `<div>`. A control's semantics belong to the control, so the modifiers below
 * are applied to the View's own host (before the first wrapper), wherever they
 * are written. Their relative order is kept, so the last one still wins.
 *
 * Not moved: `accessibilityHidden`, `accessibilityElement`, `disabled` and
 * gesture modifiers, which are about the whole box including its overlay.
 */
const hostModifierNames = new Set([
  "accessibilityLabel", "accessibilityHint", "accessibilityValue", "accessibilityIdentifier",
  "accessibilityAddTraits", "accessibilityRemoveTraits", "accessibilityExpanded", "accessibilityHasPopup",
  "accessibilityControls", "accessibilityHeading", "accessibilityContainer", "accessibilityLiveRegion", "help",
  "textContentType", "keyboardType", "autocorrectionDisabled", "textInputAutocapitalization", "submitLabel", "fieldName",
])

/** A modifier every renderer draws as a new box around the content. */
export function wrapsContent(modifier: ViewModifierNode): boolean {
  if (modifier.name === "frame" || modifier.name === "box") return true
  return (modifier.name === "background" || modifier.name === "overlay" || modifier.name === "listRowBackground")
    && typeof modifier.arguments[0] !== "string" && modifier.arguments[0] != null
}

/**
 * The order to apply `modifiers` in, as indexes into the chain, or undefined
 * when it is the written order (no host modifier follows a wrapper).
 */
export function hostModifierOrder(modifiers: readonly ViewModifierNode[]): readonly number[] | undefined {
  const first = modifiers.findIndex(wrapsContent)
  if (first < 0) return undefined
  let moved = false
  for (let index = first + 1; index < modifiers.length; index += 1) {
    if (hostModifierNames.has(modifiers[index]!.name)) { moved = true; break }
  }
  if (!moved) return undefined
  const order: number[] = []
  for (let index = 0; index < first; index += 1) order.push(index)
  for (let index = first; index < modifiers.length; index += 1) if (hostModifierNames.has(modifiers[index]!.name)) order.push(index)
  for (let index = first; index < modifiers.length; index += 1) if (!hostModifierNames.has(modifiers[index]!.name)) order.push(index)
  return order
}

/** The index of the outermost wrapping modifier, or -1. */
export function outermostWrapper(modifiers: readonly ViewModifierNode[]): number {
  for (let index = modifiers.length - 1; index >= 0; index -= 1) if (wrapsContent(modifiers[index]!)) return index
  return -1
}

/** Their code is a feature (graph/accessibility-traits.ts); the renderer only has to recognise them. */
export function isTraitModifier(name: string): boolean {
  return name === "accessibilityAddTraits" || name === "accessibilityRemoveTraits"
}

/** Mirrors `textTypeProp` in @mun-ui/web text-input.ts: a requested input type. */
export const requestedInputType = "data-mun-input-type"
