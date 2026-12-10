import { State } from "./state.js"

/**
 * Keyed data cache for use inside `.task`.
 *
 * ```swift
 * .task(id: "\(id):\(queryRevision())") { signal in
 *   user = await query(["user", id], s => fetchJSON(`/api/users/${id}`, { signal: s }, decodeUser), { signal })
 * }
 * ```
 *
 * - Fresh cached values resolve without fetching; concurrent callers of one key
 *   share one request.
 * - Each caller's `signal` cancels only that caller. The shared request is
 *   aborted once every waiting caller has aborted.
 * - `invalidate(prefix)` marks matching entries stale and bumps
 *   `queryRevision()`, so a `.task(id:)` that includes it re-runs.
 * - SSR: prefetch into a per-request `QueryClient`, pass it to
 *   `renderToHTMLWithState(app, { queries: client })`; hydration seeds the
 *   browser cache from the payload, and `peekQuery(key)` reads it synchronously
 *   (e.g. as a `@State` default).
 */

export type QueryKey = readonly unknown[]
export type Decoder<T> = (raw: unknown) => T

export interface QueryOptions<T> {
  readonly signal?: AbortSignal
  /** Validates/shapes the fetched value; a throw rejects the query and is not cached. */
  readonly decode?: Decoder<T>
  /** Milliseconds a value stays fresh. Default: until invalidated. */
  readonly staleTime?: number
}

interface Entry {
  value?: unknown
  hasValue: boolean
  updatedAt: number
  stale: boolean
  /** Bumped by `invalidate`; a fetch started before it must not mark the entry fresh. */
  generation?: number
  inflight?: { promise: Promise<unknown>; controller: AbortController; waiters: number }
}

export function hashQueryKey(key: QueryKey): string {
  return JSON.stringify(key, (_k, value) => value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(name => [name, (value as Record<string, unknown>)[name]]))
    : value)
}

function abortError(signal: AbortSignal): unknown {
  return signal.reason ?? Object.assign(new Error("The operation was aborted."), { name: "AbortError" })
}

function startsWith(hash: string, prefix: QueryKey): boolean {
  const head = hashQueryKey(prefix)
  return hash === head || (prefix.length > 0 && hash.startsWith(head.slice(0, -1) + ","))
}

const revision = State(0)

export class QueryClient {
  private readonly entries = new Map<string, Entry>()

  /** Synchronous cached value, or undefined. */
  peek<T>(key: QueryKey): T | undefined {
    return this.entries.get(hashQueryKey(key))?.value as T | undefined
  }

  set(key: QueryKey, value: unknown): void {
    this.entries.set(hashQueryKey(key), { value, hasValue: true, updatedAt: Date.now(), stale: false })
  }

  async query<T>(key: QueryKey, fetcher: (signal: AbortSignal) => Promise<unknown>, options: QueryOptions<T> = {}): Promise<T> {
    const { signal } = options
    if (signal?.aborted) throw abortError(signal)
    const hash = hashQueryKey(key)
    let entry = this.entries.get(hash)
    const fresh = entry?.hasValue && !entry.stale && (options.staleTime === undefined || Date.now() - entry.updatedAt < options.staleTime)
    if (fresh) return entry!.value as T
    if (!entry) this.entries.set(hash, entry = { hasValue: false, updatedAt: 0, stale: true })
    if (!entry.inflight) {
      const controller = new AbortController()
      const target = entry
      const generation = target.generation ?? 0
      const promise = (async () => {
        const raw = await fetcher(controller.signal)
        const value = options.decode ? options.decode(raw) : raw
        if (!controller.signal.aborted && this.entries.get(hash) === target && (target.generation ?? 0) === generation) {
          Object.assign(target, { value, hasValue: true, updatedAt: Date.now(), stale: false })
        }
        return value
      })()
      const inflight = { promise, controller, waiters: 0 }
      entry.inflight = inflight
      promise.then(() => undefined, () => undefined).then(() => { if (target.inflight === inflight) target.inflight = undefined })
    }
    const inflight = entry.inflight
    inflight.waiters++
    if (!signal) return inflight.promise as Promise<T>
    return new Promise<T>((resolve, reject) => {
      let settled = false
      const onAbort = () => {
        if (settled) return
        settled = true
        if (--inflight.waiters === 0) inflight.controller.abort(signal.reason)
        reject(abortError(signal))
      }
      signal.addEventListener("abort", onAbort, { once: true })
      inflight.promise.then(
        value => { if (!settled) { settled = true; signal.removeEventListener("abort", onAbort); resolve(value as T) } },
        error => { if (!settled) { settled = true; signal.removeEventListener("abort", onAbort); reject(error) } },
      )
    })
  }

  /** Marks entries whose key starts with `prefix` stale (all entries when omitted). */
  invalidate(prefix: QueryKey = []): void {
    for (const [hash, entry] of this.entries) {
      if (prefix.length === 0 || startsWith(hash, prefix)) {
        entry.stale = true
        // A fetch already in flight may carry pre-invalidation data: let the
        // next query start a new one instead of joining it.
        entry.generation = (entry.generation ?? 0) + 1
        entry.inflight = undefined
      }
    }
    revision.value += 1
  }

  /** Runs a mutation, then invalidates `invalidates` keys on success. */
  async mutate<T>(run: (signal: AbortSignal | undefined) => Promise<T>, options: { readonly signal?: AbortSignal; readonly invalidates?: readonly QueryKey[] } = {}): Promise<T> {
    if (options.signal?.aborted) throw abortError(options.signal)
    const result = await run(options.signal)
    if (options.signal?.aborted) throw abortError(options.signal)
    for (const key of options.invalidates ?? []) this.invalidate(key)
    return result
  }

  /** JSON-serializable snapshot of settled values, for the SSR payload. */
  dehydrate(): Record<string, unknown> {
    const out: Record<string, unknown> = {}
    for (const [hash, entry] of this.entries) if (entry.hasValue && !entry.stale) out[hash] = entry.value
    return out
  }

  hydrate(data: Record<string, unknown>): void {
    for (const [hash, value] of Object.entries(data)) {
      if (!this.entries.get(hash)?.hasValue) this.entries.set(hash, { value, hasValue: true, updatedAt: Date.now(), stale: false })
    }
  }

  clear(): void { this.entries.clear() }
}

const defaultClient = new QueryClient()
let scopedClient: QueryClient | undefined

/** The client used by the free functions: the SSR-scoped one during a server render. */
export function activeQueryClient(): QueryClient { return scopedClient ?? defaultClient }

/** Runs a synchronous render with `client` as the active query client. */
export function withQueryClient<T>(client: QueryClient, render: () => T): T {
  const previous = scopedClient
  scopedClient = client
  try { return render() } finally { scopedClient = previous }
}

export function query<T = unknown>(key: QueryKey, fetcher: (signal: AbortSignal) => Promise<unknown>, options?: QueryOptions<T>): Promise<T> {
  return activeQueryClient().query(key, fetcher, options)
}
export function peekQuery<T = unknown>(key: QueryKey): T | undefined { return activeQueryClient().peek<T>(key) }
export function invalidate(prefix?: QueryKey): void { activeQueryClient().invalidate(prefix) }
export function mutate<T>(run: (signal: AbortSignal | undefined) => Promise<T>, options?: { readonly signal?: AbortSignal; readonly invalidates?: readonly QueryKey[] }): Promise<T> {
  return activeQueryClient().mutate(run, options)
}
/** Bumps on every invalidation; include it in `.task(id:)` to refetch. */
export function queryRevision(): number { return revision.value }
/** Seeds the browser cache from an SSR payload's `data`. */
export function seedQueryCache(data: Record<string, unknown>): void { defaultClient.hydrate(data) }

export class HTTPError extends Error {
  constructor(readonly status: number, readonly url: string) {
    super(`HTTP ${status} for ${url}`)
    this.name = "HTTPError"
  }
}

/** `fetch` + status check + JSON parse + optional typed decode. */
export async function fetchJSON<T = unknown>(url: string, init?: RequestInit, decode?: Decoder<T>): Promise<T> {
  const response = await fetch(url, init)
  if (!response.ok) throw new HTTPError(response.status, url)
  const raw: unknown = await response.json()
  return decode ? decode(raw) : raw as T
}
