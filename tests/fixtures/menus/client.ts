import { mount, setMenuPresenter } from "@mun-ui/web"
import App from "./App.mun"

mount(App, document.getElementById("app")!)
// The test installs its own presenter.
Object.assign(window, { munTest: { setMenuPresenter } })
