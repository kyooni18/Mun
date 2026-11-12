import * as C from '@mun-ui/core'

export async function runEffects({ test, show, settle, check, eq, near, root, reactive, binding }: any) {
  await test('effects.inline-transforms', ['scaleEffect', 'rotationEffect', 'offset', 'transformEffect', 'projectionEffect', 'rotation3DEffect'].map(name => `modifier:${name}`), 'Bare Text is transformable; measured translation, scaling, rotation, and 3D anchor depth preserve layout containers.', async () => {
    const base = await show(C.Text('Transform'))
    const width = base.getBoundingClientRect().width
    const scaled = await show(C.Text('Transform').scaleEffect(2))
    eq(getComputedStyle(scaled).display, 'inline-block')
    near(scaled.getBoundingClientRect().width, width * 2, 'scaled bare text width')
    const rotated = await show(C.Text('Transform').rotationEffect(90))
    near(rotated.getBoundingClientRect().height, width, 'rotated bare text height')
    for (const view of [C.Text('Transform').offset(25, 0), C.Text('Transform').transformEffect({ tx: 25 }), C.Text('Transform').projectionEffect([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 25, 0, 0, 1])]) {
      const el = await show(view)
      near(el.getBoundingClientRect().left, root.getBoundingClientRect().left + 25, 'bare text translation')
    }
    const three = await show(C.Text('Transform').rotation3DEffect(30, { x: 0, y: 1, z: 0 }, 'center', 12))
    check(getComputedStyle(three).transformOrigin.endsWith('12px'), '3D anchor depth applied')
    const stack = await show(C.HStack({}, () => [C.Text('A'), C.Text('B')]).scaleEffect(1.2))
    eq(getComputedStyle(stack).display, 'flex', 'stack layout retained')
    return { bareText: true, containerPreserved: true, anchorZ: 12 }
  })

  await test('motion.transform-animation', ['modifier:animation', 'modifier:scaleEffect', 'modifier:rotationEffect', 'modifier:offset'], 'Value-scoped and transaction animations interpolate scale, rotation and offset to the exact final value on bare Text and framed views; a document that is not rendering frames receives the final value immediately.', async () => {
    const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
    const between = (value: number, low: number, high: number, name: string) => check(value > low && value < high, `${name} not interpolating: ${value}`)
    const step = C.State(0)
    const text = await show(reactive(() => C.Text('Spin').scaleEffect(1 + step.value).rotationEffect(step.value * 90).animation(C.Animation.linear(0.3), step.value)))
    step.value = 1
    await pause(120)
    between(Number(getComputedStyle(text).scale), 1, 2, 'bare text scale')
    between(parseFloat(getComputedStyle(text).rotate), 0, 90, 'bare text rotation')
    await pause(320)
    eq([getComputedStyle(text).scale, getComputedStyle(text).rotate], ['2', '90deg'], 'bare text final transform')
    // No frame can run while the document is hidden, so the committed value must not wait for one.
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    try {
      step.value = 2
      await pause(40)
      eq([text.style.scale, text.style.rotate], ['3', '180deg'], 'hidden document transform')
    } finally {
      delete (document as any).visibilityState
    }
    const moved = C.State(false)
    const framed = await show(reactive(() => C.Rectangle().frame({ width: 40, height: 20 }).scaleEffect(moved.value ? 2 : 1).rotationEffect(moved.value ? 90 : 0).offset(moved.value ? 50 : 0, 0)))
    C.withAnimation(C.Animation.linear(0.3), () => { moved.value = true })
    await pause(120)
    between(Number(getComputedStyle(framed).scale), 1, 2, 'framed scale')
    between(parseFloat(getComputedStyle(framed).rotate), 0, 90, 'framed rotation')
    between(parseFloat(getComputedStyle(framed).translate), 0, 50, 'framed offset')
    await pause(320)
    eq([getComputedStyle(framed).scale, getComputedStyle(framed).rotate, parseFloat(getComputedStyle(framed).translate)], ['2', '90deg', 50], 'framed final transform')
    return { bareText: 'value-scoped', framed: 'transaction', hiddenDocument: 'final value' }
  })

  await test('effects.filters-gradient', ['modifier:colorMultiply', 'modifier:luminanceToAlpha', 'modifier:foregroundStyle'], 'Mounted filters use SVG color channels and luminance alpha; the browser rasterizes the same definitions; gradient text clips to glyphs; disposal releases definitions.', async () => {
    // Use the actual mounted filter definitions to verify pixels in each engine.
    async function pixel(el: HTMLElement, fill: string) {
      const filter = getComputedStyle(el).filter
      const ids = [...filter.matchAll(/#([^\s"')]+)/g)].map(match => match[1])
      check(ids.length > 0, `filter reference missing: ${filter}`)
      const defs = ids.map(id => document.getElementById(id)!.outerHTML).join('')
      // Nest one filter per group: chained url() lists inside SVG images are not reliable in WebKit.
      const rect = `<rect width="4" height="4" fill="${fill}"/>`
      const body = ids.reduceRight((inner, id) => `<g style="filter:url(#${id})">${inner}</g>`, rect)
      const xml = `<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><defs>${defs}</defs>${body}</svg>`
      const img = new Image()
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`
      await img.decode()
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 4
      const context = canvas.getContext('2d')!
      context.drawImage(img, 0, 0)
      return [...context.getImageData(2, 2, 1, 1).data]
    }
    const count = () => document.querySelectorAll('[data-mun-effect-definitions]').length
    const before = count()
    const multiplied = await show(C.Rectangle().frame({ width: 20, height: 20 }).colorMultiply('rgb(128, 64, 255)'))
    const rgb = await pixel(multiplied, 'white')
    rgb.forEach((channel, index) => near(channel, [128, 64, 255, 255][index], 'multiplied channel'))
    const combined = await show(C.Rectangle().frame({ width: 20, height: 20 }).colorMultiply('red').colorMultiply('blue'))
    eq(await pixel(combined, 'white'), [0, 0, 0, 255], 'successive color multiplications compose')
    const luminance = await show(C.Rectangle().frame({ width: 20, height: 20 }).luminanceToAlpha())
    const black = await pixel(luminance, 'black'), white = await pixel(luminance, 'white'), red = await pixel(luminance, 'red')
    near(black[3], 0, 'black alpha'); near(white[3], 255, 'white alpha')
    check(red[3] > 50 && red[3] < 60 && red[0] === 0, `red becomes black with luminance alpha: ${red}`)
    const gradient = await show(C.Text('Gradient').foregroundStyle('linear-gradient(90deg, red, blue)'))
    eq(getComputedStyle(gradient).backgroundClip, 'text')
    eq(getComputedStyle(gradient).color, 'rgba(0, 0, 0, 0)')
    eq(count(), before, 'filter definitions cleaned up')
    return { multiply: true, luminanceAlpha: true, gradientText: true, cleanup: true }
  })

  await test('layout.priority-scroll', ['modifier:layoutPriority', 'modifier:scrollBounceBehavior', 'modifier:scrollDismissesKeyboard'], 'Numeric priorities weight flex shrink; size-dependent overscroll observes content; scrolling does not blur editors in another pane.', async () => {
    const row = await show(C.HStack({}, () => [
      C.Text('low').style({ width: '120px', minWidth: '0px' }).layoutPriority(0),
      C.Text('high').style({ width: '120px', minWidth: '0px' }).layoutPriority(2),
    ]).style({ width: '180px' }))
    check(row.children[1].getBoundingClientRect().width > row.children[0].getBoundingClientRect().width, 'higher numeric priority shrinks less')
    const pane = await show(C.ScrollView('vertical', () => C.Text('small')).style({ height: '60px', width: '100px' }).scrollBounceBehavior('basedOnSize', 'vertical'))
    eq(getComputedStyle(pane).overscrollBehaviorY, 'none', 'small scroll content')
    ;(pane.firstElementChild as HTMLElement).style.cssText += ';display:block;height:200px'
    await settle()
    eq(getComputedStyle(pane).overscrollBehaviorY, 'auto', 'overflowing scroll content')
    const value = binding('Keep focus')
    await show(reactive(() => C.VStack({}, () => [
      C.TextField(value.ref),
      C.ScrollView('vertical', () => C.Text('other pane')).scrollDismissesKeyboard('immediately'),
    ])))
    const input = root.querySelector('input') as HTMLInputElement
    input.focus()
    root.querySelector('[data-mun="ScrollView"]')!.dispatchEvent(new Event('scroll'))
    check(document.activeElement === input, 'unrelated pane retains focus')
    const own = await show(C.ScrollView('vertical', () => C.TextField(value.ref)).scrollDismissesKeyboard('immediately'))
    const ownInput = own.querySelector('input')!
    ownInput.focus(); own.dispatchEvent(new Event('scroll'))
    check(document.activeElement !== ownInput, 'scrolling pane dismisses its own editor focus')
    return { weightedShrink: true, sizeAwareOverscroll: true, scopedDismissal: true }
  })

  await test('layout.overlay-hit-testing', ['modifier:overlay'], 'A full-size overlay never blocks the base, interactive overlay content still receives input, and a raw block element keeps its width under a layer.', async () => {
    const stage = await show(C.Element('main', { style: { position: 'relative', minHeight: '40px' } }, C.Element('button', { id: 'base', style: { position: 'absolute', left: '10px', top: '10px', width: '80px', height: '20px' } }, 'base'))
      .overlay(C.Element('div', { 'aria-hidden': 'true', style: { position: 'absolute', inset: '0px', pointerEvents: 'none' } })))
    const wrapper = stage.closest('[style*="position: relative"]') as HTMLElement
    check(wrapper.getBoundingClientRect().width > 700, `raw block base keeps container width, got ${wrapper.getBoundingClientRect().width}`)
    const base = stage.querySelector('#base') as HTMLElement
    const point = base.getBoundingClientRect()
    eq(document.elementFromPoint(point.left + 5, point.top + 5), base, 'base receives hits under a full-size overlay')
    const withButton = await show(C.Rectangle().frame({ width: 100, height: 60 }).overlay(C.Element('button', { id: 'badge' }, 'ok'), 'topLeading'))
    const badge = withButton.querySelector('#badge') as HTMLElement
    const box = badge.getBoundingClientRect()
    eq(document.elementFromPoint(box.left + 2, box.top + 2), badge, 'overlay content is still hit-testable')
    return { hitThrough: true, overlayContent: true, rawBlockWidth: true }
  })
}
