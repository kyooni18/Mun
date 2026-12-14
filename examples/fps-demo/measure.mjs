// Usage: node examples/fps-demo/measure.mjs [url] [seconds]
import { chromium } from "@playwright/test"
const url = process.argv[2] ?? "http://localhost:5277/"
const secs = Number(process.argv[3] ?? 8)
const browser = await chromium.launch({ headless: !process.env.MUN_HEADED, args: process.env.MUN_UNCAPPED ? ["--disable-frame-rate-limit", "--disable-gpu-vsync"] : [], ...(process.env.MUN_CHROMIUM_EXECUTABLE ? { executablePath: process.env.MUN_CHROMIUM_EXECUTABLE } : {}) })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
const errors = []
page.on("pageerror", e => errors.push(String(e)))
await page.goto(url, { waitUntil: "networkidle" })
await page.waitForTimeout(1000)
await page.evaluate(() => { window.__fps.deltas.length = 0 })
await page.waitForTimeout(secs * 1000)
const d = await page.evaluate(() => window.__fps.deltas.slice())
const s = [...d].sort((a, b) => a - b)
const q = p => s[Math.min(s.length - 1, Math.floor(p * s.length))]
const mean = d.reduce((a, b) => a + b, 0) / d.length
console.log(JSON.stringify({
  frames: d.length, avgFps: +(1000 / mean).toFixed(1),
  p50ms: +q(0.5).toFixed(2), p95ms: +q(0.95).toFixed(2), p99ms: +q(0.99).toFixed(2), maxMs: +s.at(-1).toFixed(2),
  low1pctFps: +(1000 / q(0.99)).toFixed(1), errors,
}, null, 2))
await browser.close()
