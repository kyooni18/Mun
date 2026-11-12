import { isBinding, type BindingRef } from "../state.js"
import { resolveBuilderInput } from "./initializers.js"
import { viewElement, viewFragment } from "./nodes.js"
import type { ModifiableViewNode, ViewNode, ViewValue } from "./types.js"

/**
 * Dialog content shared by the Sheet/Alert Views (presentation.ts) and the
 * `.sheet` / `.alert` modifiers (modifiers.ts). It lives here, depending only on
 * graph modules, because presentation.ts defines Views at module evaluation and
 * modifiers.ts is evaluated while graph.ts is still loading (an import cycle).
 */
export function sheetDialog(isPresented: BindingRef<boolean>, content: readonly ViewValue[], onDismiss?: () => unknown): ViewValue {
  return isPresented.value
    ? viewElement("dialog", {
        role: "dialog",
        "data-mun": "Sheet",
        "data-mun-presentation": "modal",
        "aria-modal": true,
        onCancel: () => { isPresented.value = false },
        onClose: () => { if (isPresented.value) isPresented.value = false; onDismiss?.() },
      }, [...content])
    : viewFragment([])
}

export function alertDialog(isPresented: BindingRef<boolean>, title: string, message?: string, actions?: readonly ViewValue[]): ViewValue {
  return isPresented.value
    ? viewElement("dialog", {
        role: "alertdialog",
        "data-mun": "Alert",
        "data-mun-presentation": "modal",
        "aria-modal": true,
        onCancel: () => { isPresented.value = false },
        onClose: () => { if (isPresented.value) isPresented.value = false },
      }, [
        viewElement("p", {}, [title]),
        ...(message === undefined ? [] : [viewElement("p", {}, [message])]),
        // A button inside an alert dismisses it, as in SwiftUI.
        ...(actions === undefined ? [] : [viewElement("div", { "data-mun": "AlertActions", onClick: () => { isPresented.value = false } }, [...actions])]),
      ])
    : viewFragment([])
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

/** `.sheet(isPresented: $x) { content }`: the host plus a modal dialog in a layout-transparent wrapper. */
export function withSheet(host: ViewNode, args: readonly unknown[]): ModifiableViewNode {
  const functions = args.filter(value => typeof value === "function") as Array<() => unknown>
  const onDismiss = functions.length > 1 ? functions[0] : undefined
  const content = functions.at(-1)
  return viewElement("div", { "data-mun": "SheetHost", style: { display: "contents" } }, [
    host as ViewValue,
    sheetDialog(presentedBinding(args[0], "sheet"), contentOf(content), onDismiss),
  ])
}

/** `.alert("Title", isPresented: $x) { actions }`, with an optional message builder. */
export function withAlert(host: ViewNode, args: readonly unknown[]): ModifiableViewNode {
  const title = args[0]
  if (typeof title !== "string") throw new TypeError(".alert(_:isPresented:) requires a String title")
  const functions = args.slice(2).filter(value => typeof value === "function")
  const actions = functions.length > 0 ? contentOf(functions[0]) : undefined
  const message = functions.length > 1 ? contentOf(functions[1]).filter(value => typeof value === "string").join("") : undefined
  return viewElement("div", { "data-mun": "AlertHost", style: { display: "contents" } }, [
    host as ViewValue,
    alertDialog(presentedBinding(args[1], "alert"), title, message || undefined, actions),
  ])
}
