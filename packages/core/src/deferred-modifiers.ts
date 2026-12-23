import { Feature } from "./feature.js"
import { viewHost } from "./graph/nodes.js"
import type { ModifiableViewNode, ViewNode } from "./graph/types.js"
import { State, type StateRef } from "./state.js"

/**
 * Modifiers are methods on View nodes, so a bundler keeps all of them. The
 * larger ones live in features. `modifiers.ts` imports every feature; a client
 * build by the Vite plugin replaces that with the ones the app's source
 * mentions. A View body cannot wait for a download, so a modifier the plugin
 * missed shows its content unmodified until its code is there.
 */
export type InputModifiers = typeof import("./features/input.js").runtime
export type DialogModifiers = typeof import("./features/dialogs.js").runtime

export const inputModifiers = /* @__PURE__ */ new Feature<InputModifiers>(() => import("./lazy/input.js"))
export const dialogModifiers = /* @__PURE__ */ new Feature<DialogModifiers>(() => import("./lazy/dialogs.js"))

const deferredHost = /* @__PURE__ */ Object.freeze({ name: "DeferredModifier" })
/** Features used before they arrived. Their Views keep the host, and with it their identity. */
const missed = /* @__PURE__ */ new WeakSet<object>()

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
