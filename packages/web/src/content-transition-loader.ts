/**
 * The content transition runtime loads when a view first declares a content
 * transition, so apps without one never ship it. A change that arrives before
 * the runtime has loaded is applied without animation.
 */
type ContentTransitionRuntime = typeof import("./content-transition.js")

let runtime: ContentTransitionRuntime | undefined
let loading: Promise<ContentTransitionRuntime> | undefined

export function preloadContentTransitions(): Promise<ContentTransitionRuntime> {
  return loading ??= import("./content-transition.js").then(module => runtime = module)
}

/** The runtime if it has loaded; starts loading it otherwise. */
export function contentTransitions(): ContentTransitionRuntime | undefined {
  if (!runtime) void preloadContentTransitions()
  return runtime
}

/** The runtime only if already loaded: nothing can be running before that. */
export function loadedContentTransitions(): ContentTransitionRuntime | undefined {
  return runtime
}
