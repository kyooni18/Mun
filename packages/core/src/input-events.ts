import { State, type StateRef } from "./state.js"
import { viewElement, viewHost } from "./graph/nodes.js"
import type { ModifiableViewNode, ViewNode } from "./graph/types.js"

export type KeyPressPhase = "down" | "repeat" | "up"
export interface HoverPhase {
  readonly isActive: boolean
  readonly location: { readonly x: number; readonly y: number }
}

/** `KeyboardEvent.key` → SwiftUI `KeyEquivalent` name; other keys keep their character. */
const keyEquivalents: Readonly<Record<string, string>> = {
  ArrowUp: "upArrow", ArrowDown: "downArrow", ArrowLeft: "leftArrow", ArrowRight: "rightArrow",
  Enter: "return", " ": "space", Tab: "tab", Escape: "escape", Backspace: "delete", Delete: "deleteForward",
  Home: "home", End: "end", PageUp: "pageUp", PageDown: "pageDown",
}

interface KeyCell {
  key: string
  phases: readonly KeyPressPhase[]
  action: () => unknown
  host?: Element
  readonly ref: (element: unknown) => void
}

interface HoverCell {
  action: (phase: HoverPhase) => unknown
  location: HoverPhase["location"]
  release?: () => void
  readonly ref: (element: unknown) => void
}

const keyCells = new WeakMap<StateRef<number>, KeyCell>()
const hoverCells = new WeakMap<StateRef<number>, HoverCell>()
/** One listener pair per document, so exactly one mounted handler takes a key. */
const mountedKeys = new WeakMap<Document, Set<KeyCell>>()

/** Whether the focused control itself uses the key, so no `.onKeyPress` may see it. */
function controlUses(event: KeyboardEvent, name: string): boolean {
  const target = event.composedPath()[0] as Partial<HTMLElement> & { readonly type?: string } | undefined
  if (typeof target?.closest !== "function") return false
  const role = target.getAttribute!("role")
  const arrows = name.endsWith("Arrow") || name === "home" || name === "end"
  if (target.localName === "input") {
    if (target.type === "radio" || target.type === "range") return arrows || name === "space" || name.startsWith("page")
    if (target.type === "checkbox" || target.type === "button" || target.type === "submit" || target.type === "reset") return name === "space" || name === "return"
    return true
  }
  if (target.localName === "textarea" || target.localName === "select" || target.isContentEditable || role === "textbox") return true
  if (arrows && target.closest('[role="radiogroup"],[role="listbox"],[role="menu"],[role="tablist"],[role="slider"],[role="spinbutton"]')) return true
  return (name === "space" || name === "return") && target.closest('button,a[href],summary,[role="button"],[role="switch"],[role="checkbox"],[role="link"]') !== null
}

/** Innermost first, then document order. */
function handlerOrder(a: KeyCell, b: KeyCell): number {
  const position = a.host!.compareDocumentPosition(b.host!)
  if (position & 16) return 1 // a contains b
  if (position & 8) return -1 // b contains a
  return position & 4 ? -1 : 1
}

function dispatchKey(event: KeyboardEvent, handlers: ReadonlySet<KeyCell>): void {
  if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return
  const name = keyEquivalents[event.key] ?? event.key
  const phase: KeyPressPhase = event.type === "keyup" ? "up" : event.repeat ? "repeat" : "down"
  const matching = [...handlers].filter(cell => cell.key === name && cell.phases.includes(phase) && !cell.host!.closest("[inert],[aria-disabled=true]"))
  if (matching.length === 0 || controlUses(event, name)) return
  event.preventDefault()
  matching.sort(handlerOrder)[0].action()
}

function mountKey(cell: KeyCell, host: Element): void {
  const owner = host.ownerDocument
  let handlers = mountedKeys.get(owner)
  if (!handlers) {
    const mounted = handlers = new Set<KeyCell>()
    mountedKeys.set(owner, mounted)
    const listener = (event: Event): void => dispatchKey(event as KeyboardEvent, mounted)
    owner.addEventListener("keydown", listener)
    owner.addEventListener("keyup", listener)
  }
  cell.host = host
  handlers.add(cell)
}

function unmountKey(cell: KeyCell): void {
  if (cell.host) mountedKeys.get(cell.host.ownerDocument)?.delete(cell)
  cell.host = undefined
}

const keyPressHost = Object.freeze({ name: "KeyPress" })
const defaultPhases: readonly KeyPressPhase[] = ["down", "repeat"]

/** `.onKeyPress`: a layout-neutral host that registers its handler while mounted. */
export function keyPressView(content: ViewNode, key: string, action: () => unknown, phases: KeyPressPhase | readonly KeyPressPhase[] = defaultPhases): ModifiableViewNode {
  return viewHost("KeyPress", keyPressHost, { content, key, action, phases: typeof phases === "string" ? [phases] : phases }, props => {
    const storage = props.cell as StateRef<number>
    let cell = keyCells.get(storage)
    if (!cell) {
      const created: KeyCell = cell = {
        key: "", phases: [], action: () => undefined,
        ref(element) { if (element) mountKey(created, element as Element); else unmountKey(created) },
      }
      keyCells.set(storage, created)
    }
    cell.key = props.key as string
    cell.phases = props.phases as readonly KeyPressPhase[]
    cell.action = props.action as () => unknown
    return viewElement("div", { "data-mun": "KeyPress", style: { display: "contents" }, ref: cell.ref }, [props.content as ViewNode])
  }, () => ({ cell: State(0) }))
}

/** The hosts of chained modifiers have no box; the first descendant with one is the View. */
function contentBox(host: Element): Element {
  let element = host
  while (element.firstElementChild && element.ownerDocument.defaultView?.getComputedStyle(element).display === "contents") element = element.firstElementChild
  return element
}

function mountHover(cell: HoverCell, host: Element): void {
  const move = (event: Event): void => {
    const pointer = event as PointerEvent
    if (pointer.pointerType === "touch") return
    const bounds = contentBox(host).getBoundingClientRect()
    cell.location = { x: pointer.clientX - bounds.left, y: pointer.clientY - bounds.top }
    cell.action({ isActive: true, location: cell.location })
  }
  const leave = (event: Event): void => {
    if ((event as PointerEvent).pointerType !== "touch") cell.action({ isActive: false, location: cell.location })
  }
  host.addEventListener("pointermove", move)
  host.addEventListener("pointerleave", leave)
  cell.release = () => {
    host.removeEventListener("pointermove", move)
    host.removeEventListener("pointerleave", leave)
  }
}

const hoverHost = Object.freeze({ name: "ContinuousHover" })

/** `.onContinuousHover`: reports the pointer in the content's own coordinates. */
export function continuousHoverView(content: ViewNode, action: (phase: HoverPhase) => unknown): ModifiableViewNode {
  return viewHost("ContinuousHover", hoverHost, { content, action }, props => {
    const storage = props.cell as StateRef<number>
    let cell = hoverCells.get(storage)
    if (!cell) {
      const created: HoverCell = cell = {
        action: () => undefined,
        location: { x: 0, y: 0 },
        ref(element) {
          created.release?.()
          created.release = undefined
          if (element) mountHover(created, element as Element)
        },
      }
      hoverCells.set(storage, created)
    }
    cell.action = props.action as (phase: HoverPhase) => unknown
    return viewElement("div", { "data-mun": "ContinuousHover", style: { display: "contents" }, ref: cell.ref }, [props.content as ViewNode])
  }, () => ({ cell: State(0) }))
}
