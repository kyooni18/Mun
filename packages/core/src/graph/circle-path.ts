import { layoutLength } from "../layout.js"
import { viewElement } from "./nodes.js"
import type { Length, ViewNode } from "./types.js"

export interface StrokeStyle {
  readonly lineWidth?: number
  readonly lineCap?: "butt" | "round" | "square"
  readonly lineJoin?: "miter" | "round" | "bevel"
  readonly miterLimit?: number
  readonly dash?: readonly number[]
  readonly dashPhase?: number
}

export function StrokeStyle(options: StrokeStyle = {}): StrokeStyle {
  return Object.freeze({ ...options, ...(options.dash && { dash: Object.freeze([...options.dash]) }) })
}

type TrimRange = readonly [from: number, to: number]
const fullCircle: TrimRange = [0, 1]
const trims = new WeakMap<ViewNode, TrimRange>()

export function isTrimmedCircle(node: ViewNode): boolean {
  return trims.has(node)
}

function isCircle(node: ViewNode): boolean {
  return node.kind === "element" && node.props?.["data-mun"] === "Circle"
}

function fraction(value: number): number {
  return Math.min(1, Math.max(0, value))
}

export function trimCircle(node: ViewNode, from: number, to: number) {
  if (!isCircle(node)) throw new TypeError(".trim is supported on Circle on the web")
  const [start, end] = trims.get(node) ?? fullCircle
  const length = Math.max(0, end - start)
  const range: TrimRange = [start + length * fraction(from), start + length * fraction(to)]
  const circle = circlePath(range, "currentColor")
  trims.set(circle, range)
  return circle
}

function circlePoint(fraction: number): string {
  const angle = fraction * 2 * Math.PI
  return `${50 + 50 * Math.cos(angle)} ${50 + 50 * Math.sin(angle)}`
}

function circleArc([from, to]: TrimRange): string {
  if (!(from < to)) return ""
  // A closed circle has no caps. Splitting it into two arcs preserves the
  // same rightmost start point and clockwise dash direction as SwiftUI.
  if (from === 0 && to === 1) return "M 100 50 A 50 50 0 0 1 0 50 A 50 50 0 0 1 100 50 Z"
  return `M ${circlePoint(from)} A 50 50 0 ${to - from > 0.5 ? 1 : 0} 1 ${circlePoint(to)}`
}

function circlePath(range: TrimRange, paint: string, stroke?: StrokeStyle, lineWidth?: Length) {
  return viewElement("div", {
    "data-mun": "Circle",
    "data-mun-box": "",
    style: { position: "relative", placeSelf: "stretch", minWidth: 0, minHeight: 0 },
  }, [
    viewElement("svg", {
      viewBox: "0 0 100 100",
      "aria-hidden": "true",
      fill: "none",
      style: { position: "absolute", inset: 0, width: "100%", height: "100%", overflow: "visible", pointerEvents: "none" },
    }, [
      viewElement("path", {
        d: circleArc(range),
        fill: stroke ? "none" : paint,
        ...(stroke && {
          stroke: paint,
          "stroke-width": layoutLength(lineWidth ?? stroke.lineWidth ?? 1),
          "stroke-linecap": stroke.lineCap,
          "stroke-linejoin": stroke.lineJoin,
          "stroke-miterlimit": stroke.miterLimit,
          "stroke-dasharray": stroke.dash?.length ? stroke.dash.join(" ") : undefined,
          "stroke-dashoffset": stroke.dashPhase === undefined ? undefined : -stroke.dashPhase,
          "vector-effect": "non-scaling-stroke",
        }),
        style: { pointerEvents: "var(--mun-hit-testing, visiblePainted)" },
      }),
    ]),
  ])
}

const defaultStroke = StrokeStyle()

export function fillCirclePath(node: ViewNode, paint: string) {
  return circlePath(trims.get(node) ?? fullCircle, paint)
}

export function strokeCirclePath(node: ViewNode, paint: string, lineWidth?: Length, stroke = defaultStroke) {
  if (!isCircle(node)) throw new TypeError(".stroke(_:style:) is supported on Circle on the web")
  return circlePath(trims.get(node) ?? fullCircle, paint, stroke, lineWidth)
}
