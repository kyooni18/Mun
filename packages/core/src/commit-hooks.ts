/**
 * One-shot callbacks a renderer runs after its next DOM commit, before it
 * measures shared-element geometry. The router uses this to restore scroll
 * after the new route is in the document, so matched geometry measures from
 * the restored position. A hook that no commit drains can be run directly by
 * its owner. Internal: renderers import it from `@mun-ui/core/internal/commit`.
 */
const pending: Array<() => void> = []

export function afterNextCommit(hook: () => void): void {
  pending.push(hook)
}

export function runCommitHooks(): void {
  if (pending.length === 0) return
  for (const hook of pending.splice(0)) {
    try { hook() } catch (error) { queueMicrotask(() => { throw error }) }
  }
}
