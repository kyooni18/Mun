// Set the document default once. A server-rendered shell or hosting page can
// declare its own default ahead of mount.
const installed = new WeakSet<Document>()

export function installColorScheme(document: Document): void {
  const head = document.head
  if (!head || installed.has(document)) return
  if (!head.querySelector('meta[name="color-scheme"]')) {
    const meta = document.createElement("meta")
    meta.name = "color-scheme"
    meta.content = "light dark"
    head.append(meta)
  }
  installed.add(document)
}
