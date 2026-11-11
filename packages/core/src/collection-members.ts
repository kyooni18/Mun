/**
 * Swift collection members the web compiler lowers to calls: `items.count`
 * and `text.isEmpty` read JS `length` for arrays and strings. Any other value
 * keeps its own `count`/`isEmpty` property, so a record field of that name is
 * unaffected.
 */
let graphemes: { segment(input: string): Iterable<unknown> } | null | undefined

function characterCount(value: string): number {
  // Swift counts Characters (extended grapheme clusters), not UTF-16 units.
  if (graphemes === undefined) {
    const Segmenter = (globalThis as { Intl?: { Segmenter?: new (locale?: string, options?: { granularity: string }) => { segment(input: string): Iterable<unknown> } } }).Intl?.Segmenter
    graphemes = Segmenter ? new Segmenter(undefined, { granularity: "grapheme" }) : null
  }
  if (!graphemes) return Array.from(value).length
  let count = 0
  for (const _ of graphemes.segment(value)) count += 1
  return count
}

export function collectionCount(value: unknown): unknown {
  if (Array.isArray(value)) return value.length
  if (typeof value === "string") return characterCount(value)
  if (value instanceof Set || value instanceof Map) return value.size
  return (value as { count?: unknown } | null | undefined)?.count
}

export function collectionIsEmpty(value: unknown): unknown {
  if (Array.isArray(value) || typeof value === "string") return value.length === 0
  if (value instanceof Set || value instanceof Map) return value.size === 0
  return (value as { isEmpty?: unknown } | null | undefined)?.isEmpty
}
