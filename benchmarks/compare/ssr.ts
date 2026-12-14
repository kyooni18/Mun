import { createElement } from "react"
import { renderToString as renderReact } from "react-dom/server"
import { createSSRApp } from "vue"
import { renderToString as renderVue } from "vue/server-renderer"
import { renderToHTML } from "@mun-ui/web"
import { CompareApp, configure } from "./App.mun.ts"
import { App as ReactApp } from "./App.tsx"
import VueApp from "./App.vue"

export const renderers: Record<string, (count: number) => string | Promise<string>> = {
  mun: count => { configure(count); return renderToHTML(CompareApp()) },
  vue: count => renderVue(createSSRApp(VueApp, { count })),
  react: count => renderReact(createElement(ReactApp, { count })),
}
