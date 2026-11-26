import assert from "node:assert/strict"
import test from "node:test"
const jsdomModule = await import("jsdom").catch(() => null)
import { Animation, State, Text, Transition, animationCSSStyle, defineView, initializer, viewFragment } from "../packages/core/dist/compat.js"
import { mount } from "../packages/web/dist/index.js"
import { playWebTransition, transitionDurationMs, transitionFrames } from "../packages/web/dist/transition.js"

test("transition descriptors compose insertion and removal effects without renderer state", () => {
  const transition = Transition.opacity
    .combined(Transition.scale(0.9))
    .combined(Transition.move("bottom", 20))
    .animation(Animation.linear(0.2))
  assert.equal(transition.descriptor.insertion.length, 3)
  assert.equal(transition.descriptor.removal.length, 3)
  assert.equal(transitionDurationMs(transition), 200)
  const [from, to] = transitionFrames(transition, true, { opacity: "0.8", transform: "rotate(2deg)" })
  assert.equal(from.opacity, 0)
  assert.match(String(from.transform), /rotate\(2deg\).*scale\(0.9\).*translate3d/)
  assert.equal(to.opacity, 0.8)
  assert.equal(to.transform, "rotate(2deg)")
})

test("delayed web transitions hold their inactive frame before playback", () => {
  const events = new Map()
  let options
  const element = {
    ownerDocument: {
      defaultView: {
        matchMedia: () => ({ matches: false }),
        getComputedStyle: () => ({ opacity: "1", transform: "none" }),
      },
    },
    animate(_frames, received) {
      options = received
      return {
        cancel() {},
        addEventListener(type, listener) { events.set(type, listener) },
      }
    },
  }
  const transition = Transition.opacity.animation(Animation.linear(0.2).delay(0.4))
  const { cancel } = playWebTransition(element, transition, true)
  assert.equal(options.fill, "backwards")
  assert.equal(options.delay, 400)
  cancel()
})

test("exit transitions leave the live reconciliation tree immediately and clean their overlay", { skip: jsdomModule == null }, async () => {
  const dom = new jsdomModule.JSDOM("<body><div id=app></div></body>", { pretendToBeVisual: true })
  const target = dom.window.document.querySelector("#app")
  const visible = State(true)
  const Host = defineView("TransitionHost", {
    initializers: [initializer("TransitionHost()", args => args.length === 0)],
    body: () => visible.value
      ? Text("leaving").transition(Transition.opacity.animation(Animation.linear(0)))
      : viewFragment([]),
  })
  const unmount = mount(Host(), target)
  assert.equal(target.textContent, "leaving")

  visible.value = false
  await Promise.resolve()
  assert.equal(target.textContent, "")
  assert.ok(dom.window.document.querySelector("[data-mun-transition-layer]"))
  await new Promise(resolve => setTimeout(resolve, 5))
  assert.equal(dom.window.document.querySelector("[data-mun-transition-layer]"), null)
  assert.equal(dom.window.document.body.textContent, "")

  unmount()
  dom.window.close()
})


test('presentation coordinator locks modal scroll and restores focus', { skip: jsdomModule == null }, async () => {
  const { activateWebPresentation, activePresentationCount, disposeWebPresentation } = await import('../packages/web/dist/presentation.js')
  const dom = new jsdomModule.JSDOM('<!doctype html><body><button id="before">Before</button><dialog id="modal"></dialog></body>')
  const { document } = dom.window
  const before = document.getElementById('before')
  const modal = document.getElementById('modal')
  before.focus()
  activateWebPresentation(modal)
  assert.equal(activePresentationCount(document), 1)
  assert.equal(document.body.style.overflow, 'hidden')
  disposeWebPresentation(modal)
  assert.equal(activePresentationCount(document), 0)
  assert.equal(document.body.style.overflow, '')
  assert.equal(document.activeElement, before)
})

test("transition frames preserve zero base opacity", () => {
  const [enterFrom, enterTo] = transitionFrames(Transition.opacity, true, { opacity: "0" })
  const [leaveFrom, leaveTo] = transitionFrames(Transition.opacity, false, { opacity: "0" })
  assert.equal(enterFrom.opacity, 0)
  assert.equal(enterTo.opacity, 0)
  assert.equal(leaveFrom.opacity, 0)
  assert.equal(leaveTo.opacity, 0)
})

for (const reason of ["finish", "cancel", "dispose"]) {
  test(`transition playback releases both animation listeners after ${reason}`, () => {
    const listeners = new Map()
    let cancellations = 0
    let completions = 0
    const animation = {
      addEventListener(type, listener) { listeners.set(type, listener) },
      removeEventListener(type, listener) { if (listeners.get(type) === listener) listeners.delete(type) },
      cancel() { cancellations++; listeners.get("cancel")?.() },
    }
    const element = {
      ownerDocument: { defaultView: { getComputedStyle: () => ({ opacity: "0", transform: "none" }) } },
      animate: () => animation,
    }
    const playback = playWebTransition(element, Transition.opacity, true, Animation.linear(0.2), () => { completions++ })
    if (reason === "dispose") playback.cancel()
    else listeners.get(reason)()
    playback.cancel()
    assert.equal(completions, 1)
    assert.equal(cancellations, 1)
    assert.equal(listeners.size, 0)
  })
}

test("transition playback cancels partially initialized animations before timer fallback", () => {
  const listeners = new Map()
  let cancellations = 0
  const element = {
    ownerDocument: { defaultView: { getComputedStyle: () => ({ opacity: "1", transform: "none" }) } },
    animate: () => ({
      addEventListener(type, listener) {
        if (type === "cancel") throw new Error("listener attachment failed")
        listeners.set(type, listener)
      },
      removeEventListener(type) { listeners.delete(type) },
      cancel() { cancellations++ },
    }),
  }
  const playback = playWebTransition(element, Transition.opacity, true, Animation.linear(0.2))
  assert.equal(cancellations, 1)
  assert.equal(listeners.size, 0)
  playback.cancel()
  assert.equal(cancellations, 1)
})

test("blur and modifier transitions emit keyframes, and critically damped springs never overshoot", () => {
  const transition = Transition.blur(6).combined(Transition.modifier({ backdropFilter: "blur(0px)" }, { backdropFilter: "blur(4px)" }))
  assert.deepEqual(transitionFrames(transition, true), [
    { filter: "blur(6px)", backdropFilter: "blur(0px)" },
    { filter: "blur(0px)", backdropFilter: "blur(4px)" },
  ])
  const curve = (animation) => animationCSSStyle(animation).transitionTimingFunction.slice(7, -1).split(", ").map(Number)
  assert.ok(Math.max(...curve(Animation.smooth(0.28))) <= 1)
  assert.ok(Math.max(...curve(Animation.bouncy())) > 1)
})

test("an exit plays the removing transaction's animation, not the one captured at insertion", { skip: jsdomModule == null }, async () => {
  const { withAnimation, withTransaction, Transaction } = await import("../packages/core/dist/index.js")
  const dom = new jsdomModule.JSDOM("<body><div id=app></div></body>", { pretendToBeVisual: true })
  const target = dom.window.document.querySelector("#app")
  const visible = State(true)
  const Host = defineView("ExitTransactionHost", {
    initializers: [initializer("ExitTransactionHost()", args => args.length === 0)],
    body: () => visible.value ? Text("leaving").transition(Transition.opacity) : viewFragment([]),
  })
  const layer = () => dom.window.document.querySelector("[data-mun-transition-layer]")
  const unmount = mount(Host(), target)
  // Inserted with no transaction; removed under a zero-length animation: the exit is instant.
  withAnimation(Animation.linear(0), () => { visible.value = false })
  await Promise.resolve()
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(layer(), null)
  // A transaction that disables animations removes the view without an exit at all.
  visible.value = true
  await Promise.resolve()
  withTransaction(new Transaction({ disablesAnimations: true }), () => { visible.value = false })
  await Promise.resolve()
  assert.equal(layer(), null)
  unmount()
  dom.window.close()
})

test("insertion transitions play for later insertions but not for the first mounted tree", { skip: jsdomModule == null }, async () => {
  const dom = new jsdomModule.JSDOM("<body><div id=app></div></body>", { pretendToBeVisual: true })
  const target = dom.window.document.querySelector("#app")
  let played = 0
  dom.window.Element.prototype.animate = function () {
    played += 1
    return { addEventListener() {}, removeEventListener() {}, cancel() {} }
  }
  const extra = State(false)
  const Host = defineView("InitialTransitionHost", {
    initializers: [initializer("InitialTransitionHost()", args => args.length === 0)],
    body: () => viewFragment([
      Text("first").transition(Transition.opacity),
      ...(extra.value ? [Text("later").transition(Transition.opacity)] : []),
    ]),
  })
  const unmount = mount(Host(), target)
  assert.equal(played, 0)
  extra.value = true
  await Promise.resolve()
  assert.equal(target.textContent, "firstlater")
  assert.equal(played, 1)
  unmount()
  dom.window.close()
})
