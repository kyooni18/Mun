const dynamicSizes: Record<string, number> = {
  xSmall: 0.82, small: 0.88, medium: 0.94, large: 1, xLarge: 1.12,
  xxLarge: 1.23, xxxLarge: 1.35, accessibility1: 1.65,
  accessibility2: 1.94, accessibility3: 2.35, accessibility4: 2.76,
  accessibility5: 3.12,
}

export function textLayoutStyle(name: string, value: unknown): Record<string, string> {
  switch (name) {
    case "dynamicTypeSize": {
      const size = String(value)
      const scale = dynamicSizes[size]
      // Explicit web presets, relative to the user's root font size. There is
      // no browser API for observing the system's iOS Dynamic Type category.
      return scale === undefined ? {} : {
        "--mun-dynamic-type-size": size,
        "font-size": `var(--mun-dynamic-type-${size}, ${scale}rem)`,
      }
    }
    case "truncationMode": return {
      "--mun-truncation-mode": value === "head" || value === "middle" ? value : "tail",
      "text-overflow": "ellipsis", overflow: "hidden", "white-space": "nowrap",
      display: "inline-block", "max-width": "100%", "min-width": "0",
    }
    case "allowsTightening": return { "--mun-allows-tightening": value === false ? "0" : "1" }
    case "minimumScaleFactor": {
      const scale = Number(value)
      return { "--mun-minimum-scale-factor": String(Number.isFinite(scale) ? Math.max(0, Math.min(1, scale)) : 1) }
    }
    default: return {}
  }
}
