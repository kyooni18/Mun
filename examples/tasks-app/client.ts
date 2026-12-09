import { mount } from "@mun-ui/web"
import App from "./App.mun"

// Hydrate reads the #mun-state payload: router location, @State seeds and query cache.
mount(App, document.getElementById("app")!, { hydrate: true })
