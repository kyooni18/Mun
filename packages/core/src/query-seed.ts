type Seed = (data: Record<string, unknown>) => void
let apply: Seed | undefined
let waiting: Record<string, unknown>[] = []

/** Seeds the browser cache from an SSR payload's `data`; kept until the query module is there to take it. */
export function seedQueryCache(data: Record<string, unknown>): void {
  if (apply) apply(data)
  else waiting.push(data)
}

/** Called by query.ts. The renderer must not import the query client into apps without queries. */
export function connectQueryCache(next: Seed): void {
  apply = next
  for (const data of waiting) next(data)
  waiting = []
}
