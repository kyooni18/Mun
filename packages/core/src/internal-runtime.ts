/**
 * Compiler/renderer ABI. This subpath is intentionally not part of the
 * user-facing Mun authoring surface; adapters may evolve it in lockstep with
 * core without widening the candidate 1.0 root API.
 */
export {
  compiledCollectionContent,
  compiledCollectionPlanOf,
  memoizedCollectionContent,
  keyedCollectionChildKey,
  keyedCollectionEntries, splitCollectionRows, type SplitCollectionRows,
  keyedCollectionEntryKey,
  keyedCollectionView,
  gpuIslandView,
} from "./graph/nodes.js"
export { isOwnedElement } from "./graph/modifiers.js"
export { renderViewNodeAt } from "./graph/renderer.js"
export {
  boxStyle, composeTransform, joinStyles, planModifiers, renderedRoot, renderedStage, setRendered, settleRendered, stackStyle,
  stageAfterPlan, stageIsBoxed, templateStage,
} from "./graph/modifier-boxes.js"
export { brightnessFactors, lineLimits, shapeFitStyle, sharedModifierStyle } from "./graph/modifier-styles.js"
export { keyedViewIdentity, viewTypeIdentity } from "./identity.js"
export { ignoresSafeAreaStyle, paddingStyle, safeAreaPaddingStyle } from "./internal-layout.js"
export { pointerStyleCursor, pointerStyleCursors } from "./pointer-style.js"
export { mapStateArrayData, reactiveIdentity, reactiveMutationVersion } from "./state.js"
export { collectionCount, collectionIsEmpty } from "./collection-members.js"
export { Feature } from "./feature.js"
export { withFocusedScene, type FocusedSceneContext } from "./focused-scene.js"
export { sameEnvironment } from "./observation.js"
export { appStorageBinding } from "./app-storage.js"
export { snapshotStateArrayForSubscription } from "./state-internal.js"
export type {
  CompiledPatchIR,
  CompiledPatchLocation,
  CompiledPatchValues,
  CollectionRowOperand,
  CollectionRowShape, CollectionRowSplit,
  CompiledCollectionPlan,
  CompiledCollectionRow,
  CompiledTemplateSlotKind,
  CompiledViewBodyEvaluation,
  CompiledViewBodyPlan,
  CompiledViewModifierSpec,
  KeyedCollectionEntry,
  KeyedCollectionIdentity,
  KeyedCollectionViewNode,
  GPUIslandGraphIR,
  GPUIslandViewNode,
  GPUIslandViewOptions,
} from "./graph/types.js"
export type { StateListener, StateMutation, StateMutationBatch } from "./state.js"
export { seedQueryCache } from "./query-seed.js"
export { APPLE_CONTINUOUS_CORNER_SMOOTHING } from "./corner-smoothing.js"
