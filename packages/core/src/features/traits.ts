import { traitModifiers } from "../modifier-features.js"
import { traitModifier, withTraitModifiers } from "../graph/accessibility-traits.js"

/** `.accessibilityAddTraits` and `.accessibilityRemoveTraits`. */
export const runtime = { traitModifier, withTraitModifiers }
traitModifiers.install(runtime)
