import { createLazyMount, fillLazyStack } from "../dom-lazy-mount.js"
import { invalidateLazyScrollParents } from "../dom-lazy.js"
import { lazyFeature } from "../features.js"

export const runtime = { createLazyMount, fillLazyStack, invalidateLazyScrollParents }
lazyFeature.install(runtime)
