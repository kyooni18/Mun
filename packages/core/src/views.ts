import {
  ViewBuilder,
  defineBuiltinView,
  geometryView,
  initializer,
  isViewNode,
  lazyView,
  namedArguments,
  resolveBuilderInput,
  type NamedArguments,
  type ViewValue,
  type ViewBuilderClosure,
  type ModifiableViewNode,
  type ViewBuilderContent,
  type TypedViewConstructor,
  viewElement,
  viewFragment,
} from "./graph.js"
import { valueParameter, viewBuilderParameter, actionParameter, type InitializerParameter } from "./graph/initializers.js"
import { compiledCollectionContent, collectionRowMemoOf, compiledCollectionPlanOf, keyedCollectionChildKey, keyedCollectionView } from "./graph/nodes.js"
import { viewElementOwned } from "./graph/element-internal.js"
import type { MunCustomElementAttributes, MunHtmlAttributes, MunHtmlTagName } from "./html.js"
import { layoutLength } from "./layout.js"
import { requireOptionRecord, snapshotOptionRecord } from "./options.js"
import { Binding, isBinding, isStateRef, type BindingRef, type StateRef } from "./state.js"
import { snapshotStateArrayForSubscription } from "./state-internal.js"
import type { GeometryProxy } from "./graph.js"
import { arrayCheck, snapshotDataArrayValues } from "./graph/arrays.js"
import { keyedContent } from "./graph/modifiers.js"
import { cellHoldsOrder, isViewGroup, overlayLayers } from "./graph/overlay-layers.js"
import { acceptsProposal, type ProposalAxis } from "./graph/proposal.js"

export interface VStackOptions {
  readonly alignment?: "leading" | "center" | "trailing" | "stretch"
  readonly spacing?: number | string
}

export interface HStackOptions {
  readonly alignment?: "top" | "center" | "bottom" | "stretch"
  readonly spacing?: number | string
}

export interface LazyOptions {
  readonly estimatedItemSize?: number | string
  readonly overscan?: number
}

export interface LazyVStackOptions extends VStackOptions, LazyOptions {}
export interface LazyHStackOptions extends HStackOptions, LazyOptions {}

export interface ZStackOptions {
  readonly alignment?: "center" | "leading" | "trailing" | "top" | "bottom" | "topLeading" | "topTrailing" | "bottomLeading" | "bottomTrailing"
}

const textValue = valueParameter(true, "value", undefined, "string | number")
const stackContent = viewBuilderParameter(true, "content")
const genericStackContent = viewBuilderParameter(true, "content", "Content")

interface TextProps { readonly value: string | number }

interface TextCall { (value: string | number): ReturnType<typeof viewElement> }

export const Text = defineBuiltinView<TextProps>(
  "Text",
  [initializer(
    "Text(value)",
    args => args.length === 1 && (typeof args[0] === "string" || typeof args[0] === "number"),
    args => ({ value: args[0] as string | number }),
    [textValue],
  )],
  ({ value }) => viewElement("span", { style: { maxWidth: "100%", overflowWrap: "anywhere" } }, [value]),
) as TypedViewConstructor<TextProps, TextCall>

/** One Text made of styled runs: what the compiler makes of `Text + Text` and of a Text interpolated into another. */
export function joinedText(...runs: ViewValue[]): ReturnType<typeof viewElement> {
  return viewElement("span", { style: { maxWidth: "100%", overflowWrap: "anywhere" } }, runs)
}

/**
 * A stack without `spacing:` has SwiftUI's default. The custom property marks
 * it for the refinements the web adds by neighbour (web/hit-testing.ts).
 */
const defaultStackGap = "var(--mun-spacing,8px)"

function stackChildren(value: unknown): ViewValue[] {
  return ViewBuilder.buildBlock(value as ViewValue)
}

/* @__NO_SIDE_EFFECTS__ */
function stackInitializers(name: string, optionsParameter: InitializerParameter, optionKeys: readonly string[]) {
  const variadicOptions = valueParameter(true, optionsParameter.label, optionsParameter.properties, optionsParameter.type, true)
  return [
    initializer(
      "@ViewBuilder content",
      args => args.length === 1 && typeof args[0] === "function",
      args => ({ content: resolveBuilderInput(args[0]) }),
      [genericStackContent],
    ),
    initializer(
      "options, @ViewBuilder content",
      args => args.length === 2 && snapshotOptionRecord(args[0], optionKeys) !== undefined && typeof args[1] === "function",
      args => ({
        ...(args[0] === undefined ? {} : { options: requireOptionRecord(args[0], optionKeys, name) }),
        content: resolveBuilderInput(args[1]),
      }),
      [optionsParameter, genericStackContent],
    ),
    initializer(
      "options, ...children",
      args => args.length >= 1 && snapshotOptionRecord(args[0], optionKeys) !== undefined && args.slice(1).every(value => typeof value !== "function"),
      args => ({ options: requireOptionRecord(args[0], optionKeys, name), content: args.slice(1).flatMap(stackChildren) }),
      [variadicOptions],
    ),
    initializer(
      "...children",
      args => args.every(value => typeof value !== "function"),
      args => ({ content: args.flatMap(stackChildren) }),
    ),
  ]
}

/** A stack hugs its content unless a child can accept the offered width. */
const fillViewNames = new Set(["Color", "Rectangle", "Circle", "Capsule", "RoundedRectangle", "Ellipse", "UnevenRoundedRectangle"])

/** Whether a ZStack child is a fill View with no frame of its own. */
function fillsOfferedSpace(child: ViewValue): boolean {
  let node: unknown = child
  for (let depth = 0; depth < 32 && isViewNode(node) && node.kind === "modified"; depth += 1) {
    if (node.modifiers.some(modifier => modifier.name === "frame" || modifier.name === "position")) return false
    node = node.content
  }
  return isViewNode(node) && node.kind === "element" && fillViewNames.has(String(node.props?.["data-mun"]))
}

function stackWidth(content: readonly ViewValue[], axis: ProposalAxis): string {
  return content.some(child => acceptsProposal(child, "width", axis)) ? "100%" : "fit-content"
}

/**
 * A stack holding a vertically flexible child takes the offered height. The
 * percentage resolves only under a definite height (a viewport-sized host or
 * a `.frame(maxHeight: .infinity)` chain); elsewhere the stack still hugs.
 */
function stackHeight(content: readonly ViewValue[], axis: ProposalAxis): { height?: string; minHeight?: number } {
  return content.some(child => acceptsProposal(child, "height", axis)) ? { height: "100%", minHeight: 0 } : {}
}

export interface VStackProps { readonly options?: VStackOptions; readonly content: ViewValue[] }
export interface StackCall<Options> {
  (content: ViewBuilderClosure): ReturnType<typeof viewElement>
  (options: Options, content: ViewBuilderClosure): ReturnType<typeof viewElement>
  (options: Options, ...children: ViewBuilderContent[]): ReturnType<typeof viewElement>
  (...children: ViewBuilderContent[]): ReturnType<typeof viewElement>
}

export const VStack = defineBuiltinView<VStackProps>(
  "VStack",
  stackInitializers("VStack", valueParameter(false, "options", ["alignment", "spacing"], "object"), ["alignment", "spacing"]),
  ({ options = {}, content }) => viewElement("div", {
    "data-mun": "VStack",
    style: {
      display: "flex",
      flexDirection: "column",
      width: stackWidth(content, "vertical"),
      ...stackHeight(content, "vertical"),
      maxWidth: "100%",
      boxSizing: "border-box",
      alignItems: options.alignment === "leading" ? "flex-start" : options.alignment === "trailing" ? "flex-end" : options.alignment === "stretch" ? "stretch" : "center",
      gap: layoutLength(options.spacing) ?? defaultStackGap,
    },
  }, content),
  "Content: View",
) as TypedViewConstructor<VStackProps, StackCall<VStackOptions>>

export interface HStackProps { readonly options?: HStackOptions; readonly content: ViewValue[] }
export const HStack = defineBuiltinView<HStackProps>(
  "HStack",
  stackInitializers("HStack", valueParameter(false, "options", ["alignment", "spacing"], "object"), ["alignment", "spacing"]),
  ({ options = {}, content }) => viewElement("div", {
    "data-mun": "HStack",
    style: {
      display: "flex",
      flexDirection: "row",
      width: stackWidth(content, "horizontal"),
      ...stackHeight(content, "horizontal"),
      maxWidth: "100%",
      boxSizing: "border-box",
      justifyContent: "flex-start",
      alignItems: options.alignment === "top" ? "flex-start" : options.alignment === "bottom" ? "flex-end" : options.alignment === "stretch" ? "stretch" : "center",
      gap: layoutLength(options.spacing) ?? defaultStackGap,
    },
  }, content),
  "Content: View",
) as TypedViewConstructor<HStackProps, StackCall<HStackOptions>>

export interface ZStackProps { readonly options?: ZStackOptions; readonly content: ViewValue[] }
const zStackOptions = valueParameter(false, "options", ["alignment"], "object")
const zStackVariadicOptions = valueParameter(true, "options", ["alignment"], "object", true)
function zStackPlaceItems(alignment: ZStackOptions["alignment"]): string {
  switch (alignment) {
    case "leading": return "center start"
    case "trailing": return "center end"
    case "top": return "start center"
    case "bottom": return "end center"
    case "topLeading": return "start start"
    case "topTrailing": return "start end"
    case "bottomLeading": return "end start"
    case "bottomTrailing": return "end end"
    default: return "center"
  }
}

const shrinkableTrack = "minmax(0, 1fr)"

/**
 * A stack that takes the offered size proposes exactly that size to its layers,
 * like a flexible frame. An auto track would grow to the largest layer instead,
 * so content sized from a GeometryReader could never shrink again.
 */
function zStackTracks(content: readonly ViewValue[]): Record<string, string> {
  const accepts = (dimension: "width" | "height") => content.some(child => acceptsProposal(child, dimension, "overlay"))
  return {
    ...(accepts("width") ? { gridTemplateColumns: shrinkableTrack } : {}),
    ...(accepts("height") ? { gridTemplateRows: shrinkableTrack } : {}),
  }
}

function zStackCellStretch(child: ViewValue): Record<string, string> {
  // The Views of a group align in the stack, not in the group's largest View.
  if (fillsOfferedSpace(child) || isViewGroup(child)) return { placeSelf: "stretch", gridTemplateColumns: shrinkableTrack, gridTemplateRows: shrinkableTrack }
  return {
    ...(acceptsProposal(child, "width", "overlay", true) ? { justifySelf: "stretch", gridTemplateColumns: shrinkableTrack } : {}),
    ...(acceptsProposal(child, "height", "overlay", true) ? { alignSelf: "stretch", gridTemplateRows: shrinkableTrack } : {}),
  }
}

export interface WindowProps {
  readonly title: string
  readonly width?: number
  readonly height?: number
  readonly content: ViewValue[]
}

/**
 * The native window root in a page: a clipped surface of the authored size with
 * the title as its accessible name. The page supplies any window chrome.
 */
export const Window = defineBuiltinView<WindowProps>(
  "Window",
  [
    initializer(
      "_ title, width, height, @ViewBuilder content",
      args => typeof args[0] === "string" && typeof args.at(-1) === "function",
      args => ({ title: args[0] as string, width: args[1] as number | undefined, height: args[2] as number | undefined, content: resolveBuilderInput(args[3]) }),
      [valueParameter(true, undefined, undefined, "string", false, "title"), valueParameter(false, "width", undefined, "number"), valueParameter(false, "height", undefined, "number"), genericStackContent],
    ),
  ],
  ({ title, width = 640, height = 420, content }) => viewElement("div", {
    "data-mun": "Window",
    role: "group",
    "aria-label": title,
    style: {
      display: "grid",
      width: `${width}px`,
      height: `${height}px`,
      maxWidth: "100%",
      boxSizing: "border-box",
      overflow: "hidden",
      placeItems: "center",
    },
  }, content),
)

export const ZStack = defineBuiltinView<ZStackProps>(
  "ZStack",
  [
    initializer("@ViewBuilder content", args => args.length === 1 && typeof args[0] === "function", args => ({ content: resolveBuilderInput(args[0]) }), [genericStackContent]),
    initializer("options, @ViewBuilder content", args => args.length === 2 && snapshotOptionRecord(args[0], ["alignment"]) !== undefined && typeof args[1] === "function", args => ({ ...(args[0] === undefined ? {} : { options: requireOptionRecord(args[0], ["alignment"], "ZStack") }), content: resolveBuilderInput(args[1]) }), [zStackOptions, genericStackContent]),
    initializer("options, ...children", args => args.length >= 1 && snapshotOptionRecord(args[0], ["alignment"]) !== undefined && args.slice(1).every(value => typeof value !== "function"), args => ({ options: requireOptionRecord(args[0], ["alignment"], "ZStack"), content: args.slice(1).flatMap(stackChildren) }), [zStackVariadicOptions]),
    initializer("...children", args => args.every(value => typeof value !== "function"), args => ({ content: args.flatMap(stackChildren) })),
  ],
  ({ options = {}, content }) => viewElement("div", {
    "data-mun": "ZStack",
    style: {
      display: "grid",
      width: stackWidth(content, "overlay"),
      ...stackHeight(content, "overlay"),
      ...zStackTracks(content),
      maxWidth: "100%",
      boxSizing: "border-box",
      placeItems: zStackPlaceItems(options.alignment),
    },
  }, content.map(child => viewElement("div", {
    // Explicitly share a grid cell. Unpositioned grid children would create
    // successive rows, unlike SwiftUI's overlay-based ZStack sizing.
    // A Color or unframed Shape has no size of its own: its cell takes the
    // whole stack so it becomes the backdrop (`ZStack { Color.black; ... }`).
    // The cell is layout only and never a hit target: only the layer's own
    // content receives input, so `.allowsHitTesting(false)` on an upper layer
    // really lets the layers below it be clicked (as in SwiftUI).
    // A layer framed to take the offered size (`.frame(maxWidth: .infinity)`) gets a cell
    // that spans the stack on that axis, as SwiftUI proposes the stack's size to it;
    // otherwise its 100% frame resolved against a shrink-wrapped cell and drew nothing.
    // The cell joins the stack's own 3D space: a stack styled `transform-style: preserve-3d`
    // would otherwise have every layer flattened by its cell. Inheriting keeps flat stacks flat.
    // A child that is several Views (ForEach, Group, `if`) overlaps them inside its one cell.
    // Layers paint in authored order: the cell is positioned, or the Views inside it are (`overlayLayers`).
    style: { gridArea: "1 / 1", display: "grid", ...(cellHoldsOrder(child) ? { position: "relative" } : {}), transformStyle: "inherit", placeItems: zStackPlaceItems(options.alignment), pointerEvents: "none", ...zStackCellStretch(child) },
    // `--mun-hit-testing` is `none` under `.allowsHitTesting(false)`, which covers nested stacks too.
  }, [viewElement("div", { style: { display: "contents", pointerEvents: "var(--mun-hit-testing, auto)" } }, [overlayLayers(child) as ViewValue])]))),
  "Content: View",
) as TypedViewConstructor<ZStackProps, StackCall<ZStackOptions>>

export type ScrollAxis = "vertical" | "horizontal" | "both"

const scrollContent = viewBuilderParameter(true, "content")
const scrollAxisType = '"vertical" | "horizontal" | "both"'
const scrollAxis = valueParameter(false, "axis", undefined, scrollAxisType)
const scrollAxes = new Set<ScrollAxis>(["vertical", "horizontal", "both"])

function isScrollAxis(value: unknown): value is ScrollAxis {
  return typeof value === "string" && scrollAxes.has(value as ScrollAxis)
}

/** SwiftUI's `[.horizontal, .vertical]` axis set, normalized to one axis value. */
function scrollAxisSet(value: unknown): ScrollAxis | undefined {
  if (!Array.isArray(value) || value.length === 0 || !value.every(isScrollAxis)) return undefined
  const horizontal = value.some(axis => axis !== "vertical")
  const vertical = value.some(axis => axis !== "horizontal")
  return horizontal && vertical ? "both" : horizontal ? "horizontal" : "vertical"
}

export interface ScrollViewProps { readonly axis?: ScrollAxis; readonly content: ViewValue[] }
export interface ScrollViewCall {
  (content: ViewBuilderClosure): ReturnType<typeof viewElement>
  (axis: ScrollAxis, content: ViewBuilderClosure): ReturnType<typeof viewElement>
  (content: ViewBuilderContent, axis?: ScrollAxis): ReturnType<typeof viewElement>
}
export const ScrollView = defineBuiltinView<ScrollViewProps>(
  "ScrollView",
  [
    initializer(
      "ScrollView(@ViewBuilder content)",
      args => args.length === 1 && typeof args[0] === "function",
      args => ({ content: resolveBuilderInput(args[0]) }),
      [scrollContent],
    ),
    initializer(
      "ScrollView(axis, @ViewBuilder content)",
      args => args.length === 2 && isScrollAxis(args[0]) && typeof args[1] === "function",
      args => ({ axis: args[0] as ScrollAxis, content: resolveBuilderInput(args[1]) }),
      [valueParameter(true, "axis", undefined, scrollAxisType), scrollContent],
    ),
    initializer(
      "ScrollView(axes, @ViewBuilder content)",
      args => args.length === 2 && scrollAxisSet(args[0]) !== undefined && typeof args[1] === "function",
      args => ({ axis: scrollAxisSet(args[0]), content: resolveBuilderInput(args[1]) }),
      [valueParameter(true, "axes", undefined, "array"), scrollContent],
    ),
    initializer(
      "ScrollView(content, axis?)",
      args => args.length >= 1 && args.length <= 2 && typeof args[0] !== "function" && (args[1] === undefined || isScrollAxis(args[1])),
      args => ({ content: stackChildren(args[0] as ViewValue), axis: args[1] as ScrollAxis | undefined }),
      [valueParameter(true, "content"), scrollAxis],
    ),
  ],
  ({ axis = "vertical", content }) => viewElement("div", {
    "data-mun": "ScrollView",
    style: {
      // SwiftUI's ScrollView is flexible on both axes: it fills what its
      // parent offers and hugs its content only under an open proposal.
      width: "100%",
      height: "100%",
      minWidth: 0,
      minHeight: 0,
      boxSizing: "border-box",
      overflowX: axis === "horizontal" || axis === "both" ? "auto" : "hidden",
      overflowY: axis === "vertical" || axis === "both" ? "auto" : "hidden",
      WebkitOverflowScrolling: "touch",
    },
  }, content),
) as TypedViewConstructor<ScrollViewProps, ScrollViewCall>

export type SafeAreaEdge = "top" | "right" | "bottom" | "left" | "all"

const safeAreaEdges = new Set<SafeAreaEdge>(["top", "right", "bottom", "left", "all"])

function snapshotSafeAreaEdges(value: unknown): SafeAreaEdge | readonly SafeAreaEdge[] | undefined {
  if (typeof value === "string") return safeAreaEdges.has(value as SafeAreaEdge) ? value as SafeAreaEdge : undefined
  if (arrayCheck(value) !== true) return undefined
  const values = value as readonly unknown[]
  try {
    const length = Object.getOwnPropertyDescriptor(values, "length")
    if (!length || !("value" in length) || typeof length.value !== "number") return undefined
    const snapshot: SafeAreaEdge[] = []
    for (let index = 0; index < length.value; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(values, String(index))
      if (!descriptor || !("value" in descriptor) || typeof descriptor.value !== "string" || !safeAreaEdges.has(descriptor.value as SafeAreaEdge)) return undefined
      snapshot.push(descriptor.value as SafeAreaEdge)
    }
    return Object.freeze(snapshot)
  } catch {
    return undefined
  }
}

function requireSafeAreaEdges(value: unknown): SafeAreaEdge | readonly SafeAreaEdge[] {
  const snapshot = snapshotSafeAreaEdges(value)
  if (snapshot === undefined) throw new TypeError("SafeArea edges must be a data-only edge or edge array")
  return snapshot
}

function hasSafeAreaEdge(edges: SafeAreaEdge | readonly SafeAreaEdge[], edge: Exclude<SafeAreaEdge, "all">): boolean {
  return edges === "all" || (arrayCheck(edges) === true ? (edges as readonly SafeAreaEdge[]).includes("all") || (edges as readonly SafeAreaEdge[]).includes(edge) : edges === edge)
}

const safeAreaContent = viewBuilderParameter(true, "content")

export interface SafeAreaProps { readonly edges?: SafeAreaEdge | readonly SafeAreaEdge[]; readonly content: ViewValue[] }
export interface SafeAreaCall {
  (content: ViewBuilderClosure): ReturnType<typeof viewElement>
  (edges: SafeAreaEdge | readonly SafeAreaEdge[], content: ViewBuilderClosure): ReturnType<typeof viewElement>
}
export const SafeArea = defineBuiltinView<SafeAreaProps>(
  "SafeArea",
  [
    initializer(
      "SafeArea(@ViewBuilder content)",
      args => args.length === 1 && typeof args[0] === "function",
      args => ({ content: resolveBuilderInput(args[0]) }),
      [safeAreaContent],
    ),
    initializer(
      "SafeArea(edges, @ViewBuilder content)",
      args => args.length === 2 && snapshotSafeAreaEdges(args[0]) !== undefined && typeof args[1] === "function",
      args => ({ edges: requireSafeAreaEdges(args[0]), content: resolveBuilderInput(args[1]) }),
      [valueParameter(true, "edges"), safeAreaContent],
    ),
  ],
  ({ edges = "all", content }) => viewElement("div", {
    "data-mun": "SafeArea",
    style: {
      paddingTop: hasSafeAreaEdge(edges, "top") ? "env(safe-area-inset-top)" : undefined,
      paddingRight: hasSafeAreaEdge(edges, "right") ? "env(safe-area-inset-right)" : undefined,
      paddingBottom: hasSafeAreaEdge(edges, "bottom") ? "env(safe-area-inset-bottom)" : undefined,
      paddingLeft: hasSafeAreaEdge(edges, "left") ? "env(safe-area-inset-left)" : undefined,
      boxSizing: "border-box",
    },
  }, content),
) as TypedViewConstructor<SafeAreaProps, SafeAreaCall>

export interface GeometryReaderProps { readonly content: (geometry: GeometryProxy) => ViewValue }
export interface GeometryReaderCall { (content: (geometry: GeometryProxy) => ViewBuilderContent): ReturnType<typeof viewElement> }
export const GeometryReader = defineBuiltinView<GeometryReaderProps>(
  "GeometryReader",
  [initializer(
    "GeometryReader(@ViewBuilder content)",
    args => args.length === 1 && typeof args[0] === "function",
    args => ({ content: args[0] as (geometry: GeometryProxy) => ViewValue }),
    [viewBuilderParameter(true, "content")],
  )],
  ({ content }) => geometryView(content),
) as TypedViewConstructor<GeometryReaderProps, GeometryReaderCall>

export interface SpacerProps { readonly minLength?: number | string }
export interface SpacerCall { (minLength?: number | string): ReturnType<typeof viewElement> }
export const Spacer = defineBuiltinView<SpacerProps>(
  "Spacer",
  [initializer("Spacer(minLength?)", args => args.length <= 1 && typeof args[0] !== "function", args => ({ minLength: args[0] as number | string | undefined }), [valueParameter(false, "minLength")])],
  ({ minLength }) => viewElement("div", { "data-mun": "Spacer", ...(minLength === undefined ? {} : { "data-mun-min": "" }), style: { flexGrow: 1, flexShrink: 0, flexBasis: layoutLength(minLength) } }),
) as TypedViewConstructor<SpacerProps, SpacerCall>

/**
 * A hairline across the stack's cross axis: horizontal in a VStack, vertical in
 * an HStack. Stretching with a 1px minimum on both axes follows either parent
 * without knowing it; `.padding` stays clear because the line paints only the
 * content box. `--mun-separator` themes the colour.
 */
export const Divider = defineBuiltinView("Divider", [initializer("Divider()", args => args.length === 0)], () => viewElement("hr", {
  "data-mun": "Divider",
  style: {
    boxSizing: "content-box",
    alignSelf: "stretch",
    flex: "none",
    minWidth: "1px",
    minHeight: "1px",
    margin: 0,
    padding: 0,
    border: "none",
    background: "var(--mun-separator, color-mix(in srgb, CanvasText 16%, transparent))",
    backgroundClip: "content-box",
  },
}))

export const Group = defineBuiltinView<{ content: ViewValue[] }>(
  "Group",
  [
    initializer("@ViewBuilder content", args => args.length === 1 && typeof args[0] === "function", args => ({ content: resolveBuilderInput(args[0]) }), [stackContent]),
    initializer("...children", args => args.every(value => typeof value !== "function"), args => ({ content: args.flatMap(stackChildren) })),
  ],
  ({ content }) => viewFragment(content),
)

/** Construct typed raw HTML without involving a renderer or a component allow-list. */
export function Element<Tag extends MunHtmlTagName | `${string}-${string}`>(tag: Tag, content: ViewBuilderClosure): ReturnType<typeof viewElement>
export function Element<Tag extends MunHtmlTagName>(tag: Tag, props?: MunHtmlAttributes<Tag> | null, ...children: (ViewValue | ViewBuilderClosure)[]): ReturnType<typeof viewElement>
export function Element<Tag extends `${string}-${string}`>(tag: Tag, props?: MunCustomElementAttributes<Tag> | null, ...children: (ViewValue | ViewBuilderClosure)[]): ReturnType<typeof viewElement>
export function Element(tag: string, props: object | ViewBuilderClosure | null = null, ...children: (ViewValue | ViewBuilderClosure)[]): ReturnType<typeof viewElement> {
  if (typeof props === "function") {
    children.unshift(props as ViewBuilderClosure)
    props = null
  }
  // Rest arguments already belong to this element. Only builders need expansion.
  const content = children.some(child => typeof child === "function")
    ? children.flatMap(child => typeof child === "function" ? resolveBuilderInput(child) : [child])
    : children as ViewValue[]
  return viewElementOwned(tag, props as Record<string, unknown> | null, content)
}

/**
 * SwiftUI's `.destructive` and `.cancel`, plus the web-only `.submit` and
 * `.reset`. Submission is explicit: a plain Button inside a Form stays
 * `type="button"`, because HTML's implicit submit turns every icon, toggle and
 * cancel button in a form into a submit button.
 */
export type ButtonRole = "destructive" | "cancel" | "submit" | "reset"
const buttonRoles: ReadonlySet<unknown> = new Set(["destructive", "cancel", "submit", "reset"])

interface ButtonProps {
  readonly label: ViewValue[]
  readonly action: () => unknown
  readonly role?: ButtonRole
}

type ButtonAction = () => unknown
interface ButtonCustomLabelArguments {
  readonly action: ButtonAction
  readonly label: ViewBuilderClosure
}

interface ButtonRoleArguments {
  readonly role: ButtonRole | null
  readonly action?: ButtonAction
  readonly label?: ViewBuilderClosure
}

interface ButtonCall {
  (title: string | number, action: ButtonAction): ReturnType<typeof viewElement>
  (configuration: NamedArguments<ButtonCustomLabelArguments>): ReturnType<typeof viewElement>
  (title: string | number, configuration: NamedArguments<ButtonRoleArguments>, action: ButtonAction): ReturnType<typeof viewElement>
  (configuration: NamedArguments<ButtonRoleArguments>): ReturnType<typeof viewElement>
}

const titleParameter = valueParameter(true, undefined, undefined, "string | number", false, "title")
const trailingActionParameter = actionParameter(true, "action", "function", true, "action")
const labeledActionParameter = actionParameter(true, "action", "function", false, "action")
const labeledLabelParameter = viewBuilderParameter(true, "label", undefined, true, "label")
const roleParameter = valueParameter(true, "role", undefined, "string | null", false, "role")
const isButtonRole = (value: unknown): value is ButtonRole | null | undefined => value === null || value === undefined || buttonRoles.has(value)

function buttonRole(value: unknown): ButtonRole | undefined {
  if (!isButtonRole(value)) throw new TypeError(`Button role must be .destructive, .cancel, .submit or .reset, not ${String(value)}`)
  return value ?? undefined
}

const warnedDetachedRoles = new Set<string>()
function roleAction(role: ButtonRole | undefined, action: ButtonAction): (event?: Event) => unknown {
  if (role !== "submit" && role !== "reset") return action
  // The closure runs on activation (a click, or the click HTML synthesises
  // for Enter), then the browser submits or resets the owning form. The
  // form's own path therefore runs once per activation, never twice.
  return (event?: Event) => {
    const button = event?.currentTarget as { form?: unknown } | null | undefined
    if (button && "form" in button && button.form === null && !warnedDetachedRoles.has(role)) {
      warnedDetachedRoles.add(role)
      ;(globalThis as { console?: { warn?: (message: string) => void } }).console?.warn?.(
        `[Mün] Button(role: .${role}) is outside a form, so it does nothing beyond its action. Put it inside Form { } (or a <form>).`,
      )
    }
    return action()
  }
}

function buttonProps(role: ButtonRole | undefined): Record<string, unknown> {
  const type = role === "submit" || role === "reset" ? role : "button"
  return role === "destructive" || role === "cancel" ? { type, "data-mun-role": role } : { type }
}

/**
 * A Button is as flexible as its label, as in SwiftUI: a label framed with
 * `maxWidth: .infinity` (or a row with a Spacer) makes the whole button take
 * the offered width, so its hover fill and click area span it. Other labels hug.
 */
function buttonFill(label: ViewValue[]): Record<string, unknown> {
  const fills = (dimension: "width" | "height") => label.some(child => acceptsProposal(child, dimension, "overlay", false))
  const width = fills("width")
  const height = fills("height")
  return width || height ? { "data-mun": "Button", style: { ...(width ? { width: "100%" } : {}), ...(height ? { height: "100%" } : {}) } } : {}
}

export const Button = defineBuiltinView<ButtonProps>(
  "Button",
  [
    initializer(
      "Button(_ title: string | number, @Action action)",
      args => args.length === 2 && (typeof args[0] === "string" || typeof args[0] === "number") && typeof args[1] === "function",
      args => ({ label: [Text(args[0] as string | number)], action: args[1] as () => unknown }),
      [titleParameter, trailingActionParameter],
    ),
    initializer(
      "Button(@Action action, @ViewBuilder label)",
      args => args.length === 2 && typeof args[0] === "function" && typeof args[1] === "function",
      args => ({ action: args[0] as () => unknown, label: resolveBuilderInput(args[1]) }),
      [
        { ...labeledActionParameter, labelRequired: true },
        { ...labeledLabelParameter, labelRequired: true },
      ],
    ),
    initializer(
      "Button(_ title: string | number, role: ButtonRole?, @Action action)",
      args => args.length === 3 && (typeof args[0] === "string" || typeof args[0] === "number") && isButtonRole(args[1]) && typeof args[2] === "function",
      args => ({ label: [Text(args[0] as string | number)], role: buttonRole(args[1]), action: args[2] as () => unknown }),
      [titleParameter, { ...roleParameter, labelRequired: true }, trailingActionParameter],
    ),
    initializer(
      "Button(role: ButtonRole?, @Action action, @ViewBuilder label)",
      args => args.length === 3 && isButtonRole(args[0]) && typeof args[1] === "function" && typeof args[2] === "function",
      args => ({ role: buttonRole(args[0]), action: args[1] as () => unknown, label: resolveBuilderInput(args[2]) }),
      [
        { ...roleParameter, labelRequired: true },
        { ...labeledActionParameter, labelRequired: true },
        { ...labeledLabelParameter, labelRequired: true },
      ],
    ),
  ],
  ({ label, action, role }) => viewElement("button", { ...buttonProps(role), ...buttonFill(label), onClick: roleAction(role, action) }, label),
) as TypedViewConstructor<ButtonProps, ButtonCall>

type CollectionKey = string | number
type CollectionKeySelector<Item> = (item: Item, index: number) => CollectionKey
type InferredCollectionKey = CollectionKey | boolean | bigint | null | undefined

const noPrimitiveCollectionKey = Symbol("noPrimitiveCollectionKey")
const noOwnDataProperty = Symbol("noOwnDataProperty")

const warnedForEachIdentity = new Set<string>()
// Duplicate-key warnings interpolate runtime values, so the dedup set would
// otherwise grow without bound on adversarial or churning collections.
const maximumWarnedForEachIdentities = 256

function warnForEachIdentity(message: string): void {
  if (warnedForEachIdentity.has(message)) return
  if (warnedForEachIdentity.size >= maximumWarnedForEachIdentities) warnedForEachIdentity.clear()
  warnedForEachIdentity.add(message)
  const runtime = globalThis as unknown as { readonly console?: { readonly warn?: (message: string) => void } }
  runtime.console?.warn?.(`[Mün] ${message}`)
}

function deterministicIdentityPart(value: unknown, seen = new Set<object>(), depth = 0): string | undefined {
  if (depth > 8) return undefined
  if (value === null) return "null"
  if (value === undefined) return "undefined"
  if (typeof value === "string") return `string:${JSON.stringify(value)}`
  if (typeof value === "number") return `number:${Number.isNaN(value) ? "NaN" : Object.is(value, -0) ? "-0" : String(value)}`
  if (typeof value === "boolean") return `boolean:${String(value)}`
  if (typeof value === "bigint") return `bigint:${String(value)}`
  if (typeof value === "symbol") return undefined
  if (typeof value === "function") return undefined
  if (seen.has(value)) return undefined
  seen.add(value)
  try {
    if (arrayCheck(value) === true) {
      const items = value as readonly unknown[]
      const length = Object.getOwnPropertyDescriptor(items, "length")
      if (!length || !("value" in length) || !Number.isSafeInteger(length.value) || length.value < 0) return undefined
      const values: Array<string | undefined> = []
      for (let index = 0; index < length.value; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(items, String(index))
        if (descriptor && !("value" in descriptor)) return undefined
        values.push(descriptor ? deterministicIdentityPart(descriptor.value, seen, depth + 1) : "hole")
      }
      return values.some(item => item === undefined) ? undefined : `array:[${values.join(",")}]`
    }
    const prototype = Object.getPrototypeOf(value)
    if (prototype !== null && prototype !== Object.prototype) return undefined
    const descriptors = Object.getOwnPropertyDescriptors(value)
    const entries = Object.keys(descriptors).filter(key => descriptors[key].enumerable).sort().map(key => {
      const descriptor = descriptors[key]
      if (!("value" in descriptor)) return undefined
      const item = deterministicIdentityPart(descriptor.value, seen, depth + 1)
      return item === undefined ? undefined : `${JSON.stringify(key)}=${item}`
    })
    return entries.some(item => item === undefined) ? undefined : `object:{${entries.join(",")}}`
  } catch {
    return undefined
  } finally {
    seen.delete(value)
  }
}

// Frozen records with only primitive enumerable fields cannot change between
// renders. Keep their structural identity string so ForEach does not repeat
// descriptor traversal for every unchanged frame; mutable objects continue to
// use the exact uncached path above.
const primitiveIdentityCache = new WeakMap<object, string>()

function cacheablePrimitiveIdentity(value: object): boolean {
  try {
    if (!Object.isFrozen(value)) return false
    for (const key of Object.keys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key)
      if (!descriptor || !("value" in descriptor)) return false
      const item = descriptor.value
      if (item !== null && typeof item === "object") return false
      if (typeof item === "function" || typeof item === "symbol") return false
    }
    return true
  } catch {
    return false
  }
}

function primitiveCollectionKey(value: unknown): InferredCollectionKey | typeof noPrimitiveCollectionKey {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean" || typeof value === "bigint" || value === null || value === undefined) return value
  return noPrimitiveCollectionKey
}

function explicitCollectionKey(value: unknown): CollectionKey | undefined {
  return typeof value === "string" || typeof value === "number" ? value : undefined
}

function ownDataProperty(value: object, key: PropertyKey): unknown | typeof noOwnDataProperty {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    return descriptor && "value" in descriptor ? descriptor.value : noOwnDataProperty
  } catch {
    return noOwnDataProperty
  }
}

function collectionKey<Item>(item: Item, index: number, selector?: CollectionKeySelector<Item>): InferredCollectionKey {
  const selected = selector ? selector(item, index) : undefined
  const selectedKey = typeof selected === "string" || typeof selected === "number" ? selected : undefined
  if (selector && selectedKey !== undefined) return selectedKey
  if (selector) warnForEachIdentity("ForEach key selector must return a stable string or number; falling back to inferred identity.")
  const primitive = primitiveCollectionKey(item)
  if (primitive !== noPrimitiveCollectionKey) return primitive
  if (item && typeof item === "object") {
    const id = ownDataProperty(item, "id")
    const key = ownDataProperty(item, "key")
    const explicit = explicitCollectionKey(id === noOwnDataProperty ? undefined : id)
      ?? explicitCollectionKey(key === noOwnDataProperty ? undefined : key)
    if (explicit !== undefined) return explicit
    const cached = primitiveIdentityCache.get(item)
    const deterministic = cached ?? deterministicIdentityPart(item)
    if (cached === undefined && deterministic !== undefined && cacheablePrimitiveIdentity(item)) {
      primitiveIdentityCache.set(item, deterministic)
    }
    if (deterministic !== undefined) {
      warnForEachIdentity("ForEach item has no id/key; inferred identity is value-based and cannot distinguish equal duplicate objects.")
      return `object:${deterministic}`
    }
  }
  warnForEachIdentity("ForEach item has no stable identity. Provide key: item => item.id (or another stable primitive key).")
  return `unstable:${typeof item}:${index}`
}

function encodedCollectionKey(key: InferredCollectionKey): string {
  const value = typeof key === "number" && Object.is(key, -0) ? "-0" : String(key)
  const type = key === null ? "null" : typeof key
  return `${type}:${value.length}:${value}`
}

function appendKeyedCollectionChildren(children: ViewValue[], value: ViewValue, key: string): void {
  if (isViewNode(value)) {
    children.push(keyedContent(value, keyedCollectionChildKey(key, 0)))
    return
  }
  const built = ViewBuilder.buildBlock(value)
  for (let index = 0; index < built.length; index += 1) {
    const child = built[index]
    children.push(isViewNode(child) ? keyedContent(child, keyedCollectionChildKey(key, index)) : child)
  }
}

function snapshotCollectionItems(value: unknown): readonly unknown[] | undefined {
  return snapshotDataArrayValues(value)
}

function requireCollectionItems(value: unknown): readonly unknown[] {
  const snapshot = snapshotStateArrayForSubscription(value) ?? snapshotCollectionItems(value)
  if (snapshot === undefined) throw new TypeError("ForEach items must be a data-only array")
  return snapshot
}

const emptyCollectionItems = Object.freeze([]) as readonly unknown[]

interface ForEachProps<Item> {
  readonly items: readonly Item[] | StateRef<readonly Item[]>
  readonly key?: CollectionKeySelector<Item>
  readonly content: (item: Item, index: number) => ViewValue
}

function keyPathSelector(path: string): CollectionKeySelector<unknown> {
  if (path === "self") return item => item as string | number
  return item => (item as Record<string, unknown> | null | undefined)?.[path] as string | number
}

interface ForEachCall {
  <Item>(items: readonly Item[] | StateRef<readonly Item[]>, content: (item: Item, index: number) => ViewValue): ModifiableViewNode
  <Item>(items: readonly Item[] | StateRef<readonly Item[]>, key: CollectionKeySelector<Item>, content: (item: Item, index: number) => ViewValue): ModifiableViewNode
  <Item>(items: readonly Item[] | StateRef<readonly Item[]>, options: NamedArguments<{ readonly key: CollectionKeySelector<Item> }>, content: (item: Item, index: number) => ViewValue): ModifiableViewNode
  <Item>(items: readonly Item[] | StateRef<readonly Item[]>, options: NamedArguments<{ readonly id: string }>, content: (item: Item, index: number) => ViewValue): ModifiableViewNode
}

const ForEachType = defineBuiltinView<ForEachProps<unknown>>(
  "ForEach",
  [
    initializer(
      "ForEach(items, @ViewBuilder content)",
      args => args.length === 2 && typeof args[1] === "function",
      args => ({ items: args[0] as readonly unknown[] | StateRef<readonly unknown[]>, content: args[1] as (item: unknown, index: number) => ViewValue }),
      [valueParameter(true, "items", undefined, "array"), viewBuilderParameter(true, "content", "(item: Item, index: number) => View")],
    ),
    initializer(
      "ForEach(items, key: (item) => string | number, @ViewBuilder content)",
      args => args.length === 3 && typeof args[1] === "function" && typeof args[2] === "function",
      args => ({ items: args[0] as readonly unknown[] | StateRef<readonly unknown[]>, key: args[1] as CollectionKeySelector<unknown>, content: args[2] as (item: unknown, index: number) => ViewValue }),
      [
        valueParameter(true, "items", undefined, "array"),
        valueParameter(false, "key", undefined, "function", false, "key"),
        viewBuilderParameter(true, "content", "(item: Item, index: number) => View"),
      ],
    ),
    // SwiftUI `ForEach(data, id: \.name)`: the compiler lowers the key path to
    // its member name (`\.self` to "self").
    initializer(
      "ForEach(items, id: keyPath, @ViewBuilder content)",
      args => args.length === 3 && typeof args[1] === "string" && typeof args[2] === "function",
      args => ({ items: args[0] as readonly unknown[] | StateRef<readonly unknown[]>, key: keyPathSelector(args[1] as string), content: args[2] as (item: unknown, index: number) => ViewValue }),
      [
        valueParameter(true, "items", undefined, "array"),
        valueParameter(true, "id", undefined, "string", false, "id"),
        viewBuilderParameter(true, "content", "(item: Item, index: number) => View"),
      ],
    ),
  ],
  ({ items, key, content }) => {
    const stateSource = isStateRef(items) ? items as StateRef<readonly unknown[]> : undefined
    const source = stateSource ?? items
    const collection = stateSource ? emptyCollectionItems : requireCollectionItems(items)
    const compiled = compiledCollectionPlanOf(content)
    const selector = (compiled?.evaluateKey ?? key) as CollectionKeySelector<unknown> | undefined
    return keyedCollectionView(
      collection,
      source,
      (item, index) => {
        const rawKey = collectionKey(item, index, selector)
        return { identity: encodedCollectionKey(rawKey), display: String(rawKey) }
      },
      (item, index, entryKey) => {
        const children: ViewValue[] = []
        appendKeyedCollectionChildren(children, content(item, index), entryKey)
        return children.length === 1 ? children[0] : viewFragment(children)
      },
      {
        indexIndependent: false,
        compiled,
        ...collectionRowMemoOf(content),
        ...(stateSource ? { readItems: () => requireCollectionItems(stateSource.value) } : {}),
        onDuplicateKey: display => warnForEachIdentity(`ForEach contains duplicate key "${display}"; state identity is ambiguous.`),
      },
    )
  },
  "Item",
)

/** A keyed collection View that also accepts a State-backed collection directly. */
export const ForEach = /* @__PURE__ */ Object.assign(ForEachType as unknown as ForEachCall & typeof ForEachType, {
  /** A positional, text-only list for JavaScript callers without a compiler. */
  text(
    items: readonly (string | number)[] | StateRef<readonly (string | number)[]>,
    tag: "span" | "div" | "p" | "li" = "span",
  ): ModifiableViewNode {
    if (!["span", "div", "p", "li"].includes(tag)) throw new TypeError("Unsupported ForEach.text tag")
    const key = (_item: unknown, index: number) => index
    const text = (item: unknown) => {
      if (typeof item !== "string" && typeof item !== "number") throw new TypeError("ForEach.text requires strings or numbers")
      return item
    }
    const content = compiledCollectionContent((item: unknown) => Element(tag, null, text(item)), {
      kind: "flat-text-host", indexIndependent: false, keyIsIndex: true, evaluateKey: key,
      hostType: tag, staticProps: null, evaluateText: text,
      evaluate: item => ({ type: tag, props: null, text: text(item) }),
    })
    return ForEachType(items, key, content)
  },
})

export interface SectionProps { readonly title?: string; readonly content: ViewValue[]; readonly header?: ViewValue[]; readonly footer?: ViewValue[] }

/**
 * SwiftUI `Section`: an optional header, the rows, an optional footer. Each part is its own
 * element so a grouped `Form` can draw the rows as a card with the header and footer outside it.
 */
export const Section = defineBuiltinView<SectionProps>(
  "Section",
  [
    initializer("@ViewBuilder content", args => args.length === 1 && typeof args[0] === "function", args => ({ content: resolveBuilderInput(args[0]) }), [stackContent]),
    initializer("title, @ViewBuilder content", args => args.length === 2 && typeof args[0] === "string" && typeof args[1] === "function", args => ({ title: args[0] as string, content: resolveBuilderInput(args[1]) }), [valueParameter(true, "title", undefined, "string"), stackContent]),
    // `Section { rows } header: { … } footer: { … }`; a missing part is `undefined`.
    initializer(
      "@ViewBuilder content, header:, footer:",
      args => args.length === 3 && typeof args[0] === "function" && (args[1] === undefined || typeof args[1] === "function") && (args[2] === undefined || typeof args[2] === "function"),
      args => ({
        content: resolveBuilderInput(args[0]),
        header: args[1] === undefined ? undefined : resolveBuilderInput(args[1]),
        footer: args[2] === undefined ? undefined : resolveBuilderInput(args[2]),
      }),
      [stackContent, viewBuilderParameter(false, "header"), viewBuilderParameter(false, "footer")],
    ),
  ],
  // Rows are a vertical run, like List: bare Text rows are inline spans and
  // would otherwise flow side by side on one line.
  ({ title, content, header, footer }) => {
    const column = { display: "flex", flexDirection: "column", alignItems: "stretch" }
    const head = header ?? (title === undefined ? undefined : [Text(title)])
    return viewElement("section", { "data-mun": "Section", style: column }, [
      ...(head === undefined ? [] : [viewElement("div", { "data-mun-section-header": "", style: column }, head)]),
      viewElement("div", { "data-mun-section-content": "", style: column }, content),
      ...(footer === undefined ? [] : [viewElement("div", { "data-mun-section-footer": "", style: column }, footer)]),
    ])
  },
)

export interface LabeledContentProps { readonly title: string; readonly content: ViewValue[] }

/** SwiftUI `LabeledContent`: a title on the leading edge, its content or value trailing. */
export const LabeledContent = defineBuiltinView<LabeledContentProps>(
  "LabeledContent",
  [
    initializer("LabeledContent(title, @ViewBuilder content)", args => args.length === 2 && typeof args[0] === "string" && typeof args[1] === "function", args => ({ title: args[0] as string, content: resolveBuilderInput(args[1]) }), [valueParameter(true, "title", undefined, "string"), stackContent]),
    initializer("LabeledContent(title, value:)", args => args.length === 2 && typeof args[0] === "string" && typeof args[1] === "string", args => ({ title: args[0] as string, content: [Text(args[1] as string)] }), [valueParameter(true, "title", undefined, "string"), valueParameter(true, "value", undefined, "string", false, "value")]),
  ],
  ({ title, content }) => viewElement("div", { "data-mun": "LabeledContent", style: { display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: "12px" } }, [
    viewElement("span", { "data-mun-labeled-content-label": "" }, [Text(title)]),
    viewElement("div", { "data-mun-labeled-content-value": "", style: { display: "flex", flexDirection: "column", alignItems: "flex-end", flex: "1 1 0%", minWidth: 0 } }, content),
  ]),
)

export const List = defineBuiltinView<{ content: ViewValue[] }>(
  "List",
  [
    initializer("@ViewBuilder content", args => args.length === 1 && typeof args[0] === "function", args => ({ content: resolveBuilderInput(args[0]) }), [stackContent]),
    // SwiftUI `List(data) { item in … }` and `List(data, id: \.key) { item in … }`
    // are rows from a ForEach over the data.
    initializer(
      "List(data, @ViewBuilder rowContent)",
      args => args.length === 2 && typeof args[1] === "function" && (isStateRef(args[0]) || arrayCheck(args[0]) === true),
      args => ({ content: [ForEach(args[0] as readonly unknown[], args[1] as (item: unknown, index: number) => ViewValue)] }),
      [valueParameter(true, "data", undefined, "array"), viewBuilderParameter(true, "rowContent", "(item: Item, index: number) => View")],
    ),
    initializer(
      "List(data, id: keyPath, @ViewBuilder rowContent)",
      args => args.length === 3 && typeof args[1] === "string" && typeof args[2] === "function" && (isStateRef(args[0]) || arrayCheck(args[0]) === true),
      args => ({ content: [ForEach(args[0] as readonly unknown[], namedArguments({ id: args[1] as string }), args[2] as (item: unknown, index: number) => ViewValue)] }),
      [
        valueParameter(true, "data", undefined, "array"),
        valueParameter(true, "id", undefined, "string", false, "id"),
        viewBuilderParameter(true, "rowContent", "(item: Item, index: number) => View"),
      ],
    ),
    initializer("...children", args => args.every(value => typeof value !== "function"), args => ({ content: args.flatMap(stackChildren) })),
  ],
  ({ content }) => viewElement("ul", { "data-mun": "List", style: { listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", alignItems: "stretch" } }, content),
)

function lazyStyle(options: LazyOptions): Record<string, string | undefined> {
  const estimated = layoutLength(normalizedLazyEstimate(options.estimatedItemSize)) ?? "44px"
  return { contentVisibility: "auto", containIntrinsicSize: `auto ${estimated}` }
}

function normalizedLazyEstimate(value: number | string | undefined): number | string | undefined {
  return typeof value === "number" ? Number.isFinite(value) && value > 0 ? value : undefined : value
}

function normalizedLazyOverscan(value: number | undefined): number | undefined {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

function lazyData(options: LazyOptions, axis: "vertical" | "horizontal"): Record<string, unknown> {
  return {
    "data-mun-lazy": axis,
    "data-mun-lazy-estimate": normalizedLazyEstimate(options.estimatedItemSize),
    "data-mun-lazy-overscan": normalizedLazyOverscan(options.overscan),
    style: lazyStyle(options),
  }
}

export interface LazyVStackProps { readonly options?: LazyVStackOptions; readonly content: ViewValue[] }
export interface LazyHStackProps { readonly options?: LazyHStackOptions; readonly content: ViewValue[] }

export const LazyVStack = defineBuiltinView<LazyVStackProps>(
  "LazyVStack",
  stackInitializers("LazyVStack", valueParameter(false, "options", ["alignment", "spacing", "estimatedItemSize", "overscan"], "object"), ["alignment", "spacing", "estimatedItemSize", "overscan"]),
  ({ options = {}, content }) => lazyView("LazyVStack", "vertical", {
    "data-mun": "LazyVStack",
    ...lazyData(options, "vertical"),
    style: {
      display: "flex",
      flexDirection: "column",
      width: "100%",
      boxSizing: "border-box",
      alignItems: options.alignment === "leading" ? "flex-start" : options.alignment === "trailing" ? "flex-end" : options.alignment === "stretch" ? "stretch" : "center",
      gap: layoutLength(options.spacing) ?? defaultStackGap,
      ...lazyStyle(options),
    },
  }, content),
  "Content: View",
) as TypedViewConstructor<LazyVStackProps, StackCall<LazyVStackOptions>>

export const LazyHStack = defineBuiltinView<LazyHStackProps>(
  "LazyHStack",
  stackInitializers("LazyHStack", valueParameter(false, "options", ["alignment", "spacing", "estimatedItemSize", "overscan"], "object"), ["alignment", "spacing", "estimatedItemSize", "overscan"]),
  ({ options = {}, content }) => lazyView("LazyHStack", "horizontal", {
    "data-mun": "LazyHStack",
    ...lazyData(options, "horizontal"),
    style: {
      display: "flex",
      flexDirection: "row",
      width: "100%",
      boxSizing: "border-box",
      alignItems: options.alignment === "top" ? "flex-start" : options.alignment === "bottom" ? "flex-end" : options.alignment === "stretch" ? "stretch" : "center",
      gap: layoutLength(options.spacing) ?? defaultStackGap,
      ...lazyStyle(options),
    },
  }, content),
  "Content: View",
) as TypedViewConstructor<LazyHStackProps, StackCall<LazyHStackOptions>>

export function BindingValue<T>(state: StateRef<T> | BindingRef<T>): BindingRef<T> {
  if (isBinding(state)) return state
  if (isStateRef(state)) return Binding(state)
  return state as BindingRef<T>
}
