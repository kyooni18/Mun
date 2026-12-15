/**
 * Hot replacement of View definitions, driven by the dev server. While a
 * module runs under a hot scope, defineView reuses the View type it defined
 * last time under the same name and swaps the new definition into it, so
 * mounted instances keep their identity and their State. Internal: imported
 * as `@mun-ui/core/internal/hot` by code the Vite plugin injects in dev.
 */
let scope: string | undefined
const types = new Map<string, unknown>()
const listeners = new Set<() => void>()

/** Set (or clear, with undefined) the module whose defineView calls are running. */
export function hotScope(id: string | undefined): void {
  scope = id === undefined ? undefined : id.split("?", 1)[0]
}

/** The type defined last time as `name` in the current hot scope, recording `fresh` if there was none. */
export function adoptHotType<T>(name: string, fresh: T): { type: T; replaced: boolean } {
  if (scope === undefined) return { type: fresh, replaced: false }
  const key = `${scope}#${name}`
  const previous = types.get(key) as T | undefined
  if (previous !== undefined) return { type: previous, replaced: true }
  types.set(key, fresh)
  return { type: fresh, replaced: false }
}

/** Renderers subscribe to re-render their roots after a hot update. */
export function onHotUpdate(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Called after a hot-updated module has run: every mounted root re-renders. */
export function hotUpdated(): void {
  for (const listener of [...listeners]) listener()
}
