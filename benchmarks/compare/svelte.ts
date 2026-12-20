import { flushSync, hydrate as hydrateSvelte, mount, unmount } from "svelte"
import App from "./App.svelte"
import { expose } from "./harness.ts"

expose({
  mount(target, count, hydrate) {
    // flushSync makes mount and hydration finish inside the timed call, as in the other implementations.
    const app = flushSync(() => (hydrate ? hydrateSvelte : mount)(App, { target, props: { count } }))
    return () => { unmount(app) }
  },
})
