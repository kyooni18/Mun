import { disposeContinuousCorners, syncContinuousCorners } from "../continuous-corners.js"
import { cornersFeature } from "../features.js"

export const runtime = { disposeContinuousCorners, syncContinuousCorners }
cornersFeature.install(runtime)
