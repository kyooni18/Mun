/**
 * The manifest's `compat.animatable` modifier names, listed here so renderers
 * can ask the question without bundling the whole SwiftUI manifest into apps.
 * tests/web-host-patch.test.mjs keeps the two in step.
 */
export const swiftUIAnimatableModifierNames: ReadonlySet<string> = /* @__PURE__ */ new Set([
  "opacity", "offset", "scaleEffect", "rotationEffect", "position", "shadow", "blur", "brightness", "contrast",
  "saturation", "grayscale", "hueRotation", "kerning", "tracking", "baselineOffset", "lineSpacing", "transformEffect",
  "projectionEffect", "rotation3DEffect",
])
