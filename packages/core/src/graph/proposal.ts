import { isViewNode } from "./nodes.js"
import type { ViewValue } from "./types.js"

export type ProposalAxis = "horizontal" | "vertical" | "overlay"

/** Views that always size to their content, on both axes. */
const hugging = ["Text", "Button", "Toggle", "Image", "Divider", "ProgressView", "Circle", "Capsule", "Rectangle", "RoundedRectangle"]

const blockElements = new Set(["main", "div", "section", "article", "header", "footer", "nav", "aside", "form", "ul", "ol", "table", "p", "h1", "h2", "h3", "h4", "h5", "h6", "fieldset", "details"])

function frameOption(options: unknown, key: string): unknown {
  if (!options || typeof options !== "object") return undefined
  const descriptor = Object.getOwnPropertyDescriptor(options, key)
  return descriptor && "value" in descriptor ? descriptor.value : undefined
}

/**
 * Whether a View takes the size its parent proposes on one axis, like a
 * SwiftUI flexible view (ScrollView, `.frame(maxHeight: .infinity)`, or a
 * stack holding one). Inspects only immutable View descriptors: never
 * evaluates a custom View body or materializes a lazy collection.
 */
export function acceptsProposal(value: ViewValue, dimension: "width" | "height", parentAxis: ProposalAxis, customViews = dimension === "width"): boolean {
  const recurse = (child: ViewValue, axis: ProposalAxis) => acceptsProposal(child, dimension, axis, customViews)
  if (Array.isArray(value)) return value.some(child => recurse(child, parentAxis))
  if (!isViewNode(value)) return false
  const main = dimension === "width" ? "horizontal" : "vertical"
  if (value.kind === "modified") {
    const max = dimension === "width" ? "maxWidth" : "maxHeight"
    if (value.modifiers.some(modifier => modifier.name === "frame" && frameOption(modifier.arguments[0], max) === "infinity")) return true
    return recurse(value.content, parentAxis)
  }
  if (value.kind === "fragment") return value.children.some(child => recurse(child, parentAxis))
  // A GeometryReader is its own node kind and takes everything it is offered.
  if (value.kind === "geometry") return true
  // Built-in Views materialize as elements named by `data-mun`; custom and
  // compatibility Views stay `view` descriptors with their props.
  let name: unknown
  let content: unknown
  if (value.kind === "element") {
    name = value.props?.["data-mun"]
    content = value.children
    // A raw block-level HTML element fills its container's width by CSS, so a
    // layer wrapper must not shrink-wrap it to its (possibly absolute) content.
    if (typeof name !== "string") return dimension === "width" && typeof value.type === "string" && blockElements.has(value.type)
  } else if (value.kind === "view") {
    name = value.name
    content = value.props.content
  } else {
    return false
  }
  // Lifecycle and scene value hosts render `display: contents`: the
  // wrapped View is laid out as if the host were not there.
  if (name === "Lifecycle" || name === "FocusedSceneValue") return recurse(content as ViewValue, parentAxis)
  if (name === "Spacer") return parentAxis === main
  // Only a Button whose label is flexible carries the name (see `Button`).
  if (name === "Button" && value.kind === "element") return frameOption(value.props?.style, dimension) === "100%"
  if (name === "ScrollView") return true
  if (name === "TextField" || name === "Layout") return dimension === "width"
  if (name === "Group" || name === "Section") {
    return Array.isArray(content) && content.some(child => recurse(child as ViewValue, parentAxis))
  }
  if (name !== "HStack" && name !== "VStack" && name !== "ZStack") {
    // A user-defined View can hide a GeometryReader/Spacer in its body. Stacks
    // prefer preserving a width proposal over collapsing responsive content;
    // height and frames hug, so rows in a list never stretch. Other built-in
    // elements (Text, Button, ...) hug.
    return value.kind === "view" && customViews && !hugging.includes(name as string)
  }
  if (!Array.isArray(content)) return false
  const axis: ProposalAxis = name === "HStack" ? "horizontal" : name === "VStack" ? "vertical" : "overlay"
  return content.some(child => recurse(child as ViewValue, axis))
}

/**
 * What a `.frame` with no bound on an axis inherits from its content: such a
 * frame passes the proposal through, so it is as flexible as its content.
 */
export interface FrameProposal {
  readonly width: boolean
  readonly height: boolean
}

export function frameProposal(content: ViewValue, options: unknown): FrameProposal | undefined {
  const free = (fixed: string, ideal: string, max: string) =>
    frameOption(options, fixed) === undefined && frameOption(options, ideal) === undefined && frameOption(options, max) === undefined
  const width = free("width", "idealWidth", "maxWidth") && acceptsProposal(content, "width", "overlay", false)
  const height = free("height", "idealHeight", "maxHeight") && acceptsProposal(content, "height", "overlay")
  return width || height ? Object.freeze({ width, height }) : undefined
}
