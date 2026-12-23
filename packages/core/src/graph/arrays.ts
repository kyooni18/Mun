const dataOnlySnapshots = new WeakSet<object>()

const lookupGetter = (Object.prototype as { __lookupGetter__?: (key: PropertyKey) => unknown }).__lookupGetter__
const validatedSnapshots = new WeakMap<object, readonly unknown[]>()

/**
 * Values of a plain dense array of data slots, or undefined for anything else.
 * State walks a replacement array once to track ownership; remembering the values
 * lets the render that follows compare instead of reading descriptors again.
 * `Object.keys` and `__lookupGetter__` prove the same as `Reflect.ownKeys` and a
 * descriptor per slot in a third of the time. The one thing they cannot see is a
 * non-enumerable named property.
 */
export function validateDataArray(raw: readonly unknown[]): readonly unknown[] | undefined {
  if (!lookupGetter) return undefined
  try {
    if (Object.getPrototypeOf(raw) !== Array.prototype) return undefined
    const { length } = raw
    // Index keys come first and in order, so the last one settles all of them.
    const keys = Object.keys(raw)
    if (length === 0 || keys.length !== length || keys[length - 1] !== String(length - 1)) return undefined
    if (Object.getOwnPropertySymbols(raw).length > 0) return undefined
    const values = new Array<unknown>(length)
    for (let index = 0; index < length; index += 1) {
      if (lookupGetter.call(raw, index) !== undefined) return undefined
      const value = raw[index]
      // Also what a setter without a getter reads as.
      if (value === undefined) return undefined
      values[index] = value
    }
    Object.freeze(values)
    dataOnlySnapshots.add(values)
    validatedSnapshots.set(raw, values)
    return values
  } catch { return undefined }
}

/** The values recorded by `validateDataArray`, if the array still holds exactly those. */
export function validatedArrayValues(raw: readonly unknown[]): readonly unknown[] | undefined {
  const values = validatedSnapshots.get(raw)
  if (!values) return undefined
  try {
    if (raw.length !== values.length) return undefined
    for (let index = 0; index < values.length; index += 1) if (raw[index] !== values[index]) return undefined
    return values
  } catch { return undefined }
}

/** Check array identity without leaking revoked Proxy errors. */
export function arrayCheck(value: unknown): boolean | undefined {
  try { return Array.isArray(value) } catch { return undefined }
}

/** Strict descriptor-only snapshot used at collection boundaries. */
export function snapshotDataArrayValues(value: unknown): readonly unknown[] | undefined {
  if (arrayCheck(value) !== true) return undefined
  const values = value as readonly unknown[]
  try {
    const length = Object.getOwnPropertyDescriptor(values, "length")
    if (!length || !("value" in length) || !Number.isSafeInteger(length.value) || length.value < 0) return undefined
    const snapshot = new Array<unknown>(length.value)
    for (let index = 0; index < length.value; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(values, index)
      if (!descriptor) continue
      if (!("value" in descriptor)) return undefined
      snapshot[index] = descriptor.value
    }
    Object.freeze(snapshot)
    dataOnlySnapshots.add(snapshot)
    return snapshot
  } catch { return undefined }
}

/** Snapshot array indices without invoking iterators or indexed accessors. */
export function snapshotArrayValues(value: readonly unknown[]): readonly unknown[] {
  try {
    if (dataOnlySnapshots.has(value as object)) return value
    const length = Object.getOwnPropertyDescriptor(value, "length")
    if (!length || !("value" in length) || !Number.isSafeInteger(length.value) || length.value < 0) return Object.freeze([])
    if (length.value === 1) {
      // Most argument and child lists. Freezing a literal is several times
      // faster than freezing an array made with a length.
      const descriptor = Object.getOwnPropertyDescriptor(value, 0)
      return Object.freeze([descriptor && "value" in descriptor ? descriptor.value as unknown : undefined])
    }
    const snapshot = new Array<unknown>(length.value)
    for (let index = 0; index < length.value; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, index)
      snapshot[index] = descriptor && "value" in descriptor ? descriptor.value : undefined
    }
    return Object.freeze(snapshot)
  } catch { return Object.freeze([]) }
}
