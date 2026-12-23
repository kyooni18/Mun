import { disposeBuiltinControls, syncBuiltinControls } from "../controls.js"
import { controlsFeature } from "../features.js"

export const runtime = { disposeBuiltinControls, syncBuiltinControls }
controlsFeature.install(runtime)
