/**
 * Dispose hooks for mounted GPU island canvases. The island runtime is loaded
 * on first use, so the renderer and reconciler reach it only through here.
 */
const disposers = new WeakMap<HTMLCanvasElement, () => void>()

export function setGPUIslandCanvasDisposer(canvas: HTMLCanvasElement, dispose: (() => void) | undefined): void {
  if (dispose) disposers.set(canvas, dispose)
  else disposers.delete(canvas)
}

export function disposeGPUIslandCanvas(canvas: HTMLCanvasElement): void {
  disposers.get(canvas)?.()
}
