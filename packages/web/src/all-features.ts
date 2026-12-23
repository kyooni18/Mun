/**
 * Installs every renderer feature, so everything works from the first render.
 * The Vite plugin (`packages/compiler/src/vite.ts`) empties this module in a
 * client build and imports only the features the app's source mentions.
 */
import "./features/motion.js"
import "./features/controls.js"
import "./features/control-styles.js"
import "./features/presentation.js"
import "./features/corners.js"
import "./features/effects.js"
import "./features/text-layout.js"
import "./features/collections.js"
import "./features/lazy.js"
export {}
