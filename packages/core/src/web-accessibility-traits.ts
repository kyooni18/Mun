/**
 * Traits the web maps (see graph/accessibility-traits.ts); any other trait name
 * is a compile error. Kept apart from api-manifest.ts so the runtime can read
 * it without bundling the whole SwiftUI manifest into apps.
 */
export const webAccessibilityTraits = Object.freeze({
  add: Object.freeze(["isSelected", "isToggle", "isModal", "isHeader", "isLink", "isButton", "isSearchField"] as const),
  remove: Object.freeze(["isSelected", "isToggle", "isModal"] as const),
})
