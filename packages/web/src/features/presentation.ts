import { activateWebPresentation, disposeWebPresentation } from "../presentation.js"
import { presentationFeature } from "../features.js"

export const runtime = { activateWebPresentation, disposeWebPresentation }
presentationFeature.install(runtime)
