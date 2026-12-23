import { syncControlStyles } from "../control-styles.js"
import { controlStylesFeature } from "../features.js"

export const runtime = { syncControlStyles }
controlStylesFeature.install(runtime)
