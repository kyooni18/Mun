import { isStateRef } from "@mun-ui/core"

/**
 * SSR state payload. The server records each View's `@State` values in render
 * order; the hydrating client adopts them into the freshly created State refs
 * of the same View (matched by order and View name) instead of recomputing
 * defaults. Values must be JSON-serializable; others are omitted and keep their
 * default. Class instances (observable models) are updated in place field by
 * field so their prototype and methods survive.
 */
export interface MunStatePayload {
  readonly views: readonly (readonly [name: string, values: Record<string, unknown>])[]
  /** Keyed data cache entries (see `@mun-ui/web` query API). */
  readonly data?: Record<string, unknown>
}

export const statePayloadElementId = "mun-state"

function serializable(value: unknown): unknown {
  try {
    const text = JSON.stringify(value)
    return text === undefined ? undefined : JSON.parse(text)
  } catch {
    return undefined
  }
}

export class StateRecorder {
  private readonly views: [string, Record<string, unknown>][] = []
  /** Called in render (pre-)order when a View's state is created. */
  record(name: string, state: Record<string, unknown>): void {
    this.views.push([name, state])
  }
  /** Serializes values as they stand after the whole render. */
  payload(data?: Record<string, unknown>): MunStatePayload {
    const views = this.views.map(([name, state]) => {
      const values: Record<string, unknown> = {}
      for (const [field, ref] of Object.entries(state)) {
        if (!isStateRef(ref)) continue
        const value = serializable(ref.value)
        if (value !== undefined) values[field] = value
      }
      return [name, values] as const
    })
    return data && Object.keys(data).length > 0 ? { views, data } : { views }
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

export class StateAdopter {
  private index = 0
  constructor(private readonly payload: MunStatePayload) {}
  adopt(name: string, state: Record<string, unknown>): void {
    const entry = this.payload.views[this.index++]
    if (!entry || entry[0] !== name) {
      // Tree shape diverged: stop adopting rather than mis-assign later Views.
      this.index = Number.POSITIVE_INFINITY
      return
    }
    for (const [field, value] of Object.entries(entry[1])) {
      const ref = state[field]
      if (!isStateRef(ref)) continue
      const current = ref.value as unknown
      if (current !== null && typeof current === "object" && !Array.isArray(current) && !isPlainObject(current)) {
        // Class instances (models, Date, Map…) only take field-wise updates;
        // a JSON-lowered form such as a Date's ISO string keeps the default.
        if (isPlainObject(value)) Object.assign(current, value)
      } else {
        ref.value = value
      }
    }
  }
}

/** `<script type="application/json">` carrying the payload; safe inside HTML. */
export function statePayloadScript(payload: MunStatePayload): string {
  const json = JSON.stringify(payload).replace(/</g, "\\u003c")
  return `<script type="application/json" id="${statePayloadElementId}">${json}</script>`
}

/** Reads the payload written by `statePayloadScript`, if the document has one. */
export function readStatePayload(document: Document | undefined): MunStatePayload | undefined {
  const text = document?.getElementById?.(statePayloadElementId)?.textContent
  if (!text) return undefined
  try {
    const value = JSON.parse(text) as MunStatePayload
    return Array.isArray(value?.views) ? value : undefined
  } catch {
    return undefined
  }
}
