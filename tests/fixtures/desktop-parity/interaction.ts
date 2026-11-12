import * as C from '@mun-ui/core'
import { mount, renderToHTML } from '@mun-ui/web'
import InteractionApp from './Interaction.mun'
import SpellingsApp from './Spellings.mun'

type Harness = {
  root: HTMLElement
  test(id: string, apis: string[], evidence: string, run: () => unknown): Promise<void>
  show(view: any): Promise<HTMLElement>
  settle(): Promise<void>
  check(value: unknown, message: string): void
  eq(actual: unknown, expected: unknown, name?: string): void
  reactive(body: () => any): any
  binding(value: any): { state: any; ref: any }
}

// Input contracts that used to compile and then do nothing. They dispatch real
// DOM events, so the same assertions run in Chromium and the actual WKWebView.
export async function runInteraction({ root, test, show, settle, check, eq, reactive, binding }: Harness) {
  const find = (name: string) => root.querySelector(`[data-accessibility-id="${name}"]`) as HTMLElement
  const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
  const pointer = (element: Element, type: string) => element.dispatchEvent(new PointerEvent(type, { bubbles: type !== 'pointerenter' && type !== 'pointerleave', cancelable: true, clientX: 5, clientY: 5 }))
  const press = async (element: Element, ms: number) => {
    pointer(element, 'pointerdown')
    await pause(ms)
    pointer(element, 'pointerup')
    // A browser follows a completed press with a click on the same element.
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    await settle()
  }

  await test('mun.gesture-closures', ['modifier:onLongPressGesture', 'modifier:onTapGesture', 'modifier:onHover', 'modifier:onSubmit', 'View:Button', 'View:TextField'], 'Compiled SwiftUI trailing-closure gestures fire: long press with default and labeled duration, tap, hover and Return submit; gestures sharing one element and DOM event all keep working and a recognized long press reports no tap.', async () => {
    await show(InteractionApp)
    await press(find('long-timed'), 120)
    eq(find('long-timed').textContent, 'timed 10', 'labeled duration with trailing action')
    await press(find('long-default'), 120)
    eq(find('long-default').textContent, 'default 10', 'default 0.5s press is not recognized early')
    await press(find('long-default'), 620)
    eq(find('long-default').textContent, 'default 11', 'default duration press')

    const combined = find('combined')
    pointer(combined, 'pointerenter')
    await settle()
    eq(find('hover-state').textContent, 'hovering', 'hover enter')
    combined.click()
    await settle()
    eq(combined.textContent, 'combined 1', 'tap')
    await press(combined, 120)
    eq([find('long-default').textContent, find('combined').textContent], ['default 111', 'combined 1'], 'long press on a tappable element reports no tap')
    pointer(find('combined'), 'pointerleave')
    await settle()
    eq(find('hover-state').textContent, 'idle', 'hover exit survives the long-press pointerleave handler')

    find('button-tap').click()
    await settle()
    eq(find('combined').textContent, 'combined 1011', 'Button action and its tap gesture both run')

    const field = find('submit-field') as HTMLInputElement
    field.focus()
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true }))
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: true }))
    await settle()
    eq(find('submits').textContent, 'submits 0', 'typing and IME confirmation do not submit')
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    await settle()
    eq(find('submits').textContent, 'submits 1', 'Return submits a bare TextField')
    return { long: 111, taps: 1011, submits: 1 }
  })

  await test('mun.layer-closures', ['modifier:overlay', 'modifier:background'], 'Builder-closure overlay (with alignment) and background render their content: the badge is placed top-trailing inside the base and a ShapeStyle background paints it.', async () => {
    await show(InteractionApp)
    const badge = find('badge')
    check(badge, 'overlay closure content must render')
    const layered = find('layered')
    const base = layered.getBoundingClientRect()
    const box = badge.getBoundingClientRect()
    check(Math.abs(box.right - base.right) <= 1 && Math.abs(box.top - base.top) <= 1, `badge not top-trailing: ${box.right},${box.top} vs ${base.right},${base.top}`)
    eq([Math.round(base.width), Math.round(base.height)], [120, 40], 'layers do not resize the base')
    const painted = [layered, ...layered.querySelectorAll('*')].some(element => getComputedStyle(element).backgroundColor === 'rgb(255, 59, 48)')
    check(painted, 'background closure Color must paint')
    return { badge: 'topTrailing', background: 'rgb(255, 59, 48)' }
  })

  await test('mun.shapes-and-color', ['View:Rectangle', 'View:Circle', 'View:RoundedRectangle', 'modifier:foregroundStyle', 'modifier:frame'], 'Shapes paint and fill their frame: fill, stroke and foregroundStyle are measured on the painted element; RoundedRectangle(cornerRadius:) keeps its radius; Color is a View that fills a frame and a ZStack behind its content.', async () => {
    await show(InteractionApp)
    const painted = (name: string) => {
      const host = find(name)
      const shape = (host.matches('[data-mun]') ? host : host.querySelector('[data-mun]')) as HTMLElement
      check(shape, `${name} has no shape element`)
      const box = shape.getBoundingClientRect()
      const style = getComputedStyle(shape)
      return { size: [Math.round(box.width), Math.round(box.height)], background: style.backgroundColor, border: `${style.borderTopWidth} ${style.borderTopColor}`, radius: style.borderTopLeftRadius }
    }
    const fill = painted('shape-fill')
    eq([fill.size, fill.background, fill.radius], [[60, 24], 'rgb(0, 122, 255)', '8px'], 'filled rounded rectangle')
    const stroke = painted('shape-stroke')
    eq([stroke.size, stroke.border, stroke.background], [[24, 24], '3px rgb(255, 59, 48)', 'rgba(0, 0, 0, 0)'], 'stroked circle is an outline')
    const foreground = painted('shape-foreground')
    eq([foreground.size, foreground.background], [[40, 10], 'rgb(52, 199, 89)'], 'foregroundStyle paints an unfilled shape')
    const color = painted('color-view')
    eq([color.size, color.background], [[30, 12], 'rgb(255, 149, 0)'], 'Color view fills its frame')
    const stack = find('color-zstack').getBoundingClientRect()
    const backdrop = find('color-zstack').querySelector('[data-mun="Color"]')!.getBoundingClientRect()
    check(stack.width > 0 && Math.abs(backdrop.width - stack.width) <= 1 && Math.abs(backdrop.height - stack.height) <= 1, `Color must fill the ZStack: ${backdrop.width}x${backdrop.height} in ${stack.width}x${stack.height}`)
    return { fill: fill.background, stroke: stroke.border, foreground: foreground.background, color: color.background }
  })

  await test('mun.conditional-identity', ['View:ForEach', 'modifier:onAppear', 'modifier:onDisappear'], 'Compiled if/else branches are distinct identities: switching runs onDisappear/onAppear, replaces the element and resets the other branch\'s @State; withAnimation { } with no argument list applies its mutation.', async () => {
    await show(InteractionApp)
    await settle()
    eq(find('branch-log').textContent, 'A+', 'initial appear')
    const before = find('branch-counter')
    before.click()
    await settle()
    eq(find('branch-counter').textContent, 'A 1', 'branch state')
    find('flip').click()
    await settle()
    await settle()
    eq(find('branch-counter').textContent, 'B 0', 'else branch starts with its own state')
    eq(find('branch-counter') === before, false, 'branch element replaced')
    const log = find('branch-log').textContent!
    check(log.includes('A-') && log.includes('B+'), `branch lifecycle missing: ${log}`)
    find('flip').click()
    await settle()
    await settle()
    eq(find('branch-counter').textContent, 'A 0', 'returning to the first branch does not resurrect its state')
    find('animate').click()
    await pause(450)
    eq(find('animated-state').textContent, 'moved', 'withAnimation body ran')
    return { lifecycle: 'A+ A- B+ B- A+', state: 'reset per branch' }
  })

  await test('mun.transition-shorthand', ['modifier:transition'], 'Compiled .transition(.opacity) and .transition(.move(edge:).combined(with:)) interpolate on insertion and on removal (the leaving element keeps animating outside the layout) instead of appearing and vanishing instantly.', async () => {
    await show(InteractionApp)
    const anywhere = (name: string) => document.querySelector(`[data-accessibility-id="${name}"]`) as HTMLElement | null
    const partial = (name: string, phase: string) => {
      const element = anywhere(name)
      check(element, `${name} missing during ${phase}`)
      const opacity = Number(getComputedStyle(element!).opacity)
      check(opacity > 0 && opacity < 1, `${name} ${phase} opacity not interpolating: ${opacity}`)
    }
    find('reveal').click()
    await pause(120)
    partial('faded', 'insertion')
    partial('moved-in', 'insertion')
    const enteringTop = anywhere('moved-in')!.getBoundingClientRect().top
    await pause(400)
    eq(getComputedStyle(find('faded')).opacity, '1', 'insertion settles')
    check(enteringTop < find('moved-in').getBoundingClientRect().top - 1, 'move(edge: .top) enters from above its resting position')
    find('reveal').click()
    await pause(120)
    partial('faded', 'removal')
    eq(root.contains(anywhere('faded')), false, 'leaving element is out of the layout')
    await pause(500)
    eq(anywhere('faded'), null, 'removed after the exit animation')
    return { insertion: 'interpolated', removal: 'interpolated then removed' }
  })

  await test('state.environment-propagation', ['modifier:environment'], 'Changing an ancestor .environment value re-renders child and grandchild Views whose own props did not change, patching the existing elements.', async () => {
    const theme = C.State('light')
    const Leaf = C.defineView('ParityEnvironmentLeaf', {
      initializers: [C.initializer('ParityEnvironmentLeaf()', (args: unknown[]) => args.length === 0)],
      body: () => C.Text(`leaf ${C.environmentValue('parityTheme')}`).accessibilityIdentifier('environment-leaf'),
    })
    const Reader = C.defineView('ParityEnvironmentReader', {
      initializers: [C.initializer('ParityEnvironmentReader()', (args: unknown[]) => args.length === 0)],
      body: () => C.VStack(C.Text(`reader ${C.environmentValue('parityTheme')}`).accessibilityIdentifier('environment-reader'), Leaf()),
    })
    await show(reactive(() => C.VStack(Reader()).environment('parityTheme', theme.value)))
    const reader = find('environment-reader')
    eq([reader.textContent, find('environment-leaf').textContent], ['reader light', 'leaf light'], 'initial environment')
    theme.value = 'dark'
    await settle()
    eq([find('environment-reader').textContent, find('environment-leaf').textContent], ['reader dark', 'leaf dark'], 'updated environment')
    eq(find('environment-reader') === reader, true, 'element patched in place')
    return { child: 'dark', grandchild: 'dark' }
  })

  await test('hydration.browser-features', ['modifier:scaleEffect', 'modifier:frame', 'View:Menu'], 'A hydrated server tree keeps what a client mount has: transformed bare Text stays a transformable box with scaled bounds and a Menu opens from the keyboard; frame(maxWidth: Infinity) fills its container.', async () => {
    const hydrate = async (make: () => any) => {
      await show(C.Text(''))
      root.innerHTML = renderToHTML(make())
      const server = root.firstElementChild as HTMLElement
      const dispose = mount(make(), root, { hydrate: true } as any)
      await settle()
      eq(root.firstElementChild === server, true, 'server element adopted')
      return { server, dispose }
    }
    const scaled = await hydrate(() => C.Text('Scaled').scaleEffect(2))
    const natural = scaled.server.offsetWidth
    check(Math.abs(scaled.server.getBoundingClientRect().width - natural * 2) <= 1, `hydrated Text is not scaled: ${scaled.server.getBoundingClientRect().width} vs ${natural}`)
    scaled.dispose()
    const menu = await hydrate(() => C.Menu('Actions', () => [C.Button('First', () => {}), C.Button('Last', () => {})]))
    const summary = root.querySelector('summary')!
    summary.focus()
    summary.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
    await settle()
    eq([root.querySelector('details')!.open, document.activeElement?.textContent], [true, 'First'], 'hydrated Menu keyboard')
    menu.dispose()
    root.replaceChildren()
    await show(C.VStack({ alignment: 'leading' }, C.Text('Fill').frame({ maxWidth: Infinity }).accessibilityIdentifier('fill')).frame({ width: 300 }))
    eq(Math.round(find('fill').getBoundingClientRect().width), 300, 'numeric Infinity fills')
    return { scale: 2, menu: 'keyboard', fill: 300 }
  })

  await test('hit-testing.zstack-layers', ['View:ZStack', 'modifier:allowsHitTesting'], 'A same-size upper ZStack layer with allowsHitTesting(false) lets a real hit test reach the Button below; a hit-testable upper layer still receives it.', async () => {
    let lower = 0, upper = 0
    await show(C.ZStack(
      C.Button('Under', () => { lower++ }).frame({ width: 200, height: 100 }),
      C.Rectangle().frame({ width: 200, height: 100 }).opacity(0.2).allowsHitTesting(false),
    ))
    const hit = (x: number, y: number) => {
      const target = document.elementFromPoint(x, y) as HTMLElement
      target.click()
      return target
    }
    const zstack = root.querySelector('[data-mun="ZStack"]')!.getBoundingClientRect()
    const target = hit(zstack.left + 100, zstack.top + 50)
    check(target.closest('button'), `expected the Button below, hit ${target.outerHTML.slice(0, 80)}`)
    eq(lower, 1, 'lower Button action')
    await show(C.ZStack(
      C.Button('Under', () => { lower++ }).frame({ width: 200, height: 100 }),
      C.Rectangle().frame({ width: 200, height: 100 }).opacity(0.2).onTapGesture(() => { upper++ }),
    ))
    hit(zstack.left + 100, zstack.top + 50)
    eq([lower, upper], [1, 1], 'hit-testable upper layer wins')
    return { passThrough: true, upperWins: true }
  })

  await test('presentation.sheet-focus-return', ['View:Sheet'], 'Dismissing a Sheet through its binding while the modal is still open returns focus to the opener instead of dropping it on body.', async () => {
    const open = binding(false)
    await show(C.VStack(
      C.Button('Open', () => { open.state.value = true }).accessibilityIdentifier('sheet-open'),
      C.Sheet(open.ref, () => C.Button('Done', () => { open.state.value = false }).accessibilityIdentifier('sheet-done')),
    ))
    const opener = find('sheet-open')
    // Safari does not focus a button on click; focus it as keyboard use would.
    opener.focus()
    opener.click()
    await settle()
    check(document.querySelector('dialog[open]'), 'sheet must open')
    check(document.querySelector('dialog')!.contains(document.activeElement), 'focus moves into the sheet')
    find('sheet-done').click()
    await settle()
    eq(document.querySelector('dialog') === null, true, 'sheet removed')
    eq(document.activeElement === opener, true, 'focus returned to opener')
    return { focus: 'opener' }
  })

  await test('mun.swiftui-spellings', ['View:Toggle', 'View:Button', 'View:Link', 'View:List', 'View:LinearGradient', 'View:ForEach', 'View:Slider', 'View:Stepper', 'View:Picker', 'modifier:sheet', 'modifier:alert', 'modifier:rotationEffect', 'modifier:padding'], 'A body that is a bare `if` and nested quotes in interpolation compile. SwiftUI spellings that used to compile and then throw when the View was created now work: Toggle(isOn:) { }, Button(action:) { }, Link(destination:), List(data, id:), implicit-member gradient colors, range arguments, .rotationEffect(.degrees), .padding([edges], n), .sheet and .alert.', async () => {
    await show(SpellingsApp)
    const toggle = find('toggle').querySelector('input') ?? (find('toggle') as HTMLInputElement)
    ;(toggle as HTMLInputElement).click()
    await settle()
    eq(find('toggle-state').textContent, 'on', 'Toggle(isOn:) { label } writes its binding')
    check(find('toggle').textContent?.includes('Wifi'), 'Toggle label content renders')
    eq(find('branchy').textContent, 'on yes', 'a View body that is a bare if, with nested quotes in interpolation')
    find('labeled-button').click()
    await settle()
    eq(find('taps').textContent, 'taps 1', 'Button(action:) { label } runs its action')
    eq(find('link').closest('a')?.getAttribute('href') ?? find('link').getAttribute('href'), 'https://example.com/docs', 'Link(destination:) href')
    eq(['a', 'b', 'c'].map(item => find(`row-${item}`)?.textContent), ['a', 'b', 'c'], 'List(data, id:) renders a row per item')
    const gradient = find('gradient')
    check([gradient, ...gradient.querySelectorAll('*')].some(element => getComputedStyle(element).backgroundImage.includes('linear-gradient')), `gradient builder child must paint: ${gradient.outerHTML.slice(0, 200)}`)
    eq([0, 1, 2].map(i => find(`n${i}`)?.textContent), ['n0', 'n1', 'n2'], 'ForEach(0..<3)')
    const slider = find('slider') as HTMLInputElement
    eq([slider.min, slider.max, slider.step, slider.value], ['0', '100', '5', '5'], 'Slider(value:in:step:)')
    const increase = find('stepper').querySelector('button[aria-label^="Increase"]') as HTMLButtonElement
    increase.click()
    await settle()
    eq(find('qty').textContent, 'qty 5', 'Stepper(_:value:in:step:) steps and clamps to the range')
    eq(increase.disabled, true, 'Stepper disables increase at the upper bound')
    const select = find('picker') as HTMLSelectElement
    eq([...select.options].map(option => option.value), ['a', 'b'], 'Picker rows come from .tag values')
    select.value = 'a'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    eq(find('pick').textContent, 'pick a', 'Picker(_:selection:) { Text.tag } writes its binding')
    eq(getComputedStyle(find('rotated')).rotate, '45deg', '.rotationEffect(.degrees(45))')
    const padded = getComputedStyle(find('padded'))
    eq([padded.paddingTop, padded.paddingLeft, padded.paddingBottom], ['4px', '4px', '0px'], '.padding([.top, .leading], 4)')
    find('sheet-open').focus()
    find('sheet-open').click()
    await settle()
    check(document.querySelector('dialog[open]') && find('sheet-close'), '.sheet(isPresented:) presents its content')
    find('sheet-close').click()
    await settle()
    eq(document.querySelector('dialog') === null, true, '.sheet dismisses through its binding')
    find('alert-open').click()
    await settle()
    check(document.querySelector('dialog[role="alertdialog"][open]'), '.alert(isPresented:) presents')
    find('alert-ok').click()
    await settle()
    eq(document.querySelector('dialog') === null, true, 'alert action dismisses the alert')
    eq(find('taps').textContent, 'taps 101', 'alert action runs')
    return { spellings: 10 }
  })

  await test('lazy.resize-observer-quiet', ['View:LazyVStack'], 'Scrolling a LazyVStack whose rows are measured does not raise a ResizeObserver loop error: row measurement runs on the next frame, not inside the observer callback.', async () => {
    const errors: string[] = []
    const listener = (event: ErrorEvent) => { errors.push(event.message) }
    window.addEventListener('error', listener)
    try {
      await show(C.ScrollView(C.LazyVStack(() => Array.from({ length: 200 }, (_, index) => C.Text(`row ${index}`).frame({ height: 30 })))).frame({ height: 300 }))
      const scroller = [...root.querySelectorAll('*')].find(element => element.scrollHeight > element.clientHeight + 100 && getComputedStyle(element).overflowY !== 'visible') as HTMLElement | undefined
      for (let step = 1; step <= 5; step++) {
        if (scroller) scroller.scrollTop = step * 700
        await pause(60)
      }
      await pause(150)
    } finally {
      window.removeEventListener('error', listener)
    }
    eq(errors.filter(message => /ResizeObserver/.test(message)), [], 'no ResizeObserver loop error')
    return { errors: errors.length }
  })
}
