/**
 * Installs every modifier feature, so everything works from the first render.
 * The Vite plugin (`packages/compiler/src/vite.ts`) empties this module in a
 * client build and imports only the features the app's source mentions.
 */
import "./features/input.js"
import "./features/dialogs.js"
