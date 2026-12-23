export const rotationExtent = "--mun-rotation-extent"

/** Measure only views whose perspective depends on a browser-resolved size. */
export function observeRotationExtent(element: Element): (() => void) | undefined {
  const view = element.ownerDocument.defaultView
  if (!view || !(element instanceof view.HTMLElement || element instanceof view.SVGElement)) return
  const style = element.style
  let lastExtent = -1
  const observer = view.ResizeObserver && new view.ResizeObserver(([entry]) => {
    if (!entry) return
    const box = entry.borderBoxSize?.[0]
    const extent = box
      ? Math.max(box.inlineSize, box.blockSize)
      : Math.max(entry.contentRect.width, entry.contentRect.height)
    if (extent === lastExtent) return
    lastExtent = extent
    style.setProperty(rotationExtent, `${extent}px`)
  })
  if (!observer) return
  observer.observe(element, { box: "border-box" })
  return () => {
    observer.disconnect()
    style.removeProperty(rotationExtent)
  }
}
