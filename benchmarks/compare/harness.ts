export interface Implementation {
  mount(target: HTMLElement, count: number, hydrate: boolean): () => void
}

export function expose(implementation: Implementation): void {
  ;(window as unknown as { __impl: Implementation }).__impl = implementation
}
