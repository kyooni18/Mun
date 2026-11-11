import * as C from '@mun-ui/core'

// Few grouped contracts, shared verbatim by Chromium and the real WKWebView.
export async function runText({ test, show, settle, check, eq, near, root }: any) {
  await test('text-fitting', ['modifier:minimumScaleFactor', 'modifier:allowsTightening'], 'Measured single-line text fits, restores after resize, and preserves reactive source/identity.', async () => {
    const source = C.State('ABCDEFGHIJKL')
    const view = C.defineView('TextFittingParity', {
      initializers: [C.initializer('TextFittingParity()', (args: any[]) => args.length === 0)],
      body: () => C.Text(source.value).fontSize(20).lineLimit(1)
        .style({ width: '100px', fontFamily: 'monospace' }).minimumScaleFactor(0.5),
    })()
    const el = await show(view)
    const node = el.firstChild
    const fitted = Number.parseFloat(getComputedStyle(el).fontSize)
    check(fitted >= 10 && fitted < 20, `font should fit between 10 and 20px, got ${fitted}`)
    check(el.scrollWidth <= el.clientWidth + 1, 'fitted text must fit')
    el.style.width = '400px'
    await settle()
    near(Number.parseFloat(getComputedStyle(el).fontSize), 20, 'restored font size')
    source.value = 'Changed text'
    await settle()
    eq(el.textContent, 'Changed text', 'reactive source')
    check(el.firstChild === node, 'text node identity must survive fitting and updates')

    const tightened = await show(C.Text('ABCDEFGHIJ').fontSize(20).lineLimit(1)
      .style({ width: '1000px', fontFamily: 'monospace' }).allowsTightening(true))
    const range = document.createRange()
    range.selectNodeContents(tightened)
    const naturalWidth = range.getBoundingClientRect().width
    tightened.style.width = `${naturalWidth * 0.97}px`
    await settle()
    const spacing = Number.parseFloat(getComputedStyle(tightened).letterSpacing)
    check(spacing < 0 && spacing >= -1, `bounded tightening, got ${spacing}`)
    near(Number.parseFloat(getComputedStyle(tightened).fontSize), 20, 'tightening preserves font size')
    tightened.style.width = '400px'
    await settle()
    check(['normal', '0px'].includes(getComputedStyle(tightened).letterSpacing), 'tightening restores authored spacing')
    return { scaled: true, restored: true, reactive: true, tightened: true }
  })

  await test('text-truncation', ['modifier:truncationMode'], 'Head/middle keep whole graphemes and full accessible source; tail keeps DOM source, resize restores text, authored labels survive.', async () => {
    const source = 'ABC👩‍💻한글e\u0301XYZ'
    for (const mode of ['head', 'middle', 'tail'] as const) {
      const el = await show(C.Text(source).fontSize(20).truncationMode(mode).style({ width: '120px' }))
      const node = el.firstChild
      const visible = el.textContent!
      if (mode === 'tail') {
        eq(visible, source, 'native tail source')
        eq(getComputedStyle(el).textOverflow, 'ellipsis', 'native tail overflow')
      } else {
        check(visible.includes('…') && visible.endsWith('XYZ'), `${mode} keeps the source suffix`)
        if (mode === 'head') check(visible.startsWith('…'), 'head ellipsis')
        else check(visible.startsWith('ABC'), 'middle keeps source prefix')
        eq(el.getAttribute('aria-label'), source, 'complete accessible source')
        eq(el.getAttribute('title'), source, 'complete hover source')
        const original = new Set(Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(source), part => part.segment))
        for (const part of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(visible)) {
          check(part.segment === '…' || original.has(part.segment), `must preserve grapheme ${JSON.stringify(part.segment)}`)
        }
      }
      eq(getComputedStyle(el).direction, 'ltr', 'truncation does not reverse writing direction')
      el.style.width = '600px'
      await settle()
      eq(el.textContent, source, 'resize restores complete source')
      check(el.firstChild === node, 'truncation preserves text node identity')
      eq(el.getAttribute('aria-label'), null, 'temporary accessible label removed on restore')
    }
    const label = await show(C.Text(source).truncationMode('middle').style({ width: '60px' }).accessibilityLabel('Authored label'))
    eq(label.getAttribute('aria-label'), 'Authored label', 'authored accessible label')

    const state = C.State(source), enabled = C.State(true)
    const reactive = C.defineView('TextTruncationParity', {
      initializers: [C.initializer('TextTruncationParity()', (args: any[]) => args.length === 0)],
      body: () => {
        const text = C.Text(state.value).fontSize(20).style({ width: '100px' })
        return enabled.value ? text.truncationMode('middle') : text
      },
    })()
    const el = await show(reactive)
    state.value = el.textContent!
    await settle()
    eq(el.textContent, state.value, 'authored update can equal prior truncated display')
    eq(el.getAttribute('aria-label'), null, 'updated short source no longer needs an automatic label')
    state.value = 'Short'
    await settle()
    eq(el.textContent, 'Short', 'authored short update replaces truncated display')
    eq(el.getAttribute('aria-label'), null, 'updated short source no longer needs an automatic label')
    state.value = source
    await settle()
    enabled.value = false
    await settle()
    eq(el.textContent, source, 'removing truncation restores latest source')
    eq(el.getAttribute('aria-label'), null, 'removing truncation removes automatic label')
    return { modes: ['head', 'middle', 'tail'], graphemes: true, restored: true, authoredLabel: true, reactive: true }
  })

  await test('dynamic-text-presets', ['modifier:dynamicTypeSize'], 'Explicit web font-size presets use root-relative sizes, preserving browser font preferences.', async () => {
    const base = Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
    const normal = await show(C.Text('Normal').dynamicTypeSize('large'))
    near(Number.parseFloat(getComputedStyle(normal).fontSize), base, 'large size')
    const larger = await show(C.Text('Larger').dynamicTypeSize('xxxLarge'))
    near(Number.parseFloat(getComputedStyle(larger).fontSize), base * 1.35, 'xxxLarge size')
    const accessible = await show(C.Text('Accessible').dynamicTypeSize('accessibility3'))
    near(Number.parseFloat(getComputedStyle(accessible).fontSize), base * 2.35, 'accessibility3 size')
    check(root.contains(accessible), 'preset renders in the application tree')
    return { large: 1, xxxLarge: 1.35, accessibility3: 2.35, basis: 'rem' }
  })
}
