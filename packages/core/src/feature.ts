/**
 * Code that only some apps need and that a bundler cannot drop by itself.
 * `./features/<name>.js` installs it; what is missing loads on first use.
 * Imports nothing, so any module of the graph's import cycle may use it.
 */
export class Feature<Runtime extends object> {
  runtime: Runtime | undefined
  private loading = false
  private readonly waiting = new Map<object, (runtime: Runtime) => void>()

  /** `load` fetches the code; without it, the feature has to be installed up front. */
  constructor(public load?: () => Promise<unknown>) {}

  install(runtime: Runtime): void {
    if (this.runtime) return
    this.runtime = runtime
    const waiting = [...this.waiting.values()]
    this.waiting.clear()
    for (const run of waiting) run(runtime)
  }

  preload(): void {
    if (this.runtime || this.loading || !this.load) return
    this.loading = true
    this.load().catch(error => {
      // A later use tries again, for example once the network is back.
      this.loading = false
      console.error("[mun] a feature failed to load", error)
    })
  }

  /** Runs once the feature is installed; the latest call per key wins. */
  whenReady(key: object, run: (runtime: Runtime) => void): void {
    if (this.runtime) { run(this.runtime); return }
    this.waiting.set(key, run)
    this.preload()
  }

  forget(key: object): void {
    if (this.waiting.size > 0) this.waiting.delete(key)
  }
}
