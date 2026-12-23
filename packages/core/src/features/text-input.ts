import { textInputModifiers } from "../modifier-features.js"
import { textInputModifier } from "../graph/text-input.js"

/** `.textContentType`, `.keyboardType`, `.submitLabel` and the other text-input modifiers. */
export const runtime = { textInputModifier }
textInputModifiers.install(runtime)
