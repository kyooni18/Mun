import { mount } from "@mun-ui/web"

declare global {
  interface Window { show(url: string): Promise<[number, number]> }
}

let unmount = () => {}

/** Mounts one snippet and returns its layout size, which transforms do not change. */
window.show = async url => {
  unmount()
  const canvas = document.getElementById("canvas")!
  canvas.replaceChildren()
  const { default: view } = await import(/* @vite-ignore */ url)
  unmount = mount(view, canvas)
  await document.fonts.ready
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
  const root = canvas.firstElementChild as HTMLElement | null
  return root ? [root.offsetWidth, root.offsetHeight] : [0, 0]
}
