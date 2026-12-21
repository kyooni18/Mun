/**
 * SwiftUI's `.pointerStyle(_:)` (macOS 15): the pointer shown while it is over the View.
 *
 * The style is a `PointerStyle` member, written as an implicit member (`.link`), which Mün
 * lowers to its name. Each maps to the CSS cursor a browser engine draws as the same AppKit
 * cursor (WebKit on macOS: `text` → NSCursor.iBeam, `pointer` → pointingHand,
 * `col-resize` → resizeLeftRight, `grab`/`grabbing` → open/closed hand).
 *
 * `nil` (or `.default` where the platform default is meant) restores the arrow-or-inherited
 * default: `nil` removes the style so the View shows what its container shows, as in SwiftUI.
 */
export const pointerStyleCursors: Readonly<Record<string, string>> = Object.freeze({
  default: "default",
  horizontalText: "text",
  verticalText: "vertical-text",
  link: "pointer",
  grabIdle: "grab",
  grabActive: "grabbing",
  columnResize: "col-resize",
  rowResize: "row-resize",
  rectSelection: "crosshair",
  zoomIn: "zoom-in",
  zoomOut: "zoom-out",
})

/** The CSS `cursor` for a `.pointerStyle` value, or undefined for `nil` / an unknown style. */
export function pointerStyleCursor(value: unknown): string | undefined {
  if (value == null) return undefined
  const name = typeof value === "string" ? value : undefined
  if (name === undefined || !Object.hasOwn(pointerStyleCursors, name)) return undefined
  return pointerStyleCursors[name]
}
