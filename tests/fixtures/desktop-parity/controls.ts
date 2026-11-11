import * as C from '@mun-ui/core'
import ControlsApp from './Controls.mun'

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

// Four interaction scenarios run unchanged in Chromium and actual WKWebView.
export async function runControlsParity({ root, test, show, settle, check, eq, reactive, binding }: Harness) {
  const key = (element: Element, value: string) => element.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }))

  await test('controls.menu-keyboard', ['View:Menu'], 'Menu arrow/Home/End focus, disabled items, Escape, selection and outside dismissal', async () => {
    let selected = 0
    await show(C.Menu('Actions', () => [C.Button('First', () => selected++), C.Button('Disabled', () => {}).disabled(true), C.Button('Last', () => selected++)]))
    const menu = root.querySelector('details')!
    const summary = menu.querySelector('summary')!
    const buttons = [...menu.querySelectorAll('button')]
    summary.focus()
    key(summary, 'ArrowDown')
    eq(menu.open, true, 'opened with keyboard')
    eq(document.activeElement === buttons[0], true, 'first item focus')
    key(buttons[0], 'ArrowDown')
    eq(document.activeElement === buttons[2], true, 'disabled item skipped')
    key(buttons[2], 'Home')
    eq(document.activeElement === buttons[0], true, 'Home focus')
    key(buttons[0], 'End')
    eq(document.activeElement === buttons[2], true, 'End focus')
    key(buttons[2], 'Escape')
    eq(menu.open, false, 'Escape closes')
    eq(document.activeElement === summary, true, 'trigger focus restored')
    key(summary, 'ArrowUp')
    eq(document.activeElement === buttons[2], true, 'last item focus')
    buttons[2].click()
    eq(selected, 1, 'selected action')
    eq(menu.open, false, 'selection closes')
    summary.click()
    await settle()
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    eq(menu.open, false, 'outside pointer closes')
    eq(summary.getAttribute('aria-expanded'), 'false', 'trigger accessibility state')
    return { keyboard: true, disabledSkipped: true, dismissal: ['escape', 'selection', 'outside'] }
  })

  await test('controls.radio-keyboard', ['View:RadioGroup'], 'Independent native radio names, a single tab stop, arrow selection and disabled skipping', async () => {
    const first = binding('a'), second = binding('a')
    const options = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B', disabled: true }, { value: 'c', label: 'C' }]
    await show(reactive(() => C.VStack(C.RadioGroup(first.ref, options), C.RadioGroup(second.ref, options))))
    const groups = [...root.querySelectorAll('[data-mun="RadioGroup"]')]
    const radios = groups.map(group => [...group.querySelectorAll<HTMLInputElement>('input')])
    check(radios[0][0].name.length > 0 && radios[0][0].name !== radios[1][0].name, 'radio groups need separate nonempty native names')
    eq(radios[0].filter(item => item.tabIndex === 0).length, 1, 'initial tab stops')
    radios[0][0].focus()
    key(radios[0][0], 'ArrowRight')
    await settle()
    eq(first.state.value, 'c', 'arrow updates Binding')
    eq(second.state.value, 'a', 'other group unchanged')
    eq(document.activeElement === radios[0][2], true, 'focus retained after render')
    check(radios[0][2].checked && !radios[0][0].checked && radios[1][0].checked, 'native checked grouping')
    key(radios[0][2], 'ArrowRight')
    await settle()
    eq(first.state.value, 'a', 'arrow wraps')
    return { nativeNames: true, keyboardBinding: true, focusRetained: true }
  })

  await test('controls.stepper-range', ['View:Stepper'], 'Increment/decrement clamp at bounds, disable unavailable actions and format the value', async () => {
    const { state, ref } = binding(2)
    await show(reactive(() => C.Stepper(ref, { step: 2, min: 1, max: 3, label: 'Quantity', format: value => `${value} items` })))
    const buttons = [...root.querySelectorAll('button')]
    buttons[0].click()
    await settle()
    eq(state.value, 3, 'upper clamp')
    eq(buttons[0].disabled, true, 'increment disabled at maximum')
    eq(root.querySelector('output')?.textContent, '3 items', 'formatted value')
    buttons[1].click()
    await settle()
    eq(state.value, 1, 'decrement')
    eq(buttons[1].disabled, true, 'decrement disabled at minimum')
    eq(buttons[0].getAttribute('aria-label'), 'Increase Quantity', 'accessible increment label')
    return { range: [1, 3], decrement: true, formatting: true }
  })

  await test('controls.navigation-path', ['View:NavigationStack', 'View:NavigationLink'], 'Registered local routes push/pop a Binding path and retain root editor DOM, value, selection and return focus', async () => {
    await show(ControlsApp)
    const path = () => root.querySelector('[data-accessibility-id="navigation-path"]')?.textContent
    const stack = root.querySelector('[data-mun="NavigationStack"]')!
    const editor = root.querySelector('textarea')!
    editor.focus()
    editor.setSelectionRange(2, 7)
    const link = root.querySelector<HTMLAnchorElement>('[data-mun="NavigationLink"]')!
    link.focus()
    link.click()
    await settle()
    eq(path(), 'details', 'push')
    check(editor.isConnected && editor.closest('section')?.hidden, 'pushed root stays mounted and hidden')
    eq(document.activeElement?.getAttribute('data-mun-navigation-panel'), '1', 'destination focus')
    stack.querySelector<HTMLElement>('[data-mun-navigation-panel="1"] [data-mun="NavigationLink"]')!.click()
    await settle()
    eq(path(), 'details/second', 'second push')
    stack.querySelector<HTMLButtonElement>('[data-mun-navigation-back]')!.click()
    await settle()
    eq(path(), 'details', 'pop')
    stack.querySelector<HTMLButtonElement>('[data-mun-navigation-back]')!.click()
    await settle()
    eq(path(), '', 'pop to root')
    check(root.querySelector('textarea') === editor && !editor.closest('section')?.hidden, 'root DOM retained')
    eq([editor.value, editor.selectionStart, editor.selectionEnd], ['Retained text', 2, 7], 'editor content/selection retained')
    eq(document.activeElement === link, true, 'return focus restored')
    return { pushed: 2, popped: 2, retainedEditor: true, restoredFocus: true, browserHistory: false }
  })
}
