import { environmentValue } from "./observation.js"
import { Binding, State, type BindingRef } from "./state.js"

type StoredValue = boolean | number | string

export interface AppStorageAdapter {
  read(key: string): unknown
  write(key: string, value: StoredValue): void
}

function matchesDefault(value: unknown, fallback: StoredValue): value is StoredValue {
  return typeof value === typeof fallback && (typeof value !== "number" || Number.isFinite(value))
}

/** Share one instance across the view trees that use the same preferences. */
export class AppStorageStore {
  readonly #bindings = new Map<string, { readonly fallback: StoredValue; readonly binding: BindingRef<StoredValue>; readonly reload: () => void }>()

  constructor(private readonly adapter: AppStorageAdapter) {}

  binding(key: string, fallback: StoredValue): BindingRef<StoredValue> {
    if (!["boolean", "number", "string"].includes(typeof fallback) || !matchesDefault(fallback, fallback)) {
      throw new TypeError(`@AppStorage("${key}") requires a boolean, finite number, or string default`)
    }
    const existing = this.#bindings.get(key)
    if (existing) {
      if (!matchesDefault(existing.fallback, fallback)) {
        throw new TypeError(`@AppStorage("${key}") uses conflicting value types`)
      }
      return existing.binding
    }
    const read = () => {
      const stored = this.adapter.read(key)
      return matchesDefault(stored, fallback) ? stored : fallback
    }
    const state = State<StoredValue>(read())
    const binding = Binding(
      () => state.value,
      value => {
        if (!matchesDefault(value, fallback)) throw new TypeError(`Invalid @AppStorage value for "${key}"`)
        this.adapter.write(key, value)
        state.value = value
      },
    )
    this.#bindings.set(key, { fallback, binding, reload: () => { state.value = read() } })
    return binding
  }
  /** Reread active keys after the adapter's source changes externally, without writing back. */
  reload(): void {
    for (const { reload } of this.#bindings.values()) reload()
  }
}

/** Compiler ABI. Resolve inside the View body so environment overrides apply. */
export function appStorageBinding(key: string, fallback: StoredValue): BindingRef<StoredValue> {
  return environmentValue<AppStorageStore>(AppStorageStore).binding(key, fallback)
}
