// Scoped DOM accessibility grouping. This does not implement the platform's
// complete accessible-name algorithm or native screen-reader custom actions.
const interactive = 'button,input,textarea,select,a[href],area[href],summary,audio[controls],video[controls],[tabindex],[contenteditable]:not([contenteditable="false"]),[role="button"],[role="checkbox"],[role="combobox"],[role="link"],[role="listbox"],[role="menuitem"],[role="option"],[role="radio"],[role="searchbox"],[role="slider"],[role="spinbutton"],[role="switch"],[role="tab"],[role="textbox"],[role="treeitem"]'
const nativeActivation = 'button,input,textarea,select,a[href],summary,[contenteditable]:not([contenteditable="false"])'
interface OwnedAttribute { element: Element; name: string; previous: string | null; value: string }
interface AccessibilityScope {
  element: HTMLElement
  children: string
  action: string
  owned: OwnedAttribute[]
  observer: MutationObserver
  scheduled: boolean
  disposed: boolean
  keydown: (event: KeyboardEvent) => void
  keyup: (event: KeyboardEvent) => void
  spacePressed: boolean
  blur: () => void
}
const scopes = new WeakMap<Element, AccessibilityScope>()

function own(scope: AccessibilityScope, element: Element, name: string, value: string): void {
  const previous = element.getAttribute(name)
  if (previous === value) return
  scope.owned.push({ element, name, previous, value })
  element.setAttribute(name, value)
}

function restore(scope: AccessibilityScope): void {
  for (const { element, name, previous, value } of scope.owned) {
    // An authored update supersedes our temporary attribute.
    if (element.getAttribute(name) !== value) continue
    if (previous === null) element.removeAttribute(name)
    else element.setAttribute(name, previous)
  }
  scope.owned = []
}

function accessibleText(node: Node, visited = new Set<Node>()): string {
  if (visited.has(node)) return ''
  visited.add(node)
  if (node.nodeType === 3) return node.nodeValue ?? ''
  if (node.nodeType !== 1) return ''
  const element = node as Element
  if (element.getAttribute('aria-hidden') === 'true' || element.hasAttribute('hidden') || element.hasAttribute('inert')) return ''
  if (['SCRIPT', 'STYLE', 'TEMPLATE'].includes(element.tagName)) return ''
  const css = element.ownerDocument.defaultView!.getComputedStyle(element)
  if (css.display === 'none' || css.visibility === 'hidden' || css.visibility === 'collapse') return ''
  const labelled = element.getAttribute('aria-labelledby')?.trim().split(/\s+/).map(id => {
    const target = element.ownerDocument.getElementById(id)
    return target ? accessibleText(target, visited) : ''
  }).join(' ').trim()
  if (labelled) return labelled
  if (element.hasAttribute('aria-label')) return element.getAttribute('aria-label')!
  if (element.tagName === 'IMG') return element.getAttribute('alt') ?? ''
  if (element.tagName === 'BR') return ' '
  return Array.from(element.childNodes, child => accessibleText(child, visited)).join(' ')
}

function authoredName(element: Element): boolean {
  if (element.getAttribute('aria-label')?.trim()) return true
  return Boolean(element.getAttribute('aria-labelledby')?.trim().split(/\s+/).some(id => {
    const target = element.ownerDocument.getElementById(id)
    return target && accessibleText(target).trim()
  }))
}

function schedule(scope: AccessibilityScope): void {
  if (scope.scheduled || scope.disposed) return
  scope.scheduled = true
  queueMicrotask(() => {
    scope.scheduled = false
    if (!scope.disposed && scope.element.isConnected) update(scope)
  })
}

function defaultAction(scope: AccessibilityScope): boolean {
  return scope.action === 'default' || scope.action === 'activate'
}

function canActivate(scope: AccessibilityScope, event: KeyboardEvent): boolean {
  return defaultAction(scope) && event.target === scope.element
    && !scope.element.matches(nativeActivation)
    && scope.element.getAttribute('aria-disabled') !== 'true'
    && !scope.element.hasAttribute('disabled') && !scope.element.closest('[inert]')
    && !event.defaultPrevented && !event.altKey && !event.ctrlKey && !event.metaKey
}

function update(scope: AccessibilityScope): void {
  const element = scope.element
  scope.observer.disconnect()
  restore(scope)
  try {
    if (defaultAction(scope) && !element.matches(nativeActivation) && !element.querySelector(interactive)) {
      if (!element.hasAttribute('role')) own(scope, element, 'role', 'button')
      if (!element.hasAttribute('tabindex')) own(scope, element, 'tabindex', '0')
    }
    if (!['combine', 'ignore', 'contain'].includes(scope.children)) return
    // A grouping request must never replace a native control's semantics.
    if (element.matches(nativeActivation)) return
    if (!element.hasAttribute('role')) own(scope, element, 'role', 'group')
    // Keep controls and their focus/accessible names intact. Combining such a
    // group into one label would hide operable descendants from assistive tech.
    if (scope.children === 'contain' || element.querySelector(interactive)) return
    // Raw text nodes cannot be hidden individually without inserting wrappers
    // that would interfere with renderer ownership. Such content stays a group.
    if (Array.from(element.childNodes).some(child => child.nodeType === 3 && child.nodeValue?.trim())) return
    let named = authoredName(element)
    if (scope.children === 'combine' && !named) {
      const text = Array.from(element.childNodes, child => accessibleText(child)).join(' ').replace(/\s+/g, ' ').trim()
      if (text) { own(scope, element, 'aria-label', text); named = true }
    }
    // Ignoring unnamed contents would erase the only accessible information.
    if (!named) return
    for (const child of element.children) own(scope, child, 'aria-hidden', 'true')
  } finally {
    scope.observer.observe(element, {
      subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['aria-label', 'aria-labelledby', 'aria-hidden', 'alt', 'hidden', 'inert', 'tabindex', 'href', 'role', 'contenteditable', 'class', 'style'],
    })
  }
}

export function syncAccessibilityElement(element: Element, props: Record<string, unknown> | undefined): void {
  const view = element.ownerDocument.defaultView
  if (!view || !(element instanceof view.HTMLElement)) return
  const children = String(props?.['data-accessibility-children'] ?? '')
  const action = String(props?.['data-accessibility-action'] ?? '')
  if (!children && !action) { disposeAccessibilityElement(element); return }
  let scope = scopes.get(element)
  if (!scope) {
    scope = {
      element, children, action, owned: [], scheduled: false, disposed: false, spacePressed: false,
      observer: new view.MutationObserver(records => {
        // An outer group can hide this group's root. That changes exposure,
        // not our own combined name, and responding would make nested groups
        // repeatedly restore/reapply each other's temporary attributes.
        if (records.some(record => !(record.type === 'attributes' && record.target === element
          && ['aria-hidden', 'role', 'tabindex'].includes(record.attributeName!)))) schedule(scope!)
      }),
      keydown: event => {
        if (!canActivate(scope!, event) || event.repeat) return
        if (event.key === 'Enter') { event.preventDefault(); element.click() }
        else if (event.key === ' ') { event.preventDefault(); scope!.spacePressed = true }
      },
      keyup: event => {
        const pressed = scope!.spacePressed
        scope!.spacePressed = false
        if (event.key === ' ' && pressed && canActivate(scope!, event)) { event.preventDefault(); element.click() }
      },
      blur: () => { scope!.spacePressed = false },
    }
    scopes.set(element, scope)
    element.addEventListener('keydown', scope.keydown)
    element.addEventListener('keyup', scope.keyup)
    element.addEventListener('blur', scope.blur)
  }
  scope.children = children
  scope.action = action
  schedule(scope)
}

export function disposeAccessibilityElement(element: Element): void {
  const scope = scopes.get(element)
  if (!scope) return
  scope.disposed = true
  scope.observer.disconnect()
  scope.element.removeEventListener('keydown', scope.keydown)
  scope.element.removeEventListener('keyup', scope.keyup)
  scope.element.removeEventListener('blur', scope.blur)
  restore(scope)
  scopes.delete(element)
}
