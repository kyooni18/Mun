import { inheritEnvironmentScope } from "../observation.js"
import { arrayCheck, snapshotArrayValues } from "./arrays.js"
import { outermostWrapper } from "./host-modifiers.js"
import { modifier } from "./modifiers.js"
import { isViewNode, mapKeyedCollection } from "./nodes.js"
import type { CompiledTemplateValue, ViewGraphValue, ViewNode } from "./types.js"

/**
 * One builder child can be many Views: a ForEach, a Group, an `if` with several
 * Views, or a custom View whose body is one of those. A ZStack overlaps all of
 * them, but gives the child one grid cell, where they would flow into rows. So
 * each View names the cell's only grid area itself. The View keeps being its own
 * root node (no wrapper per item), which is what its key, transition and layout
 * motion are attached to.
 */
const sharedArea = Object.freeze({ gridArea: "1 / 1" })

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
 * The child with every View of a group in the shared grid area. `grouped` is
 * true inside a group; a lone View is returned unchanged.
 */
export function overlayLayers(value: ViewGraphValue, grouped = false): ViewGraphValue {
  if (!isViewNode(value)) {
    return arrayCheck(value) === true
      ? snapshotArrayValues(value as readonly unknown[]).map(item => overlayLayers(item as ViewGraphValue, true)) as ViewGraphValue
      : value
  }
  const node = value as ViewNode
  switch (node.kind) {
    case "fragment":
      return { ...node, children: node.children.map(child => overlayLayers(child as ViewGraphValue, true)) } as ViewNode
    case "collection":
      return mapKeyedCollection(node, row => overlayLayers(row, true))
    case "modified": {
      // A frame or background box holds its content, so the box is the layer.
      if (!grouped || outermostWrapper(node.modifiers) >= 0) {
        const boxed = { ...node, content: overlayLayers(node.content, false) } as ViewNode
        return grouped ? modifier(boxed, "style", sharedArea) : boxed
      }
      const content = overlayLayers(node.content, true)
      // Keep one modifier chain when the area was added to the content itself.
      return isViewNode(content) && content.kind === "modified" ? modifier(node, "style", sharedArea) : { ...node, content } as ViewNode
    }
    case "view": {
      // A compiled body with one host element is a lone View. Any other body is
      // known only when it renders; the compiled patch plan would bypass that.
      if (node.compiledBody && hasOwnBox(node.compiledBody.template.root)) break
      const { compiledBody: _compiledBody, ...rest } = node
      const render = node.render
      return { ...rest, render: inheritEnvironmentScope(render, (props: Record<string, unknown>) => overlayLayers(render(props), grouped)) } as ViewNode
    }
    case "element":
      // A lifecycle or key host has no box: the Views inside it are the layers.
      if (isContentsHost(node)) return { ...node, children: node.children.map(child => overlayLayers(child as ViewGraphValue, grouped)) } as ViewNode
      break
    case "template":
      if (node.template.root !== null && typeof node.template.root === "object" && node.template.root.kind === "slot") {
        return { ...node, slots: node.slots.map(slot => overlayLayers(slot, grouped)) } as ViewNode
      }
      break
  }
  return grouped ? modifier(node, "style", sharedArea) : node
}
