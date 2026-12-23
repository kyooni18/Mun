/**
 * Text keeps its line breaks and spaces (`white-space: pre-wrap`, inherited from
 * the mount root; see hit-testing.ts). Server HTML is laid out before the client
 * marks the root, and changing an inherited text property lays the whole page
 * out again: 40 ms after hydrating 5,000 rows. So a hydrated root
 * whose text has nothing to preserve stays unmarked until Mün writes a text that
 * does.
 */
const waiting = new Set<Element>()
const collapsible = /[\t\n\r\f]| {2}|^ | $/
const collapsibleHTML = /[\t\n\r\f]| {2}|^ | $|> | </

function preserve(root: Element): void {
  waiting.delete(root)
  root.setAttribute?.("data-mun-root", "")
}

/** Mark a mount root. `html` is its server HTML when hydrating. */
export function markMountRoot(root: Element, html?: string): void {
  if (html === undefined || collapsibleHTML.test(html)) return preserve(root)
  waiting.add(root)
}

export function releaseMountRoot(root: Element): void {
  waiting.delete(root)
}

/** Pass every text Mün writes to the page through here. */
export function noteText(text: string): string {
  if (waiting.size > 0 && collapsible.test(text)) for (const root of waiting) preserve(root)
  return text
}

export function noteHTML(html: string): string {
  if (waiting.size > 0 && collapsibleHTML.test(html)) for (const root of waiting) preserve(root)
  return html
}
