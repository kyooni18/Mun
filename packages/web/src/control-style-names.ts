/** Named browser themes. These preserve native HTML controls and their input semantics. */
export const supportedStyles = {
  controlSize: ["mini", "small", "regular", "large", "extraLarge"],
  buttonStyle: ["automatic", "plain", "borderless", "bordered", "borderedProminent", "link"],
  toggleStyle: ["automatic", "checkbox", "switch"],
  pickerStyle: ["automatic", "menu", "segmented", "radioGroup", "inline", "palette"],
  textFieldStyle: ["automatic", "plain", "roundedBorder"],
  formStyle: ["automatic", "columns", "grouped"],
  textEditorStyle: ["automatic", "plain"],
  listStyle: ["automatic", "plain", "inset", "grouped", "insetGrouped", "sidebar"],
  labelStyle: ["automatic", "titleAndIcon", "titleOnly", "iconOnly"],
  progressViewStyle: ["automatic", "linear", "circular"],
} as const

export type StyleName = keyof typeof supportedStyles
export const attribute = (name: string): string => `data-mun-${name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)}`

/** Unknown names remain inert metadata, preserving old compatibility-only modifiers. */
export function controlStyleProps(name: string, value: unknown): Record<string, unknown> {
  return Object.hasOwn(supportedStyles, name) ? { [attribute(name)]: String(value) } : {}
}

/** Matches an element the sheet has rules for. One DOM call, until the sheet is installed. */
export const styleSelector = [
  ...Object.keys(supportedStyles).map(attribute),
  "data-mun-role", "data-mun-tag", "data-mun-presentation", "data-mun-menu-content",
  "data-mun-image-scale", "data-mun-container-frame", "data-mun-button-border-shape", "data-mun-redaction",
].map(name => `[${name}]`).join(",")
