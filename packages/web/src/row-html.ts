import { isSafeUrlAttribute } from "./url-policy.js"
import type { CollectionRowOperand, CollectionRowShape } from "@mun-ui/core/internal/runtime"
import { assertHtmlName, classNameOf, escape, escapeAttribute, htmlAttributeName, isBooleanHtmlAttribute, isEnumeratedBooleanAttribute, isEventPropName, styleAttribute, voidHtmlElements } from "./shared.js"

// Shared by SSR and lazy hydration, which checks server rows against the same bytes.
const htmlValue = (value: unknown): string => value === null || value === undefined || value === false ? "" : escape(value)

export function serializedAttribute(key: string, value: unknown): string | undefined {
  if (key === "unsafeHTML" || key === "children" || key === "key" || key === "ref" || isEventPropName(key) || value === undefined || value === null || typeof value === "function") return undefined
  if (typeof value === "object" && key !== "style" && key !== "className" && key !== "class") return undefined
  const name = assertHtmlName(htmlAttributeName(key), "attribute")
  const serialized = key === "style" ? styleAttribute(value) : key === "className" || key === "class" ? classNameOf(value) : String(value)
  if (serialized === undefined || !isSafeUrlAttribute(name, serialized)) return undefined
  if (isBooleanHtmlAttribute(name)) return value ? name : undefined
  if (value === false || value === true) {
    if (name.startsWith("aria-") || name.startsWith("data-") || isEnumeratedBooleanAttribute(name)) {
      return `${name}="${String(value)}"`
    }
    return value ? name : `${name}="false"`
  }
  return `${name}="${escapeAttribute(serialized)}"`
}

export type HtmlRowWriter = (values: readonly unknown[]) => string

/**
 * Writes a memoized row straight from its values. The compiler only shapes
 * plain host elements, so this is `htmlRenderer.element` with its special
 * cases (raw text, select, table, textarea, unsafeHTML) excluded up front.
 */
export function compileHtmlRow(shape: CollectionRowShape): HtmlRowWriter {
  const [type, attributes, ...children] = shape
  const tag = assertHtmlName(type, "tag")
  const read = (operand: CollectionRowOperand, values: readonly unknown[]): unknown =>
    typeof operand === "number" ? values[operand] : operand.v
  // The graph drops non-finite numbers from element props and style entries.
  const nonFinite = (value: unknown): boolean => typeof value === "number" && !Number.isFinite(value)
  const attribute = (name: string, value: unknown): string => {
    if (nonFinite(value)) return ""
    const serialized = serializedAttribute(name, value)
    return serialized ? ` ${serialized}` : ""
  }
  const writers = attributes.map(([name, operand]) => {
    if (typeof operand === "number" || "v" in operand) return (values: readonly unknown[]) => attribute(name, read(operand, values))
    return (values: readonly unknown[]) => {
      const style: Record<string, unknown> = {}
      for (const [property, entry] of operand.style) {
        const value = read(entry, values)
        if (!nonFinite(value)) style[property] = value
      }
      return attribute(name, style)
    }
  })
  const isVoid = voidHtmlElements.has(tag)
  const content = children.map((child): HtmlRowWriter => {
    if (Array.isArray(child)) return compileHtmlRow(child as unknown as CollectionRowShape)
    return values => htmlValue(read(child as CollectionRowOperand, values))
  })
  return values => {
    let html = `<${tag}`
    for (const write of writers) html += write(values)
    html += ">"
    if (isVoid) return html
    for (const write of content) html += write(values)
    return `${html}</${tag}>`
  }
}

export const primitiveRowValues = (values: readonly unknown[]): boolean => values.every(value =>
  value === null || (typeof value !== "object" && typeof value !== "function" && typeof value !== "symbol"))

