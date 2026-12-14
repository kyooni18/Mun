import { flushSync } from "react-dom"
import { createRoot, hydrateRoot } from "react-dom/client"
import { App } from "./App.tsx"
import { expose } from "./harness.ts"

expose({
  mount(target, count, hydrate) {
    let root: ReturnType<typeof createRoot>
    // flushSync makes mount and hydration finish inside the timed call, as in the other implementations.
    flushSync(() => {
      if (hydrate) root = hydrateRoot(target, <App count={count} />)
      else { root = createRoot(target); root.render(<App count={count} />) }
    })
    return () => flushSync(() => root.unmount())
  },
})
