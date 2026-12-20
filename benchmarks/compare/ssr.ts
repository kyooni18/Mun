import { createElement } from "react"
import { renderToString as renderReact } from "react-dom/server"
import { createSSRApp } from "vue"
import { renderToString as renderVue } from "vue/server-renderer"
import { renderToHTML } from "@mun-ui/web"
import { render as renderForReact } from "@mun-ui/react"
import { render as renderForVue } from "@mun-ui/vue"
import { DirectApp, configure as configureDirect } from "./App.direct.ts"
import { CompareApp, configure } from "./App.mun.ts"
import { App as ReactApp } from "./App.tsx"
import VueApp from "./App.vue"
import SvelteApp from "./App.svelte"
import { render as renderSvelte } from "svelte/server"

export const renderers: Record<string, (count: number) => string | Promise<string>> = {
  mun: count => { configure(count); return renderToHTML(CompareApp()) },
  "mun-direct": count => { configureDirect(count); return renderToHTML(DirectApp()) },
  "mun-react": count => { configure(count); return renderReact(createElement(() => renderForReact(CompareApp()))) },
  "mun-vue": count => { configure(count); return renderVue(createSSRApp({ render: () => renderForVue(CompareApp()) })) },
  vue: count => renderVue(createSSRApp(VueApp, { count })),
  svelte: count => renderSvelte(SvelteApp, { props: { count } }).body,
  react: count => renderReact(createElement(ReactApp, { count })),
}
