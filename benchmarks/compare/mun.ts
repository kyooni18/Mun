import { mount } from "@mun-ui/web"
import { CompareApp, configure } from "./App.mun.ts"
import { expose } from "./harness.ts"

expose({
  mount(target, count, hydrate) {
    configure(count)
    return mount(CompareApp(), target, hydrate ? { hydrate: true } : {})
  },
})
