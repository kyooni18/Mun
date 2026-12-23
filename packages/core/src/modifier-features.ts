import { Feature } from "./feature.js"

/**
 * Modifiers are methods on View nodes, so a bundler keeps all of them. The
 * larger ones live in features. `modifiers.ts` imports every feature; a client
 * build by the Vite plugin replaces that with the ones the app's source
 * mentions and `on-demand.ts`, which can fetch the others. A View body cannot
 * wait for a download, so a modifier the plugin missed shows its content
 * unmodified until its code is there.
 *
 * The slots must not import the graph: `modifiers.ts` is evaluated in the middle
 * of its import cycle, and a feature installs itself while that is running.
 */
export type InputModifiers = typeof import("./features/input.js").runtime
export type DialogModifiers = typeof import("./features/dialogs.js").runtime
export type TextInputModifiers = typeof import("./features/text-input.js").runtime
export type TraitModifiers = typeof import("./features/traits.js").runtime

export const inputModifiers = /* @__PURE__ */ new Feature<InputModifiers>()
export const dialogModifiers = /* @__PURE__ */ new Feature<DialogModifiers>()
export const textInputModifiers = /* @__PURE__ */ new Feature<TextInputModifiers>()
export const traitModifiers = /* @__PURE__ */ new Feature<TraitModifiers>()
