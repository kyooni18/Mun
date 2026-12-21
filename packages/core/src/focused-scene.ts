import { viewElement, viewHost } from "./graph/nodes.js"
import type { ModifiableViewNode, ViewNode } from "./graph/types.js"

export interface FocusedSceneContext {
  value<T>(key: string): T | undefined
  publish(key: string, value: unknown, target: object): () => void
}

let currentScene: FocusedSceneContext | undefined

/** The renderer supplies the scene for this synchronous View evaluation. */
export function withFocusedScene<T>(scene: FocusedSceneContext, render: () => T): T {
  const previous = currentScene
  currentScene = scene
  try { return render() } finally { currentScene = previous }
}

/** Reads the value published for this key in the View's scene, if present. */
export function focusedValue<T = unknown>(key: string): T | undefined {
  return currentScene?.value<T>(key)
}

const host = Object.freeze({ name: "FocusedSceneValue" })

export function focusedSceneValueView(content: ViewNode, key: string, value: unknown): ModifiableViewNode {
  return viewHost(host.name, host, { content, key, value }, props => {
    const scene = currentScene
    const ref = scene && props.value != null
      ? (target: object) => scene.publish(props.key as string, props.value, target)
      : undefined
    return viewElement("div", { style: { display: "contents" }, ref }, [props.content as ViewNode])
  })
}
