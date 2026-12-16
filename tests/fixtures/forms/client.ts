import { mount } from "@mun-ui/web"
import App from "./Account.mun"

mount(App, document.getElementById("app")!, { hydrate: true })
;(window as unknown as { munHydrated: boolean }).munHydrated = true
