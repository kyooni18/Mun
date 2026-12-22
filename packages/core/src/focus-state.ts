import { State, type BindingRef, type StateRef } from "./state.js"
import { viewHost } from "./graph/nodes.js"
import type { ModifiableViewNode, ViewNode } from "./graph/types.js"

/**
 * `.focused(_:)`, `.focused(_:equals:)` and `.onExitCommand` on the web. Both attach to the
 * content's own element (no wrapper), so modifiers written after them keep their box.
 */

interface FocusCell {
  binding: BindingRef<unknown>
  equals: unknown
  element?: Element
  /** Whether focus was last asked for; only a change of the value moves focus. */
  applied: boolean
  readonly ref: (element: unknown) => void | (() => void)
}

interface ExitCell {
  action: () => unknown
  readonly ref: (element: unknown) => void | (() => void)
}

const focusCells = new WeakMap<StateRef<number>, FocusCell>()
const exitCells = new WeakMap<StateRef<number>, ExitCell>()
const focusable = 'input:not([type="hidden"]),textarea,select,button,a[href],[tabindex],[contenteditable="true"],[contenteditable="plaintext-only"]'
/** Inputs whose text a Mac selects when focus is moved to them from code. */
const textInputs = /^(?:text|search|email|url|tel|password|number)$/

const matches = (cell: FocusCell): boolean => cell.equals === undefined ? cell.binding.value === true : cell.binding.value === cell.equals
const emptyValue = (cell: FocusCell): false | null => cell.equals === undefined ? false : null

function holdsFocus(element: Element): boolean {
  const active = element.ownerDocument.activeElement
  return active !== null && element.contains(active)
}

function takeFocus(cell: FocusCell, retry: boolean): void {
  const element = cell.element!
  if (holdsFocus(element)) return
  const control = (element.matches(focusable) ? element : element.querySelector(focusable) ?? element) as HTMLElement
  control.focus?.()
  if (holdsFocus(element)) {
    const input = control as HTMLInputElement
    if (input.localName === "input" && textInputs.test(input.type)) input.select()
    return
  }
  // Not focusable yet (a dialog that has not opened); one more try, then the state says so.
  if (retry) requestAnimationFrame(() => { if (cell.element?.isConnected && matches(cell)) takeFocus(cell, false) })
  else {
    cell.applied = false
    cell.binding.value = emptyValue(cell)
  }
}

function syncFocus(cell: FocusCell): void {
  const element = cell.element
  if (!element?.isConnected) return
  const wanted = matches(cell)
  if (wanted === cell.applied) return
  cell.applied = wanted
  if (wanted) takeFocus(cell, true)
  // Another case value names another View, which takes the focus itself.
  else if ((cell.binding.value === false || cell.binding.value == null) && holdsFocus(element)) (element.ownerDocument.activeElement as HTMLElement).blur()
}

function mountFocus(cell: FocusCell, element: Element): () => void {
  cell.element = element
  cell.applied = false
  const gained = (): void => {
    cell.applied = true
    if (!matches(cell)) cell.binding.value = cell.equals === undefined ? true : cell.equals
  }
  const lost = (event: Event): void => {
    const next = (event as FocusEvent).relatedTarget as Node | null
    if (next && element.contains(next)) return
    // Read after the DOM settles: a removed element is a View going away, and a window that stops
    // being key keeps its focused element.
    queueMicrotask(() => {
      if (!element.isConnected || holdsFocus(element)) return
      cell.applied = false
      if (matches(cell)) cell.binding.value = emptyValue(cell)
    })
  }
  element.addEventListener("focusin", gained)
  element.addEventListener("focusout", lost)
  queueMicrotask(() => syncFocus(cell))
  return () => {
    element.removeEventListener("focusin", gained)
    element.removeEventListener("focusout", lost)
    if (cell.element === element) cell.element = undefined
  }
}

const focusHost = Object.freeze({ name: "Focused" })

export function focusedView(content: ViewNode, binding: BindingRef<unknown>, equals?: unknown): ModifiableViewNode {
  return viewHost("Focused", focusHost, { content, binding, equals }, props => {
    const storage = props.cell as StateRef<number>
    let cell = focusCells.get(storage)
    if (!cell) {
      const created: FocusCell = cell = {
        binding: props.binding as BindingRef<unknown>,
        equals: props.equals,
        applied: false,
        ref(element) { if (element) return mountFocus(created, element as Element) },
      }
      focusCells.set(storage, created)
    }
    cell.binding = props.binding as BindingRef<unknown>
    cell.equals = props.equals
    // Reading the value here re-renders this host when it changes.
    void cell.binding.value
    const current = cell
    if (current.element) queueMicrotask(() => syncFocus(current))
    return (props.content as ModifiableViewNode).elementRef(current.ref)
  }, () => ({ cell: State(0) }))
}

const exitHost = Object.freeze({ name: "ExitCommand" })

/** `.onExitCommand`: Escape while the focus is inside. The innermost View takes it. */
export function exitCommandView(content: ViewNode, action: () => unknown): ModifiableViewNode {
  return viewHost("ExitCommand", exitHost, { content, action }, props => {
    const storage = props.cell as StateRef<number>
    let cell = exitCells.get(storage)
    if (!cell) {
      const created: ExitCell = cell = {
        action: () => undefined,
        ref(element) {
          if (!element) return
          const target = element as Element
          const listener = (event: Event): void => {
            const key = event as KeyboardEvent
            if (key.key !== "Escape" || key.defaultPrevented || key.isComposing || key.keyCode === 229 || key.metaKey || key.ctrlKey || key.altKey || key.shiftKey) return
            key.preventDefault()
            key.stopPropagation()
            created.action()
          }
          target.addEventListener("keydown", listener)
          return () => target.removeEventListener("keydown", listener)
        },
      }
      exitCells.set(storage, created)
    }
    cell.action = props.action as () => unknown
    return (props.content as ModifiableViewNode).elementRef(cell.ref)
  }, () => ({ cell: State(0) }))
}
