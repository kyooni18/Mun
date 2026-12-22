import {
  defineView,
  initializer,
  initializerKinds,
  resolveBuilderInput,
  type ModifiableViewNode,
  type TypedViewConstructor,
  type ViewBuilderClosure,
  type ViewValue,
  viewElement,
  viewFragment,
} from "./graph.js"
import { alertDialog, sheetDialog } from "./graph/presentation-dialogs.js"
import { isBinding, type BindingRef } from "./state.js"
import { Text } from "./views.js"

export type NavigationDestinations = Readonly<Record<string, ViewBuilderClosure>>
export interface NavigationStackProps {
  readonly content: ViewValue[]
  readonly path?: BindingRef<string[]>
  readonly destinations?: NavigationDestinations
}
interface NavigationStackCall {
  (content: ViewBuilderClosure): ModifiableViewNode
  (path: BindingRef<string[]>, destinations: NavigationDestinations, content: ViewBuilderClosure): ModifiableViewNode
}

function navigationDestinations(value: unknown): NavigationDestinations | undefined {
  if (!value || typeof value !== "object") return undefined
  try {
    const prototype = Object.getPrototypeOf(value)
    if (prototype !== Object.prototype && prototype !== null) return undefined
    const entries = Object.entries(Object.getOwnPropertyDescriptors(value))
    if (entries.some(([key, descriptor]) => !key || !("value" in descriptor) || typeof descriptor.value !== "function")) return undefined
    return Object.freeze(Object.fromEntries(entries.map(([key, descriptor]) => [key, descriptor.value])))
  } catch { return undefined }
}

export const NavigationStack = defineView<NavigationStackProps>("NavigationStack", {
  initializers: [
    initializer("NavigationStack(@ViewBuilder content)", args => args.length === 1 && typeof args[0] === "function", args => ({ content: resolveBuilderInput(args[0]) }), [initializerKinds.viewBuilder(true, "content")]),
    initializer("NavigationStack(path, destinations, @ViewBuilder content)", args => args.length === 3 && isBinding(args[0]) && navigationDestinations(args[1]) !== undefined && typeof args[2] === "function", args => ({ path: args[0] as BindingRef<string[]>, destinations: navigationDestinations(args[1])!, content: resolveBuilderInput(args[2]) }), [initializerKinds.binding(true, "path", "array"), initializerKinds.value(true, "destinations", undefined, "object"), initializerKinds.viewBuilder(true, "content")]),
  ],
  body: ({ content, path, destinations }) => {
    if (!path || !destinations) return viewElement("main", { "data-mun": "NavigationStack" }, content)
    const routes = path.value
    if (!Array.isArray(routes) || routes.some(route => typeof route !== "string" || !Object.hasOwn(destinations, route))) throw new TypeError("NavigationStack path must contain registered destination names")
    const depth = routes.length
    const panel = (children: ViewValue[], index: number, route: string) => viewElement("section", {
      "data-mun-navigation-panel": String(index),
      "aria-label": route || "Root",
      tabIndex: -1,
      hidden: index !== depth,
      inert: index !== depth,
    }, children).keyed(`${index}:${route}`)
    return viewElement("main", {
      "data-mun": "NavigationStack",
      "data-mun-navigation-depth": String(depth),
      onMunNavigate(event: { detail?: { destination?: string }; preventDefault(): void; stopPropagation(): void }) {
        const destination = event.detail?.destination
        // Unknown destinations retain normal anchor behavior. A route must be
        // explicitly registered before this stack intercepts navigation.
        if (typeof destination !== "string" || !Object.hasOwn(destinations, destination)) return
        event.preventDefault()
        event.stopPropagation()
        path.value = [...path.value, destination]
      },
    }, [
      viewElement("nav", { "aria-label": "Navigation", hidden: depth === 0 }, [
        viewElement("button", { type: "button", "data-mun-navigation-back": "", onClick() { path.value = path.value.slice(0, -1) } }, ["Back"]),
      ]).keyed("navigation"),
      panel(content, 0, ""),
      ...routes.map((route, index) => panel(resolveBuilderInput(destinations[route]), index + 1, route)),
    ])
  },
}) as TypedViewConstructor<NavigationStackProps, NavigationStackCall>

export interface NavigationLinkProps { readonly destination: string; readonly label: ViewValue[] }
interface NavigationLinkCall {
  (destination: string, label: string): ModifiableViewNode
  (destination: string, label: ViewBuilderClosure): ModifiableViewNode
}
export const NavigationLink = defineView<NavigationLinkProps>("NavigationLink", {
  initializers: [
    initializer("NavigationLink(destination, label)", args => args.length === 2 && typeof args[0] === "string" && typeof args[1] === "string", args => ({ destination: args[0] as string, label: [Text(args[1] as string)] }), [initializerKinds.value(true, "destination", undefined, "string"), initializerKinds.value(true, "label", undefined, "string")]),
    initializer("NavigationLink(destination, @ViewBuilder label)", args => args.length === 2 && typeof args[0] === "string" && typeof args[1] === "function", args => ({ destination: args[0] as string, label: resolveBuilderInput(args[1]) }), [initializerKinds.value(true, "destination", undefined, "string"), initializerKinds.viewBuilder(true, "label")]),
  ],
  body: ({ destination, label }) => viewElement("a", { href: destination, "data-mun": "NavigationLink", "data-mun-destination": destination }, label),
}) as TypedViewConstructor<NavigationLinkProps, NavigationLinkCall>

export interface SheetProps { readonly isPresented: BindingRef<boolean>; readonly content: ViewValue[] }
interface SheetCall { (isPresented: BindingRef<boolean>, content: ViewBuilderClosure): ModifiableViewNode }
export const Sheet = defineView<SheetProps>("Sheet", {
  initializers: [initializer("Sheet(isPresented, @ViewBuilder content)", args => args.length === 2 && isBinding(args[0]) && typeof args[1] === "function", args => ({ isPresented: args[0] as BindingRef<boolean>, content: resolveBuilderInput(args[1]) }), [initializerKinds.binding(true, "isPresented", "boolean"), initializerKinds.viewBuilder(true, "content")])],
  body: ({ isPresented, content }) => sheetDialog(isPresented, content),
}) as TypedViewConstructor<SheetProps, SheetCall>

export interface AlertProps { readonly isPresented: BindingRef<boolean>; readonly title: string; readonly message?: string }
interface AlertCall { (isPresented: BindingRef<boolean>, title: string, message?: string): ModifiableViewNode }
export const Alert = defineView<AlertProps>("Alert", {
  initializers: [initializer("Alert(isPresented, title, message?)", args => args.length >= 2 && args.length <= 3 && isBinding(args[0]) && typeof args[1] === "string" && (args[2] === undefined || typeof args[2] === "string"), args => ({ isPresented: args[0] as BindingRef<boolean>, title: args[1] as string, message: args[2] as string | undefined }), [initializerKinds.binding(true, "isPresented", "boolean"), initializerKinds.value(true, "title", undefined, "string"), initializerKinds.value(false, "message", undefined, "string")])],
  body: ({ isPresented, title, message }) => alertDialog(isPresented, title, message),
}) as TypedViewConstructor<AlertProps, AlertCall>

export interface MenuProps { readonly label: string | ViewValue[]; readonly content: ViewValue[] }
interface MenuCall {
  (label: string, content: ViewBuilderClosure): ModifiableViewNode
  (content: ViewBuilderClosure, label: ViewBuilderClosure): ModifiableViewNode
}
export const Menu = defineView<MenuProps>("Menu", {
  initializers: [
    initializer("Menu(label, @ViewBuilder content)", args => args.length === 2 && typeof args[0] === "string" && typeof args[1] === "function", args => ({ label: args[0] as string, content: resolveBuilderInput(args[1]) }), [initializerKinds.value(true, "label", undefined, "string"), initializerKinds.viewBuilder(true, "content")]),
    initializer("Menu(@ViewBuilder content, @ViewBuilder label)", args => args.length === 2 && typeof args[0] === "function" && typeof args[1] === "function", args => ({ content: resolveBuilderInput(args[0]), label: resolveBuilderInput(args[1]) }), [initializerKinds.viewBuilder(true, "content"), initializerKinds.viewBuilder(true, "label")]),
  ],
  body: ({ label, content }) => {
    const title = typeof label === "string" ? label : undefined
    return viewElement("details", { "data-mun": "Menu" }, [
      viewElement("summary", { "aria-haspopup": "menu", "aria-expanded": false, ...(title === undefined ? { "data-mun-menu-label": "" } : {}) }, title === undefined ? label as ViewValue[] : [Text(title)]),
      viewElement("div", { role: "menu", "data-mun-menu-content": "", ...(title === undefined ? {} : { "aria-label": title }) }, content),
    ])
  },
}) as TypedViewConstructor<MenuProps, MenuCall>
