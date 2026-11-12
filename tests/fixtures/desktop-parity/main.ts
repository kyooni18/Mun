// The SAME production bundle executes in Chromium and the Tauri WKWebView.
// These are scoped behavioral/CSS contracts, not a pixel- or SwiftUI-parity claim.
import * as C from '@mun-ui/core'
import * as W from '@mun-ui/core/web-primitives'
import { mount, renderToHTML } from '@mun-ui/web'
import App from './App.mun'
import { runText } from './text.ts'
import { runStyles } from './styles.ts'
import { runEffects } from './effects.ts'
import { runControlsParity } from './controls.ts'
import { runAccessibility } from './accessibility.ts'
import { runInteraction } from './interaction.ts'
const root = document.getElementById('root')!
root.style.cssText = 'width:800px; min-height:400px; font:16px/20px sans-serif; position:relative'
document.body.style.margin = '0'
const results: any[] = []
const errors: string[] = []
window.addEventListener('error', (e) => errors.push(e.message))
window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)))
window.addEventListener('securitypolicyviolation', (e) =>
  errors.push(`CSP ${e.violatedDirective}: ${e.blockedURI}`),
)
let dispose = () => {}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const settle = async () => {
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  await pause(20)
}
const check = (ok: unknown, message: string) => {
  if (!ok) throw Error(message)
}
const eq = (a: unknown, b: unknown, name = 'value') =>
  check(
    JSON.stringify(a) === JSON.stringify(b),
    `${name}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`,
  )
const near = (a: number, b: number, name: string) =>
  check(Math.abs(a - b) <= 1, `${name}: expected ${b} ±1, got ${a}`)
async function show(view: any) {
  dispose()
  root.replaceChildren()
  dispose = mount(view, root)
  await settle()
  return root.firstElementChild as HTMLElement
}
async function test(id: string, apis: string[], evidence: string, run: () => unknown) {
  const started = performance.now()
  try {
    const observation = await run()
    results.push({
      id,
      apis,
      evidence,
      status: 'PASS',
      observation: observation ?? null,
      ms: performance.now() - started,
    })
  } catch (error) {
    results.push({
      id,
      apis,
      evidence,
      status: 'FAIL',
      error: String(error),
      ms: performance.now() - started,
    })
  }
}
const rect = (el: Element) => el.getBoundingClientRect()
const find = (name: string) =>
  root.querySelector(`[data-accessibility-id="${name}"]`) as HTMLElement
let viewSerial = 0
const reactive = (body: () => any) =>
  C.defineView(`Parity${++viewSerial}`, {
    initializers: [C.initializer('Parity()', (args) => args.length === 0)],
    body,
  })()
const binding = (value: any) => {
  const state = C.State(value)
  return { state, ref: C.Binding(state) }
}

// Explicit public contracts. Check *computed* browser values, not just emitted styles.
// Paint, font availability and every overload remain outside these contracts.
const cssCases: [string, any[], string, string][] = [
  ['margin', [7], 'margin-left', '7px'],
  ['gap', [9], 'gap', '9px'],
  ['fontSize', [23], 'font-size', '23px'],
  ['bold', [], 'font-weight', '700'],
  ['fontWeight', ['semibold'], 'font-weight', '600'],
  ['italic', [], 'font-style', 'italic'],
  ['underline', [], 'text-decoration-line', 'underline'],
  ['strikethrough', [], 'text-decoration-line', 'line-through'],
  ['monospacedDigit', [], 'font-variant-numeric', 'tabular-nums'],
  ['kerning', [2], 'letter-spacing', '2px'],
  ['tracking', [3], 'letter-spacing', '3px'],
  ['baselineOffset', [4], 'top', '-4px'],
  ['lineSpacing', [6], 'line-height', '26px'],
  ['multilineTextAlignment', ['trailing'], 'text-align', 'end'],
  ['textCase', ['uppercase'], 'text-transform', 'uppercase'],
  ['foreground', ['rgb(1, 2, 3)'], 'color', 'rgb(1, 2, 3)'],
  ['foregroundStyle', ['rgb(4, 5, 6)'], 'color', 'rgb(4, 5, 6)'],
  ['background', ['rgb(7, 8, 9)'], 'background-color', 'rgb(7, 8, 9)'],
  ['opacity', [0.4], 'opacity', '0.4'],
  ['aspectRatio', [2], 'aspect-ratio', '2 / 1'],
  ['scaledToFit', [], 'object-fit', 'contain'],
  ['scaledToFill', [], 'object-fit', 'cover'],
  ['layoutPriority', [1], 'flex-shrink', '0.5'],
  ['zIndex', [4], 'z-index', '4'],
  ['gridCellColumns', [2], 'grid-column-start', 'span 2'],
  ['gridCellAnchor', ['center'], 'place-self', 'center'],
  ['gridColumnAlignment', ['trailing'], 'justify-self', 'end'],
  ['scaleEffect', [1.5], 'scale', '1.5'],
  ['rotationEffect', [30], 'rotate', '30deg'],
  ['offset', [3, 7], 'translate', '3px 7px'],
  [
    'transformEffect',
    [{ a: 1, b: 0, c: 0, d: 1, tx: 3, ty: 4 }],
    'transform',
    'matrix(1, 0, 0, 1, 3, 4)',
  ],
  ['projectionEffect', ['matrix(1, 0, 0, 1, 5, 6)'], 'transform', 'matrix(1, 0, 0, 1, 5, 6)'],
  ['clipped', [], 'overflow', 'hidden'],
  ['cornerRadius', [9], 'border-top-left-radius', '9px'],
  ['border', ['rgb(1, 2, 3)', 2], 'border-top-width', '2px'],
  ['shadow', ['rgb(1, 2, 3)', 4, 2, 3], 'box-shadow', 'rgb(1, 2, 3) 2px 3px 4px 0px'],
  ['blur', [2], 'filter', 'blur(2px)'],
  ['brightness', [0.2], 'filter', 'brightness(1.2)'],
  ['contrast', [1.4], 'filter', 'contrast(1.4)'],
  ['saturation', [0.4], 'filter', 'saturate(0.4)'],
  ['grayscale', [0.3], 'filter', 'grayscale(0.3)'],
  ['hueRotation', [40], 'filter', 'hue-rotate(40deg)'],
  ['colorInvert', [], 'filter', 'invert(1)'],
  ['blendMode', ['multiply'], 'mix-blend-mode', 'multiply'],
  ['compositingGroup', [], 'isolation', 'isolate'],
  ['tint', ['rgb(1, 2, 3)'], 'accent-color', 'rgb(1, 2, 3)'],
  ['backgroundStyle', ['rgb(1, 2, 3)'], 'background-color', 'rgb(1, 2, 3)'],
  ['hidden', [], 'visibility', 'hidden'],
  ['allowsHitTesting', [false], 'pointer-events', 'none'],
  ['preferredColorScheme', ['dark'], 'color-scheme', 'dark'],
  ['scrollDisabled', [true], 'overflow', 'hidden'],
  ['scrollIndicators', ['hidden'], 'scrollbar-width', 'none'],
  ['scrollClipDisabled', [], 'overflow', 'visible'],
  ['listRowInsets', [8], 'padding-left', '8px'],
  ['listRowBackground', ['rgb(1, 2, 3)'], 'background-color', 'rgb(1, 2, 3)'],
  ['listRowSeparator', ['hidden'], 'border-block-start-style', 'none'],
  ['listSectionSeparator', ['hidden'], 'border-block-start-style', 'none'],
  ['style', [{ letterSpacing: '4px' }], 'letter-spacing', '4px'],
]
const attrCases: [string, any[], string, string][] = [
  ['accessibilityLabel', ['Label'], 'aria-label', 'Label'],
  ['accessibilityHint', ['Hint'], 'aria-description', 'Hint'],
  ['accessibilityValue', ['Value'], 'aria-valuetext', 'Value'],
  ['accessibilityHidden', [true], 'aria-hidden', 'true'],
  ['accessibilityIdentifier', ['item'], 'data-accessibility-id', 'item'],
  ['accessibilityHeading', ['h3'], 'aria-level', '3'],
  ['accessibilityElement', ['contain'], 'role', 'group'],
  ['className', ['parity-class'], 'class', 'parity-class'],
  ['withProps', [{ 'data-test': 'value' }], 'data-test', 'value'],
]
async function run() {
  for (const [name, args, property, expected] of cssCases)
    await test(
      `css.${name}`,
      [`modifier:${name}`],
      `Computed ${property}; representative argument only, no paint assertion`,
      async () => {
        const el = await show(
          (C.Text('Sample').style({ fontSize: '20px', display: 'inline-block' }) as any)[name](
            ...args,
          ),
        )
        const value = getComputedStyle(el).getPropertyValue(property).trim()
        eq(value, expected, property)
        return value
      },
    )
  for (const [name, args, attribute, expected] of attrCases)
    await test(
      `attribute.${name}`,
      [`modifier:${name}`],
      `DOM ${attribute}; screen reader behavior not tested`,
      async () => {
        const el = await show((C.Text('Sample') as any)[name](...args))
        eq(el.getAttribute(attribute), expected, attribute)
        return expected
      },
    )
  await test(
    'layout.stacks',
    [
      'View:HStack',
      'View:VStack',
      'View:ZStack',
      'View:Spacer',
      'View:Text',
      'modifier:frame',
      'modifier:padding',
    ],
    'Measured stack axes, spacing, fill, padding and overlay placement',
    async () => {
      await show(
        C.VStack(
          { spacing: 10, alignment: 'leading' },
          C.HStack(
            { spacing: 8 },
            C.Text('A').frame({ width: 30, height: 20 }),
            C.Text('B').frame({ width: 40, height: 20 }),
          ),
          C.HStack(C.Text('L'), C.Spacer(), C.Text('R')).frame({ width: 300 }),
          C.ZStack(
            C.Rectangle().frame({ width: 100, height: 60 }),
            C.Text('Center').frame({ width: 40, height: 20 }),
          ),
        ).padding(12),
      )
      const h = root.querySelectorAll('[data-mun="HStack"]')
      const a = rect(h[0].children[0])
      const b = rect(h[0].children[1])
      near(b.left - a.right, 8, 'HStack spacing')
      near(b.top, a.top, 'HStack axis')
      near(rect(h[1]).top - rect(h[0]).bottom, 10, 'VStack spacing')
      near(rect(h[0]).left, 12, 'padding')
      near(rect(h[1]).width, 300, 'frame')
      check(rect(h[1].children[2]).left - rect(h[1].children[0]).right > 240, 'Spacer fills')
      const z = root.querySelector('[data-mun="ZStack"]')!
      const x = rect(z.children[0]),
        y = rect(z.children[1])
      near(y.left + y.width / 2, x.left + x.width / 2, 'ZStack x')
      near(y.top + y.height / 2, x.top + x.height / 2, 'ZStack y')
      return { spacing: 8, padding: 12, width: 300 }
    },
  )
  await test(
    'layout.grid',
    ['View:Grid', 'modifier:gridCellColumns'],
    'Measured track widths, spanning and gap',
    async () => {
      await show(
        C.Grid({ columns: 3 }, C.Text('wide').gridCellColumns(2), C.Text('narrow'))
          .gap(10)
          .style({ width: '320px' }),
      )
      const el = root.querySelector('[data-mun="Grid"]')!
      near(rect(el.children[0]).width, 210, 'span')
      near(rect(el.children[1]).width, 100, 'track')
      return [210, 100]
    },
  )
  await test(
    'layout.transforms',
    ['modifier:scaleEffect', 'modifier:rotationEffect', 'modifier:offset', 'modifier:position'],
    'Measured transformed bounds and center-position contract',
    async () => {
      let el = await show(
        C.Rectangle()
          .frame({ width: 100, height: 40 })
          .scaleEffect(2)
          .rotationEffect(90)
          .offset(20, 30),
      )
      near(rect(el).width, 80, 'rotated width')
      near(rect(el).height, 200, 'rotated height')
      el = await show(C.Rectangle().frame({ width: 40, height: 20 }).position(100, 80))
      near(rect(el).left, 80, 'center x')
      near(rect(el).top, 70, 'center y')
      return [80, 200, 80, 70]
    },
  )
  await test(
    'text.wrapping-clamp',
    ['View:Text', 'modifier:lineLimit', 'modifier:fixedSize'],
    'Measured line wrapping and two-line clamp without flex collapse',
    async () => {
      const value = 'one two three four five six seven eight nine ten '.repeat(6)
      const el = await show(
        C.VStack(
          C.Text(value).frame({ width: 120 }),
          C.Text(value).lineLimit(2).frame({ width: 120 }),
          C.Text('fixed').fixedSize(),
        ),
      )
      const texts = el.querySelectorAll('span')
      check(rect(texts[0]).height > 60, 'text must wrap')
      near(rect(texts[1]).height, 40, 'two lines')
      check(rect(texts[2]).width < 120, 'intrinsic text width')
      return 'wrap + clamp + intrinsic'
    },
  )
  await test(
    'mun.state-binding-identity',
    [
      'View:Button',
      'View:TextEditor',
      'View:ForEach',
      'modifier:accessibilityIdentifier',
      'modifier:onTapGesture',
      'modifier:foregroundStyle',
      'modifier:font',
    ],
    'Compiled .mun State/Binding, event, keyed reorder and focus/Unicode selection retention',
    async () => {
      await show(App)
      const editor = root.querySelector('textarea')!
      editor.focus()
      editor.setSelectionRange(6, 8)
      find('increment').click()
      await settle()
      eq(find('increment').textContent, 'Count: 1')
      eq(document.activeElement === editor, true, 'focus')
      eq([editor.selectionStart, editor.selectionEnd], [6, 8], 'selection')
      eq(getComputedStyle(find('tap')).color, 'rgb(255, 59, 48)', 'typed .red shorthand')
      eq(getComputedStyle(find('tap')).fontSize, '17px', 'typed .headline shorthand')
      find('tap').click()
      await settle()
      eq(find('increment').textContent, 'Count: 2')
      const row = find('row-1')
      find('reverse').click()
      await settle()
      eq(find('row-1') === row, true, 'keyed node')
      eq(
        Array.from(root.querySelectorAll('[data-accessibility-id^="row-"]')).map(
          (n) => n.textContent,
        ),
        ['Row 3', 'Row 2', 'Row 1'],
      )
      editor.value = '한글 🌏\nline'
      editor.dispatchEvent(new InputEvent('input', { bubbles: true }))
      await settle()
      eq(find('length').textContent, `Length: ${editor.value.length}`)
      eq(root.querySelector('textarea') === editor, true, 'input node')
      return 'state, binding, keyed nodes, focus, selection'
    },
  )
  await test(
    'mun.long-document-composition',
    ['View:TextEditor'],
    '210k+ UTF-16 text and SYNTHETIC composition; not OS IME/undo/clipboard evidence',
    async () => {
      const editor = root.querySelector('textarea')!
      const text = '한글 🌏 ordinary long document\n'.repeat(8000)
      editor.focus()
      editor.value = text
      editor.dispatchEvent(new InputEvent('input', { bubbles: true }))
      await settle()
      editor.setSelectionRange(20, 24)
      editor.dispatchEvent(new CompositionEvent('compositionstart', { data: 'ㅎ', bubbles: true }))
      editor.value += '한'
      editor.dispatchEvent(
        new InputEvent('input', { data: '한', isComposing: true, bubbles: true }),
      )
      await settle()
      editor.dispatchEvent(new CompositionEvent('compositionend', { data: '한', bubbles: true }))
      eq(editor.value, text + '한')
      eq(find('length').textContent, `Length: ${editor.value.length}`)
      return { characters: editor.value.length }
    },
  )
  for (const name of ['TextField', 'TextArea', 'TextEditor'] as const)
    await test(
      `input.${name}`,
      [`View:${name}`],
      'Input event writes Binding, external State updates same DOM node',
      async () => {
        const { state, ref } = binding('before')
        const el = await show(reactive(() => (C as any)[name](ref)))
        const input = (
          el.matches('input,textarea') ? el : el.querySelector('input,textarea')
        ) as HTMLInputElement
        input.value = 'after 한'
        input.dispatchEvent(new InputEvent('input', { bubbles: true }))
        await settle()
        eq(state.value, 'after 한')
        state.value = 'external'
        await settle()
        eq(input.value, 'external')
        eq(root.contains(input), true)
        return 'two-way binding'
      },
    )
  await test(
    'input.contenteditable',
    ['View:ContentEditable'],
    'Plaintext editing retains DOM selection during an input-driven render',
    async () => {
      const { state, ref } = binding('hello')
      const el = await show(reactive(() => W.ContentEditable(ref)))
      el.focus()
      el.textContent = 'hello 한'
      const selection = getSelection()!
      const range = document.createRange()
      range.setStart(el.firstChild!, 4)
      range.collapse(true)
      selection.removeAllRanges()
      selection.addRange(range)
      el.dispatchEvent(new InputEvent('input', { bubbles: true }))
      await settle()
      eq(state.value, 'hello 한')
      eq(selection.anchorNode === el.firstChild, true, 'text node retained')
      eq(selection.anchorOffset, 4, 'cursor')
      return 'plaintext + cursor'
    },
  )
  for (const name of ['Toggle', 'Switch'] as const)
    await test(
      `input.${name}`,
      [`View:${name}`],
      'Control click toggles Binding and external state updates checked/aria-checked',
      async () => {
        const { state, ref } = binding(false)
        const el = await show(reactive(() => C[name]('Enabled', ref)))
        const input = el.querySelector(name === 'Switch' ? 'button' : 'input') as HTMLInputElement
        input.click()
        await settle()
        eq(state.value, true)
        state.value = false
        await settle()
        eq(
          name === 'Switch' ? input.getAttribute('aria-checked') : input.checked,
          name === 'Switch' ? 'false' : false,
        )
        return 'checked binding'
      },
    )
  for (const name of ['Picker', 'RadioGroup'] as const)
    await test(
      `input.${name}`,
      [`View:${name}`],
      'Numeric option preserves type and disabled option semantics',
      async () => {
        const { state, ref } = binding(1)
        const el = await show(
          reactive(() =>
            C[name](ref, [
              { label: 'One', value: 1 },
              { label: 'Two', value: 2 },
              { label: 'Blocked', value: 3, disabled: true },
            ]),
          ),
        )
        if (name === 'Picker') {
          ;(el as HTMLSelectElement).value = '2'
          el.dispatchEvent(new Event('change', { bubbles: true }))
          check(el.querySelectorAll('option')[2].disabled, 'disabled option')
        } else {
          el.querySelectorAll('input')[1].click()
          check(el.querySelectorAll('input')[2].disabled, 'disabled radio')
        }
        await settle()
        eq(state.value, 2)
        return 2
      },
    )
  await test(
    'input.stepper-progress',
    ['View:Stepper', 'View:ProgressView'],
    'Stepper step and progress value/max',
    async () => {
      const { state, ref } = binding(2)
      await show(
        reactive(() =>
          C.VStack(C.Stepper(ref, 3), C.ProgressView(4, { max: 10, label: 'Loading' })),
        ),
      )
      root.querySelector('button')!.click()
      await settle()
      eq(state.value, 5)
      check(root.textContent?.includes('5'), 'stepper display')
      const p = root.querySelector('progress')!
      eq([p.value, p.max], [4, 10])
      return [5, 4, 10]
    },
  )
  await test(
    'presentation.menu',
    ['View:Menu'],
    'Visible named disclosure trigger opens/closes menu content',
    async () => {
      const el = (await show(
        C.Menu('Actions', () => C.Button('Item', () => {})),
      )) as HTMLDetailsElement
      const summary = el.querySelector('summary')
      check(summary, 'Menu needs an explicit summary trigger')
      eq(summary!.textContent, 'Actions')
      eq(el.open, false)
      ;(summary as HTMLElement).click()
      await settle()
      eq(el.open, true)
      ;(summary as HTMLElement).click()
      eq(el.open, false)
      return 'named toggle'
    },
  )
  for (const name of ['Sheet', 'Alert', 'Popover'] as const)
    await test(
      `presentation.${name}`,
      [`View:${name}`],
      'Real top-layer presentation and close-to-Binding synchronization',
      async () => {
        const { state, ref } = binding(true)
        await show(
          name === 'Alert'
            ? C.Alert(ref, 'Warning', 'Message')
            : name === 'Sheet'
              ? C.Sheet(ref, () => C.Button('Inside', () => {}))
              : W.Popover(ref, () => C.Text('Inside')),
        )
        const el = root.querySelector('[data-mun-presentation]') as any
        check(el, 'presented element')
        if (name === 'Popover') {
          check(el.matches(':popover-open'), 'popover is open')
          el.hidePopover()
        } else {
          check(el.open && el.matches(':modal'), 'dialog is modal')
          el.close()
        }
        await settle()
        eq(state.value, false, 'close binding')
        return 'top-layer and close'
      },
    )
  await test(
    'events.focus-hover-tap-submit',
    [
      'modifier:focusable',
      'modifier:onHover',
      'modifier:onTapGesture',
      'modifier:onSubmit',
      'View:Element',
    ],
    'DOM event dispatch and actual focus/blur; not OS pointer injection',
    async () => {
      const events: any[] = []
      const el = await show(
        C.Element(
          'form',
          null,
          C.Text('Target')
            .focusable(true, (v) => events.push(v))
            .onHover((v) => events.push(`hover:${v}`))
            .onTapGesture(() => events.push('tap')),
        ).onSubmit(() => events.push('submit')),
      )
      const span = el.querySelector('span')!
      span.focus()
      span.blur()
      span.dispatchEvent(new PointerEvent('pointerenter'))
      span.dispatchEvent(new PointerEvent('pointerleave'))
      span.click()
      el.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      eq(events, [true, false, 'hover:true', 'hover:false', 'tap', 'submit'], el.outerHTML)
      return events
    },
  )
  await test(
    'disabled.native-button',
    ['modifier:disabled', 'View:Button'],
    'Disabled button suppresses programmatic click and is inert',
    async () => {
      let calls = 0
      const el = (await show(
        C.Button('Disabled', () => calls++).disabled(true),
      )) as HTMLButtonElement
      el.click()
      eq(calls, 0)
      check(el.disabled && el.inert, 'disabled and inert')
      return true
    },
  )
  await test(
    'lifecycle.mount-dispose',
    ['modifier:onAppear', 'modifier:onDisappear', 'modifier:elementRef'],
    'Single appearance/disappearance and real DOM reference',
    async () => {
      const calls: string[] = []
      let reference: any
      await show(
        C.Text('Lifecycle')
          .onAppear(() => calls.push('appear'))
          .onDisappear(() => calls.push('disappear'))
          .elementRef((el) => (reference = el)),
      )
      check(reference === root.firstElementChild, 'elementRef must receive mounted element')
      await show(C.Text('Next'))
      eq(calls, ['appear', 'disappear'])
      return calls
    },
  )
  await test(
    'graphics.canvas-svg',
    ['View:Canvas', 'View:Svg', 'View:Path'],
    'Canvas pixel readback and SVG namespace/path geometry',
    async () => {
      await show(
        C.VStack(
          W.Canvas(20, 20),
          W.Svg('0 0 20 20', () => W.Path('M0 0H20V20H0Z')),
        ),
      )
      const ctx = root.querySelector('canvas')!.getContext('2d')!
      ctx.fillStyle = 'rgb(10, 20, 30)'
      ctx.fillRect(0, 0, 20, 20)
      eq([...ctx.getImageData(1, 1, 1, 1).data], [10, 20, 30, 255])
      const path = root.querySelector('path')!
      eq(path.namespaceURI, 'http://www.w3.org/2000/svg')
      near(path.getBBox().width, 20, 'path')
      return [10, 20, 30, 255]
    },
  )
  await test(
    'layout.geometry-resize',
    ['View:GeometryReader'],
    'ResizeObserver updates proxy from 300 to 200 CSS px',
    async () => {
      const el = await show(
        C.Box(C.GeometryReader((g) => C.Text(`width:${Math.round(g.size.width)}`))).style({
          width: '300px',
        }),
      )
      await pause(100)
      eq(el.textContent, 'width:300')
      el.style.width = '200px'
      await pause(100)
      eq(el.textContent, 'width:200')
      return [300, 200]
    },
  )
  await test(
    'layout.lazy-scroll',
    ['View:ScrollView', 'View:LazyVStack'],
    '1,000-row virtualization, actual scroll window and bounded materialization',
    async () => {
      const el = await show(
        C.ScrollView(
          C.LazyVStack(
            { estimatedItemSize: 40, overscan: 3 },
            ...Array.from({ length: 1000 }, (_, i) => C.Text(`row ${i}`).frame({ height: 40 })),
          ),
        ).style({ height: '240px' }),
      )
      el.scrollTop = 12000
      el.dispatchEvent(new Event('scroll'))
      await pause(150)
      const visible = Array.from(el.querySelectorAll('[data-mun-lazy-item]')).filter(
        (item) => rect(item).bottom > rect(el).top && rect(item).top < rect(el).bottom,
      )
      check(visible.length > 0, 'visible rows')
      check(
        visible.some((n) => n.textContent === 'row 300'),
        'scrolled row 300',
      )
      check(el.querySelectorAll('[data-mun-lazy-item]').length < 40, 'virtualized rows')
      return 'row 300; <40 mounted'
    },
  )
  await test(
    'compiler.layers-and-defaults',
    ['modifier:background', 'modifier:overlay', 'modifier:listRowBackground', 'modifier:shadow'],
    'Typed static modifier calls preserve callback evaluation, Color conversion and default shadow color',
    async () => {
      await show(
        C.VStack(
          C.Text('color').background(C.Color.red),
          C.Text('base')
            .background('center', () => C.Text('behind'))
            .overlay(() => C.Text('above')),
          C.Text('row').listRowBackground(() => C.Text('row background')),
          C.Text('shadow').shadow(undefined, 4),
        ),
      )
      const colored = Array.from(root.querySelectorAll('span')).find(
        (n) => n.textContent === 'color',
      )!
      eq(getComputedStyle(colored).backgroundColor, 'rgb(255, 59, 48)')
      for (const label of ['behind', 'above', 'row background'])
        check(root.textContent?.includes(label), `Missing callback layer: ${label}`)
      const shadow = Array.from(root.querySelectorAll('span')).find(
        (n) => n.textContent === 'shadow',
      )!
      check(
        getComputedStyle(shadow).boxShadow !== 'none',
        'default shadow color must produce a shadow',
      )
      return 'color + callback layers + default shadow'
    },
  )
  await test(
    'layout.layer-alignment',
    ['modifier:overlay', 'modifier:background'],
    'Overlay bottomTrailing shares the content rectangle without enlarging it',
    async () => {
      const el = await show(
        C.Rectangle()
          .frame({ width: 100, height: 60 })
          .overlay(C.Circle().frame({ width: 20, height: 20 }), 'bottomTrailing'),
      )
      near(rect(el).width, 100, 'layer width')
      near(rect(el).height, 60, 'layer height')
      const circle = rect(el.querySelector('[data-mun="Circle"]')!.parentElement!)
      near(circle.right, rect(el).right, 'right edge')
      near(circle.bottom, rect(el).bottom, 'bottom edge')
      const oversized = C.Rectangle()
        .frame({ width: 100, height: 60 })
        .background(C.Rectangle().frame({ width: 300, height: 200 }))
        .overlay(C.Rectangle().frame({ width: 200, height: 100 }))
      dispose()
      root.innerHTML = renderToHTML(oversized)
      const serverNode = root.firstElementChild!
      dispose = mount(oversized, root, { hydrate: true })
      await settle()
      check(root.firstElementChild === serverNode, 'SSR hydration must retain the layered root')
      near(rect(serverNode).width, 100, 'oversized layers cannot size base')
      near(rect(serverNode).height, 60, 'oversized layer height')
      const { ref } = binding('fluid')
      const fluid = await show(C.TextField(ref).overlay(C.Text('badge')))
      near(rect(fluid).width, 800, 'flexible base retains width proposal')
      near(rect(fluid.querySelector('input')!).width, 800, 'flexible input width')
      return [100, 60, 20, 800]
    },
  )
  await test(
    'graphics.shapes-clipping',
    [
      'View:Rectangle',
      'View:Circle',
      'View:Capsule',
      'View:RoundedRectangle',
      'modifier:mask',
      'modifier:clipShape',
      'modifier:continuousCorners',
    ],
    'Shape dimensions and browser-accepted clipping/masking; not pixel/squircle equivalence',
    async () => {
      await show(
        C.HStack(C.Rectangle(), C.Circle(), C.Capsule(), C.RoundedRectangle(8)).style({
          width: '240px',
          height: '40px',
        }),
      )
      const circle = root.querySelector('[data-mun="Circle"]')!
      eq(getComputedStyle(circle).borderTopLeftRadius, '50%')
      let el = await show(C.Rectangle().frame({ width: 80, height: 40 }).clipShape(C.Circle()))
      check(getComputedStyle(el).clipPath.includes('circle('), 'circle clipping')
      el = await show(C.Rectangle().frame({ width: 80, height: 40 }).mask(C.Circle()))
      check(getComputedStyle(el).getPropertyValue('mask-image') !== 'none', 'shape mask')
      el = await show(
        C.Rectangle().frame({ width: 80, height: 40 }).cornerRadius(10).continuousCorners(),
      )
      await pause(50)
      check(getComputedStyle(el).clipPath.startsWith('path('), 'continuous corner fallback path')
      near(rect(el).width, 80, 'shape width')
      return 'circle radius, clip, mask, continuous path'
    },
  )
  await test(
    'graphics.filter-chain',
    ['modifier:blur', 'modifier:brightness'],
    'Multiple filter modifiers compose in order',
    async () => {
      const el = await show(C.Rectangle().blur(2).brightness(0.2))
      eq(getComputedStyle(el).filter, 'blur(2px) brightness(1.2)')
      return 'blur(2px) brightness(1.2)'
    },
  )
  await test(
    'views.list-group-section',
    ['View:Group', 'View:Box', 'View:List', 'View:Section', 'View:Divider'],
    'Grouping preserves sibling content and section heading order; List and Section rows are measured one per line at a shared leading edge',
    async () => {
      await show(
        C.Box(
          C.Group(C.Text('A'), C.Text('B')),
          C.List(() => C.Section('Heading', () => [C.Text('Item'), C.Divider()])),
        ),
      )
      eq(root.textContent, 'ABHeadingItem')
      eq(root.querySelectorAll('ul section').length, 1)
      check(root.querySelector('[data-mun="Divider"]'), 'divider')
      // Rows are one per line at the list's leading edge, in a List and in a Section.
      await show(
        C.List(
          C.Text('one'),
          C.Text('two'),
          C.Section('Heading', () => [C.Text('three'), C.Text('four')]),
        ).frame({ width: 300 }),
      )
      const rows = Array.from(root.querySelectorAll('span')).map((row) => rect(row))
      eq(rows.length, 5, 'rows and heading')
      for (let index = 1; index < rows.length; index += 1) {
        check(rows[index].top >= rows[index - 1].bottom - 0.5, `row ${index} must be below row ${index - 1}`)
        near(rows[index].left, rows[0].left, `row ${index} leading edge`)
      }
      return 'ABHeadingItem'
    },
  )
  await test(
    'views.link-navigation',
    ['View:Link', 'View:NavigationLink', 'View:NavigationStack'],
    'Local anchor destinations only; no native navigation-stack claim',
    async () => {
      await show(
        C.NavigationStack(() => [C.Link('Link', '#first'), C.NavigationLink('#second', 'Next')]),
      )
      eq(
        [...root.querySelectorAll('a')].map((a) => a.getAttribute('href')),
        ['#first', '#second'],
      )
      check(root.querySelector('main'), 'navigation main')
      return ['#first', '#second']
    },
  )
  await test(
    'input.slider',
    ['View:Slider'],
    'Range min/max/step and two-way numeric binding',
    async () => {
      const { state, ref } = binding(4)
      const el = (await show(
        reactive(() => C.Slider(ref, { min: 2, max: 10, step: 2 })),
      )) as HTMLInputElement
      eq([el.min, el.max, el.step], ['2', '10', '2'])
      el.value = '8'
      el.dispatchEvent(new InputEvent('input', { bubbles: true }))
      await settle()
      eq(state.value, 8)
      state.value = 6
      await settle()
      eq(el.value, '6')
      return [2, 10, 2, 6]
    },
  )
  await test(
    'input.file-picker',
    ['View:FilePicker'],
    'Accept/multiple and synthetic FileList delivery; native picker UI not exercised',
    async () => {
      let picked: FileList | undefined
      const el = (await show(
        W.FilePicker(
          (files) => {
            picked = files as FileList
          },
          '.txt',
          true,
        ),
      )) as HTMLInputElement
      eq(el.type, 'file')
      eq(el.accept, '.txt')
      eq(el.multiple, true)
      const transfer = new DataTransfer()
      transfer.items.add(new File(['한글'], 'note.txt', { type: 'text/plain' }))
      el.files = transfer.files
      el.dispatchEvent(new Event('change', { bubbles: true }))
      eq(picked?.[0].name, 'note.txt')
      eq(await picked![0].text(), '한글')
      return 'note.txt'
    },
  )
  await test(
    'input.focus-scope',
    ['View:FocusScope'],
    'Synthetic Tab wraps within scope; native focus restored on disposal',
    async () => {
      const outside = document.createElement('button')
      document.body.append(outside)
      outside.focus()
      try {
        const el = await show(
          W.FocusScope(() => [C.Button('A', () => {}), C.Button('B', () => {})]),
        )
        const buttons = el.querySelectorAll('button')
        buttons[1].focus()
        buttons[1].dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }),
        )
        eq(document.activeElement === buttons[0], true)
        await show(C.Text('after'))
        eq(document.activeElement === outside, true)
        return 'wrap + restore'
      } finally {
        outside.remove()
      }
    },
  )
  await test(
    'lifecycle.change-task',
    ['modifier:onChange', 'modifier:task'],
    'onChange old/new values, task restart and abort on disposal',
    async () => {
      const count = C.State(0),
        changes: any[] = [],
        signals: any[] = []
      await show(
        reactive(() =>
          C.Text(String(count.value))
            .onChange(count.value, (old, next) => changes.push([old, next]))
            .task((signal) => {
              signals.push(signal)
            }, count.value),
        ),
      )
      eq(signals.length, 1)
      count.value = 1
      await settle()
      eq(changes, [[0, 1]])
      eq(signals.length, 2)
      eq(signals[0].aborted, true)
      eq(signals[1].aborted, false)
      await show(C.Text('disposed'))
      eq(signals[1].aborted, true)
      return 'change + restart + abort'
    },
  )
  await test(
    'lifecycle.stable-composed-refs',
    ['modifier:elementRef', 'modifier:onAppear', 'modifier:onDisappear'],
    'Callback/object refs coexist with lifecycle through reactive updates and cleanup',
    async () => {
      const value = C.State('one'),
        calls: string[] = [],
        reference = { current: null as any }
      const callback = (node: any) => calls.push(node ? 'ref' : 'clear')
      await show(
        reactive(() =>
          C.Text(value.value)
            .onAppear(() => calls.push('appear'))
            .onDisappear(() => calls.push('disappear'))
            .elementRef(callback)
            .elementRef(reference),
        ),
      )
      const node = reference.current
      check(node?.isConnected, 'object ref must be connected')
      value.value = 'two'
      await settle()
      eq(reference.current === node, true)
      eq(calls, ['ref', 'appear'])
      await show(C.Text('after'))
      eq(reference.current, null)
      eq(calls, ['ref', 'appear', 'clear', 'disappear'])
      return 'stable + cleanup'
    },
  )
  await test(
    'events.long-press',
    ['modifier:onLongPressGesture'],
    'Synthetic pointer hold fires once; movement cancels a pending hold',
    async () => {
      let held = 0
      const el = await show(C.Text('hold').onLongPressGesture(0.02, 10, () => held++))
      el.dispatchEvent(new PointerEvent('pointerdown', { clientX: 0, clientY: 0 }))
      await pause(45)
      el.dispatchEvent(new PointerEvent('pointerup'))
      eq(held, 1)
      el.dispatchEvent(new PointerEvent('pointerdown', { clientX: 0, clientY: 0 }))
      el.dispatchEvent(new PointerEvent('pointermove', { clientX: 30, clientY: 0 }))
      await pause(45)
      eq(held, 1)
      return 1
    },
  )
  await test(
    'events.drag-drop',
    ['modifier:draggable', 'modifier:dropDestination'],
    'Synthetic DataTransfer payload round trip and drop target state',
    async () => {
      let received: any,
        targeted: any[] = []
      const el = await show(
        C.HStack(
          C.Text('source').draggable({ id: 7 }),
          C.Text('target').dropDestination(
            'object',
            (items: any) => {
              received = items
            },
            (v: boolean) => targeted.push(v),
          ),
        ),
      )
      const [source, target] = el.querySelectorAll('span')
      const transfer = new DataTransfer()
      source.dispatchEvent(new DragEvent('dragstart', { dataTransfer: transfer }))
      target.dispatchEvent(new DragEvent('dragenter', { dataTransfer: transfer, cancelable: true }))
      target.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, cancelable: true }))
      eq(received, [{ id: 7 }])
      eq(targeted, [true, false])
      return received
    },
  )
  for (const method of ['id', 'keyed'] as const)
    await test(
      `identity.${method}`,
      [`modifier:${method}`],
      'Sibling reorder preserves each keyed DOM node',
      async () => {
        const reversed = C.State(false)
        await show(
          reactive(() =>
            C.Box(
              ...(reversed.value ? ['B', 'A'] : ['A', 'B']).map((label) =>
                C.Text(label)[method](label),
              ),
            ),
          ),
        )
        const before = [...root.querySelectorAll('span')]
        reversed.value = true
        await settle()
        const after = [...root.querySelectorAll('span')]
        check(after[0] === before[1] && after[1] === before[0], 'keyed reorder replaced a node')
        return ['B', 'A']
      },
    )
  await test(
    'motion.transaction-animation',
    ['modifier:animation'],
    'Transaction and value-scoped opacity animate through an intermediate value to final state',
    async () => {
      const value = C.State(0)
      const el = await show(
        reactive(() =>
          C.Rectangle()
            .frame({ width: 40, height: 20 })
            .opacity(value.value)
            .animation(C.Animation.linear(0.2), value.value),
        ),
      )
      value.value = 1
      await pause(80)
      const intermediate = Number(getComputedStyle(el).opacity)
      check(intermediate > 0 && intermediate < 1, `no interpolation: ${intermediate}`)
      await pause(220)
      eq(Number(getComputedStyle(el).opacity), 1)
      C.withAnimation(C.Animation.linear(0.2), () => {
        value.value = 0
      })
      await pause(80)
      const reverse = Number(getComputedStyle(el).opacity)
      check(reverse > 0 && reverse < 1, `no reverse interpolation: ${reverse}`)
      await pause(220)
      eq(Number(getComputedStyle(el).opacity), 0)
      return 'forward + reverse intermediate and final'
    },
  )
  await runText({ test, show, settle, check, eq, near, root })
  await runStyles({ test, show, settle, check, eq, near, root })
  await runEffects({ test, show, settle, check, eq, near, root, reactive, binding })
  await runControlsParity({ test, show, settle, check, eq, root, reactive, binding })
  await runAccessibility({ test, show, settle, check, eq })
  await runInteraction({ test, show, settle, check, eq, root, reactive, binding })
  await test('runtime.errors', [], 'No uncaught errors, rejections or CSP violations', () => {
    eq(errors, [])
    return []
  })
  dispose()
  const exports = { ...C, ...W } as any
  const inventory = {
    views: [
      ...new Set([
        'Element',
        ...Object.keys(exports).filter(
          (name) => exports[name]?.viewType || exports[name]?.initializers,
        ),
      ]),
    ].sort(),
    modifiers: Object.getOwnPropertyNames(Object.getPrototypeOf(C.Text(''))).sort(),
  }
  return {
    status: results.some((r) => r.status === 'FAIL') ? 'fail' : 'pass',
    engine: navigator.userAgent,
    devicePixelRatio,
    platform: navigator.platform,
    results,
    inventory,
    errors,
    resources: [
      ...new Set([
        ...performance.getEntriesByType('resource').map((r) => r.name),
        ...Array.from(document.scripts)
          .map((s) => s.src)
          .filter(Boolean),
      ]),
    ],
  }
}
run().then(
  (result) => {
    ;(window as any).__munParity = result
    if ((window as any).__TAURI_INTERNALS__)
      (window as any).__TAURI_INTERNALS__.invoke('report', { result })
  },
  (error) => {
    const result = { status: 'fail', fatal: String(error), results, errors }
    ;(window as any).__munParity = result
    if ((window as any).__TAURI_INTERNALS__)
      (window as any).__TAURI_INTERNALS__.invoke('report', { result })
  },
)
