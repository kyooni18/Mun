import { mount } from "@mun-ui/react"
import { flushSync } from "react-dom"
import { CompareApp, configure } from "./App.mun.ts"
import { expose } from "./harness.ts"

expose({
  mount(target, count, hydrate) {
    configure(count)
    let stop!: () => void
    flushSync(() => { stop = mount(CompareApp(), target, { hydrate }) })
    return () => flushSync(stop)
  },
})
