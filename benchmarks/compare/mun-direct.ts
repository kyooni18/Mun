// The same app written as a plain @mun-ui/core graph: no compiler, so no row memo.
import { mount } from "@mun-ui/web"
import { DirectApp, configure } from "./App.direct.ts"
import { expose } from "./harness.ts"

expose({
  mount(target, count, hydrate) {
    configure(count)
    return mount(DirectApp(), target, hydrate ? { hydrate: true } : {})
  },
})
