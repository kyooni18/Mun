import { layoutLength } from "../layout.js"
import type { ViewModifierNode } from "./types.js"

const finite = (value: unknown, fallback: number): number => typeof value === "number" && Number.isFinite(value) ? value : fallback

/**
 * SwiftUI adds brightness to each channel, CSS `brightness()` multiplies. The filters
 * `brightness(first) contrast(second) brightness(third)` add it, without cutting anything off in between.
 */
export function brightnessFactors(amount: number): readonly [first: number, second: number, third: number] {
  const slope = Number((1 + 2 * Math.min(1, Math.abs(amount))).toFixed(6))
  const inverse = Number((1 / slope).toFixed(6))
  return amount < 0 ? [inverse, slope, 1] : [1, inverse, slope]
}

/** The first and last line count of `.lineLimit`: a range such as `1...3` arrives as its numbers. */
export function lineLimits(value: unknown, reservesSpace: unknown): { readonly least?: number; readonly most?: number } {
  const count = (lines: unknown): number | undefined => typeof lines === "number" && Number.isFinite(lines) && lines > 0 ? Math.floor(lines) : undefined
  const most = count(Array.isArray(value) ? value.at(-1) : value)
  const least = Array.isArray(value) ? count(value[0]) : reservesSpace ? most : undefined
  return { ...(least === undefined ? {} : { least }), ...(most === undefined ? {} : { most }) }
}

/** A line over the content that takes no space: inside the edge, or (`share` 2) centred on it. */
function outline(paint: unknown, width: unknown, share: 1 | 2): Record<string, unknown> {
  const line = layoutLength((width ?? 1) as Parameters<typeof layoutLength>[0]) ?? "1px"
  return { outline: `${line} solid ${String(paint)}`, outlineOffset: `calc(${line} / -${share})` }
}

/**
 * A shape at a fixed ratio inside the offered size. `cqh` is the height of the frame around it, which
 * `planModifiers` makes a container; without one it is the viewport's, and the width alone decides.
 */
export function shapeFitStyle(ratio: number): Record<string, unknown> {
  return { aspectRatio: String(ratio), width: `min(100%, calc(100cqh * ${ratio}))`, height: "auto", placeSelf: "center" }
}

/** Styles the React and Vue renderers share. The web renderer has its own in `shared.ts`, in CSS spelling. */
export function sharedModifierStyle(modifier: ViewModifierNode, filterTemplate: string): Record<string, unknown> | undefined {
  const [value, second] = modifier.arguments
  switch (modifier.name) {
    case "fontWidth": return { fontStretch: value === "compressed" ? "48%" : value === "condensed" ? "60%" : value === "expanded" ? "133%" : "100%" }
    case "baselineOffset": {
      const offset = finite(value, 0)
      return { borderWidth: `${Math.max(0, -offset)}px 0px ${Math.max(0, offset)}px`, borderStyle: "solid", borderColor: "transparent", verticalAlign: `${offset}px` }
    }
    case "lineSpacing": return { lineHeight: `calc(1.2em + ${finite(value, 0)}px)`, textBox: "trim-both text" }
    case "lineLimit": {
      const { least, most } = lineLimits(value, second)
      return most
        ? { display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: most, overflow: "hidden", minHeight: least && least > 1 ? `${least}lh` : "min-content" }
        : { WebkitLineClamp: "unset" }
    }
    case "stroke": return { background: "transparent", ...outline(value, second, 2) }
    case "border": return outline(value, second, 1)
    case "cornerRadius": return { borderRadius: layoutLength(value as Parameters<typeof layoutLength>[0]), contain: "paint" }
    case "shadow": {
      const [color, radius, x, y, caster] = modifier.arguments
      const blur = Math.max(0, finite(radius, 0)) * (caster === "drawing" ? 1 : 2)
      const shadow = `${finite(x, 0)}px ${finite(y, 0)}px ${blur}px ${String(color)}`
      return caster === "text" ? { textShadow: shadow }
        : caster === "drawing" ? { filter: `${filterTemplate} drop-shadow(${shadow})` }
        : { boxShadow: shadow }
    }
    case "brightness": {
      const [darken, level, brighten] = brightnessFactors(finite(value, 0))
      return { filter: filterTemplate, "--mun-darken": darken, "--mun-level": level, "--mun-brightness": brighten }
    }
    default: return undefined
  }
}
