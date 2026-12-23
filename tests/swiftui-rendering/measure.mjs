import { chromium } from "@playwright/test"

export const CANVAS = 200
const SCALE = 2

export async function openBrowser() {
  // Chromium's software compositor breaks wide backdrop blurs at 2x: a white to black blur jumps from 178 to 90 in
  // 5 points. SwiftShader and real GPUs draw it smoothly, so the test asks for SwiftShader, which needs no GPU.
  const browser = await chromium.launch({
    headless: true,
    args: ["--force-color-profile=srgb", "--use-angle=swiftshader"],
    ...(process.env.MUN_CHROMIUM_EXECUTABLE ? { executablePath: process.env.MUN_CHROMIUM_EXECUTABLE } : {}),
  })
  const context = await browser.newContext({ viewport: { width: CANVAS, height: CANVAS }, deviceScaleFactor: SCALE })
  const reader = await context.newPage()
  return { browser, context, measure: (png, points) => reader.evaluate(readImage, { base64: png.toString("base64"), points, scale: SCALE }) }
}

/**
 * Runs in the page, for both renderers, so both images are read the same way. Lengths are in points.
 * `points` holds premultiplied RRGGBBAA at places where the image is flat; pass them back to read another image there.
 */
async function readImage({ base64, points, scale }) {
  const blob = await (await fetch(`data:image/png;base64,${base64}`)).blob()
  const bitmap = await createImageBitmap(blob, { colorSpaceConversion: "none" })
  const { width, height } = bitmap
  const context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true })
  context.drawImage(bitmap, 0, 0)
  const data = context.getImageData(0, 0, width, height).data
  const hex = values => values.map(value => Math.round(value).toString(16).padStart(2, "0")).join("").toUpperCase()
  const at = (x, y) => {
    const index = (y * width + x) * 4
    const alpha = data[index + 3]
    return [data[index] * alpha / 255, data[index + 1] * alpha / 255, data[index + 2] * alpha / 255, alpha]
  }

  let left = width, top = height, right = 0, bottom = 0
  const sum = [0, 0, 0, 0]
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const pixel = at(x, y)
    if (!pixel[3]) continue
    for (let channel = 0; channel < 4; channel++) sum[channel] += pixel[channel]
    // Fainter pixels are the tails of blurs, which every renderer cuts off elsewhere.
    if (pixel[3] < 26) continue
    left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x + 1); bottom = Math.max(bottom, y + 1)
  }
  const area = right ? [left, top, right, bottom].map(value => value / scale) : null

  if (!points) {
    points = []
    const reach = 2 * scale
    const flat = (cx, cy) => {
      const low = [255, 255, 255, 255], high = [0, 0, 0, 0]
      for (let y = cy - reach; y <= cy + reach; y++) for (let x = cx - reach; x <= cx + reach; x++) {
        if (x < 0 || y < 0 || x >= width || y >= height) return false
        at(x, y).forEach((value, channel) => { low[channel] = Math.min(low[channel], value); high[channel] = Math.max(high[channel], value) })
      }
      return high.every((value, channel) => value - low[channel] <= 12)
    }
    if (area) for (let row = 0; row < 5; row++) for (let column = 0; column < 5; column++) {
      const x = Math.floor(left + (right - left) * (column + 0.5) / 5), y = Math.floor(top + (bottom - top) * (row + 0.5) / 5)
      if (flat(x, y)) points.push([x / scale, y / scale])
    }
  }
  return {
    area,
    painted: Math.round(sum[3] / 255 / scale / scale),
    average: sum[3] ? hex(sum.slice(0, 3).map(value => value / sum[3] * 255)) : null,
    points: points.map(([x, y]) => [x, y, hex(at(Math.round(x * scale), Math.round(y * scale)))]),
  }
}
