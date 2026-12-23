import { disposeVisualEffects, syncVisualEffects } from "../visual-effects.js"
import { effectsFeature } from "../features.js"

export const runtime = { disposeVisualEffects, syncVisualEffects }
effectsFeature.install(runtime)
