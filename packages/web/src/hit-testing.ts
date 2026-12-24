/**
 * SwiftUI only hits what a View draws; a CSS box takes clicks over its whole
 * area. These elements only place their content, so they step aside and their
 * children take the clicks. Events still bubble, so a gesture on a stack hears
 * them. Every rule has zero specificity: app CSS always wins, and a stack with a
 * `className` is left to it. `--mun-hit-testing` is `none` below
 * `.allowsHitTesting(false)`.
 */
const stacks = `[data-mun]:is(${["VStack", "HStack", "ZStack", "Grid", "GeometryReader", "Spacer"].map(name => `[data-mun="${name}"]`).join(",")}):not([class])`
const box = "[data-mun-box]:not([class])"
const shape = '[data-mun-hit="shape"]'
const hit = "pointer-events:var(--mun-hit-testing,auto)"

export const hitTestingCSS = [
  // Text keeps its line breaks and spaces. Set once and inherited, so `nowrap` on any element below still wins.
  // A hydrated root is only marked once some text needs it (preserved-spaces.ts).
  ":where([data-mun-root]){white-space:pre-wrap}",
  // `.border` draws with the inline outline, which would hide the focus ring: it reads this variable first.
  // Not scoped to the root: marking the root would then restyle every element of a hydrated page.
  ":where(:focus-visible){--mun-focus-ring:auto 2px Highlight}",
  '@property --mun-focus-ring{syntax:"*";inherits:false}',
  // Browsers test a rule ending in `>*` on every element. One plain compound per
  // `:where()`, starting with an attribute, lets them skip it from the ancestors:
  // merging these three rules made mounting 5,000 rows 3 ms slower.
  `:where(${stacks})>*{${hit}}`,
  `:where(${box})>*{${hit}}`,
  `:where(${shape})>*{${hit}}`,
  `:where(${stacks},${box}){pointer-events:none}`,
  // Drawn by the element itself: a background colour, or `.contentShape(Rectangle())`.
  `:where([data-mun-hit]){${hit}}`,
  // Any other content shape is a clipped layer behind the content.
  `:where(${shape}){pointer-events:none;position:relative;isolation:isolate}`,
  `:where(${shape})::before{content:"";position:absolute;inset:0;z-index:-1;clip-path:var(--mun-content-shape);${hit}}`,
].join("\n")

/**
 * SwiftUI's default spacing depends on the two neighbours. A stack without
 * `spacing:` has `gap: var(--mun-spacing,8px)`; these take back part of it, as
 * SwiftUI on macOS does: none between two Texts in a column (a padded Text
 * counts as a box), 5 points from a box down to a Text, and the gap is the
 * Spacer's own minimum length, not added to it. Each rule ends in a tag or an
 * attribute, so other elements are not tested against it.
 */
const text = 'span:not([data-mun]):not([style*="padding"])'
const column = ':where([data-mun="VStack"][style*="--mun-spacing"])'
const row = ':where([data-mun="HStack"][style*="--mun-spacing"])'
const spacer = '[data-mun="Spacer"]'
export const stackSpacingCSS = [
  `${column}>:where(:not(${text}))+:where(${text}){margin-block-start:-3px}`,
  `${column}>:where(${text})+:where(${text}){margin-block-start:calc(-1 * var(--mun-spacing,8px))}`,
  `${column}>:where(${spacer}:not(:first-child)){margin-block-start:calc(-1 * var(--mun-spacing,8px))}`,
  `${column}>:where(${spacer}[data-mun-min]:not(:last-child)){margin-block-end:calc(-1 * var(--mun-spacing,8px))}`,
  `${row}>:where(${spacer}:not(:first-child)){margin-inline-start:calc(-1 * var(--mun-spacing,8px))}`,
  `${row}>:where(${spacer}[data-mun-min]:not(:last-child)){margin-inline-end:calc(-1 * var(--mun-spacing,8px))}`,
].join("\n")

const installed = new WeakSet<Document>()

export function installHitTesting(document: Document): void {
  const head = document.head
  if (!head || installed.has(document)) return
  const style = document.createElement("style")
  style.setAttribute("data-mun-hit-testing", "")
  style.textContent = `${hitTestingCSS}\n${stackSpacingCSS}`
  // First, so an app's own zero-specificity rules win too.
  head.prepend(style)
  installed.add(document)
}
