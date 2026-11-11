/** Paint existing VectorSymbol paths without replacing geometry or transition identity. */
const attribute = 'data-mun-symbol-rendering-mode'
const modes = ['automatic', 'multicolor', 'monochrome', 'hierarchical', 'palette']
const scope = `:where(${modes.map(mode => `[${attribute}="${mode}"]`).join(',')})`
const symbol = ':where(svg[data-mun="VectorSymbol"])'
const rules = (suffix: string, declarations: string): string =>
  `${scope} ${symbol}>path${suffix},${symbol}${scope}>path${suffix}{${declarations}}`

export function symbolRenderingProps(value: unknown): Record<string, unknown> {
  return { [attribute]: value == null ? 'automatic' : String(value) }
}

/** Include alongside controlStylesCSS when server-rendering symbol rendering modes. */
export const symbolRenderingCSS = [
  ...modes.map(mode => `[${attribute}="${mode}"]{
    --mun-symbol-paint:${mode === 'automatic' || mode === 'multicolor' ? 'initial' : 'currentColor'};
    --mun-symbol-secondary-opacity:${mode === 'hierarchical' ? '.65' : '1'};
    --mun-symbol-tertiary-opacity:${mode === 'hierarchical' ? '.35' : '1'};
    --mun-symbol-nonpalette-color:${mode === 'palette' ? 'initial' : 'currentColor'};
  }`),
  rules('', 'color:var(--mun-symbol-nonpalette-color,var(--mun-symbol-palette-primary,currentColor));opacity:var(--mun-symbol-authored-opacity,1)'),
  rules(':nth-of-type(2)', 'color:var(--mun-symbol-nonpalette-color,var(--mun-symbol-palette-secondary,var(--mun-secondary-foreground,currentColor)));opacity:calc(var(--mun-symbol-authored-opacity,1)*var(--mun-symbol-secondary-opacity,1))'),
  rules(':nth-of-type(n+3)', 'color:var(--mun-symbol-nonpalette-color,var(--mun-symbol-palette-tertiary,var(--mun-tertiary-foreground,currentColor)));opacity:calc(var(--mun-symbol-authored-opacity,1)*var(--mun-symbol-tertiary-opacity,1))'),
  rules(':not([fill="none"])', 'fill:var(--mun-symbol-paint,var(--mun-symbol-authored-fill,black))'),
  rules('[stroke]:not([stroke="none"])', 'stroke:var(--mun-symbol-paint,var(--mun-symbol-authored-stroke,none))'),
].join('\n')

const installed = new WeakSet<Document>()
export function syncSymbolRenderingMode(element: Element): void {
  const document = element.ownerDocument
  if (installed.has(document) || !element.hasAttribute(attribute)) return
  if (!document.querySelector('style[data-mun-symbol-rendering]')) {
    const style = document.createElement('style')
    style.setAttribute('data-mun-symbol-rendering', '')
    style.textContent = symbolRenderingCSS
    ;(document.head ?? document.documentElement).appendChild(style)
  }
  installed.add(document)
}
