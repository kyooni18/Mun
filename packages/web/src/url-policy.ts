/** Shared URL-attribute policy. This is not an HTML/CSS or resource sandbox. */
const navigationAttributes = new Set(["href", "action", "formaction", "cite", "ping", "xlink:href"])
const resourceAttributes = new Set(["src", "poster", "background", "data", "longdesc", "manifest"])

// Custom elements can route ordinary props through native setters, including
// on removal. Raw markup must be opted into explicitly via unsafeHTML.
const blockedNames = new Set(["srcdoc", "innerhtml", "outerhtml", "__proto__", "constructor", "prototype"])

export function isBlockedDomName(name: string): boolean {
  return blockedNames.has(name.toLowerCase())
}

export function isSafeUrlAttribute(name: string, value: unknown, property = false): boolean {
  name = name.toLowerCase()
  // Event handlers are props (onClick: fn), never string attributes. The HTML
  // parser and setAttribute lowercase names, so ONCLICK="..." is a live handler.
  if (name.startsWith("on") || blockedNames.has(name)) return false
  if (!navigationAttributes.has(name) && !resourceAttributes.has(name)) return true
  if (property && value != null && (typeof value === "object" || typeof value === "function")) return false
  const text = String(value)
  if (name === "ping") return text.split(/\s+/).every(url => isSafeUrlAttribute("href", url))
  // WHATWG URL parsing strips ASCII tab/newline anywhere and leading C0/space.
  // Inspect the scheme only: substrings, entities and percent escapes in a path
  // are not schemes (SSR escapes ampersands before the HTML parser sees them).
  const candidate = text.replace(/[\t\n\r]/g, "").replace(/^[\x00-\x20]+/, "")
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(candidate)?.[1]?.toLowerCase()
  if (!scheme) return true
  if (scheme === "http" || scheme === "https") return true
  if (navigationAttributes.has(name)) return scheme === "mailto" || scheme === "tel" || scheme === "sms"
  if (scheme === "blob") return true
  // Only inert raster images; SVG/HTML data URLs can contain active documents.
  return name !== "data" && scheme === "data" && /^data:image\/(?:png|gif|jpeg|webp|avif|bmp|x-icon);base64,[a-z0-9+/=\s]*$/i.test(candidate)
}
