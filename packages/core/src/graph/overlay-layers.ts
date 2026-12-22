import { inheritEnvironmentScope } from "../observation.js"
import { arrayCheck, snapshotArrayValues } from "./arrays.js"
import { outermostWrapper } from "./host-modifiers.js"
import { planStaticModifiers } from "./modifier-boxes.js"
import { modifier } from "./modifiers.js"
import { isViewNode, mapKeyedCollection } from "./nodes.js"
import type { CompiledTemplateElement, CompiledTemplateValue, ViewGraphValue, ViewModifierNode, ViewNode } from "./types.js"

/**
 * One builder child can be many Views: a ForEach, a Group, an `if` with several
 * Views, or a custom View whose body is one of those. A ZStack overlaps all of
 * them, but gives the child one grid cell, where they would flow into rows. So
 * each View names the cell's only grid area itself. The View keeps being its own
 * root node (no wrapper per item), which is what its key, transition and layout
 * motion are attached to.
 */
const sharedArea = Object.freeze({ gridArea: "1 / 1" })

/**
 * Layers paint back to front in authored order. CSS paints anything that makes a
 * stacking context (a corner clip, opacity, an offset) above plain siblings after
 * it, so a Text over a RoundedRectangle vanished. A positioned box takes its place
 * in tree order. Its `z-index` stays auto: a stacking context here would trap the
 * `.zIndex` of the View inside.
 */
const inOrder = Object.freeze({ position: "relative" })
const sharedAreaInOrder = Object.freeze({ ...sharedArea, ...inOrder })

function layer(node: ViewNode, grouped: boolean, order: boolean): ViewGraphValue {
  if (!grouped && !order) return node
  return modifier(node, "style", grouped ? order ? sharedAreaInOrder : sharedArea : inOrder)
}

/**
 * Whether a View may be out of the flow: `.position`, an authored CSS position, or
 * a class that can set one. It measures from outside the stack and already paints
 * in order, so neither it nor its cell may become `position: relative`.
 */
function placesItself(props: Record<string, unknown> | null | undefined): boolean {
  const style = props?.style as { position?: unknown } | undefined
  return style?.position !== undefined || props?.className !== undefined || props?.class !== undefined
}

function modifiersPlace(modifiers: readonly ViewModifierNode[]): boolean {
  return modifiers.some(({ name, arguments: [value] }) => name === "position" || name === "className"
    || (name === "style" && (value as { position?: unknown } | undefined)?.position !== undefined))
}

/**
 * Whether the cell of a ZStack child can hold the child's place in the paint order.
 * False when the child places itself, or when its boxes are known only once a View
 * body renders; `overlayLayers` orders those boxes themselves.
 */
export function cellHoldsOrder(value: ViewGraphValue): boolean {
  if (!isViewNode(value)) return arrayCheck(value) !== true
  switch (value.kind) {
    case "modified":
      return !modifiersPlace(value.modifiers) && (outermostWrapper(value.modifiers) >= 0 ? !placedInside(value.content) : cellHoldsOrder(value.content))
    case "element":
      return isContentsHost(value) ? value.children.every(child => cellHoldsOrder(child as ViewGraphValue)) : !placesItself(value.props)
    case "geometry":
    case "lazy":
      return true
    default:
      return false
  }
}

/** Whether a View inside a frame or background box is known to place itself. */
function placedInside(value: ViewGraphValue): boolean {
  if (!isViewNode(value)) return false
  if (value.kind === "modified") return modifiersPlace(value.modifiers) || placedInside(value.content)
  return value.kind === "element" && placesItself(value.props)
}

function isContentsHost(value: { readonly type: unknown; readonly props: Record<string, unknown> | null }): boolean {
  return (value.props?.style as { display?: unknown } | undefined)?.display === "contents"
}

function hasOwnBox(root: CompiledTemplateValue): boolean {
  return root !== null && typeof root === "object" && root.kind === "element" && !isContentsHost(root)
}

/** Whether a ZStack child is a group of Views as written, without evaluating a View body. */
export function isViewGroup(value: ViewGraphValue): boolean {
  if (!isViewNode(value)) return arrayCheck(value) === true
  if (value.kind === "modified") return isViewGroup(value.content)
  // Hosts without a box (see graph/proposal.ts) stand for the View they wrap.
  if (value.kind === "view" && (value.name === "Lifecycle" || value.name === "FocusedSceneValue")) return isViewGroup(value.props.content as ViewGraphValue)
  return value.kind === "fragment" || value.kind === "collection"
}

/**
 * The child with every View of a group in the shared grid area. `grouped` is true
 * inside a group. `order` is true while the boxes found here must keep the paint
 * order themselves, because the cell does not. A View that needs neither is
 * returned unchanged.
 */
export function overlayLayers(value: ViewGraphValue, grouped = false, order = !cellHoldsOrder(value)): ViewGraphValue {
  if (!isViewNode(value)) {
    return arrayCheck(value) === true
      ? snapshotArrayValues(value as readonly unknown[]).map(item => overlayLayers(item as ViewGraphValue, true, true)) as ViewGraphValue
      : value
  }
  const node = value as ViewNode
  switch (node.kind) {
    case "fragment":
      return { ...node, children: node.children.map(child => overlayLayers(child as ViewGraphValue, true, true)) } as ViewNode
    case "collection":
      return mapKeyedCollection(node, row => overlayLayers(row, true, true))
    case "modified": {
      const ordered = order && !modifiersPlace(node.modifiers)
      const modifiers = planStaticModifiers(node.content, node.modifiers)
      // A frame or background box holds its content, so the box is the layer.
      if (outermostWrapper(modifiers) >= 0) {
        return layer({ ...node, modifiers, content: overlayLayers(node.content, false, false) } as ViewNode, grouped, ordered && !placedInside(node.content))
      }
      const content = overlayLayers(node.content, grouped, ordered)
      if (content === node.content) return node
      // Keep one modifier chain when the style was added to the content itself.
      return isViewNode(content) && content.kind === "modified" ? layer(node, grouped, ordered && !placedInside(node.content)) : { ...node, content } as ViewNode
    }
    case "view": {
      // A compiled body with one host element is a lone View. Any other body is
      // known only when it renders; the compiled patch plan would bypass that.
      if (node.compiledBody && hasOwnBox(node.compiledBody.template.root)) {
        const root = node.compiledBody.template.root as CompiledTemplateElement
        return layer(node, grouped, order && !node.compiledBody.patchesModifiers && !placesItself(root.props))
      }
      const { compiledBody: _compiledBody, ...rest } = node
      const render = node.render
      return { ...rest, render: inheritEnvironmentScope(render, (props: Record<string, unknown>) => overlayLayers(render(props), grouped, order)) } as ViewNode
    }
    case "element":
      // A lifecycle or key host has no box: the Views inside it are the layers.
      if (isContentsHost(node)) return { ...node, children: node.children.map(child => overlayLayers(child as ViewGraphValue, grouped, order)) } as ViewNode
      return layer(node, grouped, order && !placesItself(node.props))
    case "template": {
      const root = node.template.root
      if (root !== null && typeof root === "object" && root.kind === "slot") {
        return { ...node, slots: node.slots.map(slot => overlayLayers(slot, grouped, order)) } as ViewNode
      }
      return layer(node, grouped, order && hasOwnBox(root) && !placesItself((root as CompiledTemplateElement).props))
    }
  }
  return layer(node, grouped, order)
}
