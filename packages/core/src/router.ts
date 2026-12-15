import { defineView, initializer } from "./graph/initializers.js"
import { State } from "./state.js"
import { afterNextCommit } from "./commit-hooks.js"
import { Element, Text } from "./views.js"
import type { ViewValue } from "./graph/types.js"

/**
 * Web router: a NavigationStack-like path stack driven by the History API.
 *
 * Route patterns use `:name` for string segments and `:name<int>` for integer
 * segments. Parameters are decoded before content runs, and a segment that
 * fails to decode makes the route not match. The current location is one
 * State, so a View that reads it re-renders on navigation, back and forward.
 * SSR sets the location for the duration of one synchronous render
 * (`renderToHTML(app, { url })`), so the server and hydrating client resolve
 * the same route from the same URL.
 */

type ParamType<T extends string> = T extends "int" ? number : string
type ParamOf<S extends string> =
  S extends `:${infer Name}<${infer T}>` ? { [K in Name]: ParamType<T> }
  : S extends `:${infer Name}` ? { [K in Name]: string }
  : {}
type Merge<T> = { [K in keyof T]: T[K] }
export type RouteParams<P extends string> = Merge<
  P extends `${infer Head}/${infer Rest}` ? ParamOf<Head> & RouteParams<Rest> : ParamOf<P>
>

export interface RouteOptions<P extends string = string> {
  /**
   * Runs before navigation to this route commits. The current route stays on
   * screen (and the URL unchanged) until the promise settles; a rejection
   * still navigates, so content shows its own error. The resolved value is
   * passed to content as its second argument. A later navigation aborts
   * `signal`. Loaders do not run for SSR or the first client render.
   */
  readonly load?: (params: RouteParams<P>, signal: AbortSignal) => unknown
  /**
   * Milliseconds navigation waits for `load` before committing without its
   * data, as if it had failed. The load keeps running (it may still fill a
   * cache); a later navigation still aborts it.
   */
  readonly timeout?: number
  /**
   * Nested routes, matched against the rest of the path after this route's
   * pattern. This route's content then receives the matched child's View as
   * its third argument and renders it where the child belongs; the layout
   * keeps its nodes and State while only the child changes. A child receives
   * the parent's params merged with its own. Use `Route("", ...)` as the index.
   */
  readonly children?: readonly RouteDefinition<any>[]
}

export interface RouteDefinition<P extends string = string> {
  readonly pattern: P
  match(path: string): RouteParams<P> | null
  href(params: RouteParams<P>): string
  readonly content: (params: RouteParams<P>, data?: unknown, child?: ViewValue) => ViewValue
  readonly load?: RouteOptions<P>["load"]
  readonly timeout?: number
  readonly children?: readonly RouteDefinition<any>[]
  /** Match the leading segments of `parts`; returns params and how many were consumed. */
  matchPrefix(parts: readonly string[]): { params: Record<string, string | number>; consumed: number } | null
}

interface Segment { literal?: string; name?: string; type?: "int" | "string" }

function parsePattern(pattern: string): Segment[] {
  return pattern.split("/").filter(Boolean).map(part => {
    const param = /^:([A-Za-z_$][\w$]*)(?:<(int|string)>)?$/.exec(part)
    if (param) return { name: param[1], type: (param[2] ?? "string") as "int" | "string" }
    if (part.startsWith(":")) throw new SyntaxError(`Invalid route segment "${part}" in "${pattern}"`)
    return { literal: part }
  })
}

function pathnameOf(url: string): string {
  const cut = url.search(/[?#]/)
  const path = cut < 0 ? url : url.slice(0, cut)
  return path.startsWith("/") ? path : `/${path}`
}

export function Route<P extends string>(pattern: P, content: (params: RouteParams<P>, data?: unknown, child?: ViewValue) => ViewValue, options: RouteOptions<P> = {}): RouteDefinition<P> {
  const segments = parsePattern(pattern)
  if (options.load !== undefined && typeof options.load !== "function") throw new TypeError(`Route "${pattern}": load must be a function`)
  if (options.timeout !== undefined && !(options.timeout >= 0)) throw new RangeError(`Route "${pattern}": timeout must be a non-negative number of milliseconds`)
  if (options.children !== undefined && !Array.isArray(options.children)) throw new TypeError(`Route "${pattern}": children must be an array of Route`)
  const matchPrefix = (parts: readonly string[]) => {
    if (parts.length < segments.length) return null
    const params: Record<string, string | number> = {}
    for (let i = 0; i < segments.length; i++) {
      const segment = segments[i]!
      let part: string
      try { part = decodeURIComponent(parts[i]!) } catch { return null }
      if (segment.literal !== undefined) {
        if (segment.literal !== part) return null
      } else if (segment.type === "int") {
        const value = Number(part)
        if (!/^-?\d+$/.test(part) || !Number.isSafeInteger(value)) return null
        params[segment.name!] = value
      } else {
        params[segment.name!] = part
      }
    }
    return { params, consumed: segments.length }
  }
  const route: RouteDefinition<P> = Object.freeze({
    pattern,
    content,
    ...(options.load ? { load: options.load } : {}),
    ...(options.timeout !== undefined ? { timeout: options.timeout } : {}),
    ...(options.children ? { children: Object.freeze([...options.children]) } : {}),
    matchPrefix,
    match(url: string) {
      const chain = resolveRoutes([route], pathnameOf(url).split("/").filter(Boolean))
      return chain ? chain.at(-1)!.params as RouteParams<P> : null
    },
    href(params: RouteParams<P>) {
      const values = params as Record<string, unknown>
      return "/" + segments.map(segment => segment.literal ?? encodeURIComponent(String(values[segment.name!]))).join("/")
    },
  })
  return route
}

interface MatchedRoute { route: RouteDefinition<any>; params: Record<string, string | number> }

/** The matched route chain, outermost first, with params merged downward. */
function resolveRoutes(routes: readonly RouteDefinition<any>[], parts: readonly string[], inherited: Record<string, string | number> = {}): MatchedRoute[] | null {
  for (const route of routes) {
    const prefix = route.matchPrefix(parts)
    if (!prefix) continue
    const params = { ...inherited, ...prefix.params }
    const rest = parts.slice(prefix.consumed)
    if (!route.children) {
      if (rest.length === 0) return [{ route, params }]
      continue
    }
    const inner = resolveRoutes(route.children, rest, params)
    if (inner) return [{ route, params }, ...inner]
  }
  return null
}

const location = State("/")
let listening = false

function browserWindow(): (Window & typeof globalThis) | undefined {
  return typeof window !== "undefined" && typeof window.history?.pushState === "function" ? window : undefined
}

// Base path: the app's URLs live under it, routes never see it. Set it with
// setRouterBase, or it is read from the page's <base href> on first use.
let routerBase: string | undefined

function normalizeBase(path: string): string {
  const trimmed = path.replace(/\/+$/, "")
  return trimmed === "" ? "" : trimmed.startsWith("/") ? trimmed : `/${trimmed}`
}

/** Serve the app's routes under `path` (e.g. "/app"). Call before rendering, on server and client alike. */
export function setRouterBase(path: string): void {
  routerBase = normalizeBase(path)
}

/** The base path in effect: set explicitly, else from <base href>, else "". */
export function routerBasePath(): string {
  if (routerBase !== undefined) return routerBase
  const doc = browserWindow()?.document
  const base = doc?.querySelector?.("base[href]")
  if (!doc || !base) return ""
  return routerBase = normalizeBase(new URL(base.getAttribute("href")!, doc.baseURI).pathname)
}

/** A full URL under the base → the app-relative URL routes match ("/" when it is the base itself). */
function stripBase(url: string): string {
  const base = routerBasePath()
  if (!base || !url.startsWith(base)) return url
  const rest = url.slice(base.length)
  if (rest === "" || /^[?#]/.test(rest)) return `/${rest}`
  return rest.startsWith("/") ? rest : url
}

/** An app-relative URL → the URL to put in history and hrefs. */
export function routeHref(to: string): string {
  const base = routerBasePath()
  return base && to.startsWith("/") ? (to === "/" ? `${base}/` : base + to) : to
}

function currentURL(win: Window): string {
  return stripBase(win.location.pathname + win.location.search + win.location.hash)
}

// Scroll restoration. Each history entry gets a key in history.state; the
// window's scroll is saved under the entry being left and restored when it
// is shown again. New entries start at their #hash target or the top.
const scrollStorageKey = "mun:router:scroll"
let entryKey = ""
let nextEntry = 0
let positions: Record<string, [number, number]> | undefined

function scrollPositions(win: Window): Record<string, [number, number]> {
  if (positions) return positions
  try { positions = JSON.parse(win.sessionStorage.getItem(scrollStorageKey) ?? "{}") } catch { positions = {} }
  return positions ??= {}
}

function newEntryKey(): string {
  nextEntry += 1
  return `${Date.now().toString(36)}.${nextEntry}`
}

function keyOf(state: unknown): string | undefined {
  const key = state && typeof state === "object" ? (state as { munKey?: unknown }).munKey : undefined
  return typeof key === "string" ? key : undefined
}

function saveScroll(win: Window): void {
  if (!entryKey) return
  const saved = scrollPositions(win)
  saved[entryKey] = [win.scrollX, win.scrollY]
  try { win.sessionStorage.setItem(scrollStorageKey, JSON.stringify(saved)) } catch {}
}

/** Scroll once the committed route is in the document (or soon, if nothing renders). */
function scrollAfterCommit(win: Window, target: () => void): void {
  let done = false
  const run = () => { if (!done) { done = true; target() } }
  afterNextCommit(run)
  win.setTimeout(run, 100)
}

function scrollToEntry(win: Window, url: string, key: string): void {
  scrollAfterCommit(win, () => {
    const saved = scrollPositions(win)[key]
    if (saved) { win.scrollTo(saved[0], saved[1]); return }
    const hash = url.includes("#") ? decodeURIComponent(url.slice(url.indexOf("#") + 1)) : ""
    const anchor = hash ? win.document.getElementById(hash) : null
    if (anchor) anchor.scrollIntoView()
    else win.scrollTo(0, 0)
  })
}

function ensureListening(): void {
  const win = browserWindow()
  if (!win || listening) return
  listening = true
  try { win.history.scrollRestoration = "manual" } catch {}
  entryKey = keyOf(win.history.state) ?? newEntryKey()
  if (!keyOf(win.history.state)) win.history.replaceState({ ...(win.history.state ?? {}), munKey: entryKey }, "", win.location.href)
  location.value = currentURL(win)
  // Back/forward has already changed the URL; the rendered route still waits
  // for a loader, as with navigate().
  win.addEventListener("popstate", event => {
    const url = currentURL(win)
    saveScroll(win)
    const key = keyOf(event.state) ?? newEntryKey()
    entryKey = key
    commitNavigation(url, () => {
      scrollToEntry(win, url, key)
      location.value = url
    })
  })
}

/** The current URL (path, query and hash). Reading it subscribes the reading View. */
export function currentLocation(): string {
  ensureListening()
  return location.value
}

// Routes of the rendered routers, by pattern, so navigation can find a loader
// before anything renders. Re-rendering a router overwrites its entries.
const knownRoutes = new Map<string, RouteDefinition<any>>()
const routesOf = () => [...knownRoutes.values()]
const pending = State<string | null>(null)
let pendingController: AbortController | undefined
let loaded: { url: string; data: Map<RouteDefinition<any>, unknown> } | undefined

/** Commit `apply` now, or after the target route's loader settles. */
function commitNavigation(url: string, apply: () => void): void {
  pendingController?.abort()
  pendingController = undefined
  const chain = resolveRoutes(routesOf(), pathnameOf(url).split("/").filter(Boolean)) ?? []
  const loading = chain.filter(entry => entry.route.load)
  if (loading.length === 0) {
    pending.value = null
    apply()
    return
  }
  const controller = new AbortController()
  pendingController = controller
  pending.value = url
  // Every loader on the chain runs in parallel; a rejection yields undefined
  // for that route only.
  const settle = (entry: MatchedRoute) => {
    const loaded = Promise.resolve().then(() => entry.route.load!(entry.params as never, controller.signal))
    const timeout = entry.route.timeout
    if (timeout === undefined) return loaded
    let timer: ReturnType<typeof setTimeout> | undefined
    const expired = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("route load timed out")), timeout) })
    return Promise.race([loaded, expired]).finally(() => clearTimeout(timer))
  }
  Promise.all(loading.map(entry => settle(entry)
    .then(value => [entry.route, value] as const, () => [entry.route, undefined] as const)))
    .then(results => {
      if (controller.signal.aborted) return
      pendingController = undefined
      loaded = { url: pathnameOf(url), data: new Map(results) }
      pending.value = null
      apply()
    })
}

/** The URL a navigation is loading, or null. Reading it subscribes the reading View. */
export function pendingLocation(): string | null {
  return pending.value
}

/**
 * Push (or replace) a history entry and render the matching route. When the
 * route has a loader, both wait until it settles.
 */
export function navigate(to: string, options: { replace?: boolean } = {}): void {
  const win = browserWindow()
  if (win) ensureListening()
  commitNavigation(to, () => {
    if (win) {
      if (options.replace) {
        win.history.replaceState({ munKey: entryKey }, "", routeHref(to))
      } else {
        saveScroll(win)
        entryKey = newEntryKey()
        win.history.pushState({ munKey: entryKey }, "", routeHref(to))
        scrollToEntry(win, to, entryKey)
      }
      location.value = currentURL(win)
    } else {
      location.value = to
    }
  })
}

/**
 * Run `render` with the router location fixed to `url`. Used by SSR so one
 * synchronous render resolves routes from the requested URL; the previous
 * location is restored afterwards.
 */
export function withRouterLocation<T>(url: string, render: () => T): T {
  const previous = location.value
  location.value = stripBase(url)
  try { return render() } finally { location.value = previous }
}

interface RouterProps { routes: readonly RouteDefinition<any>[]; fallback?: (path: string) => ViewValue }

/**
 * Renders the first route that matches the current location, or `fallback`.
 * `NavigationRouter([Route("/", () => Home()), Route("/users/:id<int>", p => User(id: p.id))])`
 */
export const NavigationRouter = defineView<RouterProps>("NavigationRouter", {
  intrinsic: false,
  initializers: [initializer(
    "NavigationRouter(_ routes: [Route], fallback: ((String) -> View)?)",
    args => Array.isArray(args[0]),
    args => {
      const fallback = args[1] && typeof args[1] === "object" && !Array.isArray(args[1]) ? (args[1] as { fallback?: unknown }).fallback : args[1]
      return { routes: args[0] as RouteDefinition<any>[], fallback: typeof fallback === "function" ? fallback as RouterProps["fallback"] : undefined }
    },
  )],
  dependencies: () => [location],
  body: props => {
    const path = currentLocation()
    for (const route of props.routes) knownRoutes.set(route.pattern, route)
    const chain = resolveRoutes(props.routes, pathnameOf(path).split("/").filter(Boolean))
    if (chain) {
      const data = loaded?.url === pathnameOf(path) ? loaded.data : undefined
      let child: ViewValue | undefined
      for (let i = chain.length - 1; i >= 0; i--) {
        const { route, params } = chain[i]!
        child = route.content(params as never, data?.get(route), child)
      }
      return child!
    }
    return props.fallback ? props.fallback(path) : Element("p", { "data-mun-route": "unmatched" }, () => [Text(`No route for ${pathnameOf(path)}`)])
  },
})

function modifiedClick(event: MouseEvent): boolean {
  return event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
}

/** Links that open elsewhere, download, or leave the origin keep browser behavior. */
function leavesPage(to: string, attributes: Record<string, unknown>): boolean {
  const target = attributes.target
  if (typeof target === "string" && target !== "" && target.toLowerCase() !== "_self") return true
  if (attributes.download !== undefined && attributes.download !== false) return true
  const win = browserWindow()
  if (!win) return false
  try { return new URL(to, win.location.href).origin !== win.location.origin } catch { return true }
}

/** An `<a href>` that navigates in place; modified clicks keep browser behavior. */
export function RouteLink(label: string, to: string, attributes: Record<string, unknown> = {}) {
  return Element("a", {
    ...attributes,
    href: routeHref(to),
    onClick: (event: MouseEvent) => {
      if (modifiedClick(event) || leavesPage(to, attributes)) return
      event.preventDefault()
      navigate(to)
    },
  } as never, () => [Text(label)])
}
