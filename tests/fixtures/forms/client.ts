import { mount } from "@mun-ui/web"

const view = new URLSearchParams(location.search).get("view")
const { default: App } = view === "Reset" ? await import("./Reset.mun") : await import("./Account.mun")
mount(App, document.getElementById("app")!, { hydrate: true })
;(window as unknown as { munHydrated: boolean }).munHydrated = true
