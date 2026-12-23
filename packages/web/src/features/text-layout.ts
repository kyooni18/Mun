import { disposeTextLayout, noteAuthoredText, syncTextLayout } from "../text-layout.js"
import { textLayoutFeature } from "../features.js"

export const runtime = { disposeTextLayout, noteAuthoredText, syncTextLayout }
textLayoutFeature.install(runtime)
