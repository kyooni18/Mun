import assert from "node:assert/strict"
import fs from "node:fs"
import test from "node:test"
import { compileMunUiProgram, createMunSemanticModel, transformMunSource } from "../packages/compiler/dist/index.js"
import { Animation } from "../packages/core/dist/index.js"
import { compileMotionPlan, curves, spring, timing } from "../packages/animation/dist/src/core/index.js"

test("native UI IR keeps semantic controls and precompiles inherited spring motion", () => {
  const file = new URL("../examples/NativeDemo.mun", import.meta.url)
  const source = fs.readFileSync(file, "utf8")
  const program = compileMunUiProgram(source, file.pathname)
  const serialized = JSON.stringify(program)

  assert.equal(program.sourceLanguage, "mun")
  assert.equal(program.root.kind, "window")
  assert.equal(program.root.accessibility?.role, "window")
  assert.equal(program.root.child.kind, "column")

  const column = program.root.child
  assert.equal(column.kind, "column")
  if (column.kind !== "column") return

  const action = column.children.find(node => node.kind === "action")
  const panel = column.children.find(node => node.kind === "panel")
  assert.ok(action && action.kind === "action")
  assert.equal(action.accessibility?.role, "button")
  assert.equal(program.states[0].name, "@component/entry/NativeDemo/expanded")
  assert.deepEqual(action.action, { kind: "toggle-state", state: program.states[0].name })

  assert.ok(panel && panel.kind === "panel")
  const widthMotion = panel.motion?.find(binding => binding.property === "width")
  assert.ok(widthMotion)
  assert.equal(widthMotion.propertyMask, 1 << 9)
  assert.equal(widthMotion.plan.kind, "spring")
  if (widthMotion.plan.kind === "spring") {
    assert.ok(Math.abs(widthMotion.plan.omega - Math.PI * 2 / 0.48) < 1e-9)
    assert.equal(widthMotion.plan.dampingRatio, 0.82)
  }

  assert.equal(serialized.includes('"type":"div"'), false)
  assert.equal(serialized.includes('"type":"span"'), false)
  assert.equal(serialized.includes('"style"'), false)
  assert.equal(serialized.includes('"css"'), false)
  assert.equal(serialized.includes('"dom"'), false)
})


test("compiler timing plans stay aligned with the inherited motion planner", () => {
  const source = `import { Animation, Rectangle, State } from "@mun-ui/core"
const expanded = State(false)
struct App: View {
  var body: some View {
    Rectangle()
      .frame(width: expanded.value ? 320 : 160, height: 80)
      .animation(Animation.easeInOut(duration: 0.4), value: expanded.value)
  }
}
export default App()`
  const program = compileMunUiProgram(source, "timing-contract.mun")
  const panel = program.root.child
  assert.equal(panel.kind, "panel")
  if (panel.kind !== "panel") return
  const binding = panel.motion?.find(item => item.property === "width")
  assert.ok(binding)
  assert.equal(binding.plan.kind, "timing")
  if (binding.plan.kind !== "timing") return

  const inherited = compileMotionPlan(timing({ duration: 0.4, curve: curves.easeInOut }))
  assert.equal(inherited.route, "timing")
  assert.equal(binding.plan.duration, inherited.spec.duration)
  assert.deepEqual(binding.plan.curve, [
    inherited.spec.curve.x1,
    inherited.spec.curve.y1,
    inherited.spec.curve.x2,
    inherited.spec.curve.y2,
  ])
})


test("compiler native motion reuses core Animation descriptor modifiers", () => {
  const source = `import { Animation, Rectangle, State } from "@mun-ui/core"
const expanded = State(false)
struct App: View {
  var body: some View {
    Rectangle()
      .frame(width: expanded.value ? 320 : 160, height: 80)
      .animation(Animation.snappy(duration: 0.6, extraBounce: 0.2).delay(0.12).speed(2), value: expanded.value)
  }
}
export default App()`
  const program = compileMunUiProgram(source, "descriptor-contract.mun")
  const panel = program.root.child
  assert.equal(panel.kind, "panel")
  if (panel.kind !== "panel") return
  const binding = panel.motion?.find(item => item.property === "width")
  assert.ok(binding)
  assert.equal(binding.plan.kind, "spring")
  if (binding.plan.kind !== "spring") return

  const descriptor = Animation.snappy(0.6, 0.2).delay(0.12).speed(2).descriptor
  const inherited = compileMotionPlan(spring({
    response: descriptor.response / descriptor.speed,
    dampingRatio: descriptor.dampingFraction,
    blendDuration: descriptor.blendDuration / descriptor.speed,
  }))
  assert.equal(inherited.route, "spring")
  assert.ok(Math.abs(binding.plan.omega - inherited.omega) < 1e-9)
  assert.equal(binding.plan.dampingRatio, inherited.dampingRatio)
  assert.equal(binding.plan.delayMs, descriptor.delay / descriptor.speed * 1000)
})

test("native compiler preserves inherited repeat iteration and autoreverse semantics", () => {
  const source = `import { Animation, Rectangle, State } from "@mun-ui/core"
const expanded = State(false)
struct App: View {
  var body: some View {
    Rectangle()
      .frame(width: expanded.value ? 320 : 160, height: 80)
      .animation(Animation.easeInOut(duration: 0.4).repeatCount(3, autoreverses: false), value: expanded.value)
  }
}
export default App()`
  const program = compileMunUiProgram(source, "repeat-contract.mun")
  const panel = program.root.child
  assert.equal(panel.kind, "panel")
  if (panel.kind !== "panel") return
  const binding = panel.motion?.find(item => item.property === "width")
  assert.equal(binding?.plan?.repeatCount, 3)
  assert.equal(binding?.plan?.autoreverses, false)
})

test("native compiler serializes repeatForever without inventing a finite iteration count", () => {
  const source = `import { Animation, Rectangle, State } from "@mun-ui/core"
const expanded = State(false)
struct App: View {
  var body: some View {
    Rectangle()
      .frame(width: expanded.value ? 320 : 160, height: 80)
      .animation(Animation.linear(duration: 0.2).repeatForever(autoreverses: true), value: expanded.value)
  }
}
export default App()`
  const program = compileMunUiProgram(source, "repeat-forever-contract.mun")
  const panel = program.root.child
  if (panel.kind !== "panel") return
  const binding = panel.motion?.find(item => item.property === "width")
  assert.equal(binding?.plan?.repeatCount, "infinite")
  assert.equal(binding?.plan?.autoreverses, true)
})

test("withAnimation lowers into a state transaction and dynamic properties remain motion participants", () => {
  const source = `import { Animation, Button, Rectangle, State, VStack, withAnimation } from "@mun-ui/core"
const expanded = State(false)
struct App: View {
  var body: some View {
    VStack() {
      Button("Toggle") {
        withAnimation(Animation.easeInOut(duration: 0.4)) {
          expanded.toggle()
        }
      }
      Rectangle()
        .frame(width: expanded.value ? 320 : 160, height: 80)
    }
  }
}
export default App()`
  const program = compileMunUiProgram(source, "transaction-contract.mun")
  const column = program.root.child
  assert.equal(column.kind, "column")
  if (column.kind !== "column") return

  const action = column.children[0]
  const panel = column.children[1]
  assert.equal(action.kind, "action")
  assert.equal(panel.kind, "panel")
  if (action.kind !== "action" || panel.kind !== "panel") return

  assert.equal(action.action.transaction?.animation?.kind, "timing")
  assert.equal(action.action.transaction?.disablesAnimations, false)
  assert.equal(action.action.transaction?.isContinuous, false)

  const width = panel.motion?.find(binding => binding.property === "width")
  assert.ok(width)
  assert.equal(width.plan, undefined)
  assert.equal(width.trigger, undefined)
})

test("withAnimation null preserves transaction intent without inventing a motion plan", () => {
  const source = `import { Button, Rectangle, State, VStack, withAnimation } from "@mun-ui/core"
const expanded = State(false)
struct App: View {
  var body: some View {
    VStack() {
      Button("Toggle") {
        withAnimation(null) {
          expanded.toggle()
        }
      }
      Rectangle().frame(width: expanded.value ? 320 : 160, height: 80)
    }
  }
}
export default App()`
  const program = compileMunUiProgram(source, "transaction-null.mun")
  const column = program.root.child
  if (column.kind !== "column") return
  const action = column.children[0]
  if (action.kind !== "action") return
  assert.ok(action.action.transaction)
  assert.equal(action.action.transaction.animation, null)
})

test("withTransaction lowers the core Transaction constructor without renderer semantics", () => {
  const source = `import { Animation, Button, Rectangle, State, Transaction, VStack, withTransaction } from "@mun-ui/core"
const expanded = State(false)
struct App: View {
  var body: some View {
    VStack() {
      Button("Toggle") {
        withTransaction(Transaction(animation: .easeOut(duration: 0.5))) {
          expanded.toggle()
        }
      }
      Rectangle().frame(width: expanded.value ? 320 : 160, height: 80)
    }
  }
}
export default App()`
  const program = compileMunUiProgram(source, "with-transaction.mun")
  const column = program.root.child
  if (column.kind !== "column") return
  const action = column.children[0]
  if (action.kind !== "action") return

  assert.equal(action.action.transaction?.animation?.kind, "timing")
  assert.equal(action.action.transaction?.disablesAnimations, false)
  assert.equal(action.action.transaction?.isContinuous, false)
})


test("native Transition lowering rejects dynamic parameters instead of replacing them with defaults", () => {
  const dynamicScale = `import { Rectangle, State, Transition } from "@mun-ui/core"
const scale = State(0.8)
struct App: View {
  var body: some View {
    Rectangle().transition(.scale(scale: scale.value, anchor: .center))
  }
}
export default App()`

  assert.throws(
    () => compileMunUiProgram(dynamicScale, "dynamic-transition-scale.mun"),
    /AnyTransition\.scale\(scale:anchor:\) needs literal arguments: 'scale:' is computed/,
  )

  const dynamicDistance = `import { Rectangle, State, Transition } from "@mun-ui/core"
const distance = State(24)
struct App: View {
  var body: some View {
    Rectangle().transition(.move(edge: distance.value))
  }
}
export default App()`

  assert.throws(
    () => compileMunUiProgram(dynamicDistance, "dynamic-transition-distance.mun"),
    /AnyTransition\.move\(edge:\) needs literal arguments: 'edge:' is computed/,
  )
})

test("native compiler rejects semantic constructs it cannot represent instead of silently defaulting", () => {
  const unsupportedModifier = `import { Rectangle } from "@mun-ui/core"
struct App: View {
  var body: some View {
    Rectangle().shadow(radius: 4)
  }
}
export default App()`

  assert.throws(
    () => compileMunUiProgram(unsupportedModifier, "unsupported-modifier.mun"),
    /View modifier \.shadow\(color:radius:x:y:\) is a SwiftUI modifier implemented only by the compatibility Web graph; native Semantic UI IR does not support it/,
  )

  const unsupportedPadding = `import { Rectangle } from "@mun-ui/core"
struct App: View {
  var body: some View {
    Rectangle().padding("wide")
  }
}
export default App()`

  assert.throws(
    () => compileMunUiProgram(unsupportedPadding, "unsupported-padding.mun"),
    /padding edges must be Edge.Set members/,
  )

  const unsupportedBackground = `import { Rectangle, State } from "@mun-ui/core"
const highlighted = State(false)
struct App: View {
  var body: some View {
    Rectangle().background(highlighted.value ? "#fff" : "#000")
  }
}
export default App()`

  assert.throws(
    () => compileMunUiProgram(unsupportedBackground, "unsupported-background.mun"),
    /Expected a static Color, received/,
  )
})

test("native UI IR expands custom View structs with bound values, defaults, state, and conditionals", () => {
  const source = `import { Color, Rectangle, State, Text, VStack } from "@mun-ui/core"
const expanded = State(false)

struct StatusCard: View {
  let title: String
  let collapsedWidth: Double = 120
  let expandedWidth: Double
  let expandedValue: Bool

  var body: some View {
    VStack(spacing: 6) {
      Text(title)
      if (expandedValue) {
        Rectangle()
          .frame(width: expandedWidth, height: 24)
          .background(Color("#6750A4"))
      } else {
        Rectangle()
          .frame(width: collapsedWidth, height: 24)
          .background(Color("#333333"))
      }
    }
    .padding(10)
  }
}

struct App: View {
  var body: some View {
    StatusCard(title: "Status", expandedWidth: 260, expandedValue: expanded.value)
  }
}

export default App()`

  const program = compileMunUiProgram(source, "custom-view-contract.mun")
  const card = program.root.child
  assert.equal(card.kind, "column")
  if (card.kind !== "column") return
  assert.equal(card.layout?.padding, 10)
  assert.equal(card.children[0]?.kind, "text")
  assert.deepEqual(card.children[0]?.value, { kind: "literal", value: "Status" })

  const branch = card.children[1]
  assert.equal(branch?.kind, "conditional")
  if (branch?.kind !== "conditional") return
  assert.deepEqual(branch.condition, { kind: "state", state: "expanded" })

  const expandedPanel = branch.then[0]
  const collapsedPanel = branch.otherwise[0]
  assert.equal(expandedPanel?.kind, "overlay")
  assert.equal(expandedPanel.children[0].kind, "panel")
  assert.equal(collapsedPanel?.kind, "overlay")
  assert.equal(collapsedPanel.children[0].kind, "panel")
  assert.deepEqual(expandedPanel.children[0].layout?.width, { kind: "literal", value: 260 })
  assert.deepEqual(collapsedPanel.children[0].layout?.width, { kind: "literal", value: 120 })
  assert.equal(expandedPanel?.visual?.background?.color, "#6750A4")
  assert.equal(collapsedPanel?.visual?.background?.color, "#333333")
})

test("custom View expansion keeps per-instance bindings isolated and node identities distinct", () => {
  const source = `import { Text, VStack } from "@mun-ui/core"

struct Badge: View {
  let title: String

  var body: some View {
    Text(title)
  }
}

struct App: View {
  var body: some View {
    VStack(spacing: 4) {
      Badge(title: "First")
      Badge(title: "Second")
    }
  }
}

export default App()`

  const program = compileMunUiProgram(source, "component-instance-contract.mun")
  const column = program.root.child
  assert.equal(column.kind, "column")
  if (column.kind !== "column") return
  assert.deepEqual(column.children.map(node => node.kind === "text" ? node.value : null), [
    { kind: "literal", value: "First" },
    { kind: "literal", value: "Second" },
  ])
  assert.notEqual(column.children[0]?.id, column.children[1]?.id)
})


test("nested custom Views resolve by qualified lexical scope instead of simple-name order", () => {
  const source = `import { Text, VStack } from "@mun-ui/core"

struct First: View {
  struct Badge: View {
    let first: String

    var body: some View {
      Text(first)
    }
  }

  var body: some View {
    Badge(first: "First badge")
  }
}

struct Second: View {
  struct Badge: View {
    let second: String

    var body: some View {
      Text(second)
    }
  }

  var body: some View {
    Badge(second: "Second badge")
  }
}

struct App: View {
  var body: some View {
    VStack() {
      First()
      Second()
    }
  }
}

export default App()`

  const semantic = createMunSemanticModel(source, "nested-native-scope.mun")
  const firstBadge = semantic.view("First.Badge")
  const secondBadge = semantic.view("Second.Badge")
  assert.ok(firstBadge)
  assert.ok(secondBadge)
  assert.equal(semantic.view("Badge"), undefined)
  assert.equal(semantic.symbol("First.Badge")?.kind, "view")
  assert.equal(semantic.symbol("Second.Badge")?.kind, "view")
  assert.equal(semantic.symbol("Badge"), undefined)

  const badgeCalls = semantic.calls.filter(call => call.callee === "Badge")
  assert.deepEqual(badgeCalls.map(call => call.scope), ["First", "Second"])
  const firstCall = badgeCalls.find(call => call.scope === "First")
  const secondCall = badgeCalls.find(call => call.scope === "Second")
  assert.ok(firstCall)
  assert.ok(secondCall)
  assert.deepEqual(firstCall.resolution.diagnostics, [])
  assert.deepEqual(secondCall.resolution.diagnostics, [])
  assert.equal(firstCall.resolution.resolvedInitializer?.signature, firstBadge.initializers[0]?.signature)
  assert.equal(secondCall.resolution.resolvedInitializer?.signature, secondBadge.initializers[0]?.signature)

  const program = compileMunUiProgram(source, "nested-native-scope.mun")
  const root = program.root.child
  assert.equal(root.kind, "column")
  if (root.kind !== "column") return
  assert.equal(root.children[0]?.kind, "text")
  assert.equal(root.children[1]?.kind, "text")
  if (root.children[0]?.kind !== "text" || root.children[1]?.kind !== "text") return

  assert.deepEqual(root.children[0].value, { kind: "literal", value: "First badge" })
  assert.deepEqual(root.children[1].value, { kind: "literal", value: "Second badge" })
  assert.match(root.children[0].id, /component\/First\/body\/child\/#0\/component\/First\.Badge\/body/)
  assert.match(root.children[1].id, /component\/Second\/body\/child\/#0\/component\/Second\.Badge\/body/)
})

test("custom View memberwise calls use the shared semantic initializer contract", () => {
  const source = `import { Text } from "@mun-ui/core"

struct Badge: View {
  let title: String
  let tone: String = "normal"

  var body: some View {
    Text(title)
  }
}

struct App: View {
  var body: some View {
    Badge(title: "Ready")
  }
}

export default App()`

  const semantic = createMunSemanticModel(source, "memberwise-semantic-contract.mun")
  const badge = semantic.view("Badge")
  assert.ok(badge)
  assert.equal(badge.initializers.length, 1)
  assert.equal(badge.initializers[0]?.synthesized, "memberwise")
  assert.deepEqual(
    badge.initializers[0]?.parameters.map(parameter => ({
      name: parameter.name,
      label: parameter.label,
      required: parameter.required,
      kind: parameter.kind,
    })),
    [
      { name: "title", label: "title", required: true, kind: "value" },
      { name: "tone", label: "tone", required: false, kind: "value" },
    ],
  )

  const call = semantic.calls.find(candidate => candidate.callee === "Badge")
  assert.ok(call)
  assert.deepEqual(call.resolution.diagnostics, [])
  assert.equal(call.resolution.resolvedInitializer?.signature, badge.initializers[0]?.signature)

  const unlabeled = source.replace('Badge(title: "Ready")', 'Badge("Ready")')
  assert.throws(
    () => compileMunUiProgram(unlabeled, "memberwise-label-contract.mun"),
    /No matching initializer for native View 'Badge'/,
  )
})

test("native explicit initializer assigns fields and honors default arguments", () => {
  const source = `import { Rectangle, Text, VStack } from "@mun-ui/core"

struct Badge: View {
  let title: String
  let width: Double

  init(_ label: String, width: Double = 140) {
    self.title = label
    self.width = width
  }

  var body: some View {
    VStack() {
      Text(title)
      Rectangle().frame(width: width, height: 20)
    }
  }
}

struct App: View {
  var body: some View {
    VStack() {
      Badge("Compact")
      Badge("Wide", width: 220)
    }
  }
}

export default App()`

  const program = compileMunUiProgram(source, "explicit-initializer-contract.mun")
  const root = program.root.child
  assert.equal(root.kind, "column")
  if (root.kind !== "column") return
  assert.equal(root.children.length, 2)

  const compact = root.children[0]
  const wide = root.children[1]
  assert.equal(compact?.kind, "column")
  assert.equal(wide?.kind, "column")
  if (compact?.kind !== "column" || wide?.kind !== "column") return

  const compactText = compact.children[0]
  const compactPanel = compact.children[1]
  const wideText = wide.children[0]
  const widePanel = wide.children[1]
  assert.deepEqual(compactText?.kind === "text" ? compactText.value : undefined, { kind: "literal", value: "Compact" })
  assert.deepEqual(wideText?.kind === "text" ? wideText.value : undefined, { kind: "literal", value: "Wide" })
  assert.deepEqual(compactPanel?.layout?.width, { kind: "literal", value: 140 })
  assert.deepEqual(widePanel?.layout?.width, { kind: "literal", value: 220 })
})
test("native built-ins validate calls through the shared semantic initializer contract", () => {
  const source = `import { Button, State, Text, VStack } from "@mun-ui/core"
const enabled = State(false)

struct App: View {
  var body: some View {
    VStack(spacing: 8) {
      Text("Ready")
      Button("Toggle") { enabled.toggle() }
    }
  }
}

export default App()`

  const semantic = createMunSemanticModel(source, "builtin-semantic-contract.mun")
  for (const name of ["VStack", "Text", "Button"]) {
    const call = semantic.calls.find(candidate => candidate.callee === name)
    assert.ok(call)
    assert.deepEqual(call.resolution.diagnostics, [])
    assert.ok(call.resolution.resolvedInitializer)
  }
  assert.doesNotThrow(() => compileMunUiProgram(source, "builtin-semantic-contract.mun"))

  const unlabeledStack = source.replace("VStack(spacing: 8)", "VStack(8)")
  assert.throws(
    () => compileMunUiProgram(unlabeledStack, "builtin-stack-label-contract.mun"),
    /VStack\(_:\) \{ … \} does not match VStack\(alignment:spacing:content:\)/,
  )

  const wrongTextType = source.replace('Text("Ready")', "Text(42)")
  assert.throws(
    () => compileMunUiProgram(wrongTextType, "builtin-text-type-contract.mun"),
    /Text\(_:\) does not match Text\(_:\): 'content' expects String, received Double/,
  )
})

test("entry View @State lowers to owned semantic state used by reads and actions", () => {
  const source = `import { Button, Text, VStack } from "@mun-ui/core"

struct App: View {
  @State var enabled: Bool = false

  var body: some View {
    VStack(spacing: 8) {
      Button("Toggle") { enabled.toggle() }
      if (enabled.value) {
        Text("Enabled")
      } else {
        Text("Disabled")
      }
    }
  }
}

export default App()`

  const program = compileMunUiProgram(source, "entry-state-contract.mun")
  assert.equal(program.states.length, 1)
  const state = program.states[0]
  assert.equal(state.name, "@component/entry/App/enabled")
  assert.equal(state.initial, false)

  const column = program.root.child
  assert.equal(column.kind, "column")
  if (column.kind !== "column") return
  const action = column.children[0]
  const conditional = column.children[1]
  assert.equal(action?.kind, "action")
  assert.equal(conditional?.kind, "conditional")
  if (action?.kind !== "action" || conditional?.kind !== "conditional") return
  assert.deepEqual(action.action, { kind: "toggle-state", state: state.name })
  assert.deepEqual(conditional.condition, { kind: "state", state: state.name })
})

test("custom View instances own distinct @State identities and initial values", () => {
  const source = `import { Button, Text, VStack } from "@mun-ui/core"

struct Counter: View {
  let initiallyEnabled: Bool
  @State var enabled: Bool = initiallyEnabled

  var body: some View {
    VStack() {
      Button("Toggle") { enabled.value = !enabled.value }
      if (enabled.value) {
        Text("On")
      } else {
        Text("Off")
      }
    }
  }
}

struct App: View {
  var body: some View {
    VStack() {
      Counter(initiallyEnabled: false)
      Counter(initiallyEnabled: true)
    }
  }
}

export default App()`

  const program = compileMunUiProgram(source, "component-state-contract.mun")
  assert.equal(program.states.length, 2)
  assert.deepEqual(program.states.map(state => state.initial), [false, true])
  assert.notEqual(program.states[0].name, program.states[1].name)
  assert.equal(
    program.states[0].name,
    "@component/entry/App/body/child/#0/content/child/#0/component/Counter/enabled",
  )
  assert.equal(
    program.states[1].name,
    "@component/entry/App/body/child/#0/content/child/#1/component/Counter/enabled",
  )

  const root = program.root.child
  assert.equal(root.kind, "column")
  if (root.kind !== "column") return
  const counters = root.children
  assert.equal(counters.length, 2)
  for (let index = 0; index < counters.length; index += 1) {
    const counter = counters[index]
    assert.equal(counter?.kind, "column")
    if (counter?.kind !== "column") continue
    const action = counter.children[0]
    const conditional = counter.children[1]
    assert.equal(action?.kind, "action")
    assert.equal(conditional?.kind, "conditional")
    if (action?.kind !== "action" || conditional?.kind !== "conditional") continue
    assert.equal(action.action.state, program.states[index].name)
    assert.deepEqual(conditional.condition, { kind: "state", state: program.states[index].name })
  }
})

test("source .id(_:) keys literal structural identity while preserving dynamic runtime identity", () => {
  const source = `import { State, Text, VStack } from "@mun-ui/core"
struct App: View {
  @State var selection: String = "alpha"

  var body: some View {
    VStack() {
      Text("Static").id("hero")
      Text("Dynamic").id(selection.value)
    }
  }
}
export default App()`

  const program = compileMunUiProgram(source, "identity-key.mun")
  const root = program.root.child
  assert.equal(root.kind, "column")
  if (root.kind !== "column") return

  const staticNode = root.children[0]
  const dynamicNode = root.children[1]
  assert.equal(staticNode?.kind, "text")
  assert.equal(dynamicNode?.kind, "text")
  if (staticNode?.kind !== "text" || dynamicNode?.kind !== "text") return

  assert.equal(staticNode.id, "@node/entry/App/body/child/#0/content/key/s:hero/kind/text")
  assert.deepEqual(staticNode.identityKey, { kind: "literal", value: "hero" })
  assert.equal(dynamicNode.id, "@node/entry/App/body/child/#0/content/child/#1/kind/text")
  assert.deepEqual(dynamicNode.identityKey, { kind: "state", state: "@component/entry/App/selection" })

  assert.throws(
    () => compileMunUiProgram(`import { Text } from "@mun-ui/core"
struct App: View {
  var body: some View {
    Text("Bad").id(true)
  }
}
export default App()`, "invalid-identity-key.mun"),
    /semantic identity keys must resolve to a string or finite number/,
  )
})


test("literal semantic identity keys are type-safe and separator-safe", () => {
  const source = `import { Text, VStack } from "@mun-ui/core"
struct App: View {
  var body: some View {
    VStack() {
      Text("String").id("1")
      Text("Number").id(1)
      Text("Slash").id("a/b")
    }
  }
}
export default App()`

  const program = compileMunUiProgram(source, "identity-key-encoding.mun")
  const root = program.root.child
  assert.equal(root.kind, "column")
  if (root.kind !== "column") return

  const ids = root.children.map(node => node.id)
  assert.equal(new Set(ids).size, 3)
  assert.match(ids[0], /\/key\/s:1\/kind\/text$/)
  assert.match(ids[1], /\/key\/n:1\/kind\/text$/)
  assert.match(ids[2], /\/key\/s:a%2Fb\/kind\/text$/)
})


test("static .id scopes component-owned @State independently of sibling position", () => {
  const counter = `struct Counter: View {
  @State var enabled: Bool = false

  var body: some View {
    Button("Toggle") { enabled.toggle() }
  }
}`

  const before = `import { Button, Text, VStack } from "@mun-ui/core"
${counter}
struct App: View {
  var body: some View {
    VStack() {
      Counter().id("primary-counter")
      Text("Decoration")
    }
  }
}
export default App()`

  const after = `import { Button, Text, VStack } from "@mun-ui/core"
${counter}
struct App: View {
  var body: some View {
    VStack() {
      Text("Decoration")
      Counter().id("primary-counter")
    }
  }
}
export default App()`

  const beforeProgram = compileMunUiProgram(before, "keyed-state-before.mun")
  const afterProgram = compileMunUiProgram(after, "keyed-state-after.mun")
  const beforeState = beforeProgram.states.find(state => state.name.endsWith("/enabled"))
  const afterState = afterProgram.states.find(state => state.name.endsWith("/enabled"))
  assert.ok(beforeState)
  assert.ok(afterState)
  assert.equal(beforeState.name, afterState.name)
  assert.equal(
    beforeState.name,
    "@component/entry/App/body/child/#0/content/key/s:primary-counter/component/Counter/enabled",
  )

  const beforeRoot = beforeProgram.root.child
  const afterRoot = afterProgram.root.child
  assert.equal(beforeRoot.kind, "column")
  assert.equal(afterRoot.kind, "column")
  if (beforeRoot.kind !== "column" || afterRoot.kind !== "column") return

  const beforeCounter = beforeRoot.children[0]
  const afterCounter = afterRoot.children[1]
  assert.equal(beforeCounter?.identityKey?.kind, "literal")
  assert.equal(afterCounter?.identityKey?.kind, "literal")
  assert.equal(beforeCounter?.id, afterCounter?.id)
  assert.equal(
    beforeCounter?.id,
    "@node/entry/App/body/child/#0/content/key/s:primary-counter/component/Counter/body/child/#0/kind/action",
  )
})

test("dynamic .id rejects stateful native subtrees until runtime state scopes can follow the key", () => {
  const source = `import { Button, State, VStack } from "@mun-ui/core"

struct Counter: View {
  @State var enabled: Bool = false

  var body: some View {
    Button("Toggle") { enabled.toggle() }
  }
}

struct App: View {
  @State var identity: String = "primary"

  var body: some View {
    VStack() {
      Counter().id(identity.value)
    }
  }
}

export default App()`

  assert.throws(
    () => compileMunUiProgram(source, "dynamic-keyed-state.mun"),
    /Stateful native View 'Counter' cannot use a dynamic \.id\(_:\) identity until runtime-owned state scopes are available/,
  )
})

test("structural identities do not renumber unrelated component state or nodes", () => {
  const baselineSource = `import { Button, Text, VStack } from "@mun-ui/core"

struct Decoration: View {
  var body: some View {
    VStack() {
      Text("One")
    }
  }
}

struct Counter: View {
  @State var enabled: Bool = false

  var body: some View {
    Button("Toggle") { enabled.toggle() }
  }
}

struct App: View {
  var body: some View {
    VStack() {
      Decoration()
      Counter()
    }
  }
}

export default App()`

  const changedSource = `import { Button, Text, VStack } from "@mun-ui/core"

struct Decoration: View {
  @State var pulse: Bool = false

  var body: some View {
    VStack() {
      Text("One")
      Text("Two")
    }
  }
}

struct Counter: View {
  @State var enabled: Bool = false

  var body: some View {
    Button("Toggle") { enabled.toggle() }
  }
}

struct App: View {
  var body: some View {
    VStack() {
      Decoration()
      Counter()
    }
  }
}

export default App()`

  const baseline = compileMunUiProgram(baselineSource, "identity-baseline.mun")
  const changed = compileMunUiProgram(changedSource, "identity-changed.mun")
  const baselineCounterState = baseline.states.find(state => state.name.endsWith("/enabled"))
  const changedCounterState = changed.states.find(state => state.name.endsWith("/enabled"))
  assert.ok(baselineCounterState)
  assert.ok(changedCounterState)
  assert.equal(baselineCounterState.name, changedCounterState.name)

  const baselineRoot = baseline.root.child
  const changedRoot = changed.root.child
  assert.equal(baselineRoot.kind, "column")
  assert.equal(changedRoot.kind, "column")
  if (baselineRoot.kind !== "column" || changedRoot.kind !== "column") return

  const baselineCounter = baselineRoot.children[1]
  const changedCounter = changedRoot.children[1]
  assert.equal(baselineCounter?.kind, "action")
  assert.equal(changedCounter?.kind, "action")
  if (baselineCounter?.kind !== "action" || changedCounter?.kind !== "action") return
  assert.equal(baselineCounter.id, changedCounter.id)
  assert.equal(
    baselineCounter.id,
    "@node/entry/App/body/child/#0/content/child/#1/component/Counter/body/child/#0/kind/action",
  )
})

test("custom View @Binding aliases parent-owned State without copying storage", () => {
  const source = `import { Button, Text, VStack } from "@mun-ui/core"

struct ToggleRow: View {
  @Binding var enabled: Bool

  var body: some View {
    VStack() {
      Button("Child toggle") { enabled.toggle() }
      if (enabled.value) {
        Text("Child on")
      } else {
        Text("Child off")
      }
    }
  }
}

struct App: View {
  @State var enabled: Bool = false

  var body: some View {
    VStack() {
      ToggleRow(enabled: $enabled)
      if (enabled.value) {
        Text("Parent on")
      } else {
        Text("Parent off")
      }
    }
  }
}

export default App()`

  const program = compileMunUiProgram(source, "component-binding-alias.mun")
  assert.equal(program.states.length, 1)
  const state = program.states[0]

  const root = program.root.child
  assert.equal(root.kind, "column")
  if (root.kind !== "column") return
  const child = root.children[0]
  const parentConditional = root.children[1]
  assert.equal(child?.kind, "column")
  assert.equal(parentConditional?.kind, "conditional")
  if (child?.kind !== "column" || parentConditional?.kind !== "conditional") return

  const action = child.children[0]
  const childConditional = child.children[1]
  assert.equal(action?.kind, "action")
  assert.equal(childConditional?.kind, "conditional")
  if (action?.kind !== "action" || childConditional?.kind !== "conditional") return

  assert.equal(action.action.state, state.name)
  assert.deepEqual(childConditional.condition, { kind: "state", state: state.name })
  assert.deepEqual(parentConditional.condition, { kind: "state", state: state.name })
})
test("native custom View expansion still rejects unsupported binding ownership and recursion", () => {
  const entryBinding = `import { Text } from "@mun-ui/core"

struct App: View {
  @Binding var enabled: Bool
  var body: some View {
    Text("Binding")
  }
}

export default App()`

  assert.throws(
    () => compileMunUiProgram(entryBinding, "component-binding-contract.mun"),
    /uses @Binding without an owning parent/,
  )

  const recursive = `struct Loop: View {
  var body: some View {
    Loop()
  }
}

export default Loop()`

  assert.throws(
    () => compileMunUiProgram(recursive, "component-recursion-contract.mun"),
    /Recursive native View expansion is not supported: Loop -> Loop/,
  )
})


test("native compiler preserves renderer-neutral lifecycle Transition descriptors", () => {
  const source = `import { Animation, Rectangle, State, Transition, VStack } from "@mun-ui/core"
const visible = State(true)
struct App: View {
  var body: some View {
    VStack() {
      if (visible.value) {
        Rectangle().frame(width: 120, height: 48).transition(.opacity.combined(with: .scale(scale: 0.8)).combined(with: .move(edge: .bottom)).animation(Animation.linear(duration: 0.2).delay(0.1)))
      }
    }
  }
}
export default App()`
  const program = compileMunUiProgram(source, "transition-contract.mun")
  const column = program.root.child
  assert.equal(column.kind, "column")
  if (column.kind !== "column") return
  const conditional = column.children.find(node => node.kind === "conditional")
  assert.ok(conditional && conditional.kind === "conditional")
  if (!conditional || conditional.kind !== "conditional") return
  const panel = conditional.then[0]
  assert.equal(panel.kind, "panel")
  assert.deepEqual(panel.transition?.insertion, [
    { kind: "opacity" },
    { kind: "scale", scale: 0.8 },
    { kind: "move", edge: "bottom", distance: 24 },
  ])
  assert.deepEqual(panel.transition?.removal, [
    { kind: "opacity" },
    { kind: "scale", scale: 0.8 },
    { kind: "move", edge: "bottom", distance: 24 },
  ])
  assert.equal(panel.transition?.animation?.kind, "timing")
  if (panel.transition?.animation?.kind !== "timing") return
  assert.equal(panel.transition.animation.duration, 0.2)
  assert.equal(panel.transition.animation.delayMs, 100)
})

test("native transactions reject compatibility object options rather than discarding flags", () => {
  const source = `struct App: View {
    var body: some View {
      Button("Toggle") {
        withTransaction(Transaction(animation: .linear(duration: 0.2), disablesAnimations: true, isContinuous: true)) { enabled.toggle() }
      }
    }
    @State var enabled: Bool = false
  }
  export default App()`
  assert.throws(() => compileMunUiProgram(source, "transaction-flags.mun"), /withTransaction requires Transaction\(animation: …\)/)
})

test("FileManager and Workspace calls lower to host actions on both targets", () => {
  const source = `struct Files: View {
  @State var path: String = "~"
  @State var entries: [Entry] = []
  @State var content: String = ""

  var body: some View {
    VStack {
      Button("Load") {
        FileManager.writeText(path + "/note.txt", content)
        entries = FileManager.list(path)
        Workspace.reveal(path)
      }
    }
  }
}
export default Files()`
  const program = compileMunUiProgram(source, "Files.mun")
  const column = program.root.child
  assert.equal(column.kind, "column")
  if (column.kind !== "column") return
  const action = column.children[0]
  assert.equal(action?.kind, "action")
  if (action?.kind !== "action") return
  const [path, entries, content] = program.states.map(state => state.name)
  assert.deepEqual(action.action, {
    kind: "sequence",
    actions: [
      {
        kind: "host",
        service: "files",
        operation: "writeText",
        arguments: [
          { kind: "binary", operator: "add", left: { kind: "state", state: path }, right: { kind: "literal", value: "/note.txt" } },
          { kind: "state", state: content },
        ],
      },
      { kind: "host", service: "files", operation: "list", arguments: [{ kind: "state", state: path }], state: entries },
      { kind: "host", service: "workspace", operation: "reveal", arguments: [{ kind: "state", state: path }] },
    ],
  })
  // The web target imports the same built-ins instead of failing on an unknown name.
  assert.match(transformMunSource(source, "Files.mun"), /import \{[^}]*\bFileManager\b[^}]*\bWorkspace\b[^}]*\} from "@mun-ui\/core\/compat"/)

  assert.throws(
    () => compileMunUiProgram(source.replace("FileManager.list(path)", "FileManager.list(path, 1)"), "Files.mun"),
    /FileManager\.list takes 1 argument\(s\)/,
  )
  assert.throws(
    () => compileMunUiProgram(source.replace("Workspace.reveal(path)", "content = Workspace.reveal(path)"), "Files.mun"),
    /returns no value/,
  )
})

test("typography modifiers lower to text font metadata and inherit through containers", () => {
  const source = `struct Type: View {
  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      Text("Large").font(.largeTitle).bold()
      Text("Mono").font(.system(size: 13, weight: .medium, design: .monospaced)).italic()
      Text("Wrapped").lineLimit(2).multilineTextAlignment(.center)
      Text("Inherited").fontWeight(.light)
    }
    .font(.caption)
  }
}
export default Type()`
  const program = compileMunUiProgram(source, "Type.mun")
  const column = program.root.child
  assert.equal(column.kind, "column")
  if (column.kind !== "column") return
  const fonts = column.children.map(node => node.kind === "text" ? node.font : node)
  assert.deepEqual(fonts, [
    { size: 34, weight: 700 },
    { size: 13, weight: 500, design: "monospaced", italic: true },
    { size: 12, lineLimit: 2, alignment: "center" },
    { size: 12, weight: 300 },
  ])
  // The web target folds the literal font to CSS.
  assert.match(transformMunSource(source, "Type.mun"), /font\("500 13px\/16px ui-monospace,/)
  assert.throws(() => compileMunUiProgram(source.replace(".font(.caption)", ".font(.bogus)"), "Type.mun"), /Font\.bogus is not a SwiftUI Font member/)
  assert.throws(() => compileMunUiProgram(source.replace(".lineLimit(2)", ".lineLimit(0)"), "Type.mun"), /positive Int/)
})

test("comments between modifiers do not change the native program", () => {
  const program = comment => compileMunUiProgram(`struct Note: View {
  var body: some View {
    Text("https://mun.dev")
      ${comment[0]}
      .padding(4)
      .opacity(0.5) ${comment[1]}
      .font(.caption)
  }
}
export default Note()`, "Note.mun")
  assert.deepEqual(program(["// It's (not) .bold()", "/* { */"]).root.child, program(["", ""]).root.child)
})

test("an action's let snapshots its value; computed Font and Animation name the replacement", () => {
  const view = body => `@main\nstruct A: View {\n  @State var n: Int = 1\n  @State var old: Int = 0\n  var body: some View {\n    ${body}\n  }\n}\n`
  const program = compileMunUiProgram(view(`Button("b") {\n let a = n\n n = a + 1\n old = a\n }`), "A.mun")
  const local = program.states.find(state => state.name.startsWith("$local.a."))
  assert.deepEqual(program.root.child.action.actions.map(action => action.value.state ?? action.value.left.state), [
    "@component/entry/A/n", local.name, local.name,
  ])
  assert.throws(() => compileMunUiProgram(view(`Button("b") {\n let a = n\n a += 1\n }`), "A.mun"), /'a' is a let constant/)
  assert.throws(() => compileMunUiProgram(view(`Text("a").font(n > 1 ? .title : .caption)`), "A.mun"), /one `if` branch per value/)
})
