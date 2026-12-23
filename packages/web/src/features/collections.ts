import { renderHydratedCompiledCollection, renderLazyHydratedRows, renderShapedRows } from "../dom-collection-rows.js"
import { discardOrderedTextRows, materializeDirectCollection, patchFlatHostBoundary, patchFlatKeyedHostBoundary, patchKeyedCollectionBoundary, patchOrderedTextRows, patchPendingCollection } from "../dom-collections.js"
import { collectionsFeature } from "../features.js"
import { installLazyRowActivation } from "../lazy-rows.js"

export const runtime = {
  discardOrderedTextRows, materializeDirectCollection, patchFlatHostBoundary, patchFlatKeyedHostBoundary, patchKeyedCollectionBoundary,
  patchOrderedTextRows, patchPendingCollection,
  renderHydratedCompiledCollection, renderLazyHydratedRows, renderShapedRows, installLazyRowActivation,
}
collectionsFeature.install(runtime)
