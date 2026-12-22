/** Browser-owned effects that need a live document, never a native IPC call. */
const svgNS = 'http://www.w3.org/2000/svg'
let serial = 0
interface Effects {
  cancelled: boolean
  svg?: SVGSVGElement
  key?: string
  observer?: ResizeObserver
  mutations?: MutationObserver
  colorSchemeObserver?: MutationObserver
  transformed?: boolean
  variables?: string[]
  /** The props the applied effects were derived from; equal props need no new pass. */
  inputs?: string
}
const effects = new WeakMap<Element, Effects>()

export function colorMultiplyStyle(value: unknown): Record<string, string> {
  const color = String(value)
  // A deterministic, injective CSS identifier also lets repeated modifiers
  // compose in order without every filter reading the last color's value.
  const key = Array.from(color, character => character.codePointAt(0)!.toString(16)).join('-') || 'empty'
  return { [`--mun-color-multiply-color-${key}`]: color, filter: `var(--mun-color-multiply-filter-${key}, brightness(1))` }
}

function colorChannels(document: Document, color: string): number[] | undefined {
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!context) return
  // Let the browser parse CSS colors (including named, rgb and display-p3).
  if (!document.defaultView?.CSS.supports('color', color)) return
  context.clearRect(0, 0, 1, 1)
  context.fillStyle = color
  context.fillRect(0, 0, 1, 1)
  return Array.from(context.getImageData(0, 0, 1, 1).data, n => n / 255)
}

function updateFilters(element: HTMLElement | SVGElement, state: Effects, style: Record<string, unknown>): void {
  const multiplies = Object.entries(style).filter(([name]) => name.startsWith('--mun-color-multiply-color-'))
  const luminance = style['--mun-luminance-to-alpha'] === '1'
  if (multiplies.length === 0 && !luminance) {
    state.svg?.remove(); state.svg = undefined; state.key = undefined
    state.colorSchemeObserver?.disconnect(); state.colorSchemeObserver = undefined
    for (const variable of state.variables ?? []) element.style.removeProperty(variable)
    state.variables = []
    element.style.removeProperty('--mun-luminance-filter')
    return
  }
  const document = element.ownerDocument
  const colors = multiplies.map(([name, color]) => [name.replace('--mun-color-multiply-color-', '--mun-color-multiply-filter-'), color === 'currentColor' ? document.defaultView!.getComputedStyle(element).color : String(color)] as const)
  const key = JSON.stringify([colors, luminance])
  if (state.key === key) return
  state.svg?.remove()
  state.colorSchemeObserver?.disconnect(); state.colorSchemeObserver = undefined
  for (const variable of state.variables ?? []) element.style.removeProperty(variable)
  state.variables = colors.map(([name]) => name)
  const svg = document.createElementNS(svgNS, 'svg')
  svg.setAttribute('data-mun-effect-definitions', '')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('width', '0'); svg.setAttribute('height', '0')
  svg.style.cssText = 'position:absolute;pointer-events:none;overflow:hidden'
  const defs = document.createElementNS(svgNS, 'defs')
  svg.append(defs)
  const filter = (suffix: string) => {
    const node = document.createElementNS(svgNS, 'filter')
    node.id = `mun-effect-${++serial}-${suffix}`
    node.setAttribute('color-interpolation-filters', 'sRGB')
    // Do not clip content effects to the default 10% filter region.
    node.setAttribute('x', '-100%'); node.setAttribute('y', '-100%')
    node.setAttribute('width', '300%'); node.setAttribute('height', '300%')
    defs.append(node)
    return node
  }
  // Keep adaptive colors in CSS. Canvas fillStyle only accepts resolved colors,
  // and baking a palette into transfer slopes would freeze the system scheme.
  let adaptive = false
  for (const [variable, color] of colors) {
    if (color.includes('light-dark(')) {
      adaptive = true
      const node = filter('multiply')
      const flood = document.createElementNS(svgNS, 'feFlood')
      flood.style.setProperty('flood-color', color)
      const multiply = document.createElementNS(svgNS, 'feComposite')
      multiply.setAttribute('in', 'SourceGraphic')
      multiply.setAttribute('operator', 'arithmetic')
      multiply.setAttribute('k1', '1')
      node.append(flood, multiply)
      element.style.setProperty(variable, `url("#${node.id}")`)
      continue
    }
    const channels = colorChannels(document, color)
    if (channels) {
      const node = filter('multiply')
      const transfer = document.createElementNS(svgNS, 'feComponentTransfer')
      for (const [index, channel] of ['R', 'G', 'B', 'A'].entries()) {
        const fn = document.createElementNS(svgNS, `feFunc${channel}`)
        fn.setAttribute('type', 'linear'); fn.setAttribute('slope', String(channels[index]))
        transfer.append(fn)
      }
      node.append(transfer)
      element.style.setProperty(variable, `url("#${node.id}")`)
    } else element.style.setProperty(variable, 'brightness(1)')
  }
  if (luminance) {
    const node = filter('luminance')
    const matrix = document.createElementNS(svgNS, 'feColorMatrix')
    matrix.setAttribute('type', 'luminanceToAlpha')
    node.append(matrix)
    element.style.setProperty('--mun-luminance-filter', `url("#${node.id}")`)
  } else element.style.removeProperty('--mun-luminance-filter')
  document.body.append(svg)
  if (adaptive) {
    const view = document.defaultView!
    // Definitions live outside the rendered subtree. Mirror the scope's allowed
    // schemes so the browser can select light/dark without committing the view.
    const syncScheme = () => {
      svg.style.colorScheme = view.getComputedStyle(element).colorScheme
    }
    syncScheme()
    const observer = new view.MutationObserver(syncScheme)
    for (let scope: Element | null = element; scope; scope = scope.parentElement) {
      observer.observe(scope, { attributes: true, attributeFilter: ['class', 'style'] })
    }
    state.colorSchemeObserver = observer
  }
  state.svg = svg; state.key = key
}

/** Called only for committed props; derived styles stay out of View state. */
export function syncVisualEffects(element: Element, props: Record<string, unknown> | undefined): void {
  const view = element.ownerDocument.defaultView
  if (!view || !(element instanceof view.HTMLElement || element instanceof view.SVGElement)) return
  const style = props?.style && typeof props.style === 'object' ? props.style as Record<string, unknown> : {}
  const transform = props?.['data-mun-transformable'] != null
  const bounce = props?.['data-mun-scroll-bounce'] === 'basedOnSize'
  const enabled = transform || bounce || Object.keys(style).some(name => name.startsWith('--mun-color-multiply-color-')) || style['--mun-luminance-to-alpha'] != null
  let state = effects.get(element)
  if (!enabled && !state) return
  // Commits re-send every prop, and a streaming view commits many times a second. A pass
  // reads computed style and rebuilds the scroll-bounce observers over the whole subtree
  // (which measure on creation), so skip it when nothing it reads has changed; the
  // observers already follow children and size changes.
  const inputs = JSON.stringify([
    transform, bounce, props?.['data-mun-scroll-bounce-axes'] ?? 'all', props?.className ?? props?.class ?? null, style.display ?? null,
    Object.entries(style).filter(([name]) => name.startsWith('--mun-color-multiply-color-') || name === '--mun-luminance-to-alpha'),
  ])
  if (state?.inputs === inputs) return
  if (!state) { state = { cancelled: false }; effects.set(element, state) }
  const current = state
  current.inputs = undefined
  queueMicrotask(() => {
    if (current.cancelled || !element.isConnected) return
    current.inputs = inputs
    if (current.transformed) element.style.display = String(style.display ?? '')
    current.transformed = false
    if (transform && view.getComputedStyle(element).display === 'inline') {
      element.style.display = 'inline-block'
      current.transformed = true
    }
    updateFilters(element, current, style)
    current.observer?.disconnect(); current.mutations?.disconnect()
    current.observer = undefined; current.mutations = undefined
    if (bounce) {
      const axes = props?.['data-mun-scroll-bounce-axes'] ?? 'all'
      const update = () => {
        if (axes === 'all' || axes === 'horizontal') element.style.setProperty('--mun-scroll-bounce-x', element.scrollWidth > element.clientWidth ? 'auto' : 'none')
        if (axes === 'all' || axes === 'vertical') element.style.setProperty('--mun-scroll-bounce-y', element.scrollHeight > element.clientHeight ? 'auto' : 'none')
      }
      const observe = () => {
        current.observer?.disconnect()
        current.observer?.observe(element)
        for (const child of element.children) current.observer?.observe(child)
        update()
      }
      current.observer = new view.ResizeObserver(update)
      current.mutations = new view.MutationObserver(observe)
      current.mutations.observe(element, { childList: true, subtree: true, characterData: true })
      observe()
    } else {
      element.style.removeProperty('--mun-scroll-bounce-x')
      element.style.removeProperty('--mun-scroll-bounce-y')
    }
    if (!enabled) effects.delete(element)
  })
}

export function disposeVisualEffects(element: Element): void {
  const state = effects.get(element)
  if (!state) return
  state.cancelled = true
  state.svg?.remove(); state.observer?.disconnect(); state.mutations?.disconnect(); state.colorSchemeObserver?.disconnect()
  effects.delete(element)
}
