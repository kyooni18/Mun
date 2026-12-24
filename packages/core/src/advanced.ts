import {
  ViewBuilder,
  defineBuiltinView,
  initializer,
  lazyView,
  resolveBuilderInput,
  type ModifiableViewNode,
  type TypedViewConstructor,
  type ViewBuilderClosure,
  type ViewBuilderContent,
  type ViewValue,
  viewElement,
  namedArguments,
} from "./graph.js"
import { valueParameter, bindingParameter, viewBuilderParameter } from "./graph/initializers.js"
import { isBinding, isStateRef, resolveValue, type BindingRef, type Value } from "./state.js"
import { layoutLength } from "./layout.js"
import { requireOptionRecord, snapshotOptionRecord } from "./options.js"
import { HStack, ScrollView, Text } from "./views.js"
import { arrayCheck } from "./graph/arrays.js"
import { APPLE_CONTINUOUS_CORNER_SMOOTHING } from "./corner-smoothing.js"

function flattenChildren(values: readonly ViewBuilderContent[]): ViewValue[] {
  return ViewBuilder.buildArray(values)
}

const staticChildren = (args: readonly unknown[]) => args.every(value => typeof value !== "function")
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && arrayCheck(value) === false

export interface BoxProps { readonly children: ViewValue[] }
interface BoxCall {
  (content: ViewBuilderClosure): ModifiableViewNode
  (...children: ViewBuilderContent[]): ModifiableViewNode
}

export const Box = defineBuiltinView<BoxProps>(
  "Box",
  [
    initializer("Box(@ViewBuilder content)", args => args.length === 1 && typeof args[0] === "function", args => ({ children: resolveBuilderInput(args[0]) }), [viewBuilderParameter(true, "content")]),
    initializer("Box(...children)", staticChildren, args => ({ children: flattenChildren(args as ViewBuilderContent[]) })),
  ],
  ({ children }) => viewElement("div", { "data-mun": "Box" }, children),
) as TypedViewConstructor<BoxProps, BoxCall>

/**
 * A SwiftUI Shape fills the space it is offered with the foreground style.
 * `currentColor` makes `.foregroundStyle` paint it and `.fill`/`.background`
 * replace it; stretching fills a frame, layer or ZStack cell. Without this a
 * Shape was an empty zero-size element that drew nothing.
 */
const shapeFillStyle: Record<string, unknown> = { background: "currentColor", placeSelf: "stretch", minWidth: 0, minHeight: 0 }

const emptyView = /* @__NO_SIDE_EFFECTS__ */ (name: string, style?: Record<string, unknown>) => defineBuiltinView(
  name,
  [initializer(`${name}()`, args => args.length === 0)],
  () => viewElement("div", { "data-mun": name, style: { ...shapeFillStyle, ...style } }),
)

const continuousCornerStyle = /* @__NO_SIDE_EFFECTS__ */ (borderRadius: string): Record<string, unknown> => ({
  borderRadius,
  cornerShape: "squircle",
  "--mun-corner-style": "continuous",
  "--mun-corner-smoothing": String(APPLE_CONTINUOUS_CORNER_SMOOTHING),
  "--mun-corner-preserve-smoothing": "1",
})

export const Rectangle = emptyView("Rectangle") as TypedViewConstructor<Record<string, never>, { (): ModifiableViewNode }>
export const Ellipse = emptyView("Ellipse", { borderRadius: "50%" }) as TypedViewConstructor<Record<string, never>, { (): ModifiableViewNode }>
export const Circle = emptyView("Circle", { borderRadius: "50%" }) as TypedViewConstructor<Record<string, never>, { (): ModifiableViewNode }>
export const Capsule = emptyView("Capsule", continuousCornerStyle("9999px")) as TypedViewConstructor<Record<string, never>, { (): ModifiableViewNode }>

export interface RoundedRectangleProps { readonly radius?: number | string }
interface RoundedRectangleCall { (radius?: number | string): ModifiableViewNode }
export const RoundedRectangle = defineBuiltinView<RoundedRectangleProps>(
  "RoundedRectangle",
  // The parameter carries SwiftUI's label. With the label `radius`,
  // `RoundedRectangle(cornerRadius: 8)` compiled and then threw at View creation.
  [initializer("RoundedRectangle(cornerRadius?)", args => args.length <= 1 && (args[0] === undefined || typeof args[0] === "number" || typeof args[0] === "string"), args => ({ radius: args[0] as number | string | undefined }), [valueParameter(false, "cornerRadius", undefined, "number | string", false, "radius")])],
  ({ radius = 8 }) => viewElement("div", {
    "data-mun": "RoundedRectangle",
    style: { ...shapeFillStyle, ...continuousCornerStyle(layoutLength(radius) ?? "8px") },
  }),
) as TypedViewConstructor<RoundedRectangleProps, RoundedRectangleCall>

export interface UnevenRoundedRectangleProps {
  readonly topLeadingRadius?: number
  readonly bottomLeadingRadius?: number
  readonly bottomTrailingRadius?: number
  readonly topTrailingRadius?: number
  readonly style?: "continuous" | "circular"
}

const cornerLabels = ["topLeadingRadius", "bottomLeadingRadius", "bottomTrailingRadius", "topTrailingRadius"] as const

export const UnevenRoundedRectangle = defineBuiltinView<UnevenRoundedRectangleProps>(
  "UnevenRoundedRectangle",
  [initializer("UnevenRoundedRectangle(topLeadingRadius:bottomLeadingRadius:bottomTrailingRadius:topTrailingRadius:style:)",
    args => args.length <= 5 && args.slice(0, 4).every(value => value === undefined || typeof value === "number")
      && (args[4] === undefined || args[4] === "continuous" || args[4] === "circular"),
    args => ({
      topLeadingRadius: args[0] as number | undefined,
      bottomLeadingRadius: args[1] as number | undefined,
      bottomTrailingRadius: args[2] as number | undefined,
      topTrailingRadius: args[3] as number | undefined,
      style: args[4] as UnevenRoundedRectangleProps["style"],
    }),
    [...cornerLabels.map(label => valueParameter(false, label, undefined, "number")), valueParameter(false, "style", undefined, "string")])],
  ({ topLeadingRadius = 0, bottomLeadingRadius = 0, bottomTrailingRadius = 0, topTrailingRadius = 0, style = "continuous" }) =>
    viewElement("div", {
      "data-mun": "UnevenRoundedRectangle",
      style: {
        ...shapeFillStyle,
        borderStartStartRadius: Math.max(0, topLeadingRadius) + "px",
        borderEndStartRadius: Math.max(0, bottomLeadingRadius) + "px",
        borderEndEndRadius: Math.max(0, bottomTrailingRadius) + "px",
        borderStartEndRadius: Math.max(0, topTrailingRadius) + "px",
        ...(style === "continuous" ? { cornerShape: "squircle" } : {}),
      },
    }),
) as TypedViewConstructor<UnevenRoundedRectangleProps, { (
  topLeadingRadius?: number, bottomLeadingRadius?: number, bottomTrailingRadius?: number, topTrailingRadius?: number, style?: UnevenRoundedRectangleProps["style"]
): ModifiableViewNode }>

export interface GridOptions { readonly columns?: number | string; readonly rows?: number | string; readonly autoFlow?: string }

function gridTrackTemplate(value: unknown): string | undefined {
  if (typeof value === "string") return value
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? `repeat(${value}, minmax(0, 1fr))`
    : undefined
}

function normalizedGridAutoFlow(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined
}

function normalizedLazyEstimate(value: unknown): number | string | undefined {
  if (typeof value === "string") return value
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined
}

function normalizedLazyOverscan(value: number | undefined): number | undefined {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

export interface GridProps { readonly options?: GridOptions; readonly children: ViewValue[] }
interface GridCall {
  // Keep overload order aligned with the runtime initializer table below.
  (options: GridOptions, content: ViewBuilderClosure): ModifiableViewNode
  (content: ViewBuilderClosure): ModifiableViewNode
  (options: GridOptions, ...children: ViewBuilderContent[]): ModifiableViewNode
  (...children: ViewBuilderContent[]): ModifiableViewNode
}

export const Grid = defineBuiltinView<GridProps>(
  "Grid",
  [
    initializer("Grid(options, @ViewBuilder content)", args => args.length === 2 && snapshotOptionRecord(args[0], ["columns", "rows", "autoFlow"]) !== undefined && typeof args[1] === "function", args => ({ options: requireOptionRecord(args[0], ["columns", "rows", "autoFlow"], "Grid") as GridOptions, children: resolveBuilderInput(args[1]) }), [valueParameter(true, "options", ["columns", "rows", "autoFlow"], "object"), viewBuilderParameter(true, "content")]),
    initializer("Grid(@ViewBuilder content)", args => args.length === 1 && typeof args[0] === "function", args => ({ children: resolveBuilderInput(args[0]) }), [viewBuilderParameter(true, "content")]),
    initializer("Grid(options, ...children)", args => args.length >= 1 && snapshotOptionRecord(args[0], ["columns", "rows", "autoFlow"]) !== undefined && staticChildren(args.slice(1)), args => ({ options: requireOptionRecord(args[0], ["columns", "rows", "autoFlow"], "Grid") as GridOptions, children: flattenChildren(args.slice(1) as ViewBuilderContent[]) }), [valueParameter(true, "options", ["columns", "rows", "autoFlow"], "object", true)]),
    initializer("Grid(...children)", staticChildren, args => ({ children: flattenChildren(args as ViewBuilderContent[]) })),
  ],
  ({ options = {}, children }) => viewElement("div", {
    "data-mun": "Grid",
    style: {
      display: "grid",
      gridTemplateColumns: gridTrackTemplate(options.columns),
      gridTemplateRows: gridTrackTemplate(options.rows),
      gridAutoFlow: normalizedGridAutoFlow(options.autoFlow),
    },
  }, children),
) as TypedViewConstructor<GridProps, GridCall>

export interface TextAreaProps { readonly value: BindingRef<string>; readonly placeholder?: string }
interface TextAreaCall { (value: BindingRef<string>, placeholder?: string): ModifiableViewNode }
export const TextArea = defineBuiltinView<TextAreaProps>(
  "TextArea",
  [initializer("TextArea(value, placeholder?)", args => args.length >= 1 && args.length <= 2 && isBinding(args[0]) && (args[1] === undefined || typeof args[1] === "string"), args => ({ value: args[0] as BindingRef<string>, placeholder: args[1] as string | undefined }), [bindingParameter(true, "value", "string"), valueParameter(false, "placeholder", undefined, "string")])],
  ({ value, placeholder }) => viewElement("textarea", { "data-mun": "TextArea", value: value.value, placeholder, onInput(event: { target?: { value?: string } }) { value.value = String(event.target && event.target.value !== undefined ? event.target.value : "") } }),
) as TypedViewConstructor<TextAreaProps, TextAreaCall>

export interface PickerOption<T extends string | number> { readonly label: string; readonly value: T; readonly disabled?: boolean }
export interface PickerProps { readonly value: BindingRef<string | number>; readonly options: readonly PickerOption<string | number>[]; readonly title?: string }
interface PickerCall { <T extends string | number>(value: BindingRef<T>, options: readonly PickerOption<NoInfer<T>>[]): ModifiableViewNode }

function snapshotPickerOptions(value: unknown): readonly PickerOption<string | number>[] | undefined {
  if (arrayCheck(value) !== true) return undefined
  const values = value as readonly unknown[]
  try {
    const lengthDescriptor = Object.getOwnPropertyDescriptor(values, "length")
    if (!lengthDescriptor || !("value" in lengthDescriptor) || !Number.isSafeInteger(lengthDescriptor.value) || lengthDescriptor.value < 0) return undefined
    const result: PickerOption<string | number>[] = []
    const serializedValues = new Set<string>()
    for (let index = 0; index < lengthDescriptor.value; index += 1) {
      const itemDescriptor = Object.getOwnPropertyDescriptor(values, String(index))
      if (!itemDescriptor || !("value" in itemDescriptor) || !isObject(itemDescriptor.value)) return undefined
      const labelDescriptor = Object.getOwnPropertyDescriptor(itemDescriptor.value, "label")
      const valueDescriptor = Object.getOwnPropertyDescriptor(itemDescriptor.value, "value")
      const disabledDescriptor = Object.getOwnPropertyDescriptor(itemDescriptor.value, "disabled")
      if (!labelDescriptor || !("value" in labelDescriptor) || typeof labelDescriptor.value !== "string") return undefined
      if (!valueDescriptor || !("value" in valueDescriptor) || (typeof valueDescriptor.value !== "string" && typeof valueDescriptor.value !== "number")) return undefined
      if (typeof valueDescriptor.value === "number" && !Number.isFinite(valueDescriptor.value)) return undefined
      if (disabledDescriptor && (!("value" in disabledDescriptor) || (disabledDescriptor.value !== undefined && typeof disabledDescriptor.value !== "boolean"))) return undefined
      const serializedValue = String(valueDescriptor.value)
      if (serializedValues.has(serializedValue)) return undefined
      serializedValues.add(serializedValue)
      result.push(Object.freeze({
        label: labelDescriptor.value,
        value: valueDescriptor.value,
        ...(!disabledDescriptor || disabledDescriptor.value === undefined ? {} : { disabled: disabledDescriptor.value }),
      }))
    }
    return Object.freeze(result)
  } catch {
    return undefined
  }
}

/** Visible text of a row: the strings under it, ignoring modifiers. */
function rowText(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (typeof node !== "object" || node === null) return ""
  const record = node as { readonly kind?: string; readonly content?: unknown; readonly children?: unknown }
  if (record.kind === "modified") return rowText(record.content)
  return arrayCheck(record.children) === true ? (record.children as readonly unknown[]).map(rowText).join("") : ""
}

/** `Picker { Text("A").tag("a") }`: one option per tagged row. */
function taggedPickerOptions(rows: readonly unknown[]): readonly PickerOption<string | number>[] {
  // `ForEach` rows arrive as a collection node; an `if` as a fragment the
  // compiler wraps in an `id` modifier, or as nothing.
  const group = (value: unknown): readonly unknown[] | undefined => {
    const record = value as { readonly kind?: string; readonly children?: unknown; readonly content?: unknown; readonly modifiers?: readonly { readonly name: string }[] }
    if (typeof record !== "object") return undefined
    if (record.kind === "modified" && record.modifiers?.every(modifier => modifier.name !== "tag")) return group(record.content)
    return (record.kind === "fragment" || record.kind === "collection") && arrayCheck(record.children) === true ? record.children as unknown[] : undefined
  }
  const flat = (value: unknown): unknown[] => value === null || value === undefined || typeof value === "boolean" ? [] : group(value)?.flatMap(flat) ?? [value]
  return requirePickerOptions(rows.flatMap(flat).map(row => {
    const modifiers = (row as { readonly kind?: string; readonly modifiers?: readonly { readonly name: string; readonly arguments: readonly unknown[] }[] } | null)?.modifiers ?? []
    const tag = modifiers.find(modifier => modifier.name === "tag")?.arguments[0]
    if (typeof tag !== "string" && typeof tag !== "number") throw new TypeError("Picker rows need a .tag(_:) with a string or number")
    return { label: rowText(row), value: tag, disabled: modifiers.some(modifier => modifier.name === "disabled" && modifier.arguments[0] === true) || undefined }
  }))
}

function requirePickerOptions(value: unknown): readonly PickerOption<string | number>[] {
  const options = snapshotPickerOptions(value)
  if (options === undefined) throw new TypeError("Picker options must contain data-only records with finite, uniquely serialized string or number values")
  return options
}

export const Picker = defineBuiltinView<PickerProps>(
  "Picker",
  [
    initializer("Picker(value, options)", args => args.length === 2 && isBinding(args[0]) && snapshotPickerOptions(args[1]) !== undefined, args => ({ value: args[0] as BindingRef<string | number>, options: requirePickerOptions(args[1]) }), [bindingParameter(true, "value", "string | number"), valueParameter(true, "options", undefined, "array")]),
    initializer(
      "Picker(_ title, selection:, @ViewBuilder content)",
      args => args.length === 3 && typeof args[0] === "string" && isBinding(args[1]) && typeof args[2] === "function",
      args => ({ title: args[0] as string, value: args[1] as BindingRef<string | number>, options: taggedPickerOptions(resolveBuilderInput(args[2])) }),
      [
        valueParameter(true, undefined, undefined, "string", false, "title"),
        { ...bindingParameter(true, "selection", "string | number", "value"), labelRequired: true },
        viewBuilderParameter(true, "content", undefined, true, "options"),
      ],
    ),
  ],
  ({ value, options, title }) => viewElement("select", { "data-mun": "Picker", value: value.value, ...(title === undefined ? {} : { "aria-label": title }), onChange(event: { target?: { value?: string } }) { const selectedValue = event.target ? event.target.value : undefined; const option = options.find(item => String(item.value) === selectedValue); if (option) value.value = option.value } }, options.map(option => viewElement("option", { value: option.value, disabled: option.disabled }, [option.label]))),
) as TypedViewConstructor<PickerProps, PickerCall>

export type RadioGroupProps = PickerProps
interface RadioGroupCall { <T extends string | number>(value: BindingRef<T>, options: readonly PickerOption<NoInfer<T>>[]): ModifiableViewNode }

export const RadioGroup = defineBuiltinView<RadioGroupProps>(
  "RadioGroup",
  [initializer("RadioGroup(value, options)", args => args.length === 2 && isBinding(args[0]) && snapshotPickerOptions(args[1]) !== undefined, args => ({ value: args[0] as BindingRef<string | number>, options: requirePickerOptions(args[1]) }), [bindingParameter(true, "value", "string | number"), valueParameter(true, "options", undefined, "array")])],
  ({ value, options }) => {
    const selectedIndex = options.findIndex(option => String(value.value) === String(option.value) && !option.disabled)
    const focusIndex = selectedIndex < 0 ? options.findIndex(option => !option.disabled) : selectedIndex
    return viewElement("div", { "data-mun": "RadioGroup", role: "radiogroup" }, options.map((option, index) =>
    viewElement("label", {}, [
      viewElement("input", {
        type: "radio",
        checked: String(value.value) === String(option.value),
        disabled: option.disabled,
        tabIndex: index === focusIndex ? 0 : -1,
        onChange() { if (!option.disabled) value.value = option.value },
      }),
      option.label,
    ]),
    ))
  },
) as TypedViewConstructor<RadioGroupProps, RadioGroupCall>

export interface ProgressViewOptions { readonly label?: string; readonly max?: number }
export interface ProgressViewProps extends ProgressViewOptions { readonly value?: number }
interface ProgressViewCall { (value?: Value<number>, options?: ProgressViewOptions): ModifiableViewNode }
export const ProgressView = defineBuiltinView<ProgressViewProps>(
  "ProgressView",
  [initializer("ProgressView(value?, options?)", args => args.length <= 2 && (args[0] === undefined || typeof args[0] === "number" || typeof args[0] === "function" || isBinding(args[0]) || isStateRef(args[0])) && (args[1] === undefined || isObject(args[1])), args => {
    const options = args[1] === undefined ? {} : requireOptionRecord(args[1], ["label", "max"], "ProgressView")
    return {
      value: args[0] === undefined ? undefined : Number(resolveValue(args[0] as Value<number>)),
      label: typeof options.label === "string" ? options.label : undefined,
      max: options.max as number | undefined,
    }
  }, [valueParameter(false, "value", undefined, "Value<number>"), valueParameter(false, "options", ["label", "max"], "object")])],
  ({ value, label, max = 1 }) => {
    const normalizedMax = Number.isFinite(max) && max > 0 ? max : 1
    const normalizedValue = value !== undefined && Number.isFinite(value) ? Math.min(normalizedMax, Math.max(0, value)) : undefined
    return viewElement("div", { "data-mun": "ProgressView", style: { "--mun-progress-fraction": normalizedValue === undefined ? "0" : String(normalizedValue / normalizedMax) } }, [viewElement("progress", {
      max: normalizedMax,
      "aria-label": label,
      "data-mun-progress-indeterminate": normalizedValue === undefined ? "true" : undefined,
      style: { "--mun-progress-fraction": normalizedValue === undefined ? "0" : String(normalizedValue / normalizedMax) },
      ...(normalizedValue === undefined ? {} : { value: normalizedValue }),
    }), ...(label === undefined ? [] : [Text(label)])])
  },
) as TypedViewConstructor<ProgressViewProps, ProgressViewCall>

export interface LabelProps { readonly title: string; readonly icon: ModifiableViewNode }
interface LabelCall { (title: string, icon: ModifiableViewNode): ModifiableViewNode }
export const Label = defineBuiltinView<LabelProps>(
  "Label",
  [initializer("Label(title, icon)", args => args.length === 2 && typeof args[0] === "string", args => ({ title: args[0] as string, icon: args[1] as ModifiableViewNode }), [valueParameter(true, "title", undefined, "string"), valueParameter(true, "icon", undefined, "View")])],
  ({ title, icon }) => HStack(icon, Text(title)).withProps({ "data-mun": "Label" }),
) as TypedViewConstructor<LabelProps, LabelCall>

export interface StepperOptions {
  readonly step?: number
  readonly min?: number
  readonly max?: number
  readonly label?: string
  readonly format?: (value: number) => string
}
export interface StepperProps extends StepperOptions { readonly value: BindingRef<number> }
interface StepperCall {
  (value: BindingRef<number>, step?: number): ModifiableViewNode
  (value: BindingRef<number>, options: StepperOptions): ModifiableViewNode
}
const stepperOptionKeys = ["step", "min", "max", "label", "format"] as const

function stepperOptions(value: unknown): StepperOptions {
  const options = requireOptionRecord(value, stepperOptionKeys, "Stepper")
  for (const key of ["step", "min", "max"] as const) {
    if (options[key] !== undefined && (typeof options[key] !== "number" || !Number.isFinite(options[key]))) throw new TypeError(`Stepper ${key} must be finite`)
  }
  if (typeof options.step === "number" && options.step <= 0) throw new RangeError("Stepper step must be positive")
  if (typeof options.min === "number" && typeof options.max === "number" && options.min > options.max) throw new RangeError("Stepper min must not exceed max")
  if (options.label !== undefined && typeof options.label !== "string") throw new TypeError("Stepper label must be a string")
  if (options.format !== undefined && typeof options.format !== "function") throw new TypeError("Stepper format must be a function")
  return options as StepperOptions
}
export const Stepper = defineBuiltinView<StepperProps>(
  "Stepper",
  [
    initializer("Stepper(value, step?)", args => args.length >= 1 && args.length <= 2 && isBinding(args[0]) && (args[1] === undefined || typeof args[1] === "number"), args => ({ value: args[0] as BindingRef<number>, step: args[1] as number | undefined }), [bindingParameter(true, "value", "number"), valueParameter(false, "step", undefined, "number")]),
    initializer("Stepper(value, options)", args => args.length === 2 && isBinding(args[0]) && snapshotOptionRecord(args[1], stepperOptionKeys) !== undefined, args => ({ value: args[0] as BindingRef<number>, ...stepperOptions(args[1]) }), [bindingParameter(true, "value", "number"), valueParameter(true, "options", stepperOptionKeys, "object")]),
    // SwiftUI `Stepper("Qty", value: $n, in: 0...10, step: 2)`; the compiler lowers `0...10` to a sequence carrying min/max.
    initializer(
      "Stepper(_ title?, value:, in:?, step:?)",
      args => args.length >= 2 && args.length <= 4 && (args[0] === undefined || typeof args[0] === "string") && isBinding(args[1]) && (args[2] === undefined || arrayCheck(args[2]) === true) && (args[3] === undefined || typeof args[3] === "number"),
      args => {
        const range = args[2] as { min?: number; max?: number } | undefined
        return { value: args[1] as BindingRef<number>, label: args[0] as string | undefined, min: range?.min, max: range?.max, step: args[3] as number | undefined }
      },
      [
        valueParameter(false, undefined, undefined, "string", false, "label"),
        { ...bindingParameter(true, "value", "number"), labelRequired: true },
        { ...valueParameter(false, "in", undefined, "array", false, "range"), labelRequired: true },
        { ...valueParameter(false, "step", undefined, "number"), labelRequired: true },
      ],
    ),
  ],
  ({ value, step = 1, min = -Infinity, max = Infinity, label = "Value", format = String }) => {
    // Preserve the original numeric-step overload, including a negative step.
    // The new options overload validates a positive step and ordered bounds.
    const normalizedStep = Number.isFinite(step) ? step : 1
    const next = (delta: number) => Math.min(max, Math.max(min, Number((value.value + delta).toPrecision(15))))
    const adjust = (delta: number) => { const updated = next(delta); if (Number.isFinite(updated) && updated !== value.value) value.value = updated }
    return HStack(
      namedArguments({ spacing: 0 }),
      viewElement("output", { "aria-live": "polite", "aria-atomic": true }, [format(value.value)]),
      viewElement("button", { type: "button", "aria-label": `Increase ${label}`, disabled: next(normalizedStep) === value.value, onClick() { adjust(normalizedStep) } }, ["+"]),
      viewElement("button", { type: "button", "aria-label": `Decrease ${label}`, disabled: next(-normalizedStep) === value.value, onClick() { adjust(-normalizedStep) } }, ["−"]),
    ).withProps({
      "data-mun": "Stepper", role: "group", "aria-label": label,
      // Form reset (form.ts) remembers this and sends it back.
      "data-mun-value": value.value,
      onReset(event: Event) {
        const initial = (event as CustomEvent<unknown>).detail
        if (typeof initial === "number" && Number.isFinite(initial)) value.value = initial
      },
    })
  },
) as TypedViewConstructor<StepperProps, StepperCall>

export interface LazyGridOptions extends GridOptions {
  readonly estimatedItemSize?: number | string
  readonly overscan?: number
}
export interface LazyGridProps { readonly options?: LazyGridOptions; readonly children: ViewValue[] }
interface LazyGridCall {
  // Keep overload order aligned with the runtime initializer table below.
  (options: LazyGridOptions, content: ViewBuilderClosure): ModifiableViewNode
  (content: ViewBuilderClosure): ModifiableViewNode
  (options: LazyGridOptions, ...children: ViewBuilderContent[]): ModifiableViewNode
  (...children: ViewBuilderContent[]): ModifiableViewNode
}

export const LazyGrid = defineBuiltinView<LazyGridProps>(
  "LazyGrid",
  [
    initializer("LazyGrid(options, @ViewBuilder content)", args => args.length === 2 && snapshotOptionRecord(args[0], ["columns", "rows", "autoFlow", "estimatedItemSize", "overscan"]) !== undefined && typeof args[1] === "function", args => ({ options: requireOptionRecord(args[0], ["columns", "rows", "autoFlow", "estimatedItemSize", "overscan"], "LazyGrid") as LazyGridOptions, children: resolveBuilderInput(args[1]) }), [valueParameter(true, "options", ["columns", "rows", "autoFlow", "estimatedItemSize", "overscan"], "object"), viewBuilderParameter(true, "content")]),
    initializer("LazyGrid(@ViewBuilder content)", args => args.length === 1 && typeof args[0] === "function", args => ({ children: resolveBuilderInput(args[0]) }), [viewBuilderParameter(true, "content")]),
    initializer("LazyGrid(options, ...children)", args => args.length >= 1 && snapshotOptionRecord(args[0], ["columns", "rows", "autoFlow", "estimatedItemSize", "overscan"]) !== undefined && staticChildren(args.slice(1)), args => ({ options: requireOptionRecord(args[0], ["columns", "rows", "autoFlow", "estimatedItemSize", "overscan"], "LazyGrid") as LazyGridOptions, children: flattenChildren(args.slice(1) as ViewBuilderContent[]) }), [valueParameter(true, "options", ["columns", "rows", "autoFlow", "estimatedItemSize", "overscan"], "object", true)]),
    initializer("LazyGrid(...children)", staticChildren, args => ({ children: flattenChildren(args as ViewBuilderContent[]) })),
  ],
  ({ options = {}, children }) => {
    const normalizedEstimate = normalizedLazyEstimate(options.estimatedItemSize)
    const estimated = layoutLength(normalizedEstimate) ?? "44px"
    return lazyView("LazyGrid", "grid", {
      "data-mun": "LazyGrid",
      "data-mun-lazy": "grid",
      "data-mun-lazy-estimate": normalizedEstimate,
      "data-mun-lazy-overscan": normalizedLazyOverscan(options.overscan),
      style: {
        display: "grid",
        gridTemplateColumns: gridTrackTemplate(options.columns),
        gridTemplateRows: gridTrackTemplate(options.rows),
        gridAutoFlow: normalizedGridAutoFlow(options.autoFlow),
        contentVisibility: "auto",
        containIntrinsicSize: `auto ${estimated}`,
      },
    }, children)
  },
) as TypedViewConstructor<LazyGridProps, LazyGridCall>

export function Key<T extends ModifiableViewNode>(key: string | number, child: T): T {
  return child.keyed(key) as T
}

export function ElementRef<T extends ModifiableViewNode>(reference: unknown, child: T): T {
  return child.elementRef(reference) as T
}

export { ScrollView }
