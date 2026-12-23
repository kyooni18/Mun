import { lifecycleView } from "../lifecycle.js"
import { applyEnvironment } from "../observation.js"
import { isBinding, type BindingRef } from "../state.js"
import { resolveBuilderInput } from "./initializers.js"
import { viewElement, viewFragment } from "./nodes.js"
import type { ModifiableViewNode, ViewNode, ViewValue } from "./types.js"

/**
 * Dialog content shared by the Sheet/Alert Views (presentation.ts) and the
 * `.sheet` / `.alert` modifiers (modifiers.ts). It lives here, depending only on
 * graph modules (and observation.ts), because presentation.ts defines Views at module evaluation and
 * modifiers.ts is evaluated while graph.ts is still loading (an import cycle).
 */
export function sheetDialog(isPresented: BindingRef<boolean>, content: readonly ViewValue[], onDismiss?: () => unknown): ViewValue {
  if (!isPresented.value) return viewFragment([])
  const dialog = viewElement("dialog", {
    role: "dialog",
    "data-mun": "Sheet",
    "data-mun-presentation": "modal",
    "aria-modal": true,
    onCancel: () => { isPresented.value = false },
    onClose: () => { if (isPresented.value) isPresented.value = false },
  }, [...content])
  // Not on "close": that event comes later, and never reaches a dialog that the binding or `dismiss` has removed.
  return onDismiss ? lifecycleView(dialog, { kind: "disappear", action: onDismiss }) : dialog
}

export interface AlertOptions {
  /** Set for `.confirmationDialog`, which always offers Cancel. */
  readonly confirmation?: { readonly showsTitle: boolean }
}

export function alertDialog(isPresented: BindingRef<boolean>, title: string, message?: string | readonly ViewValue[], actions?: readonly ViewValue[], options: AlertOptions = {}): ViewValue {
  if (!isPresented.value) return viewFragment([])
  const { confirmation } = options
  return viewElement("dialog", {
    role: "alertdialog",
    "data-mun": "Alert",
    "data-mun-presentation": "modal",
    ...(confirmation ? { "data-mun-confirmation": true } : {}),
    "aria-modal": true,
    "aria-label": title,
    onCancel: () => { isPresented.value = false },
    onClose: () => { if (isPresented.value) isPresented.value = false },
  }, [
    ...(confirmation && !confirmation.showsTitle ? [] : [viewElement("p", {}, [title])]),
    ...(message === undefined ? [] : [viewElement("p", {}, typeof message === "string" ? [message] : [...message])]),
    alertActions(isPresented, actions, confirmation !== undefined),
  ])
}

/**
 * A button inside an alert dismisses it, as in SwiftUI. Other controls (a
 * TextField, the padding between buttons) do not. An alert without actions gets
 * "OK"; a confirmation dialog gets a "Cancel" that an explicit one replaces.
 */
function alertActions(isPresented: BindingRef<boolean>, actions: readonly ViewValue[] | undefined, cancellable: boolean): ViewValue {
  const content = actions && actions.length > 0 ? [...actions] : cancellable ? [] : [viewElement("button", { type: "button" }, ["OK"])]
  if (cancellable) content.push(viewElement("button", { type: "button", "data-mun-role": "cancel", "data-mun-implicit": true }, ["Cancel"]))
  return viewElement("div", {
    "data-mun": "AlertActions",
    onClick: (event?: { target?: unknown }) => {
      const target = event?.target as { closest?: (selector: string) => { disabled?: boolean } | null } | undefined
      if (typeof target?.closest === "function") {
        const button = target.closest("button")
        if (!button || button.disabled) return
      }
      isPresented.value = false
    },
  }, content)
}

function carrier(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !isBinding(value) ? value as Record<string, unknown> : undefined
}

function presentedBinding(value: unknown, name: string): BindingRef<boolean> {
  const binding = isBinding(value) ? value : carrier(value)?.isPresented
  if (!isBinding(binding)) throw new TypeError(`.${name}(isPresented:) requires a Binding. Pass $flag.`)
  return binding as BindingRef<boolean>
}

function contentOf(value: unknown): ViewValue[] {
  return typeof value === "function" ? resolveBuilderInput(value as never) : []
}

/**
 * `.sheet(isPresented: $x) { content }` or `.sheet(item: $x) { item in content }`:
 * the host plus a modal dialog in a layout-transparent wrapper. Content reads
 * `@Environment(\.dismiss)` to close itself.
 */
export function withSheet(host: ViewNode, args: readonly unknown[]): ModifiableViewNode {
  const functions = args.filter(value => typeof value === "function") as Array<(item?: unknown) => unknown>
  const onDismiss = functions.length > 1 ? functions[0] : undefined
  const content = functions.at(-1)
  const { isPresented, item } = sheetSource(args[0])
  const values = content && isPresented.value
    ? contentOf(item ? () => content(item.value) : content)
    : []
  for (const value of values) applyEnvironment(value, "dismiss", () => { isPresented.value = false })
  return viewElement("div", { "data-mun": "SheetHost", style: { display: "contents" } }, [
    host as ViewValue,
    sheetDialog(isPresented, values, onDismiss),
  ])
}

/** A Bool binding presents while true; any other binding is an item, presented while non-nil. */
function sheetSource(value: unknown): { isPresented: BindingRef<boolean>; item?: BindingRef<unknown> } {
  const source = isBinding(value) ? value : carrier(value)?.isPresented ?? carrier(value)?.item
  if (!isBinding(source)) throw new TypeError(".sheet(isPresented:) or .sheet(item:) requires a Binding. Pass $flag.")
  const binding = source as BindingRef<unknown>
  if (typeof binding.value === "boolean") return { isPresented: binding as BindingRef<boolean> }
  const isPresented = {
    get value() { return binding.value !== null && binding.value !== undefined },
    set value(presented: boolean) { if (!presented) binding.value = null },
  } as BindingRef<boolean>
  return { isPresented, item: binding }
}

/** `.alert("Title", isPresented: $x) { actions }`, with an optional message builder. */
export function withAlert(host: ViewNode, args: readonly unknown[]): ModifiableViewNode {
  return alertHost(host, "alert", args)
}

/** `.confirmationDialog("Title", isPresented: $x, titleVisibility: .visible) { actions } message: { }`. */
export function withConfirmationDialog(host: ViewNode, args: readonly unknown[]): ModifiableViewNode {
  return alertHost(host, "confirmationDialog", args, { confirmation: { showsTitle: !args.includes("hidden") } })
}

function alertHost(host: ViewNode, name: string, args: readonly unknown[], options?: AlertOptions): ModifiableViewNode {
  const title = args[0]
  if (typeof title !== "string") throw new TypeError(`.${name}(_:isPresented:) requires a String title`)
  const functions = args.slice(2).filter(value => typeof value === "function")
  const actions = functions.length > 0 ? contentOf(functions[0]) : undefined
  const message = functions.length > 1 ? contentOf(functions[1]) : []
  return viewElement("div", { "data-mun": "AlertHost", style: { display: "contents" } }, [
    host as ViewValue,
    alertDialog(presentedBinding(args[1], name), title, message.length > 0 ? message : undefined, actions, options),
  ])
}
