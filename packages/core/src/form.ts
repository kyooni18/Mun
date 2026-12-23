import { defineView, initializer, viewBuilderParameter, actionParameter } from "./graph/initializers.js"
import { resolveBuilderInput, viewElement } from "./graph.js"
import type { ViewValue } from "./graph/types.js"
import { environmentValue } from "./observation.js"
import { State, type StateRef } from "./state.js"
import { Text } from "./views.js"

/**
 * Forms with validation and one place for every error, whether a field rule
 * or the server found it.
 *
 * ```swift
 * Form(save) {
 *   Field("title", { title.trim().length === 0 ? "Enter a title." : null }) {
 *     TextField("New task", text: $title)
 *   }
 *   Button("Add task", role: .submit) { }
 * }
 * ```
 *
 * On submit every Field rule runs. If any returns a message, the action does
 * not run: each message is shown under its field and linked to the control
 * (aria-invalid, aria-describedby, setCustomValidity), and the first invalid
 * control is focused. Fields are then checked again on every input until the
 * next successful submit.
 *
 * The action may be async. While it runs the form is aria-busy and further
 * submits are ignored. It may return field errors, e.g. `{ title: "Taken." }`
 * from a 422 response, shown exactly like rule errors. A thrown error is shown
 * in an alert under the form.
 */
export type FieldErrors = Readonly<Record<string, string>>
export type FormAction = () => unknown

interface FormContext {
  readonly errors: StateRef<FieldErrors>
  readonly rules: Map<string, () => unknown>
}

const contextKey = "mun.form"
const fieldSelector = "[data-mun-field]"
const controlSelector = "input, textarea, select, [contenteditable]"

function messageOf(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined
}

function errorId(name: string): string {
  return `mun-field-error-${name}`
}

/** Link each control to its message the way assistive tech and :invalid expect. */
function syncControls(form: Element, errors: FieldErrors): Element | undefined {
  let first: Element | undefined
  for (const field of Array.from(form.querySelectorAll(fieldSelector))) {
    const name = field.getAttribute("data-mun-field")!
    const control = field.querySelector(controlSelector)
    if (!control) continue
    const message = errors[name]
    ;(control as HTMLInputElement).setCustomValidity?.(message ?? "")
    if (message) {
      control.setAttribute("aria-invalid", "true")
      control.setAttribute("aria-describedby", errorId(name))
      first ??= control
    } else {
      control.removeAttribute("aria-invalid")
      if (control.getAttribute("aria-describedby") === errorId(name)) control.removeAttribute("aria-describedby")
    }
  }
  return first
}

/** Run the rules of the fields present in `form`, in document order. */
function validate(form: Element, context: FormContext): FieldErrors {
  const errors: Record<string, string> = {}
  for (const field of Array.from(form.querySelectorAll(fieldSelector))) {
    const name = field.getAttribute("data-mun-field")!
    const message = messageOf(context.rules.get(name)?.())
    if (message) errors[name] = message
  }
  return errors
}

function fieldErrorsOf(value: unknown): FieldErrors | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const errors: Record<string, string> = {}
  for (const [name, message] of Object.entries(value)) {
    const text = messageOf(message)
    if (text) errors[name] = text
  }
  return Object.keys(errors).length > 0 ? errors : undefined
}

/**
 * Initial values for Button(role: .reset). Mün keeps a control's `value`
 * attribute in step with its binding, so the browser's own reset would only
 * restore the current value. The Form instead remembers what each control
 * held when it first appeared (`defaultValue` at that moment, which is also
 * the server-rendered value after hydration).
 */
type InitialValue =
  | { readonly kind: "checked"; readonly value: boolean }
  | { readonly kind: "value"; readonly value: string }
  | { readonly kind: "switch"; readonly value: boolean }
  | { readonly kind: "text"; readonly value: string }
  | { readonly kind: "stepper"; readonly value: string }
type ResettableControl = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement

// Native inputs, Switch (`<button role="switch">`), ContentEditable and Stepper,
// whose group carries its value and takes the old one back as a `reset` event.
const resettableSelector = 'input, textarea, select, button[role="switch"][aria-checked], [contenteditable]:not([contenteditable="false"]), [data-mun="Stepper"]'

function resettableControls(form: Element): ResettableControl[] {
  return Array.from(form.querySelectorAll(resettableSelector)) as ResettableControl[]
}

function initialValueOf(control: ResettableControl): InitialValue | undefined {
  const stepped = control.getAttribute("data-mun-value")
  if (stepped !== null && control.getAttribute("data-mun") === "Stepper") return { kind: "stepper", value: stepped }
  if (control.localName === "button") return { kind: "switch", value: control.getAttribute("aria-checked") === "true" }
  if (!["input", "textarea", "select"].includes(control.localName)) return { kind: "text", value: control.textContent ?? "" }
  if (control.localName === "select") {
    const options = Array.from((control as HTMLSelectElement).options)
    const selected = options.find(option => option.defaultSelected) ?? options[0]
    return selected ? { kind: "value", value: selected.value } : undefined
  }
  const type = (control as HTMLInputElement).type
  if (type === "checkbox" || type === "radio") return { kind: "checked", value: (control as HTMLInputElement).defaultChecked }
  if (type === "submit" || type === "reset" || type === "button" || type === "file" || type === "hidden" || type === "image") return undefined
  return { kind: "value", value: (control as HTMLInputElement | HTMLTextAreaElement).defaultValue }
}

function remember(form: Element, initial: WeakMap<Element, InitialValue>): void {
  for (const control of resettableControls(form)) {
    if (initial.has(control)) continue
    const value = initialValueOf(control)
    if (value) initial.set(control, value)
  }
}

/** Put every control back and replay it through the control's own handlers, so bindings follow. */
function restore(form: Element, initial: WeakMap<Element, InitialValue>): void {
  for (const control of resettableControls(form)) {
    const value = initial.get(control)
    if (!value) continue
    if (value.kind === "switch") {
      // A Switch's only way to change is its own click handler.
      if ((control.getAttribute("aria-checked") === "true") !== value.value) control.click()
      continue
    }
    if (value.kind === "stepper") {
      const view = form.ownerDocument.defaultView
      // Not bubbling, so the form's own reset handler does not run again.
      if (view && control.getAttribute("data-mun-value") !== value.value) control.dispatchEvent(new view.CustomEvent("reset", { detail: Number(value.value) }))
      continue
    }
    if (value.kind === "text") {
      if (control.textContent === value.value) continue
      control.textContent = value.value
    } else if (value.kind === "checked") {
      const input = control as HTMLInputElement
      if (input.checked === value.value) continue
      input.checked = value.value
      // As in the browser, only the radio that becomes checked reports a
      // change; the one it replaces would otherwise select itself again.
      if (input.type === "radio" && !value.value) continue
    } else {
      if (control.value === value.value) continue
      control.value = value.value
    }
    const view = form.ownerDocument.defaultView
    if (!view) continue
    control.dispatchEvent(new view.Event("input", { bubbles: true }))
    control.dispatchEvent(new view.Event("change", { bubbles: true }))
  }
}

interface FormSession { attempted: boolean; context?: FormContext; initial?: WeakMap<Element, InitialValue>; ref?: (element: Element | null) => void }
interface FormState { readonly errors: StateRef<FieldErrors>; readonly busy: StateRef<boolean>; readonly failure: StateRef<string>; readonly session: FormSession }
interface FormProps extends Partial<FormState> { readonly action?: FormAction; readonly content: ViewValue[] }

export const Form = defineView<FormProps>("Form", {
  intrinsic: false,
  initializers: [initializer(
    "Form(_ action, @ViewBuilder content)",
    // `Form(save) { fields }` submits; `Form { sections }` is SwiftUI's and submits nothing.
    args => typeof args.at(-1) === "function" && args.slice(0, -1).every(arg => arg === undefined || typeof arg === "function"),
    args => ({ action: args.length === 2 ? args[0] as FormAction | undefined : undefined, content: resolveBuilderInput(args.at(-1)) }),
    [actionParameter(false), viewBuilderParameter(true, "content")],
  )],
  state: () => ({ errors: State<FieldErrors>({}), busy: State(false), failure: State(""), session: { attempted: false } }),
  body: props => {
    const { action, content, errors, busy, failure, session } = props as FormProps & FormState
    if (action === undefined) {
      return viewElement("div", { "data-mun": "Form", style: { display: "flex", flexDirection: "column", alignItems: "stretch" } }, content as never)
    }
    const context = session.context ??= { errors, rules: new Map() }
    const show = (form: Element, next: FieldErrors, focus: boolean) => {
      errors.value = next
      const first = syncControls(form, next)
      if (focus) (first as HTMLElement | undefined)?.focus?.()
      return first !== undefined
    }
    const submit = async (event: Event) => {
      event.preventDefault()
      const form = event.currentTarget as Element
      if (busy.value) return
      session.attempted = true
      failure.value = ""
      if (show(form, validate(form, context), true)) return
      busy.value = true
      try {
        const returned = fieldErrorsOf(await action!())
        if (returned) show(form, returned, true)
        else session.attempted = false
      } catch (error) {
        failure.value = messageOf((error as { message?: unknown } | null)?.message) ?? "Submission failed."
      } finally {
        busy.value = false
      }
    }
    const input = (event: Event) => {
      if (session.attempted) show(event.currentTarget as Element, validate(event.currentTarget as Element, context), false)
    }
    const initial = session.initial ??= new WeakMap()
    // Snapshot once the children exist, and again for controls that appear
    // later (the first focus reaches them before any edit can).
    session.ref ??= element => {
      if (element) queueMicrotask(() => remember(element, initial))
    }
    const focus = (event: Event) => remember(event.currentTarget as Element, initial)
    const reset = (event: Event) => {
      event.preventDefault()
      const form = event.currentTarget as Element
      if (busy.value) return
      remember(form, initial)
      session.attempted = false
      failure.value = ""
      show(form, {}, false)
      restore(form, initial)
    }
    const children: ViewValue[] = [...content]
    if (failure.value) children.push(viewElement("p", { role: "alert", "data-mun-form-error": "" }, [Text(failure.value)]))
    return viewElement("form", {
      noValidate: true, "aria-busy": busy.value ? "true" : undefined,
      ref: session.ref, onSubmit: submit, onInput: input, onReset: reset, onFocusIn: focus, onKeyDown: composingEnter,
    }, children as never)
      .environment(contextKey, context)
  },
})

/**
 * Enter that commits an IME composition (Korean, Japanese, Chinese…) must not
 * submit. Chromium sends it as keyCode 229 and never submits, but some
 * IME/browser pairs send a plain Enter keydown with `isComposing` set, which
 * would trigger implicit submission. Cancelling that keydown in a text input
 * stops the submission; the composition still commits. Textareas are left alone.
 */
function composingEnter(event: Event) {
  const key = event as KeyboardEvent
  if (key.key !== "Enter" || !(key.isComposing || key.keyCode === 229)) return
  if ((key.target as Element | null)?.localName === "input") key.preventDefault()
}

interface FieldProps { readonly name: string; readonly rule: () => unknown; readonly content: ViewValue[] }

export const Field = defineView<FieldProps>("Field", {
  intrinsic: false,
  initializers: [initializer(
    "Field(_ name: String, _ rule: () -> String?, @ViewBuilder content)",
    args => args.length === 3 && typeof args[0] === "string" && typeof args[1] === "function" && typeof args[2] === "function",
    args => ({ name: args[0] as string, rule: args[1] as () => unknown, content: resolveBuilderInput(args[2]) }),
  )],
  body: ({ name, rule, content }) => {
    const context = environmentValue<FormContext>(contextKey)
    context.rules.set(name, rule)
    const message = context.errors.value[name]
    const children: ViewValue[] = [...content]
    if (message) children.push(viewElement("p", { id: errorId(name), "data-mun-field-error": "" }, [Text(message)]))
    return viewElement("div", { "data-mun-field": name }, children as never)
  },
})
