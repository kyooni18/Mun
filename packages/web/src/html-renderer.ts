import type { ViewGraphValue } from "@mun-ui/core/compat"

type HTMLRenderer = (value: ViewGraphValue) => string
let renderer: HTMLRenderer | undefined

/**
 * `mount` writes HTML only into a container that is not a real DOM element.
 * Browsers never need that, so `ssr.js` registers itself here instead of being
 * imported by the DOM renderer and downloaded by every app.
 */
export function installHTMLRenderer(next: HTMLRenderer): void { renderer = next }

export function htmlRenderer(): HTMLRenderer {
  if (!renderer) throw new TypeError("mount needs a DOM element; import renderToHTML from @mun-ui/web to mount into another container")
  return renderer
}
