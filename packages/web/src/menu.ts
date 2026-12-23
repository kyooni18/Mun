// `Menu` and `.contextMenu` on a host that has real menus. The rendered DOM is
// the menu model: the content is ordinary Views (Button, Toggle, Picker,
// Section, Divider, Menu), and this module reads it into items for the host's
// presenter. A chosen item is looked up again in the DOM as it is then, so an
// action is never a closure captured when the menu opened. Without a presenter
// the same DOM is the menu (controls.ts).

export type MunMenuItem =
  | {
      readonly type: "item"
      readonly id: number
      readonly title: string
      readonly enabled: boolean
      /** Present for a Toggle and a Picker row. */
      readonly checked?: boolean
      readonly destructive?: boolean
      /** The `data-mun-symbol` of an icon element in the item, such as an SF Symbol name. */
      readonly symbol?: string
      /** `.help(_:)`. */
      readonly help?: string
    }
  | { readonly type: "separator" }
  | { readonly type: "header"; readonly title: string }
  | {
      readonly type: "submenu"
      readonly title: string
      readonly enabled: boolean
      readonly symbol?: string
      readonly items: readonly MunMenuItem[]
    }

export interface MunMenuRequest {
  readonly items: readonly MunMenuItem[]
  /** Where the menu's top-leading corner goes, in viewport CSS pixels. */
  readonly x: number
  readonly y: number
}

/** Shows a menu and resolves to the chosen item's `id`, or null when it is dismissed. */
export type MunMenuPresenter = (request: MunMenuRequest) => Promise<number | null>

let presenter: MunMenuPresenter | null = null

/** Installs the host's native menus; null goes back to menus drawn by the page. */
export function setMenuPresenter(next: MunMenuPresenter | null): void {
  presenter = next
}

export function menuPresenter(): MunMenuPresenter | null {
  return presenter
}

interface Choice {
  readonly element: Element
  readonly title: string
  readonly value?: string
  readonly enabled: boolean
  readonly run: () => void
}

function textOf(element: Element | null | undefined): string {
  return (element?.textContent ?? "").trimEnd()
}

function symbolOf(element: Element): string | undefined {
  return element.querySelector("[data-mun-symbol]")?.getAttribute("data-mun-symbol") ?? undefined
}

function enabled(element: Element): boolean {
  return !element.matches(":disabled") && !element.closest('[disabled], [aria-disabled="true"], [inert]')
}

/** Reads a menu's content element into items, collecting what each id would do. */
export function readMenu(content: Element): { items: MunMenuItem[]; choices: Choice[] } {
  const choices: Choice[] = []

  const read = (container: Element): MunMenuItem[] => {
    const items: MunMenuItem[] = []
    const item = (element: Element, title: string, run: () => void, extra: { checked?: boolean; value?: string } = {}) => {
      const canChoose = enabled(element)
      const help = element.getAttribute("title")
      const symbol = symbolOf(element)
      items.push({
        type: "item",
        id: choices.length,
        title,
        enabled: canChoose,
        ...(extra.checked === undefined ? {} : { checked: extra.checked }),
        ...(element.getAttribute("data-mun-role") === "destructive" ? { destructive: true } : {}),
        ...(symbol === undefined ? {} : { symbol }),
        ...(help && help !== title ? { help } : {}),
      })
      choices.push({ element, title, value: extra.value, enabled: canChoose, run })
    }
    const walk = (element: Element) => {
      for (const child of element.children) {
        const kind = child.getAttribute("data-mun")
        if (child.localName === "hr") {
          items.push({ type: "separator" })
        } else if (kind === "Menu") {
          const summary = child.querySelector(":scope > summary")
          const inner = child.querySelector(":scope > [data-mun-menu-content]")
          const title = textOf(summary)
          const symbol = summary ? symbolOf(summary) : undefined
          if (inner) items.push({ type: "submenu", title, enabled: enabled(child), ...(symbol === undefined ? {} : { symbol }), items: read(inner) })
        } else if (kind === "Section") {
          const header = textOf(child.querySelector(":scope > [data-mun-section-header]"))
          items.push({ type: "separator" })
          if (header) items.push({ type: "header", title: header })
          const rows = child.querySelector(":scope > [data-mun-section-content]")
          if (rows) walk(rows)
          items.push({ type: "separator" })
        } else if (kind === "Picker" && child.querySelector('input[type="radio"]')) {
          // An inline Picker: its rows are checked items under the Picker's name.
          const label = child.getAttribute("aria-label")
          items.push({ type: "separator" })
          if (label) items.push({ type: "header", title: label })
          for (const row of child.querySelectorAll("label")) {
            const input = row.querySelector("input")
            if (input) item(input, textOf(row), () => input.click(), { checked: input.checked, value: input.value })
          }
          items.push({ type: "separator" })
        } else if (child.localName === "select") {
          const select = child as HTMLSelectElement
          const label = select.getAttribute("aria-label")
          items.push({ type: "separator" })
          if (label) items.push({ type: "header", title: label })
          for (const option of select.options) {
            const value = option.value
            item(option, textOf(option), () => {
              select.value = value
              const EventClass = select.ownerDocument.defaultView?.Event
              if (EventClass) select.dispatchEvent(new EventClass("change", { bubbles: true }))
            }, { checked: select.value === value, value })
          }
          items.push({ type: "separator" })
        } else if (kind === "Toggle") {
          const input = child.querySelector("input")
          if (input) item(input, textOf(child), () => input.click(), { checked: input.checked })
        } else if (child.localName === "button") {
          item(child, textOf(child), () => (child as HTMLElement).click())
        } else if (child.querySelector("button,hr,select,input,details,section")) {
          walk(child)
        } else {
          // A bare Text is a line that can't be chosen.
          const title = textOf(child)
          if (title) items.push({ type: "item", id: -1, title, enabled: false })
        }
      }
    }
    walk(container)
    return tidy(items)
  }

  return { items: read(content), choices }
}

/** No leading, trailing or doubled separators. */
function tidy(items: readonly MunMenuItem[]): MunMenuItem[] {
  const result: MunMenuItem[] = []
  for (const item of items) {
    if (item.type === "separator" && (result.length === 0 || result.at(-1)!.type === "separator")) continue
    result.push(item)
  }
  if (result.at(-1)?.type === "separator") result.pop()
  return result
}

const activePresentations = new WeakMap<Document, object>()

/** Shows `content` as a native menu and performs what is chosen. */
export async function presentMenu(content: Element, point: { readonly x: number; readonly y: number }): Promise<void> {
  const present = presenter
  if (!present) return
  const document = content.ownerDocument
  const presentation = {}
  activePresentations.set(document, presentation)
  const { items, choices } = readMenu(content)
  const opening = content.getAttribute("data-mun-opening")
  try {
    const id = await present({ items, ...point })
    const wanted = id === null ? undefined : choices[id]
    if (!wanted?.enabled || !content.isConnected || !wanted.element.isConnected || presenter !== present ||
        activePresentations.get(document) !== presentation || content.getAttribute("data-mun-opening") !== opening) return
    // Match the live row so an identical title cannot redirect a choice after a keyed removal.
    readMenu(content).choices.find(choice => choice.enabled && choice.element === wanted.element &&
      choice.title === wanted.title && choice.value === wanted.value)?.run()
  } finally {
    if (activePresentations.get(document) === presentation) activePresentations.delete(document)
  }
}
