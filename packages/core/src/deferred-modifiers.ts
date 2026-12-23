import type { Feature } from "./feature.js"
import { viewHost } from "./graph/nodes.js"
import type { ModifiableViewNode, ViewNode } from "./graph/types.js"
import { State, type StateRef } from "./state.js"

const deferredHost = /* @__PURE__ */ Object.freeze({ name: "DeferredModifier" })
/** Features used before they arrived. Their Views keep the host, and with it their identity. */
const missed = /* @__PURE__ */ new WeakSet<object>()

/** Applies a modifier whose code may still have to arrive (see modifier-features.ts). */
export function withModifierFeature<Runtime extends object>(
  feature: Feature<Runtime>,
  content: ViewNode,
  apply: (runtime: Runtime, content: ViewNode) => ModifiableViewNode,
): ModifiableViewNode {
  if (feature.runtime && !missed.has(feature)) return apply(feature.runtime, content)
  missed.add(feature)
  return viewHost("DeferredModifier", deferredHost, { content, apply }, props => {
    const arrived = props.arrived as StateRef<boolean>
    const view = props.content as ViewNode
    // Read first: the arrival has to render this host again.
    void arrived.value
    if (feature.runtime) return (props.apply as typeof apply)(feature.runtime, view)
    feature.whenReady(arrived, () => { arrived.value = true })
    return view
  }, () => ({ arrived: State(false) }))
}
