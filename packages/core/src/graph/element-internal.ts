import { OwnedElement, snapshotRecord, snapshotStyleRecord } from "./modifiers.js"
import type { ModifiableViewNode, ViewGraphChild } from "./types.js"

export function snapshotElementProps(type: unknown, props: Record<string, unknown>): Record<string, unknown> {
  if (typeof type !== "string" || type.includes("-")) return snapshotRecord(props, true) as Record<string, unknown>
  try {
    const normalized: Record<string, unknown> = {}
    // Only string keys are renderable. Keep non-enumerable own data
    // properties, and never read a caller-supplied getter.
    const keys = Object.getOwnPropertyNames(props)
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(props, key)
      if (!descriptor || !("value" in descriptor)) continue
      const value = descriptor.value
      const primitive = value === undefined || value === null || typeof value === "string" || typeof value === "boolean"
        || (typeof value === "number" && Number.isFinite(value))
      const supported = primitive || key === "unsafeHTML"
        || (key === "style" && typeof value === "object" && value !== null)
        || (key === "ref" && (typeof value === "object" || typeof value === "function"))
        || (/^on[A-Za-z]/.test(key) && typeof value === "function")
      if (!supported) continue
      const normalizedValue = key === "style" && typeof value === "object" && value !== null
        ? snapshotStyleRecord(value)
        : value
      // Freezing makes writable/configurable flags identical. A computed
      // property also defines "__proto__" as data without invoking a setter.
      if (keys.length === 1 && descriptor.enumerable) {
        if (key === "key") return Object.freeze({ key: normalizedValue })
        return Object.freeze({ [key]: normalizedValue })
      }
      if (descriptor.enumerable && key !== "__proto__") normalized[key] = normalizedValue
      else Object.defineProperty(normalized, key, { value: normalizedValue, enumerable: descriptor.enumerable })
    }
    return Object.freeze(normalized)
  } catch {
    return Object.freeze({})
  }
}

/** Internal constructor for call sites that own the newly-created children array. */
export function viewElementOwned(type: unknown, props: Record<string, unknown> | null, children: ViewGraphChild[]): ModifiableViewNode {
  const normalizedProps = props === null ? null : snapshotElementProps(type, props)
  return Object.freeze(new OwnedElement(type, normalizedProps, Object.freeze(children))) as unknown as ModifiableViewNode
}
