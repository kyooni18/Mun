// Browser behavior shared by the browser and system-WebView targets. State and
// navigation paths remain in the core View graph; these controllers only manage
// native DOM interaction and focus.
import { menuPresenter, presentMenu } from "./menu.js"

interface Control {
  refresh(): void
  dispose(): void
}
const controls = new WeakMap<Element, Control>()
const kinds = new WeakMap<Element, string>()
const queued = new WeakMap<Element, Control>()
let radioSerial = 0

function eventElement(event: Event): Element | null {
  const target = event.target as Node | null
  return target?.nodeType === 1 ? target as Element : target?.parentElement ?? null
}

function menuController(element: Element): Control {
  const details = element as HTMLDetailsElement
  const document = details.ownerDocument
  let outsideAttached = false
  let search = ''
  let lastSearch = 0
  const summary = () => details.querySelector<HTMLElement>(':scope > summary')
  const items = () => [...details.querySelectorAll<HTMLElement>('button, a[href], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]')]
    .filter(item => item.closest('[data-mun="Menu"]') === details && !item.hasAttribute('disabled') && item.getAttribute('aria-disabled') !== 'true' && !item.closest('[hidden], [inert]'))
  const setCurrent = (item?: HTMLElement) => {
    for (const candidate of items()) candidate.tabIndex = candidate === item ? 0 : -1
  }
  const close = (restore = false) => {
    details.open = false
    refresh()
    if (restore) summary()?.focus()
  }
  const outside = (event: Event) => { if (!details.contains(event.target as Node)) close() }
  const refresh = () => {
    summary()?.setAttribute('aria-expanded', String(details.open))
    for (const item of items()) {
      if (!item.hasAttribute('role')) item.setAttribute('role', 'menuitem')
      item.tabIndex = details.open && item === document.activeElement ? 0 : -1
    }
    if (details.open && details.isConnected && !outsideAttached) {
      document.addEventListener('pointerdown', outside, true)
      outsideAttached = true
    } else if ((!details.open || !details.isConnected) && outsideAttached) {
      document.removeEventListener('pointerdown', outside, true)
      outsideAttached = false
    }
  }
  // A host with real menus shows one instead of opening the <details>.
  let presenting = false
  const presentNative = () => {
    const trigger = summary()
    const content = details.querySelector(':scope > [data-mun-menu-content]')
    // A submenu is read as part of its parent's menu.
    if (!trigger || !content || presenting || details.closest('[inert]') || details.parentElement?.closest('[data-mun-menu-content]')) return
    presenting = true
    const box = trigger.getBoundingClientRect()
    trigger.setAttribute('aria-expanded', 'true')
    void presentMenu(content, { x: box.left, y: box.bottom + 4 }).finally(() => {
      presenting = false
      trigger.setAttribute('aria-expanded', String(details.open))
    })
  }
  const keydown = (event: KeyboardEvent) => {
    if (eventElement(event)?.closest('[data-mun="Menu"]') !== details) return
    const trigger = summary()
    if (menuPresenter() && document.activeElement === trigger && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      presentNative()
      return
    }
    const choices = items()
    const active = document.activeElement as HTMLElement | null
    if (event.key === 'Escape' && details.open) {
      event.preventDefault()
      event.stopPropagation()
      close(true)
      return
    }
    if (event.key === 'Tab' && details.open) { close(true); return }
    if (active === trigger && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      details.open = true
      refresh()
      const item = event.key === 'ArrowUp' ? choices.at(-1) : choices[0]
      setCurrent(item)
      item?.focus()
      return
    }
    if (!details.open || active === trigger) return
    const index = active ? choices.indexOf(active) : -1
    let next: HTMLElement | undefined
    if (event.key === 'ArrowDown') next = choices[(index + 1) % choices.length]
    else if (event.key === 'ArrowUp') next = choices[(index - 1 + choices.length) % choices.length]
    else if (event.key === 'Home') next = choices[0]
    else if (event.key === 'End') next = choices.at(-1)
    else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && event.key !== ' ') {
      const now = Date.now()
      search = now - lastSearch > 700 ? event.key.toLocaleLowerCase() : search + event.key.toLocaleLowerCase()
      lastSearch = now
      const start = choices.slice(index + 1).concat(choices.slice(0, index + 1))
      next = start.find(item => (item.textContent ?? '').trim().toLocaleLowerCase().startsWith(search))
      if (!next && search.length > 1 && [...search].every(character => character === search[0])) {
        next = start.find(item => (item.textContent ?? '').trim().toLocaleLowerCase().startsWith(search[0]))
      }
    }
    if (next) { event.preventDefault(); setCurrent(next); next.focus() }
  }
  const click = (event: MouseEvent) => {
    const target = eventElement(event)
    if (target?.closest('[data-mun="Menu"]') !== details) return
    const trigger = summary()
    if (menuPresenter() && trigger?.contains(target)) {
      event.preventDefault()
      presentNative()
      return
    }
    const item = target.closest<HTMLElement>('button, a[href], [role="menuitem"]')
    if (item && items().includes(item) && !event.defaultPrevented) close(true)
    // The summary default action runs after this handler.
    else queueMicrotask(refresh)
  }
  const focusout = (event: FocusEvent) => {
    if (event.relatedTarget && !details.contains(event.relatedTarget as Node)) close()
  }
  details.addEventListener('toggle', refresh)
  details.addEventListener('keydown', keydown)
  details.addEventListener('click', click)
  details.addEventListener('focusout', focusout)
  return {
    refresh,
    dispose() {
      details.removeEventListener('toggle', refresh)
      details.removeEventListener('keydown', keydown)
      details.removeEventListener('click', click)
      details.removeEventListener('focusout', focusout)
      if (outsideAttached) document.removeEventListener('pointerdown', outside, true)
    },
  }
}

/**
 * The menu of `.contextMenu`, in the DOM while it is up. With a presenter the
 * element stays hidden and the host shows the menu; otherwise it is the popup.
 */
function contextMenuController(element: Element): Control {
  const menu = element as HTMLElement
  const document = menu.ownerDocument
  let shown: string | null = null
  let listening = false
  const close = () => {
    const EventClass = document.defaultView?.CustomEvent
    if (EventClass) menu.dispatchEvent(new EventClass('munmenuclose'))
  }
  const items = () => [...menu.querySelectorAll<HTMLElement>('button, input, select, summary')]
    .filter(item => !item.hasAttribute('disabled') && !item.closest('details:not([open]) > :not(summary)'))
  const outside = (event: Event) => { if (!menu.contains(event.target as Node)) close() }
  const keydown = (event: KeyboardEvent) => {
    const choices = items()
    const index = choices.indexOf(document.activeElement as HTMLElement)
    if (event.key === 'Escape') close()
    else if (event.key === 'ArrowDown') choices[(index + 1) % choices.length]?.focus()
    else if (event.key === 'ArrowUp') choices[(index <= 0 ? choices.length : index) - 1]?.focus()
    else return
    event.preventDefault()
    event.stopPropagation()
  }
  const click = (event: Event) => {
    const target = eventElement(event)
    if (target?.closest('button, input') && !target.closest('[disabled]')) queueMicrotask(close)
  }
  const listen = (on: boolean) => {
    if (on === listening) return
    listening = on
    const change = on ? 'addEventListener' : 'removeEventListener'
    document[change]('pointerdown', outside, true)
    document[change]('keydown', keydown as EventListener, true)
    menu[change]('click', click)
    document.defaultView?.[change]('blur', close)
  }
  return {
    refresh() {
      const point = { x: Number(menu.getAttribute('data-mun-x')), y: Number(menu.getAttribute('data-mun-y')) }
      const opening = menu.getAttribute('data-mun-opening')
      if (opening === shown) return
      shown = opening
      if (menuPresenter()) {
        menu.hidden = true
        void presentMenu(menu, point).finally(() => { if (menu.getAttribute('data-mun-opening') === opening) close() })
        return
      }
      // Keep the popup inside the window.
      const view = document.defaultView
      const box = menu.getBoundingClientRect()
      if (view && box.right > view.innerWidth) menu.style.left = `${Math.max(0, point.x - box.width)}px`
      if (view && box.bottom > view.innerHeight) menu.style.top = `${Math.max(0, point.y - box.height)}px`
      for (const button of menu.querySelectorAll('button')) if (!button.hasAttribute('role')) button.setAttribute('role', 'menuitem')
      listen(true)
      items()[0]?.focus({ preventScroll: true })
    },
    dispose() { listen(false) },
  }
}

function radioController(element: Element): Control {
  const name = `mun-radio-${++radioSerial}`
  const items = () => [...element.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
    .filter(item => item.closest('[data-mun="RadioGroup"]') === element)
  const refresh = () => {
    const radios = items()
    const current = radios.find(item => item.checked && !item.disabled) ?? radios.find(item => !item.disabled)
    for (const item of radios) { item.name = name; item.tabIndex = item === current ? 0 : -1 }
  }
  const keydown = (event: KeyboardEvent) => {
    if (eventElement(event)?.closest('[data-mun="RadioGroup"]') !== element) return
    const choices = items().filter(item => !item.disabled)
    const index = choices.indexOf(event.target as HTMLInputElement)
    if (index < 0) return
    let next: HTMLInputElement | undefined
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = choices[(index + 1) % choices.length]
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = choices[(index - 1 + choices.length) % choices.length]
    else if (event.key === 'Home') next = choices[0]
    else if (event.key === 'End') next = choices.at(-1)
    if (!next) return
    event.preventDefault()
    next.focus()
    next.click()
    refresh()
  }
  // Capture ensures a newly inserted radio is named before its native default
  // action, even when a click happens before the next render microtask.
  element.addEventListener('click', refresh, true)
  element.addEventListener('change', refresh)
  element.addEventListener('keydown', keydown as EventListener)
  return { refresh, dispose() {
    element.removeEventListener('click', refresh, true)
    element.removeEventListener('change', refresh)
    element.removeEventListener('keydown', keydown as EventListener)
  } }
}

function navigationController(element: Element): Control {
  let previousDepth = element.getAttribute('data-mun-navigation-depth')
  const previousFocus = new Map<number, HTMLElement>()
  const click = (event: MouseEvent) => {
    const target = eventElement(event)
    const link = target?.closest<HTMLAnchorElement>('[data-mun="NavigationLink"]')
    if (!link || link.closest('[data-mun="NavigationStack"]') !== element || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || link.hasAttribute('download') || (link.target && link.target !== '_self')) return
    const destination = link.getAttribute('data-mun-destination')
    const EventClass = element.ownerDocument.defaultView?.CustomEvent
    if (destination === null || !EventClass) return
    const navigation = new EventClass('munnavigate', { detail: { destination }, cancelable: true })
    if (!element.dispatchEvent(navigation)) {
      event.preventDefault()
      previousFocus.set(Number(element.getAttribute('data-mun-navigation-depth')), link)
    }
  }
  element.addEventListener('click', click as EventListener)
  return {
    refresh() {
      const depth = element.getAttribute('data-mun-navigation-depth')
      if (depth === previousDepth) return
      const popped = Number(depth) < Number(previousDepth)
      previousDepth = depth
      const previous = popped ? previousFocus.get(Number(depth)) : undefined
      if (previous?.isConnected && !previous.closest('[hidden], [inert]')) previous.focus()
      else element.querySelector<HTMLElement>(`:scope > [data-mun-navigation-panel="${Number(depth)}"]`)?.focus()
      for (const key of previousFocus.keys()) if (key >= Number(depth)) previousFocus.delete(key)
    },
    dispose() { element.removeEventListener('click', click as EventListener); previousFocus.clear() },
  }
}

/** Call after committed props; child inspection is deferred until they exist. */
export function syncBuiltinControls(element: Element): void {
  const kind = element.getAttribute('data-mun')
  let controller = controls.get(element)
  if (controller && (kinds.get(element) !== kind || (kind === 'NavigationStack' && !element.hasAttribute('data-mun-navigation-depth')))) {
    disposeBuiltinControls(element)
    controller = undefined
  }
  if (!controller) {
    if (kind === 'Menu' && element.localName === 'details') controller = menuController(element)
    else if (kind === 'ContextMenu') controller = contextMenuController(element)
    else if (kind === 'RadioGroup') controller = radioController(element)
    else if (kind === 'NavigationStack' && element.hasAttribute('data-mun-navigation-depth')) controller = navigationController(element)
    else return
    controls.set(element, controller)
    kinds.set(element, kind!)
  }
  if (queued.get(element) === controller) return
  queued.set(element, controller)
  queueMicrotask(() => {
    if (queued.get(element) === controller) queued.delete(element)
    if (controls.get(element) === controller && element.isConnected) controller.refresh()
  })
}

export function disposeBuiltinControls(element: Element): void {
  controls.get(element)?.dispose()
  controls.delete(element)
  kinds.delete(element)
}
