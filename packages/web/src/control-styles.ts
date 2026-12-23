import { Color } from "@mun-ui/core"

/** Named browser themes. These preserve native HTML controls and their input semantics. */
const supportedStyles = {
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

type StyleName = keyof typeof supportedStyles
const attribute = (name: string): string => `data-mun-${name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)}`

/** Unknown names remain inert metadata, preserving old compatibility-only modifiers. */
export function controlStyleProps(name: string, value: unknown): Record<string, unknown> {
  return Object.hasOwn(supportedStyles, name) ? { [attribute(name)]: String(value) } : {}
}

function theme(name: StyleName, value: string, declarations: Record<string, string>): string {
  return `[${attribute(name)}="${value}"]{${Object.entries(declarations).map(([key, item]) => `--mun-${key}:${item}`).join(";")}}`
}

function scope(name: StyleName, target: string, declarations: string): string {
  const selector = `:where(${supportedStyles[name].map(value => `[${attribute(name)}="${value}"]`).join(",")})`
  // The marker belongs to the control root, before child/pseudo-element suffixes.
  let depth = 0
  let end = 0
  for (; end < target.length; end++) {
    if (target[end] === '(') depth++
    if (target[end] === ')' && --depth === 0) break
  }
  const direct = `${target.slice(0, end + 1)}${selector}${target.slice(end + 1)}`
  return `${selector} ${target},${direct}{${declarations}}`
}

const button = ':where(button:not([role="switch"]))'
const field = ':where(input[data-mun="TextField"],input[data-mun="SecureField"])'
const editor = ':where(textarea[data-mun="TextEditor"],textarea[data-mun="TextArea"])'
const picker = ':where(select[data-mun="Picker"])'
const list = ':where([data-mun="List"])'
const label = ':where([data-mun="Label"])'
const progress = ':where([data-mun="ProgressView"])>progress'
const toggle = ':where([data-mun="Toggle"]) input[type="checkbox"]'
const accent = `var(--mun-tint, ${Color.blue})`
const line = 'color-mix(in srgb, currentColor 25%, transparent)'

const buttonBase = {
  'button-appearance': 'none', 'button-background': 'transparent', 'button-color': 'currentColor',
  'button-border': '1px solid transparent', 'button-radius': '6px',
  'button-padding-y': 'initial', 'button-padding-x': 'initial',
  'button-decoration': 'none',
}
const fieldBase = {
  'field-appearance': 'auto', 'field-background': 'Field', 'field-color': 'FieldText',
  'field-border': 'initial', 'field-radius': '0px', 'field-padding-y': 'initial', 'field-padding-x': 'initial', 'field-default-y': '2px', 'field-default-x': '3px',
}
const toggleBase = {
  'toggle-appearance': 'auto', 'toggle-width': 'auto', 'toggle-height': 'auto',
  'toggle-background': 'transparent', 'toggle-checked-background': 'transparent',
  'toggle-radius': '0px', 'toggle-border': 'initial', 'toggle-thumb': 'none',
}
const listBase = {
  'list-background': 'transparent', 'list-radius': '0px', 'list-row-padding': '0px',
  'list-row-margin': '0px', 'list-row-border': '0px solid transparent',
}
const labelBase = {
  'label-icon-display': 'inline-flex', 'label-title-position': 'static', 'label-title-width': 'auto',
  'label-title-height': 'auto', 'label-title-clip': 'none', 'label-title-overflow': 'visible',
}
const progressBase = {
  'progress-appearance': 'auto', 'progress-width': '10em', 'progress-height': '1em',
  'progress-radius': '0px', 'progress-mask': 'none', 'progress-background-size': '0px 0px',
  'progress-native-track': 'initial', 'progress-native-value': 'initial',
  'progress-animation': 'none',
}

/**
 * `.formStyle(.grouped)`: each Section's rows as a card, controls aligned trailing, toggles as
 * small switches, as a macOS grouped Form. Colours are overridable `--mun-form-*` variables.
 */
function groupedFormCSS(): string[] {
  const form = ':where([data-mun="Form"][data-mun-form-style="grouped"])'
  const rows = `${form} :where([data-mun-section-content])`
  const part = (name: string) => `${form} :where([data-mun-section-${name}])`
  const separator = 'var(--mun-form-separator,color-mix(in srgb,currentColor 12%,transparent))'
  const secondary = 'var(--mun-form-secondary,GrayText)'
  const fill = 'var(--mun-form-control-fill,color-mix(in srgb,currentColor 12%,transparent))'
  const switchInput = `${form} :where([data-mun="Toggle"]:not([data-mun-toggle-style="checkbox"])) input[type="checkbox"]`
  const stepper = `${form} :where([data-mun="Stepper"])`
  return [
    `${form}{align-self:stretch;box-sizing:border-box;gap:var(--mun-form-section-spacing,18px);padding:var(--mun-form-padding,16px);overflow-y:auto;font-size:13px}`,
    `${form} :where([data-mun="Section"]){gap:6px}`,
    `${part('header')}{margin:0 8px;font-weight:600}`,
    `${part('footer')}{margin:0 8px;font-size:11px;color:${secondary}}`,
    `${part('footer')}:empty{display:none!important}`,
    `${form} :where([data-mun="LabeledContent"]){align-self:stretch}`,
    `${rows}{background:var(--mun-form-row-background,color-mix(in srgb,currentColor 4%,transparent));border-radius:9px;box-shadow:0 0 0 .5px ${separator}}`,
    `${rows}:empty{display:none!important}`,
    // A lifecycle host is a box-less wrapper, so its children are the rows.
    `${rows}>:where(*:not([style*="display: contents"])),${rows}>:where([style*="display: contents"])>*{box-sizing:border-box;padding:6px 12px}`,
    `${rows}>*+*{border-top:.5px solid ${separator}}`,
    // A pop-up that is a row of its own keeps its size, trailing, as in LabeledContent.
    `${rows}>:where(select){align-self:flex-end;margin:4px 12px;padding:2px 4px}`,
    `${rows}>:where([data-mun="LabeledContent"],[data-mun="Toggle"]){min-height:32px}`,
    `${form} :where([data-mun="Toggle"]:not([data-mun-toggle-style="checkbox"])){display:flex;flex-direction:row-reverse;align-items:center;justify-content:space-between;gap:12px}`,
    `${switchInput}{appearance:none;-webkit-appearance:none;position:relative;flex:none;width:26px;height:15px;margin:0;border:0;border-radius:999px;background:${fill}}`,
    `${switchInput}::before{content:"";position:absolute;top:1px;left:1px;width:13px;height:13px;border-radius:50%;background:#fff;box-shadow:0 .5px 2px rgba(0,0,0,.3)}`,
    `${switchInput}:checked{background:${accent}}`,
    `${switchInput}:checked::before{transform:translateX(11px)}`,
    `${form} :where(input[data-mun="TextField"],input[data-mun="SecureField"]){appearance:none;-webkit-appearance:none;border:0;background:transparent;color:inherit;font:inherit;text-align:end;padding:2px 0}`,
    `${form} :where(select[data-mun="Picker"]){font:inherit;max-width:100%}`,
    // macOS steppers are a pair of stacked arrows, and do not repeat the value.
    `${stepper}{display:grid!important;gap:0!important;border-radius:5px;overflow:hidden;background:${fill}}`,
    `${stepper}>output{display:none}`,
    `${stepper}>button{width:18px;height:11px;padding:0;border:0;background:transparent;color:inherit;font-size:10px;line-height:11px}`,
    `${stepper}>button:disabled{opacity:.35}`,
  ]
}

// The decoration follows each text line without changing wrapping. Justifying
// extends every line but the last to the full width, as in SwiftUI. Crop the
// image's paint outside its source while retaining the original intrinsic size.
const redactedText = ':where(span:not([data-mun-box], [data-mun]):not(:has(> *)):not(:empty))'
const redactedSymbol = ':where(svg[data-mun="VectorSymbol"])'
const redactionCSS = `@scope ([data-mun-redaction="placeholder"]) to ([data-mun-redaction="none"]){
  :scope${redactedText}, ${redactedText}{-webkit-text-fill-color:transparent;text-shadow:none;user-select:none;text-align:justify!important;text-decoration:underline solid color-mix(in srgb,currentColor 16%,transparent)!important;text-decoration-thickness:0.69em!important;text-underline-offset:-0.69em;text-decoration-skip-ink:none}
  :scope:where(img), :where(img){object-view-box:xywh(100% 100% 100% 100%);background-color:color-mix(in srgb,currentColor 16%,transparent)}
  :scope${redactedSymbol}, ${redactedSymbol}{background-color:color-mix(in srgb,currentColor 16%,transparent)}
  :scope${redactedSymbol}>path, ${redactedSymbol}>path{visibility:hidden}
  @supports not (object-view-box:xywh(100% 100% 100% 100%)){
    :scope:where(img), :where(img){object-fit:scale-down!important;object-position:left 1000vmax top 1000vmax!important}
  }
}`

/** Include this once in the HTML shell when server-rendering named control styles. */
export const controlStylesCSS = [
  redactionCSS,
  ...Object.entries({ mini: ['11px', '20px', '1px', '5px'], small: ['12px', '24px', '2px', '7px'], regular: ['14px', '30px', '4px', '10px'], large: ['16px', '36px', '6px', '12px'], extraLarge: ['18px', '44px', '8px', '16px'] }).map(([value, [font, height, vertical, horizontal]]) => theme('controlSize', value, {
    'control-font-size': font!, 'control-min-height': height!, 'control-padding-y': vertical!, 'control-padding-x': horizontal!,
  })),
  scope('controlSize', ':where(button,input,select,textarea)', 'font-size:var(--mun-control-font-size);box-sizing:border-box'),
  scope('controlSize', ':where(button:not([role="switch"]),input:not([type="checkbox"]):not([type="radio"]):not([type="range"]),select,textarea)', 'min-height:var(--mun-control-min-height);padding:var(--mun-control-padding-y) var(--mun-control-padding-x)'),

  ':where(svg[data-mun="VectorSymbol"]){zoom:var(--mun-image-scale,1)}',
  ':where([data-mun-button-border-shape]) :where(button),:where(button[data-mun-button-border-shape]){border-radius:var(--mun-button-border-shape,revert)}',
  // `.containerRelativeFrame` measures the nearest ScrollView, which is greedy along its axis.
  ':where([data-mun="ScrollView"]:has([data-mun-container-frame])){container-type:inline-size}',
  ':where([data-mun="ScrollView"]:has([data-mun-container-frame="vertical"])){container-type:size}',
  // Button(role: .destructive): red by default, before any buttonStyle so the
  // style's own colour logic sees the tint. .tint(_:) and author CSS win.
  ':where(button[data-mun-role="destructive"]){--mun-tint:var(--mun-destructive-tint,#d70015);color:var(--mun-tint)}',
  theme('buttonStyle', 'automatic', { ...buttonBase, 'button-appearance': 'auto', 'button-background': 'ButtonFace', 'button-color': 'ButtonText', 'button-border': 'initial', 'button-radius': 'initial' }),
  theme('buttonStyle', 'plain', { ...buttonBase, 'button-padding-y': '0px', 'button-padding-x': '0px', 'button-border': '0px solid transparent' }),
  theme('buttonStyle', 'borderless', { ...buttonBase, 'button-color': 'initial' }),
  theme('buttonStyle', 'bordered', { ...buttonBase, 'button-border': `1px solid ${line}`, 'button-background': 'color-mix(in srgb, currentColor 7%, transparent)' }),
  theme('buttonStyle', 'borderedProminent', { ...buttonBase, 'button-background': 'initial', 'button-color': 'white' }),
  theme('buttonStyle', 'link', { ...buttonBase, 'button-color': 'initial', 'button-decoration': 'underline', 'button-padding-y': '0px', 'button-padding-x': '0px', 'button-border': '0px solid transparent' }),
  scope('buttonStyle', button, `appearance:var(--mun-button-appearance);background:var(--mun-button-background,${accent});color:var(--mun-button-color,${accent});border:var(--mun-button-border,revert);border-radius:var(--mun-button-border-shape,var(--mun-button-radius,revert));padding:var(--mun-button-padding-y,var(--mun-control-padding-y,4px)) var(--mun-button-padding-x,var(--mun-control-padding-x,10px));text-decoration:var(--mun-button-decoration);font-family:inherit;cursor:pointer`),
  scope('buttonStyle', `${button}:disabled`, 'cursor:default;opacity:0.5'),

  ...['automatic', 'checkbox'].map(value => theme('toggleStyle', value, toggleBase)),
  theme('toggleStyle', 'switch', { ...toggleBase, 'toggle-appearance': 'none', 'toggle-width': '2.25em', 'toggle-height': '1.25em', 'toggle-background': 'GrayText', 'toggle-checked-background': 'initial', 'toggle-radius': '999px', 'toggle-border': '1px solid transparent', 'toggle-thumb': '""' }),
  scope('toggleStyle', toggle, 'appearance:var(--mun-toggle-appearance);position:relative;vertical-align:middle;box-sizing:border-box;width:var(--mun-toggle-width);height:var(--mun-toggle-height);background:var(--mun-toggle-background);border:var(--mun-toggle-border,revert);border-radius:var(--mun-toggle-radius);accent-color:var(--mun-tint,auto)'),
  scope('toggleStyle', `${toggle}:checked`, `background:var(--mun-toggle-checked-background,${accent})`),
  scope('toggleStyle', `${toggle}::before`, 'content:var(--mun-toggle-thumb);position:absolute;inset-block-start:0.1em;inset-inline-start:0.1em;width:0.9em;height:0.9em;border-radius:50%;background:white;pointer-events:none;transform:translateX(0)'),
  scope('toggleStyle', `${toggle}:checked::before`, 'transform:translateX(1em)'),
  scope('toggleStyle', `${toggle}:dir(rtl):checked::before`, 'transform:translateX(-1em)'),

  ...['automatic', 'menu'].map(value => theme('pickerStyle', value, { 'picker-appearance': 'auto' })),
  scope('pickerStyle', picker, 'appearance:var(--mun-picker-appearance);font-family:inherit;max-width:100%;box-sizing:border-box;accent-color:var(--mun-tint,auto)'),

  ':where([data-mun="Picker"][role="radiogroup"]){display:inline-flex;flex-wrap:wrap;gap:0.5em;accent-color:var(--mun-tint,auto)}',
  ':where([data-mun="Picker"][role="radiogroup"]) > label{display:inline-flex;align-items:center;gap:0.25em}',
  ':where([data-mun-picker-style="radioGroup"][role="radiogroup"]){flex-direction:column;align-items:flex-start}',
  ':where([data-mun="Picker"][data-mun-picker-style="segmented"]){gap:0;border:1px solid GrayText;border-radius:0.5em;overflow:hidden}',
  ':where([data-mun="Picker"][data-mun-picker-style="segmented"]) > label{position:relative;padding:0.25em 0.75em;cursor:pointer}',
  ':where([data-mun="Picker"][data-mun-picker-style="segmented"]) > label + label{border-inline-start:1px solid GrayText}',
  `:where([data-mun="Picker"][data-mun-picker-style="segmented"]) > label:has(input:checked){background:${accent};color:white}`,
  ':where([data-mun="Picker"][data-mun-picker-style="segmented"]) input{position:absolute;opacity:0;pointer-events:none}',
  `:where([data-mun="Picker"][data-mun-picker-style="segmented"]) > label:has(input:focus-visible){outline:2px solid ${accent};outline-offset:-2px}`,

  theme('textFieldStyle', 'automatic', fieldBase),
  theme('textFieldStyle', 'plain', { ...fieldBase, 'field-appearance': 'none', 'field-background': 'transparent', 'field-color': 'currentColor', 'field-border': '0px solid transparent', 'field-padding-y': '0px', 'field-padding-x': '0px' }),
  theme('textFieldStyle', 'roundedBorder', { ...fieldBase, 'field-appearance': 'none', 'field-border': `1px solid ${line}`, 'field-radius': '6px', 'field-default-y': '5px', 'field-default-x': '8px' }),
  scope('textFieldStyle', field, 'appearance:var(--mun-field-appearance);background:var(--mun-field-background);color:var(--mun-field-color);border:var(--mun-field-border,revert);border-radius:var(--mun-field-radius);padding:var(--mun-field-padding-y,var(--mun-control-padding-y,var(--mun-field-default-y))) var(--mun-field-padding-x,var(--mun-control-padding-x,var(--mun-field-default-x)));font-family:inherit'),

  theme('textEditorStyle', 'automatic', { 'editor-appearance': 'auto', 'editor-background': 'Field', 'editor-color': 'FieldText', 'editor-border': 'initial', 'editor-padding': '2px' }),
  theme('textEditorStyle', 'plain', { 'editor-appearance': 'none', 'editor-background': 'transparent', 'editor-color': 'currentColor', 'editor-border': '0px solid transparent', 'editor-padding': '0px' }),
  scope('textEditorStyle', editor, 'appearance:var(--mun-editor-appearance);background:var(--mun-editor-background);color:var(--mun-editor-color);border:var(--mun-editor-border,revert);padding:var(--mun-editor-padding);font-family:inherit;box-sizing:border-box'),

  ...['automatic', 'plain'].map(value => theme('listStyle', value, listBase)),
  theme('listStyle', 'inset', { ...listBase, 'list-row-margin': '0px 12px', 'list-row-padding': '8px' }),
  theme('listStyle', 'grouped', { ...listBase, 'list-background': 'color-mix(in srgb, CanvasText 5%, Canvas)', 'list-row-padding': '10px', 'list-row-border': `1px solid ${line}` }),
  theme('listStyle', 'insetGrouped', { ...listBase, 'list-background': 'color-mix(in srgb, CanvasText 5%, Canvas)', 'list-radius': '10px', 'list-row-padding': '10px', 'list-row-margin': '0px 12px', 'list-row-border': `1px solid ${line}` }),
  theme('listStyle', 'sidebar', { ...listBase, 'list-background': 'color-mix(in srgb, CanvasText 5%, Canvas)', 'list-radius': '6px', 'list-row-padding': '6px 10px', 'list-row-margin': '2px 6px' }),
  scope('listStyle', list, 'background:var(--mun-list-background);border-radius:var(--mun-list-radius)'),
  scope('listStyle', `${list}>*`, 'display:block;padding:var(--mun-list-row-padding);margin:var(--mun-list-row-margin);border-block-end:var(--mun-list-row-border)'),

  ...['automatic', 'titleAndIcon'].map(value => theme('labelStyle', value, labelBase)),
  theme('labelStyle', 'titleOnly', { ...labelBase, 'label-icon-display': 'none' }),
  theme('labelStyle', 'iconOnly', { ...labelBase, 'label-title-position': 'absolute', 'label-title-width': '1px', 'label-title-height': '1px', 'label-title-clip': 'inset(50%)', 'label-title-overflow': 'hidden' }),
  scope('labelStyle', `${label}>:first-child`, 'display:var(--mun-label-icon-display)'),
  scope('labelStyle', `${label}>:last-child`, 'position:var(--mun-label-title-position);width:var(--mun-label-title-width);height:var(--mun-label-title-height);clip-path:var(--mun-label-title-clip);overflow:var(--mun-label-title-overflow)'),

  ...['automatic', 'linear'].map(value => theme('progressViewStyle', value, progressBase)),
  theme('progressViewStyle', 'circular', { ...progressBase, 'progress-appearance': 'none', 'progress-width': '1.5em', 'progress-height': '1.5em', 'progress-radius': '50%', 'progress-mask': 'radial-gradient(transparent 54%,black 56%)', 'progress-background-size': '100% 100%', 'progress-native-track': 'transparent', 'progress-native-value': 'transparent', 'progress-animation': 'mun-control-progress-spin 1s linear infinite' }),
  scope('progressViewStyle', progress, `appearance:var(--mun-progress-appearance);width:var(--mun-progress-width);height:var(--mun-progress-height);border-radius:var(--mun-progress-radius);background-color:transparent;background-repeat:no-repeat;background-size:var(--mun-progress-background-size);background-image:conic-gradient(${accent} calc(var(--mun-progress-fraction,0)*1turn),${line} 0);-webkit-mask-image:var(--mun-progress-mask);mask-image:var(--mun-progress-mask);accent-color:var(--mun-tint,auto)`),
  scope('progressViewStyle', `${progress}::-webkit-progress-bar`, 'background:var(--mun-progress-native-track,revert)'),
  scope('progressViewStyle', `${progress}::-webkit-progress-value`, 'background:var(--mun-progress-native-value,revert)'),
  scope('progressViewStyle', `${progress}::-moz-progress-bar`, 'background:var(--mun-progress-native-value,revert)'),
  scope('progressViewStyle', `${progress}:not([value])`, `background-image:conic-gradient(${accent} 25%, transparent 0);animation:var(--mun-progress-animation)`),
  '@keyframes mun-control-progress-spin{to{transform:rotate(1turn)}}',
  `@media(prefers-reduced-motion:reduce){${scope('progressViewStyle', `${progress}:not([value])`, 'animation:none')}}`,
  ...groupedFormCSS(),
  // A semantic host tag (.accessibilityHeading, .accessibilityContainer) keeps the
  // look of the stack or Text it replaced: browser defaults are reset at zero
  // specificity, so modifiers and author CSS still win.
  // Menus drawn by the page (a host with native menus never shows these). Zero
  // specificity, so app CSS wins.
  ':where([data-mun="Menu"]){position:relative}',
  ':where([data-mun="Menu"]>summary[data-mun-menu-label]){list-style:none;cursor:default}',
  'summary[data-mun-menu-label]::-webkit-details-marker{display:none}',
  ':where([data-mun="Menu"][open]>[data-mun-menu-content],[data-mun="ContextMenu"]){position:absolute;z-index:1000;display:flex;flex-direction:column;align-items:stretch;box-sizing:border-box;min-width:180px;padding:5px;border:1px solid rgba(128,128,128,.28);border-radius:10px;background:Canvas;color:CanvasText;box-shadow:0 8px 24px rgba(0,0,0,.22);text-align:start;white-space:nowrap}',
  ':where([data-mun="ContextMenu"]){position:fixed}',
  ':where([data-mun="ContextMenu"][hidden]){display:none}',
  ':where([data-mun="Menu"] [data-mun="Menu"][open]>[data-mun-menu-content],[data-mun="ContextMenu"] [data-mun="Menu"][open]>[data-mun-menu-content]){inset-inline-start:100%;top:-5px}',
  ':where([data-mun-menu-content] button,[data-mun-menu-content] summary){display:flex;align-items:center;gap:6px;box-sizing:border-box;width:100%;padding:2px 10px;border:0;border-radius:5px;background:transparent;color:inherit;font:inherit;text-align:start;white-space:pre}',
  ':where([data-mun-menu-content] button:hover:not(:disabled),[data-mun-menu-content] summary:hover){background:AccentColor;color:AccentColorText}',
  ':where([data-mun-menu-content] button[data-mun-role="destructive"]){color:var(--mun-destructive-tint,#d70015)}',
  ':where([data-mun-menu-content] button:disabled){opacity:.45}',
  ':where([data-mun-menu-content] hr){width:auto;margin:5px 8px;border:0;border-top:1px solid rgba(128,128,128,.28)}',
  // Alerts and confirmation dialogs look like the macOS alert. The attribute
  // selector keeps buttons above an app's plain `button{}` reset.
  'dialog[data-mun="Alert"]{box-sizing:border-box;width:var(--mun-alert-width,260px);max-width:calc(100vw - 32px);margin:auto;padding:16px;border:1px solid rgba(128,128,128,.28);border-radius:12px;background:Canvas;color:CanvasText;box-shadow:0 18px 50px rgba(0,0,0,.3);text-align:center}',
  'dialog[data-mun="Alert"]::backdrop{background:rgba(0,0,0,.2)}',
  'dialog[data-mun="Alert"]>p{margin:0 0 6px;font-size:11px;line-height:1.35}',
  'dialog[data-mun="Alert"]>p>*{display:block}',
  'dialog[data-mun="Alert"]>p:first-child{font-size:13px;font-weight:700}',
  'dialog[data-mun="Alert"]>[data-mun="AlertActions"]{display:flex;flex-direction:column;gap:6px;margin-top:12px}',
  'dialog[data-mun="Alert"] [data-mun="AlertActions"]>:not(button){order:-1;box-sizing:border-box;width:100%;text-align:start}',
  'dialog[data-mun="Alert"] [data-mun="AlertActions"]>button{order:1;box-sizing:border-box;width:100%;min-height:28px;padding:4px 10px;border:0;border-radius:7px;background:rgba(128,128,128,.2);color:var(--mun-tint,CanvasText);font:inherit;font-size:13px;cursor:default}',
  'dialog[data-mun="Alert"] [data-mun="AlertActions"]>button:not([data-mun-role]),dialog[data-mun="Alert"] [data-mun="AlertActions"]>button[data-mun-action="default"]{order:0}',
  'dialog[data-mun="Alert"] [data-mun="AlertActions"]>button[data-mun-role="cancel"]{order:2}',
  'dialog[data-mun="Alert"] [data-mun="AlertActions"]>button[data-mun-action="default"]{background:var(--mun-alert-accent,AccentColor);color:#fff}',
  'dialog[data-mun="Alert"] [data-mun="AlertActions"]>button:disabled{opacity:.45}',
  // Two buttons sit side by side, Cancel on the leading edge.
  'dialog[data-mun="Alert"]>[data-mun="AlertActions"]:has(>button:nth-of-type(2)):not(:has(>button:nth-of-type(3))){flex-direction:row;flex-wrap:wrap}',
  'dialog[data-mun="Alert"]>[data-mun="AlertActions"]:has(>button:nth-of-type(2)):not(:has(>button:nth-of-type(3)))>button{flex:1;width:auto}',
  'dialog[data-mun="Alert"]>[data-mun="AlertActions"]:has(>button:nth-of-type(2)):not(:has(>button:nth-of-type(3)))>button[data-mun-role="cancel"]{order:-1}',
  // An explicit Cancel replaces the one a confirmation dialog adds itself.
  'dialog[data-mun="Alert"] [data-mun="AlertActions"]:has(>[data-mun-role="cancel"]:not([data-mun-implicit]))>button[data-mun-implicit]{display:none}',
  ':where([data-mun-tag]){margin:0;padding:0;font:inherit;color:inherit;border:0;quotes:none}',
  ':where([data-mun-tag="span"]){display:inline}',
  ':where([data-mun-tag="div"]){display:block}',
  ':where(ul[data-mun-tag],ol[data-mun-tag],li[data-mun-tag],ul[data-mun="List"][role="list"]){list-style:none}',
].join('\n')

const installed = new WeakSet<Document>()
// Match markers in one DOM call until the sheet has been installed.
const styleSelector = [
  ...Object.keys(supportedStyles).map(attribute),
  "data-mun-role", "data-mun-tag", "data-mun-presentation", "data-mun-menu-content",
  "data-mun-image-scale", "data-mun-container-frame", "data-mun-button-border-shape", "data-mun-redaction",
].map(name => `[${name}]`).join(",")
/** A single scoped sheet; no observers, layout reads, or extra input/reconciliation layer. */
export function syncControlStyles(element: Element): void {
  const document = element.ownerDocument
  if (installed.has(document) || !element.matches(styleSelector)) return
  if (!document.querySelector('style[data-mun-control-styles]')) {
    const style = document.createElement('style')
    style.setAttribute('data-mun-control-styles', '')
    style.textContent = controlStylesCSS
    ;(document.head ?? document.documentElement).appendChild(style)
  }
  installed.add(document)
}
