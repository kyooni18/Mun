import { createApp, createSSRApp } from "vue"
import App from "./App.vue"
import { expose } from "./harness.ts"

expose({
  mount(target, count, hydrate) {
    const app = (hydrate ? createSSRApp : createApp)(App, { count })
    app.mount(target)
    return () => app.unmount()
  },
})
