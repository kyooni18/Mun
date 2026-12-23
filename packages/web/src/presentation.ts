interface PresentationEntry {
  readonly element: HTMLElement
  readonly restoreFocus: Element | null
  readonly kind: "modal" | "popover"
  readonly cleanup: () => void
}

interface PresentationState {
  readonly entries: PresentationEntry[]
  bodyOverflow?: string
}

const presentationStates = new WeakMap<Document, PresentationState>()
const presentationEntries = new WeakMap<HTMLElement, PresentationEntry>()

function stateFor(document: Document): PresentationState {
  let state = presentationStates.get(document)
  if (!state) {
    state = { entries: [] }
    presentationStates.set(document, state)
  }
  return state
}

function focusElement(element: Element | null): void {
  if (!element || !element.isConnected) return
  const focus = (element as HTMLElement).focus
  if (typeof focus !== "function") return
  try { focus.call(element, { preventScroll: true }) } catch {
    try { focus.call(element) } catch { /* best effort */ }
  }
}

function focusableElements(element: HTMLElement): HTMLElement[] {
  return [...element.querySelectorAll<HTMLElement>(
    'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),iframe,[tabindex]:not([tabindex="-1"])',
  )].filter(candidate => candidate.isConnected && candidate.getAttribute("aria-hidden") !== "true"
    && !(candidate.hasAttribute("data-mun-implicit") && cancelButton(element) !== candidate))
}

/** Buttons belonging to this dialog itself, not to one presented inside it. */
function ownButtons(element: HTMLElement, selector: string): HTMLButtonElement[] {
  return [...element.querySelectorAll<HTMLButtonElement>(selector)].filter(button => button.closest("dialog") === element)
}

/** `.keyboardShortcut(.cancelAction)` or `Button(role: .cancel)`; an explicit one wins over the implicit one. */
function cancelButton(element: HTMLElement): HTMLButtonElement | undefined {
  const buttons = ownButtons(element, 'button[data-mun-action="cancel"],button[data-mun-role="cancel"]')
  return buttons.find(button => !button.hasAttribute("data-mun-implicit")) ?? buttons[0]
}

/** `.keyboardShortcut(.defaultAction)`, else an alert's first button without a role. */
function defaultButton(element: HTMLElement): HTMLButtonElement | undefined {
  return ownButtons(element, 'button[data-mun-action="default"]')[0]
    ?? (element.getAttribute("data-mun") === "Alert" ? ownButtons(element, '[data-mun="AlertActions"]>button:not([data-mun-role])')[0] : undefined)
}

/** Where focus starts in an alert: its field, else the button Return should press, never a destructive one. */
function preferredAlertFocus(element: HTMLElement): HTMLElement | undefined {
  return element.querySelector<HTMLElement>("[autofocus]")
    ?? element.querySelector<HTMLInputElement>('input:not([disabled]):not([type="checkbox"]):not([type="radio"]):not([type="button"]),textarea:not([disabled])')
    ?? defaultButton(element)
    ?? cancelButton(element)
}

/** A click on the dimmed area around the dialog, not on its own padding. */
function isOutside(element: HTMLElement, event: MouseEvent): boolean {
  if (event.target !== element) return false
  const box = element.getBoundingClientRect()
  if (box.width === 0 && box.height === 0) return true
  return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom
}

/** A sheet has no title argument, so its first heading names it for assistive technology. */
function nameSheet(element: HTMLElement): void {
  if (element.getAttribute("data-mun") !== "Sheet" || element.hasAttribute("aria-label") || element.hasAttribute("aria-labelledby")) return
  const heading = element.querySelector<HTMLElement>('h1,h2,h3,h4,h5,h6,[role="heading"]')
  if (!heading) return
  if (!heading.id) heading.id = `mun-sheet-title-${++sheetTitles}`
  element.setAttribute("aria-labelledby", heading.id)
}
let sheetTitles = 0

function isComposing(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229
}

function closePresentationElement(element: HTMLElement, kind: "modal" | "popover"): void {
  if (kind === "modal") {
    const close = (element as HTMLDialogElement).close
    if (typeof close === "function") {
      try { close.call(element) } catch { disposeWebPresentation(element) }
    } else {
      element.removeAttribute("open")
      disposeWebPresentation(element)
    }
    return
  }
  const hide = (element as HTMLElement & { hidePopover?: () => void }).hidePopover
  if (typeof hide === "function") {
    try { hide.call(element) } catch { disposeWebPresentation(element) }
  } else {
    disposeWebPresentation(element)
  }
}

function syncScrollLock(document: Document, state: PresentationState): void {
  const body = document.body
  if (!body) return
  const hasModal = state.entries.some(entry => entry.kind === "modal")
  if (hasModal) {
    if (state.bodyOverflow === undefined) state.bodyOverflow = body.style.overflow
    body.style.overflow = "hidden"
  } else if (state.bodyOverflow !== undefined) {
    body.style.overflow = state.bodyOverflow
    state.bodyOverflow = undefined
  }
}

export function activateWebPresentation(element: HTMLElement): void {
  if (presentationEntries.has(element)) return
  const document = element.ownerDocument
  const state = stateFor(document)
  const kind = element.getAttribute("data-mun-presentation") === "popover" ? "popover" : "modal"
  const restoreFocus = document.activeElement && document.activeElement !== document.body ? document.activeElement : null
  const isAlert = element.getAttribute("data-mun") === "Alert"
  const onPointer = (event: Event) => {
    // Alerts wait for a button or Escape; so does a sheet that offers Cancel.
    if (kind !== "modal" || isAlert || !isOutside(element, event as MouseEvent)) return
    if (!cancelButton(element)) closePresentationElement(element, kind)
  }
  // Bubbling, so a control inside (a TextField's onSubmit) can take Return first.
  const onReturn = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.defaultPrevented || event.repeat || isComposing(event)) return
    if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return
    const target = event.target as HTMLElement
    if (target.closest?.("dialog") !== element) return
    // A focused button or link keeps its own activation.
    if (target.closest?.('button,a[href],textarea,select,[contenteditable="true"]')) return
    const button = defaultButton(element)
    if (!button) return
    event.preventDefault()
    if (!button.disabled) button.click()
  }
  const onClose = () => disposeWebPresentation(element)
  const onToggle = (event: Event) => {
    const toggle = event as Event & { newState?: string }
    if (toggle.newState === "closed") disposeWebPresentation(element)
  }
  const onKeydown = (event: KeyboardEvent) => {
    const current = stateFor(document).entries.at(-1)
    if (current?.element !== element) return
    if (event.key === "Escape") {
      if (isComposing(event)) return
      event.preventDefault()
      const cancel = kind === "modal" ? cancelButton(element) : undefined
      if (cancel) cancel.click()
      else closePresentationElement(element, kind)
      return
    }
    if (event.key !== "Tab" || kind !== "modal") return
    const focusable = focusableElements(element)
    if (focusable.length === 0) {
      event.preventDefault()
      focusElement(element)
      return
    }
    const activeIndex = focusable.indexOf(document.activeElement as HTMLElement)
    const nextIndex = event.shiftKey
      ? (activeIndex <= 0 ? focusable.length - 1 : activeIndex - 1)
      : (activeIndex < 0 || activeIndex === focusable.length - 1 ? 0 : activeIndex + 1)
    if (activeIndex < 0 || (event.shiftKey && activeIndex === 0) || (!event.shiftKey && activeIndex === focusable.length - 1)) {
      event.preventDefault()
      focusElement(focusable[nextIndex])
    }
  }
  element.addEventListener("click", onPointer)
  element.addEventListener("keydown", onReturn)
  element.addEventListener("close", onClose, { once: true })
  element.addEventListener("toggle", onToggle, { once: true })
  document.addEventListener("keydown", onKeydown, true)
  const entry: PresentationEntry = {
    element,
    restoreFocus,
    kind,
    cleanup: () => {
      element.removeEventListener("click", onPointer)
      element.removeEventListener("keydown", onReturn)
      element.removeEventListener("close", onClose)
      element.removeEventListener("toggle", onToggle)
      document.removeEventListener("keydown", onKeydown, true)
    },
  }
  presentationEntries.set(element, entry)
  state.entries.push(entry)
  syncScrollLock(document, state)

  if (kind === "modal") {
    nameSheet(element)
    const dialog = element as HTMLDialogElement
    if (!dialog.open) {
      try {
        if (typeof dialog.showModal === "function") dialog.showModal()
        else dialog.setAttribute("open", "")
      } catch {
        dialog.setAttribute("open", "")
      }
    }
  } else {
    const popover = element as HTMLElement & { showPopover?: () => void }
    if (!element.hasAttribute("popover")) element.setAttribute("popover", "auto")
    try { popover.showPopover?.() } catch { /* unsupported/synthetic document */ }
  }

  // showModal() focuses the first control in tree order, so an alert's
  // preference is applied afterwards.
  const preferred = isAlert ? preferredAlertFocus(element) : undefined
  if (preferred) {
    focusElement(preferred)
    if (preferred.localName === "input") (preferred as HTMLInputElement).select?.()
  } else if (kind === "modal" && !element.contains(document.activeElement)) {
    const first = focusableElements(element)[0]
    if (first) focusElement(first)
    else {
      if (!element.hasAttribute("tabindex")) element.setAttribute("tabindex", "-1")
      focusElement(element)
    }
  }
}

export function disposeWebPresentation(element: HTMLElement): void {
  const entry = presentationEntries.get(element)
  if (!entry) return
  presentationEntries.delete(element)
  entry.cleanup()
  // A binding that turns false removes the element while it is still an open
  // modal. Everything outside an open modal is inert, so focus could not be
  // returned to the opener and was dropped on <body>. Leave the top layer first.
  if (entry.kind === "modal" && (element as HTMLDialogElement).open && typeof (element as HTMLDialogElement).close === "function") {
    try { (element as HTMLDialogElement).close() } catch { /* detached or synthetic document */ }
  }
  const document = element.ownerDocument
  const state = stateFor(document)
  const index = state.entries.indexOf(entry)
  const wasTop = index === state.entries.length - 1
  if (index >= 0) state.entries.splice(index, 1)
  syncScrollLock(document, state)
  if (wasTop) {
    const nextTop = state.entries.at(-1)
    // One dialog over another gives focus back to what opened it, not to the start of the one below.
    const opener = entry.restoreFocus
    focusElement(nextTop && !(opener?.isConnected && nextTop.element.contains(opener)) ? nextTop.element : opener)
  }
  if (state.entries.length === 0 && state.bodyOverflow === undefined) presentationStates.delete(document)
}

export function activePresentationCount(document: Document): number {
  return presentationStates.get(document)?.entries.length ?? 0
}
