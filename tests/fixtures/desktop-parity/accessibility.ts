import * as C from '@mun-ui/core'

export async function runAccessibility({ test, show, settle, check, eq }: any) {
  await test('accessible-grouping', ['modifier:accessibilityElement'], 'Noninteractive child Views combine or ignore with a name; controls remain accessible/focusable; updates and removal restore owned attributes.', async () => {
    const text = C.State('first'), grouped = C.State(true)
    const view = C.defineView('AccessibilityGroupingParity', {
      initializers: [C.initializer('AccessibilityGroupingParity()', (args: any[]) => args.length === 0)],
      body: () => {
        const group = C.VStack(
          C.Text(text.value),
          C.Text('visual').accessibilityLabel('spoken'),
          C.Text('secret').accessibilityHidden(true),
        )
        return grouped.value ? group.accessibilityElement('combine') : group
      },
    })()
    const el = await show(view)
    eq(el.getAttribute('role'), 'group', 'group role')
    eq(el.getAttribute('aria-label'), 'first spoken', 'combined accessible text')
    check(Array.from(el.children).every((child: any) => child.getAttribute('aria-hidden') === 'true'), 'combined descendants hidden')
    text.value = 'changed'
    await settle()
    eq(el.getAttribute('aria-label'), 'changed spoken', 'reactive combined label')
    grouped.value = false
    await settle()
    eq(el.getAttribute('aria-label'), null, 'temporary group label removed')
    eq(el.getAttribute('role'), null, 'temporary role removed')
    eq(el.children[0].getAttribute('aria-hidden'), null, 'temporary child hidden removed')
    eq(el.children[2].getAttribute('aria-hidden'), 'true', 'authored hidden preserved')

    const ignored = await show(C.VStack(C.Text('details')).accessibilityElement('ignore').accessibilityLabel('Summary'))
    eq(ignored.getAttribute('aria-label'), 'Summary', 'ignore authored label')
    eq(ignored.firstElementChild.getAttribute('aria-hidden'), 'true', 'ignore hides descendants')
    const unnamed = await show(C.VStack(C.Text('Keep accessible')).accessibilityElement('ignore'))
    eq(unnamed.firstElementChild.getAttribute('aria-hidden'), null, 'unnamed ignore preserves content')
    const controls = await show(C.VStack(C.Text('Title'), C.Button('Action', () => {})).accessibilityElement('combine'))
    const button = controls.querySelector('button')!
    eq(button.getAttribute('aria-hidden'), null, 'interactive child stays exposed')
    button.focus()
    check(document.activeElement === button, 'interactive child keeps focus')
    const nestedText = C.State('nested')
    const nestedView = C.defineView('NestedAccessibilityParity', {
      initializers: [C.initializer('NestedAccessibilityParity()', (args: any[]) => args.length === 0)],
      body: () => C.VStack(
        C.VStack(C.Text(nestedText.value), C.Text('inner')).accessibilityElement('combine'),
        C.Text('outside'),
      ).accessibilityElement('combine'),
    })()
    const nested = await show(nestedView)
    eq(nested.getAttribute('aria-label'), 'nested inner outside', 'nested combined label')
    nestedText.value = 'updated'
    await settle()
    eq(nested.getAttribute('aria-label'), 'updated inner outside', 'nested reactive label without observer feedback')
    return { combine: true, namedIgnore: true, unnamedPreserved: true, reactive: true, focus: true, nested: true }
  })

  await test('accessible-default-action', ['modifier:accessibilityAction'], 'Default/activate DOM actions support Enter and Space, retain native button activation, and clean up role/tabindex.', async () => {
    let activated = 0
    const enabled = C.State(true)
    const view = C.defineView('AccessibilityActionParity', {
      initializers: [C.initializer('AccessibilityActionParity()', (args: any[]) => args.length === 0)],
      body: () => enabled.value ? C.Text('Activate').accessibilityAction('default', () => activated++) : C.Text('Activate'),
    })()
    const el = await show(view)
    eq(el.getAttribute('role'), 'button', 'default action role')
    eq(el.tabIndex, 0, 'default action keyboard focus')
    el.focus()
    check(document.activeElement === el, 'default action focused')
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    el.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }))
    eq(activated, 1, 'Space activates on release')
    el.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true, cancelable: true }))
    eq(activated, 2, 'Enter and Space activation')
    enabled.value = false
    await settle()
    eq(el.getAttribute('role'), null, 'action role removed')
    eq(el.getAttribute('tabindex'), null, 'action tabindex removed')
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    eq(activated, 2, 'action listener removed')
    const native = await show(C.Button('Native', () => {}).accessibilityAction('activate', () => activated++))
    eq(native.getAttribute('role'), null, 'native button role preserved')
    eq(native.getAttribute('tabindex'), null, 'native button focus semantics preserved')
    native.click()
    eq(activated, 3, 'activate alias keeps DOM click')
    return { enter: true, space: true, cleanup: true, native: true }
  })
}
