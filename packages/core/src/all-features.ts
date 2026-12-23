/**
 * Installs every modifier feature, so everything works from the first render.
 * In a client build the Vite plugin (`packages/compiler/src/vite.ts`) puts
 * `on-demand.ts` in its place and imports only what the app's source mentions.
 */
import "./features/input.js"
import "./features/dialogs.js"
import "./features/text-input.js"
import "./features/traits.js"
