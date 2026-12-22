import { State, type StateRef } from "../state.js"
import { defineView, initializer, resolveBuilderInput } from "./initializers.js"
import { viewElement } from "./nodes.js"
import type { ModifiableViewNode, ViewNode, ViewValue } from "./types.js"

interface ContextMenuAt { readonly x: number; readonly y: number; readonly opening: number }
interface ContextMenuProps {
  readonly host: ViewValue
  readonly content: () => unknown
  readonly at?: StateRef<ContextMenuAt | null>
}

type MenuEvent = {
  readonly clientX?: number
  readonly clientY?: number
  readonly target?: unknown
  preventDefault(): void
  stopPropagation(): void
}

let openings = 0
let view: ((host: ViewValue, content: () => unknown) => ModifiableViewNode) | undefined

/** Text editing keeps the platform's own menu, as on Apple platforms. */
function editsText(target: unknown): boolean {
  const element = target as { closest?: (selector: string) => unknown } | null | undefined
  return typeof element?.closest === "function" && element.closest('input, textarea, [contenteditable]:not([contenteditable="false"])') !== null
}

// Defined on first use: modifiers.ts is evaluated while graph.ts is still loading.
function contextMenuView() {
  return view ??= defineView<ContextMenuProps>("ContextMenuHost", {
    initializers: [initializer("ContextMenuHost(host, content)", args => args.length === 2, args => ({ host: args[0] as ViewValue, content: args[1] as () => unknown }))],
    state: () => ({ at: State<ContextMenuAt | null>(null) }),
    body: ({ host, content, at }) => {
      const open = at!.value
      const children: ViewValue[] = [host]
      // The items exist only while the menu is open, so long lists pay nothing for them.
      if (open) children.push(viewElement("div", {
        "data-mun": "ContextMenu",
        role: "menu",
        "data-mun-menu-content": "",
        "data-mun-x": open.x,
        "data-mun-y": open.y,
        "data-mun-opening": open.opening,
        style: { left: `${open.x}px`, top: `${open.y}px` },
        onMunMenuClose() { at!.value = null },
        onClick(event: MenuEvent) { event.stopPropagation() },
        onContextMenu(event: MenuEvent) { event.preventDefault(); event.stopPropagation() },
      }, resolveBuilderInput(content as never)))
      return viewElement("div", {
        "data-mun": "ContextMenuHost",
        style: { display: "contents" },
        onContextMenu(event: MenuEvent) {
          if (editsText(event.target)) return
          event.preventDefault()
          event.stopPropagation()
          at!.value = { x: event.clientX ?? 0, y: event.clientY ?? 0, opening: ++openings }
        },
      }, children)
    },
  }) as unknown as (host: ViewValue, content: () => unknown) => ModifiableViewNode
}

/** `.contextMenu { }`: present the builder's Buttons, Sections, Pickers and Menus on secondary click. */
export function withContextMenu(host: ViewNode, args: readonly unknown[]): ModifiableViewNode {
  const content = args.at(-1)
  if (typeof content !== "function") throw new TypeError(".contextMenu requires a ViewBuilder of menu items")
  return contextMenuView()(host as ViewValue, content as () => unknown)
}
