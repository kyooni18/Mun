import { dialogModifiers, inputModifiers, textInputModifiers, traitModifiers } from "./modifier-features.js"

/**
 * Takes the place of `all-features.ts` in a client build by the Vite plugin.
 * Kept apart so that no other build of core contains `import()`: esbuild wraps
 * everything such an import can reach, which here is the whole View graph, and
 * then loses initializers of the barrel files that package.json calls pure.
 */
inputModifiers.load = () => import("./lazy/input.js")
dialogModifiers.load = () => import("./lazy/dialogs.js")
textInputModifiers.load = () => import("./lazy/text-input.js")
traitModifiers.load = () => import("./lazy/traits.js")
