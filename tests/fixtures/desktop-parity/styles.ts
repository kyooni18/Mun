import * as C from '@mun-ui/core'
import * as W from '@mun-ui/core/web-primitives'

/** Three behavioral contracts, shared unchanged by Chromium and packaged WKWebView. */
export async function runStyles({ test, show, settle, check, eq, near, root }: any) {
  await test('styles.buttons', ['modifier:controlSize', 'modifier:buttonStyle'], 'Inherited browser button themes, nested overrides, action and explicit authored CSS', async () => {
    let clicks = 0
    await show(C.VStack(
      C.Button('Inherited', () => { clicks++ }),
      C.Button('Plain', () => {}).buttonStyle('plain').controlSize('mini'),
      C.Button('Authored', () => {}).style({ backgroundColor: 'rgb(40, 50, 60)' }),
      C.Button('Nested tint and size', () => {}).tint('rgb(80, 90, 100)').controlSize('mini'),
    ).buttonStyle('borderedProminent').controlSize('large').tint('rgb(10, 20, 30)'))
    const [inherited, plain, authored, nested] = root.querySelectorAll('button') as NodeListOf<HTMLButtonElement>
    eq(getComputedStyle(inherited!).backgroundColor, 'rgb(10, 20, 30)', 'inherited tinted button')
    eq(getComputedStyle(inherited!).fontSize, '16px', 'large control text')
    near(inherited!.getBoundingClientRect().height, 36, 'large control height')
    eq(getComputedStyle(plain!).backgroundColor, 'rgba(0, 0, 0, 0)', 'nested plain override')
    eq(getComputedStyle(plain!).fontSize, '11px', 'nested mini size')
    eq(getComputedStyle(authored!).backgroundColor, 'rgb(40, 50, 60)', 'authored CSS wins')
    eq(getComputedStyle(nested!).backgroundColor, 'rgb(80, 90, 100)', 'inherited theme uses local tint')
    eq(getComputedStyle(nested!).paddingLeft, '5px', 'inherited theme uses local size')
    inherited!.click()
    eq(clicks, 1, 'styled button action')
    check(document.querySelectorAll('style[data-mun-control-styles]').length === 1, 'one shared stylesheet')
  })

  await test('styles.inputs', ['modifier:toggleStyle', 'modifier:pickerStyle', 'modifier:textFieldStyle', 'modifier:textEditorStyle'], 'Native input identity, binding, focus and selection survive style changes; switch is a styled native checkbox', async () => {
    const text = C.State('abc한글def')
    const flag = C.State(false)
    const selected = C.State<string | number>('a')
    const plain = C.State(false)
    const View = C.defineView('ParityStyledInputs', {
      initializers: [C.initializer('ParityStyledInputs()', args => args.length === 0)],
      body: () => C.VStack(
        C.TextField('Name', C.Binding(text)).textFieldStyle(plain.value ? 'plain' : 'roundedBorder'),
        W.TextEditor(C.Binding(text)).textEditorStyle('plain'),
        C.Toggle('Enabled', C.Binding(flag)).toggleStyle('switch'),
        C.Picker(C.Binding(selected), [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }]).pickerStyle('menu'),
      ),
    })
    await show(View())
    const input = root.querySelector('[data-mun="TextField"]') as HTMLInputElement
    const textarea = root.querySelector('textarea') as HTMLTextAreaElement
    const checkbox = root.querySelector('[type="checkbox"]') as HTMLInputElement
    const select = root.querySelector('select') as HTMLSelectElement
    eq(getComputedStyle(input).borderTopLeftRadius, '6px', 'rounded field')
    eq(getComputedStyle(textarea).borderTopWidth, '0px', 'plain editor')
    eq(getComputedStyle(checkbox).appearance, 'none', 'switch appearance')
    check(checkbox.getBoundingClientRect().width > checkbox.getBoundingClientRect().height, 'switch track geometry')
    input.focus()
    input.setSelectionRange(2, 5)
    plain.value = true
    await settle()
    check(root.querySelector('[data-mun="TextField"]') === input, 'style retains input node')
    check(document.activeElement === input, 'style retains focus')
    eq([input.selectionStart, input.selectionEnd], [2, 5], 'style retains Unicode selection')
    eq(getComputedStyle(input).borderTopWidth, '0px', 'reactive plain field')
    checkbox.click()
    await settle()
    eq(flag.value, true, 'switch binding')
    eq(checkbox.checked, true, 'switch native checked state')
    select.value = 'b'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    eq(selected.value, 'b', 'native menu binding')
    textarea.value = 'edited\n한글'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    eq(text.value, 'edited\n한글', 'plain editor binding')
  })

  await test('styles.content', ['modifier:listStyle', 'modifier:labelStyle', 'modifier:progressViewStyle'], 'Styled list rows, visually hidden accessible label title and native progress semantics', async () => {
    await show(C.VStack(
      C.List(C.Text('First'), C.Text('Second')).listStyle('insetGrouped'),
      C.Label('Accessible title', C.Text('★')).labelStyle('iconOnly'),
      C.Label('Title only', C.Text('★')).labelStyle('titleOnly'),
      C.ProgressView(5, { max: 10 }).progressViewStyle('circular'),
      C.ProgressView().progressViewStyle('circular'),
      C.ProgressView(0.5).progressViewStyle('linear'),
    ))
    const list = root.querySelector('[data-mun="List"]') as HTMLElement
    eq(getComputedStyle(list).borderTopLeftRadius, '10px', 'grouped list radius')
    eq(getComputedStyle(list.firstElementChild!).paddingLeft, '10px', 'grouped list row padding')
    eq(getComputedStyle(list.firstElementChild!).marginLeft, '12px', 'inset list row margin')
    const labels = root.querySelectorAll('[data-mun="Label"]') as NodeListOf<HTMLElement>
    eq(getComputedStyle(labels[0]!.lastElementChild!).clipPath, 'inset(50%)', 'icon-only visual title clipping')
    check(getComputedStyle(labels[0]!.lastElementChild!).display !== 'none', 'icon-only title stays available to accessibility')
    eq(labels[0]!.lastElementChild!.textContent, 'Accessible title', 'icon-only title content')
    eq(getComputedStyle(labels[1]!.firstElementChild!).display, 'none', 'title-only icon hidden')
    const [determinate, indeterminate, linear] = root.querySelectorAll('progress') as NodeListOf<HTMLProgressElement>
    eq(determinate!.position, 0.5, 'native progress fraction')
    eq(getComputedStyle(determinate!).getPropertyValue('--mun-progress-fraction').trim(), '0.5', 'circular paint fraction')
    check(getComputedStyle(determinate!).backgroundImage.includes('conic-gradient'), 'circular gradient')
    near(determinate!.getBoundingClientRect().width, determinate!.getBoundingClientRect().height, 'circular dimensions')
    eq(indeterminate!.position, -1, 'native indeterminate progress')
    check(getComputedStyle(indeterminate!).animationName === 'mun-control-progress-spin' || matchMedia('(prefers-reduced-motion: reduce)').matches, 'indeterminate animation respects reduced motion')
    eq(getComputedStyle(linear!).appearance, 'auto', 'linear native progress appearance')
  })

  await test('styles.symbols', ['modifier:symbolRenderingMode'], 'Existing SVG paths preserve geometry, identity and none paint across monochrome, ordinal hierarchy, palette and authored modes', async () => {
    const mode = C.State('monochrome')
    const symbol = new C.VectorSymbol({ viewBox: '0 0 24 24', layers: [
      { id: 'primary', d: 'M0 0H8V8H0Z', fill: 'rgb(200, 0, 0)' },
      { id: 'secondary', d: 'M8 8H16V16H8Z', fill: 'rgb(0, 0, 200)', opacity: 0.5 },
      { id: 'tertiary', d: 'M16 16H24V24H16Z', fill: 'none', stroke: 'rgb(0, 100, 0)' },
    ] })
    const View = C.defineView('ParitySymbolPaint', {
      initializers: [C.initializer('ParitySymbolPaint()', args => args.length === 0)],
      body: () => {
        const image = C.Image(symbol).foregroundStyle('rgb(10, 20, 30)', 'rgb(0, 100, 0)', 'rgb(0, 0, 100)')
        return mode.value === 'removed' ? C.VStack(image) : C.VStack(image).symbolRenderingMode(mode.value)
      },
    })
    await show(View())
    const paths = [...root.querySelectorAll('path')] as SVGPathElement[]
    eq(getComputedStyle(paths[0]!).fill, 'rgb(10, 20, 30)', 'monochrome fill')
    eq(getComputedStyle(paths[2]!).fill, 'none', 'stroke-only path retains no fill')
    eq(getComputedStyle(paths[2]!).stroke, 'rgb(10, 20, 30)', 'monochrome stroke')
    mode.value = 'hierarchical'
    await settle()
    eq(getComputedStyle(paths[1]!).opacity, '0.325', 'hierarchy multiplies authored alpha')
    mode.value = 'palette'
    await settle()
    eq(getComputedStyle(paths[0]!).fill, 'rgb(10, 20, 30)', 'primary palette uses local foreground')
    eq(getComputedStyle(paths[1]!).fill, 'rgb(0, 100, 0)', 'secondary palette')
    eq(getComputedStyle(paths[2]!).stroke, 'rgb(0, 0, 100)', 'tertiary palette')
    for (const value of ['multicolor', 'automatic', 'removed']) {
      mode.value = value
      await settle()
      eq(getComputedStyle(paths[0]!).fill, 'rgb(200, 0, 0)', `${value} restores authored fill`)
      eq(getComputedStyle(paths[1]!).opacity, '0.5', `${value} restores authored opacity`)
      eq(getComputedStyle(paths[2]!).stroke, 'rgb(0, 100, 0)', `${value} restores authored stroke`)
      check(root.querySelector('path') === paths[0], `${value} retains path identity`)
      eq(paths[0]!.getAttribute('d'), 'M0 0H8V8H0Z', `${value} retains geometry`)
    }
  })
}
