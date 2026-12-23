import { Animation } from "@mun-ui/core/compat"
import { munMotion } from "../element-motion.js"
import { motionFeature } from "../features.js"
import { flushMatchedGeometry, snapshotMatchedGeometry } from "../matched-geometry.js"
import { animateDomAttribute, animateDomLayout, animateDomStyles, cancelDomAnimations, cancelDomAttributeAnimation, cancelDomStyleAnimation } from "../motion.js"
import { playWebTransition } from "../transition.js"

function playKeyframes(element: Element, keyframes: Keyframe[] | PropertyIndexedKeyframes, animation: unknown): () => void {
  const timing = animation instanceof Animation ? animation : Animation.linear(1)
  const handle = munMotion.animateElement(element, keyframes, { animation: timing, fill: "none" })
  return () => handle.cancel()
}

export const runtime = {
  animateDomAttribute, animateDomLayout, animateDomStyles, cancelDomAnimations, cancelDomAttributeAnimation, cancelDomStyleAnimation,
  flushMatchedGeometry, snapshotMatchedGeometry, playKeyframes, playWebTransition,
}
motionFeature.install(runtime)
