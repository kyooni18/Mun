import { State, type StateRef } from "@mun-ui/core"
import type { FocusedSceneContext } from "@mun-ui/core/internal/runtime"

export interface FocusedSceneValues {
  /** Read the current value when validating or executing a command for this scene. */
  value<T = unknown>(key: string): T | undefined
}

interface Publications {
  readonly providers: Map<Element, unknown>
  readonly changes: StateRef<number>
  current?: unknown
}

class DOMFocusedScene implements FocusedSceneContext {
  private readonly keys = new Map<string, Publications>()

  constructor(private readonly container: Element) {}

  private publications(key: string): Publications {
    let entries = this.keys.get(key)
    if (!entries) {
      entries = { providers: new Map(), changes: State(0) }
      this.keys.set(key, entries)
    }
    return entries
  }

  value<T>(key: string): T | undefined {
    const entries = this.publications(key)
    void entries.changes.value
    return entries.current as T | undefined
  }

  publish(key: string, value: unknown, target: object): () => void {
    const element = target as Element
    const { providers } = this.publications(key)
    providers.set(element, value)
    return () => { providers.delete(element) }
  }

  /** Publish after refs reconcile, including keyed moves and removal. */
  commit(): void {
    for (const entries of this.keys.values()) {
      let last: Element | undefined
      for (const target of entries.providers.keys()) {
        if (!this.container.contains(target)) continue
        // Descendants and later siblings take precedence in document order.
        if (!last || (last.compareDocumentPosition(target) & target.DOCUMENT_POSITION_FOLLOWING) !== 0) last = target
      }
      const next = last && entries.providers.get(last)
      if (Object.is(entries.current, next)) continue
      entries.current = next
      entries.changes.value += 1
    }
  }
}

const scenes = new WeakMap<Element, DOMFocusedScene>()

export function sceneForMount(container: Element): DOMFocusedScene {
  let scene = scenes.get(container)
  if (!scene) {
    scene = new DOMFocusedScene(container)
    scenes.set(container, scene)
  }
  return scene
}

/** Look up a scene's values from outside a View, for example in a native menu dispatcher. */
export function focusedSceneValues(container: Element): FocusedSceneValues {
  return sceneForMount(container)
}
