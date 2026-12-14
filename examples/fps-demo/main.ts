import { mount } from "@mun-ui/web"
import App, { tick } from "./FpsDemo.mun"
import "./fps.css"

mount(App, document.getElementById("app")!)

// Drive one state change per animation frame and measure delivered frame cadence.
const hud = document.getElementById("hud")!
const w = window as any
w.__fps = { frames: 0, deltas: [] as number[] }
let last = performance.now()
let winStart = last, winFrames = 0
function frame(now: number) {
  w.__fps.deltas.push(now - last); last = now; w.__fps.frames++
  tick.value += 1
  winFrames++
  if (now - winStart >= 500) {
    hud.textContent = `${Math.round((winFrames * 1000) / (now - winStart))} FPS`
    winStart = now; winFrames = 0
  }
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
