import {
  defineBuiltinView,
  initializer,
  initializerKinds,
  resolveBuilderInput,
  type ModifiableViewNode,
  type NamedArguments,
  type TypedViewConstructor,
  type ViewBuilderClosure,
  type ViewValue,
  viewElement,
} from "./graph.js"
import { Animation } from "./animation.js"
import { arrayCheck } from "./graph/arrays.js"
import { isBinding, resolveValue, type BindingRef, type Value } from "./state.js"
import { requireOptionRecord } from "./options.js"
import { Text } from "./views.js"
import { isVectorSymbol, type VectorSymbol } from "./vector-symbol.js"

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export interface ToggleProps { readonly title?: string; readonly label?: ViewValue[]; readonly isOn: BindingRef<boolean> }
interface ToggleCall {
  (title: string, isOn: BindingRef<boolean>): ModifiableViewNode
  (arguments_: NamedArguments<{ readonly isOn: BindingRef<boolean>; readonly label: ViewBuilderClosure }>): ModifiableViewNode
}

export const Toggle = defineBuiltinView<ToggleProps>(
  "Toggle",
  [initializer(
    "Toggle(title, isOn)",
    args => args.length === 2 && typeof args[0] === "string" && isBinding(args[1]),
    args => ({ title: args[0] as string, isOn: args[1] as BindingRef<boolean> }),
    [initializerKinds.value(true, "title", undefined, "string"), initializerKinds.binding(true, "isOn", "boolean")],
  ), initializer(
    "Toggle(isOn, @ViewBuilder label)",
    args => args.length === 2 && isBinding(args[0]) && typeof args[1] === "function",
    args => ({ isOn: args[0] as BindingRef<boolean>, label: resolveBuilderInput(args[1]) }),
    [{ ...initializerKinds.binding(true, "isOn", "boolean"), labelRequired: true }, initializerKinds.viewBuilder(true, "label", undefined, true, "label")],
  )],
  ({ title, label, isOn }) => viewElement("label", { "data-mun": "Toggle" }, [
    viewElement("input", {
      type: "checkbox",
      checked: Boolean(isOn.value),
      onChange(event: { target?: { checked?: boolean } }) { isOn.value = Boolean(event.target ? event.target.checked : undefined) },
    }),
    ...(label ?? [Text(title ?? "")]),
  ]),
) as TypedViewConstructor<ToggleProps, ToggleCall>

export interface SwitchOptions {
  readonly tint?: string
  readonly offTint?: string
  readonly size?: number
  readonly label?: string
  /** Render only the visual switch when an ancestor owns interaction. */
  readonly interactive?: boolean
  /** undefined uses smart .animation(); null disables switch motion. */
  readonly animation?: Animation | null
}
export interface SwitchProps extends SwitchOptions { readonly isOn: BindingRef<boolean>; readonly title?: string }
interface SwitchCall {
  // Keep overload order aligned with the runtime initializer table below.
  (title: string, isOn: BindingRef<boolean>, options?: SwitchOptions): ModifiableViewNode
  (isOn: BindingRef<boolean>, options?: SwitchOptions): ModifiableViewNode
}

export const Switch = defineBuiltinView<SwitchProps>(
  "Switch",
  [
    initializer(
      "Switch(_ title: string, isOn, options?)",
      args => args.length >= 2 && args.length <= 3 && typeof args[0] === "string" && isBinding(args[1]) && (args[2] === undefined || isObject(args[2])),
      args => {
        const options = args[2] === undefined ? {} : requireOptionRecord(args[2], ["tint", "offTint", "size", "label", "interactive", "animation"], "Switch")
        return {
          title: args[0] as string,
          isOn: args[1] as BindingRef<boolean>,
          tint: typeof options.tint === "string" ? options.tint : undefined,
          offTint: typeof options.offTint === "string" ? options.offTint : undefined,
          size: typeof options.size === "number" && Number.isFinite(options.size) && options.size > 0 ? options.size : undefined,
          label: typeof options.label === "string" ? options.label : undefined,
          interactive: typeof options.interactive === "boolean" ? options.interactive : undefined,
          animation: options.animation instanceof Animation || options.animation === null ? options.animation : undefined,
        }
      },
      [
        initializerKinds.value(true, undefined, undefined, "string"),
        initializerKinds.binding(true, "isOn", "boolean"),
        initializerKinds.value(false, "options", ["tint", "offTint", "size", "label", "interactive", "animation"], "object"),
      ],
    ),
    initializer(
      "Switch(isOn, options?)",
      args => args.length >= 1 && args.length <= 2 && isBinding(args[0]) && (args[1] === undefined || isObject(args[1])),
      args => {
        const options = args[1] === undefined ? {} : requireOptionRecord(args[1], ["tint", "offTint", "size", "label", "interactive", "animation"], "Switch")
        return {
          isOn: args[0] as BindingRef<boolean>,
          tint: typeof options.tint === "string" ? options.tint : undefined,
          offTint: typeof options.offTint === "string" ? options.offTint : undefined,
          size: typeof options.size === "number" && Number.isFinite(options.size) && options.size > 0 ? options.size : undefined,
          label: typeof options.label === "string" ? options.label : undefined,
          interactive: typeof options.interactive === "boolean" ? options.interactive : undefined,
          animation: options.animation instanceof Animation || options.animation === null ? options.animation : undefined,
        }
      },
      [
        initializerKinds.binding(true, "isOn", "boolean"),
        initializerKinds.value(false, "options", ["tint", "offTint", "size", "label", "interactive", "animation"], "object"),
      ],
    ),
  ],
  ({ title, isOn, tint, offTint, size, label, interactive = true, animation }) => {
    const height = size !== undefined ? size : 28
    // Keep geometry mathematically consistent with the authored 1.8 aspect
    // ratio. Rounding the track but not the CSS host made the 22px Misutgaru
    // switch travel 18px inside a 39.6px track, overshooting by 0.4px.
    const width = height * 1.8
    const inset = Math.max(2, Math.round(height / 10))
    const thumbSize = height - inset * 2
    const thumbTravel = Math.max(0, width - thumbSize - inset * 2)
    const switchColor = (name: string, fallback: string): string => `var(--mun-switch-${name}, ${fallback})`
    const activeTrackColor = tint ?? switchColor("on-bg", "light-dark(#34c759, #0a84ff)")
    const inactiveTrackColor = offTint ?? switchColor("off-bg", "light-dark(#e9e9ea, #3a3a3c)")
    const thumbColor = isOn.value
      ? switchColor("on-fg", "light-dark(#ffffff, #ffffff)")
      : switchColor("off-fg", "light-dark(#ffffff, #b8b8b8)")
    const animateChange = <T extends ModifiableViewNode>(node: T): ModifiableViewNode => animation === undefined
      ? node.animation()
      : node.animation(animation)
    // Do not interpolate theme colors directly. CSS custom properties such as
    // var(--accent) cannot be resolved by a renderer-agnostic color parser and
    // therefore used to fall back to a discrete patch. A static off track plus
    // an opacity-animated active layer keeps the hot path compositor-friendly
    // and makes the visual transition independent from color syntax.
    const activeTrack = animateChange(viewElement("span", {
      "data-mun": "SwitchTrack",
      "aria-hidden": "true",
    }).style({
      position: "absolute",
      top: "0",
      right: "0",
      bottom: "0",
      left: "0",
      borderRadius: `${height / 2}px`,
      cornerShape: "squircle",
      background: activeTrackColor,
      opacity: isOn.value ? 1 : 0,
      pointerEvents: "none",
    }))
    const thumb = animateChange(viewElement("span", {
      "data-mun": "SwitchThumb",
    }).style({
      position: "absolute",
      top: `${inset}px`,
      left: `${inset}px`,
      translate: isOn.value ? `${thumbTravel}px 0px` : "0px 0px",
      width: `${thumbSize}px`,
      height: `${thumbSize}px`,
      borderRadius: "50%",
      cornerShape: "round",
      background: thumbColor,
      boxShadow: "0 1px 3px rgb(0 0 0 / 0.24)",
      zIndex: "1",
    }))
    const controlProps = interactive
      ? {
          type: "button",
          role: "switch",
          "data-mun": "Switch",
          "aria-checked": Boolean(isOn.value),
          ...(label !== undefined ? { "aria-label": label } : title === undefined ? {} : { "aria-label": title }),
          onClick() { isOn.value = !isOn.value },
        }
      : {
          "data-mun": "Switch",
          "aria-hidden": "true",
        }
    const control = viewElement(interactive ? "button" : "span", controlProps, [activeTrack, thumb]).style({
      position: "relative",
      width: `${width}px`,
      height: `${height}px`,
      borderRadius: `${height / 2}px`,
      cornerShape: "squircle",
      border: "none",
      padding: "0",
      cursor: interactive ? "pointer" : "inherit",
      background: inactiveTrackColor,
    })
    if (title === undefined) return control
    return viewElement("span", {
      "data-mun": "Switch",
      style: {
        display: "inline-flex",
        alignItems: "center",
        gap: `${Math.round(height * 0.32)}px`,
      },
    }, [Text(title), control])
  },
) as TypedViewConstructor<SwitchProps, SwitchCall>

export interface TextFieldProps { readonly value: BindingRef<string>; readonly placeholder?: string; readonly title?: string }
interface TextFieldCall {
  (value: BindingRef<string>, placeholder?: string): ModifiableViewNode
  (title: string, value: BindingRef<string>, prompt?: string | ViewValue): ModifiableViewNode
}

/** The words of a `prompt:`: a string, or the text of `Text("…")`. */
function promptText(prompt: unknown): string {
  if (typeof prompt === "string" || typeof prompt === "number") return String(prompt)
  if (typeof prompt !== "object" || prompt === null) return ""
  const record = prompt as { readonly kind?: string; readonly content?: unknown; readonly children?: unknown }
  if (record.kind === "modified") return promptText(record.content)
  return arrayCheck(record.children) === true ? (record.children as readonly unknown[]).map(promptText).join("") : ""
}

/** `TextField(title, text:, prompt:)`: the title names the field, the prompt is its placeholder. */
function promptInitializer(kind: "TextField" | "SecureField") {
  return initializer(
    `${kind}(title, text:, prompt:)`,
    args => args.length === 3 && typeof args[0] === "string" && isBinding(args[1]) && args[2] !== undefined,
    args => ({ title: args[0] as string, value: args[1] as BindingRef<string>, placeholder: promptText(args[2]) }),
    [initializerKinds.value(true, "title", undefined, "string"), initializerKinds.binding(true, "text", "string"), initializerKinds.value(true, "prompt", undefined, undefined, false, "prompt")],
  )
}

function textInput(kind: "TextField" | "SecureField", type: "text" | "password") {
  return ({ value, placeholder, title }: TextFieldProps) => viewElement("input", {
    "data-mun": kind,
    "aria-label": title,
    type,
    // SwiftUI's TextField takes the offered width; its height hugs the text.
    style: { width: "100%", minWidth: 0, boxSizing: "border-box" },
    value: value.value,
    placeholder,
    onInput(event: { target?: { value?: string } }) { value.value = String(event.target && event.target.value !== undefined ? event.target.value : "") },
  })
}

export const TextField = defineBuiltinView<TextFieldProps>(
  "TextField",
  [initializer(
    "TextField(value, placeholder?)",
    args => args.length >= 1 && args.length <= 2 && isBinding(args[0]) && (args[1] === undefined || typeof args[1] === "string"),
    args => ({ value: args[0] as BindingRef<string>, placeholder: args[1] as string | undefined }),
    [initializerKinds.binding(true, "value", "string"), initializerKinds.value(false, "placeholder", undefined, "string")],
  ), initializer(
    "TextField(title, text:)",
    args => args.length === 2 && typeof args[0] === "string" && isBinding(args[1]),
    args => ({ title: args[0] as string, placeholder: args[0] as string, value: args[1] as BindingRef<string> }),
    [initializerKinds.value(true, "title", undefined, "string"), initializerKinds.binding(true, "text", "string")],
  ), promptInitializer("TextField")],
  textInput("TextField", "text"),
) as TypedViewConstructor<TextFieldProps, TextFieldCall>

interface SecureFieldCall { (title: string, text: BindingRef<string>, prompt?: string | ViewValue): ModifiableViewNode }

/**
 * SwiftUI `SecureField(_:text:)` on the web: an `<input type="password">`.
 * Its type never changes; `.textContentType(.newPassword)` only sets autocomplete.
 */
export const SecureField = defineBuiltinView<TextFieldProps>(
  "SecureField",
  [initializer(
    "SecureField(title, text:)",
    args => args.length === 2 && typeof args[0] === "string" && isBinding(args[1]),
    args => ({ title: args[0] as string, placeholder: args[0] as string, value: args[1] as BindingRef<string> }),
    [initializerKinds.value(true, "title", undefined, "string"), initializerKinds.binding(true, "text", "string")],
  ), promptInitializer("SecureField")],
  textInput("SecureField", "password"),
) as TypedViewConstructor<TextFieldProps, SecureFieldCall>

export interface SliderOptions { readonly min?: number; readonly max?: number; readonly step?: number }
export interface SliderProps extends SliderOptions { readonly value: BindingRef<number>; readonly label?: string }
interface SliderCall { (value: BindingRef<number>, options?: SliderOptions): ModifiableViewNode }

export const Slider = defineBuiltinView<SliderProps>(
  "Slider",
  [initializer(
    "Slider(value, range?)",
    args => args.length >= 1 && args.length <= 2 && isBinding(args[0]) && (args[1] === undefined || isObject(args[1])),
    args => {
      const options = args[1] === undefined ? {} : requireOptionRecord(args[1], ["min", "max", "step"], "Slider")
      return {
        value: args[0] as BindingRef<number>,
        min: options.min as number | undefined,
        max: options.max as number | undefined,
        step: options.step as number | undefined,
      }
    },
    [initializerKinds.binding(true, "value", "number"), initializerKinds.value(false, "range", ["min", "max", "step"], "object")],
  ), initializer(
    "Slider(value, in:, step:?)",
    args => args.length >= 2 && args.length <= 3 && isBinding(args[0]) && arrayCheck(args[1]) === true && (args[2] === undefined || typeof args[2] === "number"),
    args => {
      // `in:` is a Swift ClosedRange: the compiler lowers `0...100` to a sequence carrying min/max.
      const range = args[1] as { min?: number; max?: number }
      return { value: args[0] as BindingRef<number>, min: range.min, max: range.max, step: args[2] as number | undefined }
    },
    [
      initializerKinds.binding(true, "value", "number"),
      { ...initializerKinds.value(true, "in", undefined, "array", false, "range"), labelRequired: true },
      { ...initializerKinds.value(false, "step", undefined, "number"), labelRequired: true },
    ],
  ), initializer(
    // SwiftUI never draws a slider's label on iOS; it names the control for assistive technology.
    "Slider(_ title, value:, in:?, step:?)",
    args => args.length >= 2 && args.length <= 4 && typeof args[0] === "string" && isBinding(args[1]) && (args[2] === undefined || arrayCheck(args[2]) === true) && (args[3] === undefined || typeof args[3] === "number"),
    args => {
      const range = args[2] as { min?: number; max?: number } | undefined
      return { value: args[1] as BindingRef<number>, label: args[0] as string, min: range?.min, max: range?.max, step: args[3] as number | undefined }
    },
    [
      initializerKinds.value(true, undefined, undefined, "string", false, "label"),
      { ...initializerKinds.binding(true, "value", "number"), labelRequired: true },
      { ...initializerKinds.value(false, "in", undefined, "array", false, "range"), labelRequired: true },
      { ...initializerKinds.value(false, "step", undefined, "number"), labelRequired: true },
    ],
  )],
  ({ value, label, min = 0, max = 1, step }) => {
    const normalizedMin = Number.isFinite(min) ? min : 0
    const finiteMax = Number.isFinite(max) ? max : 1
    const normalizedMax = Math.max(normalizedMin, finiteMax)
    const normalizedValue = Number.isFinite(value.value) ? value.value : normalizedMin
    const normalizedStep = step !== undefined && Number.isFinite(step) && step > 0 ? step : undefined
    return viewElement("input", {
      "data-mun": "Slider",
      ...(label === undefined ? {} : { "aria-label": label }),
      type: "range",
      value: normalizedValue,
      min: normalizedMin,
      max: normalizedMax,
      step: normalizedStep,
      onInput(event: { target?: { value?: string } }) {
        const raw = event.target && event.target.value !== undefined ? Number(event.target.value) : Number.NaN
        // An empty input parses as 0 and would silently bypass the range, so
        // reject non-finite values and clamp to the configured bounds.
        const parsed = Number.isFinite(raw) ? raw : normalizedMin
        value.value = Math.min(normalizedMax, Math.max(normalizedMin, parsed))
      },
    })
  },
) as TypedViewConstructor<SliderProps, SliderCall>

export interface ImageOptions { readonly alt?: string }
export interface ImageProps extends ImageOptions { readonly source?: string; readonly symbol?: VectorSymbol }
interface ImageCall {
  (source: Value<string>, options?: ImageOptions): ModifiableViewNode
  (symbol: VectorSymbol, options?: ImageOptions): ModifiableViewNode
}

export const Image = defineBuiltinView<ImageProps>(
  "Image",
  [initializer(
    "Image(source, options?)",
    args => args.length >= 1 && args.length <= 2 && (typeof args[0] === "string" || typeof args[0] === "function" || isVectorSymbol(args[0])) && (args[1] === undefined || isObject(args[1])),
    args => {
      const options = args[1] === undefined ? {} : requireOptionRecord(args[1], ["alt"], "Image")
      return isVectorSymbol(args[0])
        ? { symbol: args[0], alt: typeof options.alt === "string" ? options.alt : undefined }
        : { source: String(resolveValue(args[0] as Value<string>)), alt: typeof options.alt === "string" ? options.alt : undefined }
    },
    [initializerKinds.value(true, "source", undefined, "Value<string> | VectorSymbol"), initializerKinds.value(false, "options", ["alt"], "object")],
  )],
  ({ source, symbol, alt }) => {
    if (!symbol) return viewElement("img", { src: source, alt })
    const descriptor = symbol.descriptor
    return viewElement("svg", {
      "data-mun": "VectorSymbol",
      "data-mun-symbol": descriptor.name ?? "",
      viewBox: descriptor.viewBox,
      xmlns: "http://www.w3.org/2000/svg",
      ...(alt ? { role: "img", "aria-label": alt } : { "aria-hidden": "true" }),
    }, descriptor.layers.map(layer => viewElement("path", {
      key: layer.id,
      "data-mun-symbol-layer": layer.id,
      style: {
        "--mun-symbol-authored-fill": layer.fill ?? "black",
        "--mun-symbol-authored-stroke": layer.stroke ?? "none",
        "--mun-symbol-authored-opacity": String(layer.opacity ?? 1),
      },
      d: layer.d,
      ...(layer.fill !== undefined ? { fill: layer.fill } : {}),
      ...(layer.stroke !== undefined ? { stroke: layer.stroke } : {}),
      ...(layer.strokeWidth !== undefined ? { strokeWidth: layer.strokeWidth } : {}),
      ...(layer.strokeLinecap !== undefined ? { strokeLinecap: layer.strokeLinecap } : {}),
      ...(layer.strokeLinejoin !== undefined ? { strokeLinejoin: layer.strokeLinejoin } : {}),
      ...(layer.fillRule !== undefined ? { fillRule: layer.fillRule } : {}),
      ...(layer.clipRule !== undefined ? { clipRule: layer.clipRule } : {}),
      ...(layer.transform !== undefined ? { transform: layer.transform } : {}),
      ...(layer.vectorEffect !== undefined ? { vectorEffect: layer.vectorEffect } : {}),
      ...(layer.opacity !== undefined ? { opacity: layer.opacity } : {}),
    })))
  },
) as TypedViewConstructor<ImageProps, ImageCall>

export interface LinkProps { readonly label: string; readonly href: string }
interface LinkCall {
  (label: string, href: Value<string>): ModifiableViewNode
  (label: string, arguments_: NamedArguments<{ readonly destination: Value<string> }>): ModifiableViewNode
}

export const Link = defineBuiltinView<LinkProps>(
  "Link",
  [initializer(
    "Link(label, href)",
    args => args.length === 2 && typeof args[0] === "string" && (typeof args[1] === "string" || typeof args[1] === "function"),
    args => ({ label: args[0] as string, href: String(resolveValue(args[1] as Value<string>)) }),
    [initializerKinds.value(true, "label", undefined, "string"), initializerKinds.value(true, "href", undefined, "Value<string>")],
  ), initializer(
    "Link(_ title, destination:)",
    args => args.length === 2 && typeof args[0] === "string" && (typeof args[1] === "string" || typeof args[1] === "function"),
    args => ({ label: args[0] as string, href: String(resolveValue(args[1] as Value<string>)) }),
    [initializerKinds.value(true, undefined, undefined, "string", false, "label"), { ...initializerKinds.value(true, "destination", undefined, "Value<string>", false, "href"), labelRequired: true }],
  )],
  ({ label, href }) => viewElement("a", { href }, [Text(label)]),
) as TypedViewConstructor<LinkProps, LinkCall>

// `.mun` files name `Form` without an import; `Field` stays in "@mun-ui/core/form".
export { Form } from "./form.js"
