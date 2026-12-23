import { inputModifiers } from "../deferred-modifiers.js"
import { exitCommandView, focusedView } from "../focus-state.js"
import { continuousHoverView, keyPressView } from "../input-events.js"

/** `.onKeyPress`, `.onContinuousHover`, `.focused` and `.onExitCommand`. */
export const runtime = { continuousHoverView, exitCommandView, focusedView, keyPressView }
inputModifiers.install(runtime)
