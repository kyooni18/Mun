// Text fitting is deliberately a DOM concern: the browser still performs all
// shaping and grapheme measurement. Editable and rich text are never rewritten.
const dynamicSizes: Record<string, number> = {
  xSmall: 0.82, small: 0.88, medium: 0.94, large: 1, xLarge: 1.12,
  xxLarge: 1.23, xxxLarge: 1.35, accessibility1: 1.65,
  accessibility2: 1.94, accessibility3: 2.35, accessibility4: 2.76,
  accessibility5: 3.12,
}

export function textLayoutStyle(name: string, value: unknown): Record<string, string> {
  switch (name) {
    case "dynamicTypeSize": {
      const size = String(value)
      const scale = dynamicSizes[size]
      // Explicit web presets, relative to the user's root font size. There is
      // no browser API for observing the system's iOS Dynamic Type category.
      return scale === undefined ? {} : {
        "--mun-dynamic-type-size": size,
        "font-size": `var(--mun-dynamic-type-${size}, ${scale}rem)`,
      }
    }
    case "truncationMode": return {
      "--mun-truncation-mode": value === "head" || value === "middle" ? value : "tail",
      "text-overflow": "ellipsis", overflow: "hidden", "white-space": "nowrap",
      display: "inline-block", "max-width": "100%", "min-width": "0",
    }
    case "allowsTightening": return { "--mun-allows-tightening": value === false ? "0" : "1" }
    case "minimumScaleFactor": {
      const scale = Number(value)
      return { "--mun-minimum-scale-factor": String(Number.isFinite(scale) ? Math.max(0, Math.min(1, scale)) : 1) }
    }
    default: return {}
  }
}

interface Layout {
  element: HTMLElement
  source: string
  rendered: string
  minimum: number
  tightening: boolean
  truncation: string
  fontSize: string
  letterSpacing: string
  appliedFontSize: string | null
  appliedSpacing: string | null
  lineHeight: string
  appliedLineHeight: string | null
  label: string | null
  title: string | null
  frame: number | null
  resize?: ResizeObserver
  mutations: MutationObserver
  fontsChanged: () => void
}
const layouts = new WeakMap<Element, Layout>()
const pending = new WeakMap<Element, object>()
const observeText = (layout: Layout) => layout.mutations.observe(layout.element, { childList: true, characterData: true, subtree: true })

function capturePendingSource(layout: Layout): void {
  if (layout.mutations.takeRecords().length === 0) return
  const node = textNode(layout.element)
  if (node) layout.source = layout.rendered = node.data
}

function schedule(layout: Layout): void {
  if (layout.frame !== null) return
  layout.frame = layout.element.ownerDocument.defaultView!.requestAnimationFrame(() => {
    layout.frame = null
    update(layout)
  })
}

function textNode(element: HTMLElement): Text | undefined {
  if (element.isContentEditable || element.closest("input,textarea,select,[contenteditable]")) return
  return plainTextNode(element)
}

const plainTextNode = (element: HTMLElement): Text | undefined => element.childNodes.length === 1 && element.firstChild?.nodeType === 3 ? element.firstChild as Text : undefined

function restoreFont(layout: Layout): void {
  const style = layout.element.style
  // A renderer or application may have changed an authored style since the
  // previous measurement; never restore a stale value over that change.
  if (layout.appliedFontSize !== null && style.fontSize === layout.appliedFontSize) style.fontSize = layout.fontSize
  else layout.fontSize = style.fontSize
  if (layout.appliedSpacing !== null && style.letterSpacing === layout.appliedSpacing) style.letterSpacing = layout.letterSpacing
  else layout.letterSpacing = style.letterSpacing
  if (layout.appliedLineHeight !== null && style.lineHeight === layout.appliedLineHeight) style.lineHeight = layout.lineHeight
  else layout.lineHeight = style.lineHeight
  layout.appliedFontSize = layout.appliedSpacing = layout.appliedLineHeight = null
}

function accessibleSource(layout: Layout, shortened: boolean): void {
  const el = layout.element
  for (const [attribute, key] of [["aria-label", "label"], ["title", "title"]] as const) {
    const previous = layout[key]
    if (previous !== null && el.getAttribute(attribute) !== previous) layout[key] = null
    if (shortened && (!el.hasAttribute(attribute) || layout[key] !== null)) {
      el.setAttribute(attribute, layout.source)
      layout[key] = layout.source
    } else if (!shortened && layout[key] !== null) {
      el.removeAttribute(attribute)
      layout[key] = null
    }
  }
}

function update(layout: Layout): void {
  const el = layout.element
  const view = el.ownerDocument.defaultView!
  const node = textNode(el)
  if (!el.isConnected) return
  if (!node) {
    disposeTextLayout(el)
    return
  }
  capturePendingSource(layout)
  layout.mutations.disconnect()
  let measure: HTMLSpanElement | undefined
  try {
    if (node.data !== layout.rendered) layout.source = node.data
    // Measure intrinsic width using the complete source, including after a
    // parent grows. Otherwise an auto-sized truncated span can stay too small.
    if (node.data !== layout.source) node.data = layout.source
    layout.rendered = layout.source
    restoreFont(layout)
    const css = view.getComputedStyle(el)
    // Height-constrained multiline fitting and rich text need separate
    // semantics. Do not silently turn ordinary wrapping text into one line.
    const singleLine = css.whiteSpace === "nowrap" || css.getPropertyValue("-webkit-line-clamp") === "1"
    if (!singleLine) {
      accessibleSource(layout, false)
      return
    }
    const padding = (Number.parseFloat(css.paddingLeft) || 0) + (Number.parseFloat(css.paddingRight) || 0)
    const box = el.clientWidth - padding
    if (box <= 0) return
    // clientWidth is rounded to whole pixels: text that exactly fits must not
    // be cut because its fraction was rounded away.
    const width = box + 0.5
    measure = el.ownerDocument.createElement("span")
    measure.style.cssText = "position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none;white-space:pre;contain:layout style paint"
    for (const property of ["font-family", "font-size", "font-weight", "font-style", "font-stretch", "font-variant", "font-kerning", "font-feature-settings", "font-variation-settings", "letter-spacing", "word-spacing", "text-transform", "direction"]) {
      measure.style.setProperty(property, css.getPropertyValue(property))
    }
    // nowrap collapses whitespace; pre preserves it only when the source does.
    measure.style.whiteSpace = css.whiteSpace.startsWith("pre") ? "pre" : "nowrap"
    el.ownerDocument.body.append(measure)
    const measured = (text: string) => {
      measure!.textContent = text
      return measure!.getBoundingClientRect().width
    }
    const fontSize = Number.parseFloat(css.fontSize)
    const spacing = Number.parseFloat(css.letterSpacing) || 0
    const lineHeight = Number.parseFloat(css.lineHeight)
    const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : undefined
    const clusters = segmenter ? Array.from(segmenter.segment(layout.source), entry => entry.segment) : undefined
    let textWidth = measured(layout.source)
    if (layout.tightening && clusters && clusters.length > 1 && textWidth > width) {
      // A bounded optical tightening, rather than arbitrarily crushing text.
      const tightened = spacing - Math.min(fontSize * 0.05, (textWidth - width) / (clusters.length - 1))
      el.style.letterSpacing = measure.style.letterSpacing = `${tightened}px`
      layout.appliedSpacing = el.style.letterSpacing
      textWidth = measured(layout.source)
    }
    if (layout.minimum < 1 && textWidth > width && Number.isFinite(fontSize)) {
      let low = Math.max(0.01, layout.minimum), high = 1
      for (let i = 0; i < 10; i++) {
        const mid = (low + high) / 2
        measure.style.fontSize = `${fontSize * mid}px`
        if (measured(layout.source) <= width) low = mid
        else high = mid
      }
      el.style.fontSize = measure.style.fontSize = `${fontSize * low}px`
      layout.appliedFontSize = el.style.fontSize
      if (lineHeight > 0) {
        el.style.lineHeight = `${lineHeight * low}px`
        layout.appliedLineHeight = el.style.lineHeight
      }
      textWidth = measured(layout.source)
    }
    let visible = layout.source
    // Tail uses the browser's ellipsis so selection and copying retain the
    // full text. Head/middle need a measured grapheme-safe display string.
    if (clusters && textWidth > width && (layout.truncation === "head" || layout.truncation === "middle")) {
      const shortened = (count: number) => layout.truncation === "head"
        ? `…${clusters.slice(clusters.length - count).join("")}`
        : `${clusters.slice(0, Math.ceil(count / 2)).join("")}…${count === 0 ? "" : clusters.slice(clusters.length - Math.floor(count / 2)).join("")}`
      let low = 0, high = clusters.length - 1
      while (low < high) {
        const mid = Math.ceil((low + high) / 2)
        if (measured(shortened(mid)) <= width) low = mid
        else high = mid - 1
      }
      visible = shortened(low)
    }
    // Keep the existing Text node: reconciliation owns its identity.
    if (node.data !== visible) node.data = visible
    layout.rendered = visible
    accessibleSource(layout, visible !== layout.source)
  } finally {
    measure?.remove()
    observeText(layout)
  }
}

export function syncTextLayout(element: Element, style: unknown, deferred = false): void {
  const view = element.ownerDocument.defaultView
  if (!view || !(element instanceof view.HTMLElement)) return
  const props = style && typeof style === "object" ? style as Record<string, unknown> : {}
  const active = "--mun-minimum-scale-factor" in props || props["--mun-allows-tightening"] === "1" || "--mun-truncation-mode" in props
  if (!active) { disposeTextLayout(element); return }
  let layout = layouts.get(element)
  if (!layout) {
    const node = textNode(element)
    if (!node) {
      // Compiled templates apply props before attaching their text children.
      // One cancellable microtask permits initialization after that commit.
      if (!deferred) {
        const revision = {}
        pending.set(element, revision)
        queueMicrotask(() => {
          if (pending.get(element) !== revision) return
          pending.delete(element)
          if (element.isConnected) syncTextLayout(element, style, true)
        })
      }
      return
    }
    pending.delete(element)
    layout = {
      element, source: node.data, rendered: node.data, minimum: 1, tightening: false, truncation: "",
      fontSize: element.style.fontSize, letterSpacing: element.style.letterSpacing, lineHeight: element.style.lineHeight,
      appliedFontSize: null, appliedSpacing: null, appliedLineHeight: null, label: null, title: null, frame: null,
      mutations: new view.MutationObserver(() => {
        const current = textNode(element)
        // Our own writes occur while disconnected. Every observed write is an
        // authored update, even if it equals the previous truncated display.
        if (current) layout!.source = layout!.rendered = current.data
        schedule(layout!)
      }),
      fontsChanged: () => schedule(layout!),
    }
    layouts.set(element, layout)
    if (view.ResizeObserver) {
      layout.resize = new view.ResizeObserver(() => schedule(layout!))
      layout.resize.observe(element)
      if (element.parentElement) layout.resize.observe(element.parentElement)
    }
    observeText(layout)
    element.ownerDocument.fonts?.addEventListener("loadingdone", layout.fontsChanged)
  }
  layout.minimum = Number(props["--mun-minimum-scale-factor"] ?? 1)
  layout.tightening = props["--mun-allows-tightening"] === "1"
  layout.truncation = String(props["--mun-truncation-mode"] ?? "")
  schedule(layout)
}

/**
 * The renderer skips writes when the live text already equals the next
 * authored text, which hides an authored update that happens to equal the
 * truncated display. Report authored text before that comparison.
 */
export function noteAuthoredText(node: Node, value: string | null): void {
  const element = node.parentElement
  const layout = element && layouts.get(element)
  if (!layout || value === null || node.nodeValue !== layout.rendered || value === layout.source) return
  layout.source = value
  schedule(layout)
}

export function disposeTextLayout(element: Element): void {
  pending.delete(element)
  const layout = layouts.get(element)
  if (!layout) return
  layout.resize?.disconnect()
  capturePendingSource(layout)
  layout.mutations.disconnect()
  if (layout.frame !== null) element.ownerDocument.defaultView?.cancelAnimationFrame(layout.frame)
  element.ownerDocument.fonts?.removeEventListener("loadingdone", layout.fontsChanged)
  restoreFont(layout)
  // A previously fitted Text can become editable. Restore only our own last
  // display; never replace text the user has already changed in the editor.
  const node = plainTextNode(layout.element)
  if (node?.data === layout.rendered && node.data !== layout.source) node.data = layout.source
  accessibleSource(layout, false)
  layouts.delete(element)
}
