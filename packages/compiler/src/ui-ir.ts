import { findLayoutStructs } from "./layout-struct.js"
import { horizontalAlignments, overlayAlignments, paddingEdges } from './native-member-contract.js'
import ts from "typescript"
import { compileMotionPlan as compileInheritedMotionPlan, curves as inheritedCurves, spring as inheritedSpring, timing as inheritedTiming } from "@mun-ui/animation/core"
import {
  Animation,
  munMotionPropertyBit,
  resolveSemanticInitializer,
  type MunMotionExecutionPlan,
  type MunMotionProperty,
  type MunUiAction,
  type MunUiAlignment,
  type MunUiBinaryOperator,
  type MunUiExpression,
  type MunUiLayout,
  type MunUiNode,
  type MunUiOverlayAlignment,
  type MunUiPaint,
  type MunUiSelectionOption,
  type MunUiProgram,
  type MunUiScalar,
  type MunUiState,
  type MunUiValue,
  type MunUiTransition,
  type MunUiVisual,
  type MunUiShapeKind,
  type MunUiWindowNode,
  type SemanticArgument,
  type SemanticInitializerSymbol,
  type MunUiTypography,
} from "@mun-ui/core"
import {
  munExtension,
  nativeModifierSymbols,
  nativeViewInitializerSymbols,
  swiftUIApiManifest,
  swiftUIUnsupportedInitializerSignatures,
  swiftUIUnsupportedModifierSignatures,
  swiftUIWebOnlyInitializerSignatures,
  type SwiftUIViewSpec,
} from "@mun-ui/core/swiftui-manifest"
import {
  parseMunBuilder,
  parseMunStructs,
  type MunArgument,
  type MunBuilderNode,
  type MunBuilderProgram,
  type MunCallExpression,
  type MunClosureExpression,
  type MunConditionalExpression,
  type MunStructDeclaration,
} from "./ast.js"
import { assertCanonicalMunSource } from "./analysis.js"
import { describeValueType, displayMunType, parseMunType, runtimeTypeName, validateCanonicalDeclarations, valueMatchesType, type MunType } from "./value-types.js"
import { resolveContractCall, swiftTypeName } from "./native-contract.js"
import { lowerAnimationValue, lowerColor, lowerPaint, lowerTransitionValue, nativeContentTransitionExtensions, nativeValueImplementations, parseMemberChain, lowerFontValue, lowerFontWeight } from "./native-values.js"
import {
  semanticViewLookupCandidates,
  semanticViewsForStructs,
  type MunSemanticView,
} from "./semantic.js"
import { splitStatements, splitTopLevel, syntaxError } from "./scanner.js"
import { lowerJoinedText } from "./text-runs.js"
import { findMatchingParenthesis, splitViewChain, collectStructDeclarations, type UiIdentityPath, type UiStateIdentityPath, identityPathKey, childIdentityPath, nodeIdentityPathForModifiers, stateIdentityPathForModifiers, type NativeCallContext, argumentSource, argumentClosure, staticTitle, flexibleBoth, stackChildren, inheritTypography, nativeViews, windowSymbols, type ModifierStep, NodeComposer, nativeModifiers, unsupportedModifier, unsupportedView } from "./ui-ir-nodes.js"
import { emptyBindings, parsedExpressionLimit, assertWellFormedValueSource, componentSemanticArgument, bindingTypeMatches, stateTypeMap, bindingStateExpression, initializerDefaultSources, explicitInitializerAssignments, stateDeclarations, entryName, animationPlan, localStatePrefix } from "./ui-ir-expressions.js"
import { literal, lowerValueExpression } from "./ui-ir-expressions.js"
export { literal, parsedExpressionCacheStats, keyPathFromSource, lowerValueExpression, numberValue, bindingState, actionFromClosure, lowerTransition } from "./ui-ir-expressions.js"

export interface MunUiCompileOptions {
  readonly windowTitle?: string
  readonly windowWidth?: number
  readonly windowHeight?: number
  /** Development only: reuse unchanged custom View instance bodies across recompiles. */
  readonly loweringCache?: MunLoweringCache
}

export interface ModifierCall {
  readonly name: string
  readonly arguments: readonly MunArgument[]
  /** `.name(…) { … }` / `.name { … }`. */
  readonly trailing?: MunClosureExpression
}

interface MutableNodeParts {
  identityKey?: MunUiExpression
  layout?: MunUiLayout
  visual?: MunUiVisual
  motion?: MunUiNode["motion"]
  transition?: MunUiTransition
}

export type UiBindings = ReadonlyMap<string, MunUiExpression>

export interface ComponentSemanticArgument extends SemanticArgument {
  readonly sourceArgument?: MunArgument
  readonly trailingBodySource?: string
  readonly trailingClosure?: MunClosureExpression
}

/** The compiler's native implementation inventory, checked against the parity manifest. */
export function nativeLoweringMetadata(): {
  readonly views: readonly string[]
  readonly modifiers: readonly string[]
  readonly values: readonly string[]
  readonly extensions: readonly string[]
} {
  return {
    views: Object.keys(nativeViews).sort(),
    modifiers: Object.keys(nativeModifiers).sort(),
    values: nativeValueImplementations(),
    extensions: ["Window.init(_:width:height:content:)", "Color.init(_:)", ...nativeContentTransitionExtensions()],
  }
}

/**
 * A recorded mutation of lowerer state made while lowering one custom View
 * instance body. Replaying the effects in order reproduces that lowering
 * exactly; source spans are stored relative to their declaration body so a
 * reused instance stays correct when edits elsewhere shift absolute offsets.
 */
type LoweringEffect =
  | { readonly kind: "state"; readonly state: MunUiState; readonly type: string }
  | { readonly kind: "declaredType"; readonly name: string; readonly type: string }
  | { readonly kind: "view"; readonly name: string }
  | { readonly kind: "span"; readonly id: string; readonly component: string; readonly start: number; readonly end: number }
  | { readonly kind: "collection"; readonly state: string; readonly keyPath: readonly string[] }

interface LoweringCacheEntry {
  /** Every custom View resolved while lowering this body (itself included) -> its declaration source. */
  readonly dependencies: ReadonlyMap<string, string>
  readonly node: MunUiNode
  readonly effects: readonly LoweringEffect[]
}

interface LoweringCapture {
  readonly dependencies: Map<string, string>
  readonly effects: LoweringEffect[]
}

/** Per-compile counters of the development lowering cache; never part of the IR. */
export interface MunLoweringCacheStats {
  /** Custom View instance bodies lowered from source (entry included). */
  readonly instancesLowered: number
  /** Custom View instance bodies reused from the previous compile. */
  readonly instancesReused: number
  /** Distinct View declarations whose bodies were lowered from source. */
  readonly declarationsLowered: readonly string[]
  /** Cache entries kept after this compile. */
  readonly entries: number
}

/**
 * Development-only cache of lowered custom View instance bodies, shared by
 * successive compiles of one project. An entry is reused only when the
 * instance's call-site inputs (bindings, identity, enclosing scopes and the
 * types of all states declared before it) are identical and every View
 * declaration it depends on is byte-identical. Production compiles never use
 * it; the cached and uncached IR are identical by construction and by test.
 */
export class MunLoweringCache {
  readonly #entries = new Map<string, LoweringCacheEntry>()
  #used = new Set<string>()
  #instancesLowered = 0
  #instancesReused = 0
  #declarationsLowered = new Set<string>()
  /** View -> Views its instance bodies depend on, from the last successful compile. */
  #graph = new Map<string, ReadonlySet<string>>()

  /** @internal */
  begin(): void {
    this.#used = new Set()
    this.#instancesLowered = 0
    this.#instancesReused = 0
    this.#declarationsLowered = new Set()
  }

  /** @internal Keep only entries used by this (successful) compile. */
  commit(graph: ReadonlyMap<string, ReadonlySet<string>>): MunLoweringCacheStats {
    for (const key of this.#entries.keys()) if (!this.#used.has(key)) this.#entries.delete(key)
    this.#graph = new Map(graph)
    return this.stats()
  }

  /** @internal */
  lookup(key: string): LoweringCacheEntry | undefined {
    return this.#entries.get(key)
  }

  /** @internal */
  reused(key: string): void {
    this.#used.add(key)
    this.#instancesReused += 1
  }

  /** @internal */
  lowered(name: string): void {
    this.#instancesLowered += 1
    this.#declarationsLowered.add(name)
  }

  /** @internal */
  store(key: string, entry: LoweringCacheEntry): void {
    this.#entries.set(key, entry)
    this.#used.add(key)
  }

  stats(): MunLoweringCacheStats {
    return {
      instancesLowered: this.#instancesLowered,
      instancesReused: this.#instancesReused,
      declarationsLowered: [...this.#declarationsLowered].sort(),
      entries: this.#entries.size,
    }
  }

  /** View -> custom Views its body uses, as observed by the last successful compile. */
  dependencyGraph(): ReadonlyMap<string, ReadonlySet<string>> {
    return this.#graph
  }

  /** Views whose lowering depends on any of `changed` (transitively), including `changed` themselves. */
  affectedBy(changed: Iterable<string>): ReadonlySet<string> {
    const dependents = new Map<string, Set<string>>()
    for (const [view, dependencies] of this.#graph) {
      for (const dependency of dependencies) {
        let set = dependents.get(dependency)
        if (!set) dependents.set(dependency, set = new Set())
        set.add(view)
      }
    }
    const affected = new Set<string>()
    const pending = [...changed]
    while (pending.length) {
      const view = pending.pop()!
      if (affected.has(view)) continue
      affected.add(view)
      for (const dependent of dependents.get(view) ?? []) pending.push(dependent)
    }
    return affected
  }

  clear(): void {
    this.#entries.clear()
    this.#graph = new Map()
  }
}

/** JSON replacer for cache keys: keeps -0/0, NaN/null and numbers/strings distinct. */
function cacheKeyValue(_key: string, value: unknown): unknown {
  if (typeof value === "number") return `\u0000n${Object.is(value, -0) ? "-0" : String(value)}`
  if (typeof value === "string") return `\u0000s${value}`
  if (value === undefined) return "\u0000u"
  return value
}

/** 53-bit string hash (cyrb53) used for rolling cache-key digests. */
function hashString(text: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed
  let h2 = 0x41c6ce57 ^ seed
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    h1 = Math.imul(h1 ^ code, 2654435761)
    h2 = Math.imul(h2 ^ code, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return 4294967296 * (2097151 & h2) + (h1 >>> 0)
}

export class UiLowerer {
  readonly #structs: ReadonlyMap<string, MunStructDeclaration>
  readonly #qualifiedNameByDeclaration: ReadonlyMap<MunStructDeclaration, string>
  readonly #semanticViews = new Map<string, MunSemanticView>()
  readonly #componentStack: string[] = []
  /** Absolute source base for the currently lowered custom View body. */
  readonly #sourceBaseStack: number[] = []
  readonly #states: MunUiState[]
  readonly #stateTypes: Map<string, string>
  /** Declared Mün type per state identity; development metadata only. */
  readonly #declaredTypes = new Map<string, string>()
  /** Distinct custom View declarations whose bodies were lowered this compile. */
  readonly #loweredViewDeclarations = new Set<string>()
  /** Development-only semantic node -> canonical source range. */
  readonly #sourceSpans = new Map<string, { readonly id: string; readonly start: number; readonly end: number; readonly component?: string }>()
  /** Enclosing ForEach templates; View-local state inside them is item-scoped. */
  readonly #forEachScopes: string[] = []
  /** Key path per collection state, recorded by the ForEach that renders it. */
  readonly #collectionKeyPaths = new Map<string, readonly string[]>()
  /** Development lowering cache and the instance bodies currently being recorded. */
  readonly #cache?: MunLoweringCache
  readonly #captures: LoweringCapture[] = []
  /**
   * Rolling digest of every state name/type declared so far, in order. Call-site
   * initializer resolution already type-checks what an instance receives; this
   * keeps reuse conservative should a body ever observe other state types.
   */
  #stateTypesDigest = 0
  /** Digest of the declared View set: adding/removing a View can change name resolution. */
  readonly #declarationSetKey: string
  /** View -> custom Views its instance bodies used in this compile. */
  readonly #dependencyGraph = new Map<string, Set<string>>()

  constructor(structs: readonly MunStructDeclaration[], states: readonly MunUiState[], cache?: MunLoweringCache) {
    const declarationIndex = collectStructDeclarations(structs)
    this.#structs = declarationIndex.byQualifiedName
    this.#qualifiedNameByDeclaration = declarationIndex.qualifiedNameByDeclaration
    this.#states = [...states]
    this.#stateTypes = stateTypeMap(states)
    for (const [name, type] of this.#stateTypes) this.#digestStateType(name, type)
    for (const view of semanticViewsForStructs(structs)) this.#semanticViews.set(view.qualifiedName, view)
    this.#cache = cache
    this.#declarationSetKey = cache ? String(hashString([...this.#structs.keys()].sort().join("\n"))) : ""
  }

  #digestStateType(name: string, type: string): void {
    this.#stateTypesDigest = hashString(`${name}\u0000${type}`, this.#stateTypesDigest % 4294967296)
  }

  #record(effect: LoweringEffect): void {
    for (const capture of this.#captures) capture.effects.push(effect)
  }

  #depend(name: string, source: string): void {
    for (const capture of this.#captures) capture.dependencies.set(name, source)
  }

  #addState(state: MunUiState, type: string): void {
    this.#states.push(state)
    this.#stateTypes.set(state.name, type)
    this.#digestStateType(state.name, type)
    this.#record({ kind: "state", state, type })
  }

  #setDeclaredType(name: string, type: string): void {
    this.#declaredTypes.set(name, type)
    this.#record({ kind: "declaredType", name, type })
  }

  #markLoweredView(name: string): void {
    this.#loweredViewDeclarations.add(name)
    this.#record({ kind: "view", name })
  }

  #setCollectionKeyPath(state: string, keyPath: readonly string[]): void {
    const existing = this.#collectionKeyPaths.get(state)
    if (existing && existing.join(".") !== keyPath.join(".")) {
      throw new SyntaxError(`Collection '${state}' is rendered with conflicting ForEach id key paths`)
    }
    this.#collectionKeyPaths.set(state, keyPath)
    this.#record({ kind: "collection", state, keyPath })
  }

  /** Record a node's source span; `start`/`end` are relative to `component`'s body when it is set. */
  #recordSpan(id: string, start: number, end: number, component: string | undefined): void {
    const existing = this.#sourceSpans.get(id)
    // `splitViewChain` reparses a raw expression relative to that expression,
    // then the outer node is recorded again with its true body-relative range.
    // Prefer that later span inside the same component. A child custom View,
    // however, already recorded its output against its declaration body; keep
    // that source instead of replacing it with the parent's call site.
    if (existing && existing.component !== component) return
    const base = component ? this.#structs.get(component)?.bodyExpressionRange.start ?? 0 : 0
    this.#sourceSpans.set(id, { id, start: base + start, end: base + end, ...(component ? { component } : {}) })
    if (component) this.#record({ kind: "span", id, component, start, end })
  }

  #replay(effect: LoweringEffect): void {
    switch (effect.kind) {
      case "state": this.#addState(effect.state, effect.type); break
      case "declaredType": this.#setDeclaredType(effect.name, effect.type); break
      case "view": this.#markLoweredView(effect.name); break
      case "collection": this.#setCollectionKeyPath(effect.state, effect.keyPath); break
      case "span": this.#recordSpan(effect.id, effect.start, effect.end, effect.component); break
    }
  }

  #addDependencies(view: string, dependencies: Iterable<string>): void {
    let set = this.#dependencyGraph.get(view)
    if (!set) this.#dependencyGraph.set(view, set = new Set())
    for (const dependency of dependencies) if (dependency !== view) set.add(dependency)
  }

  /** View -> custom Views its body uses, observed while lowering this program. */
  dependencyGraph(): ReadonlyMap<string, ReadonlySet<string>> {
    return this.#dependencyGraph
  }

  /**
   * Lower one custom View instance body, reusing the previous compile's result
   * when every input it observed is unchanged. `lower` must perform the body's
   * whole lowering (local state binding included).
   */
  #lowerInstance(
    qualifiedName: string,
    declaration: MunStructDeclaration,
    inputs: string,
    lower: () => MunUiNode,
  ): MunUiNode {
    const cache = this.#cache
    this.#depend(qualifiedName, declaration.source)
    if (!cache) return lower()
    const key = [
      qualifiedName,
      this.#declarationSetKey,
      this.#componentStack.join(">"),
      this.#forEachScopes.at(-1) ?? "",
      this.#stateTypesDigest,
      inputs,
    ].join("\u0001")
    const entry = cache.lookup(key)
    if (entry && [...entry.dependencies].every(([name, source]) => this.#structs.get(name)?.source === source)) {
      for (const effect of entry.effects) this.#replay(effect)
      for (const [name, source] of entry.dependencies) this.#depend(name, source)
      this.#addDependencies(qualifiedName, entry.dependencies.keys())
      cache.reused(key)
      return entry.node
    }
    const capture: LoweringCapture = { dependencies: new Map([[qualifiedName, declaration.source]]), effects: [] }
    this.#captures.push(capture)
    let node: MunUiNode
    try {
      node = lower()
    } finally {
      this.#captures.pop()
    }
    cache.lowered(qualifiedName)
    this.#addDependencies(qualifiedName, capture.dependencies.keys())
    cache.store(key, { dependencies: capture.dependencies, node, effects: capture.effects })
    return node
  }

  resolveComponent(name: string): { declaration: MunStructDeclaration; semanticView: MunSemanticView } | undefined {
    const scope = this.#componentStack.at(-1)
    for (const candidate of semanticViewLookupCandidates(name, scope)) {
      const declaration = this.#structs.get(candidate)
      const semanticView = this.#semanticViews.get(candidate)
      if (declaration && semanticView) {
        this.#depend(candidate, declaration.source)
        return { declaration, semanticView }
      }
    }
    return undefined
  }

  qualifiedName(declaration: MunStructDeclaration): string {
    const qualifiedName = this.#qualifiedNameByDeclaration.get(declaration)
    if (!qualifiedName) throw new SyntaxError(`Native View '${declaration.name}' has no qualified semantic identity`)
    return qualifiedName
  }

  declaredStateTypes(): ReadonlyMap<string, string> {
    return this.#declaredTypes
  }

  loweredViewDeclarations(): ReadonlySet<string> {
    return this.#loweredViewDeclarations
  }

  sourceSpans(): readonly { readonly id: string; readonly start: number; readonly end: number; readonly component?: string }[] {
    return [...this.#sourceSpans.values()]
  }

  recordSource(nodes: readonly MunUiNode[], node: MunBuilderNode): void {
    const component = this.#componentStack.at(-1)
    const base = this.#sourceBaseStack.at(-1) ?? 0
    const componentBase = component ? this.#structs.get(component)?.bodyExpressionRange.start ?? 0 : 0
    for (const output of nodes) {
      this.#recordSpan(output.id, base - componentBase + node.range.start, base - componentBase + node.range.end, component)
    }
  }

  states(): readonly MunUiState[] {
    return this.#states
  }

  collectionKeyPath(state: string): readonly string[] {
    return this.#collectionKeyPaths.get(state) ?? ["id"]
  }

  lowerForEach(context: NativeCallContext, keyPath: readonly string[]): MunUiNode {
    const collectionSource = argumentSource(context, "data")
    if (!collectionSource) throw new SyntaxError("ForEach requires a collection")
    const closure = argumentClosure(context, "content")
    if (!closure?.parameter) {
      throw new SyntaxError("ForEach requires a content closure with an item parameter: ForEach(items, id: \\.id) { item in ... }")
    }
    const { bindings, path, statePath } = context
    const id = this.id("forEach", path)
    const collection = lowerValueExpression(collectionSource, bindings)
    let source: MunUiExpression = collection
    while (source.kind === "filter") source = source.collection
    if (source.kind === "state") {
      this.#setCollectionKeyPath(source.state, keyPath)
    } else if (source.kind !== "item") {
      throw new SyntaxError(`ForEach collection must be @State, an item field, or a filter of one: ${collectionSource}`)
    }
    const itemBindings = new Map(bindings)
    itemBindings.set(closure.parameter, { kind: "item", forEach: id, path: [] })
    // Template identities are static; the runtime composes each instance with
    // its item key. Item-scoped View state therefore keeps a static template
    // path here and is instantiated per key by the runtime.
    this.#forEachScopes.push(id)
    try {
      return {
        kind: "forEach",
        id,
        collection,
        keyPath,
        children: this.lowerProgram(
          closure.body,
          itemBindings,
          [...path, "each"],
          statePath ? [...statePath, "each"] : [...path, "each"],
        ),
      }
    } finally {
      this.#forEachScopes.pop()
    }
  }

  id(prefix: string, path: UiIdentityPath): string {
    return `@node/${identityPathKey([...path, "kind", prefix])}`
  }

  bindLocalStates(
    declaration: MunStructDeclaration,
    bindings: Map<string, MunUiExpression>,
    instancePath: UiStateIdentityPath,
  ): void {
    const fields = declaration.fields.filter(field => field.kind === "state")
    const appStorage = fields.find(field => field.appStorageKey !== undefined)
    if (appStorage) throw new SyntaxError("@AppStorage is unavailable in packed UI IR")
    if (fields.length === 0) return
    if (!instancePath) {
      throw new SyntaxError(
        `Stateful native View '${declaration.name}' cannot use a dynamic .id(_:) identity until runtime-owned state scopes are available`,
      )
    }

    const instanceId = identityPathKey(instancePath)
    for (const field of fields) {
      if (field.initializer === undefined) {
        throw new SyntaxError(
          `Native @State member '${declaration.name}.${field.name}' requires an initial value`,
        )
      }
      assertWellFormedValueSource(field.initializer, `Native @State member '${declaration.name}.${field.name}'`)
      const initial = lowerValueExpression(field.initializer, bindings)
      if (initial.kind !== "literal") {
        throw new SyntaxError(
          `Native @State member '${declaration.name}.${field.name}' requires a scalar initial value for now`,
        )
      }
      const stateName = `@component/${instanceId}/${field.name}`
      if (field.type) {
        const declared = parseMunType(field.type, { canonical: false, what: `${declaration.name}.${field.name}` })
        this.#setDeclaredType(stateName, displayMunType(declared))
        if (!valueMatchesType(initial.value, declared)) {
          throw new SyntaxError(
            `@State '${declaration.name}.${field.name}' is declared ${displayMunType(declared)} but its initial value is ${describeValueType(initial.value)}`,
          )
        }
      } else {
        this.#setDeclaredType(stateName, initial.value === null ? "nil" : Array.isArray(initial.value) ? "Array" : typeof initial.value)
      }
      const scope = this.#forEachScopes.at(-1)
      this.#addState(
        { name: stateName, initial: initial.value, ...(scope ? { scope } : {}) },
        initial.value === null ? "null" : Array.isArray(initial.value) ? "array" : typeof initial.value,
      )
      bindings.set(field.name, { kind: "state", state: stateName })
    }
  }

  lowerEntry(declaration: MunStructDeclaration): MunUiNode {
    const bindings = new Map<string, MunUiExpression>()
    for (const field of declaration.fields) {
      if (field.kind === "binding") {
        throw new SyntaxError(
          `Native entry View '${declaration.name}' member '${field.name}' uses @Binding without an owning parent`,
        )
      }
      if (field.kind === "stored") {
        if (field.initializer === undefined) {
          throw new SyntaxError(
            `Native entry View '${declaration.name}' stored member '${field.name}' requires a default value`,
          )
        }
        bindings.set(field.name, lowerValueExpression(field.initializer, bindings))
      }
    }
    const qualifiedName = this.qualifiedName(declaration)
    const instancePath: UiIdentityPath = ["entry", qualifiedName]
    // The entry body is always lowered (it is the root instance); its
    // dependencies are still recorded for the project dependency graph.
    const capture: LoweringCapture = { dependencies: new Map([[qualifiedName, declaration.source]]), effects: [] }
    this.#captures.push(capture)
    try {
      this.bindLocalStates(declaration, bindings, instancePath)
      this.#cache?.lowered(qualifiedName)
      this.#componentStack.push(qualifiedName)
      try {
        return this.lowerBody(declaration, bindings, [...instancePath, "body"])
      } finally {
        this.#componentStack.pop()
      }
    } finally {
      this.#captures.pop()
      this.#addDependencies(qualifiedName, capture.dependencies.keys())
    }
  }

  lowerBody(declaration: MunStructDeclaration, bindings: UiBindings, path: UiIdentityPath, statePath: UiStateIdentityPath = path): MunUiNode {
    this.#markLoweredView(this.qualifiedName(declaration))
    const base = declaration.bodyExpressionRange.start
    this.#sourceBaseStack.push(base)
    try {
      let program: MunBuilderProgram
      try {
        // Builder transforms such as modifier-chain parsing naturally operate
        // relative to the custom View body. Keep every builder range in that
        // coordinate space and add the absolute declaration base only when
        // emitting development source metadata.
        program = parseMunBuilder(declaration.bodyExpressionSource, 0)
      } catch (error) {
        if (typeof (error as { offset?: unknown })?.offset === "number") {
          ;(error as { offset: number }).offset += base
        }
        throw error
      }
      const nodes = this.lowerProgram(program, bindings, path, statePath)
      if (nodes.length !== 1) {
        throw new SyntaxError(`Native custom View '${declaration.name}' body produces ${nodes.length} root views; wrap them in a VStack, HStack or ZStack`)
      }
      return nodes[0]
    } finally {
      this.#sourceBaseStack.pop()
    }
  }

  lowerNodes(
    node: MunBuilderNode,
    bindings: UiBindings,
    path: UiIdentityPath,
    statePath: UiStateIdentityPath = path,
  ): MunUiNode[] {
    if (node.kind === "raw") {
      const color = colorViewChain(node.source)
      const chain = color ?? splitViewChain(node.source)
      if (chain.base.kind === "raw" && !color) {
        throw new SyntaxError(`Unsupported native view expression: ${chain.base.source}`)
      }
      const scopedPath = nodeIdentityPathForModifiers(path, chain.modifiers, bindings)
      const scopedStatePath = stateIdentityPathForModifiers(statePath, chain.modifiers, bindings)
      let bases: MunUiNode[]
      if (color) {
        bases = [colorView(this, color.colorSource, scopedPath)]
      } else {
        // `splitViewChain` reparses `node.source` from offset zero. Descendant
        // builder ranges are therefore relative to this raw expression rather
        // than the enclosing custom View body. Carry the raw node's body-relative
        // start while lowering that reparsed base so source metadata remains exact.
        const sourceBase = (this.#sourceBaseStack.at(-1) ?? 0) + node.range.start
        this.#sourceBaseStack.push(sourceBase)
        try {
          bases = this.lowerNodes(chain.base, bindings, scopedPath, scopedStatePath)
        } finally {
          this.#sourceBaseStack.pop()
        }
      }
      // Modifiers on a Group apply to each of its Views, as in SwiftUI.
      const outputs = bases.map((base, index) => this.applyModifiers(base, chain.modifiers, bindings, bases.length > 1 ? [...scopedPath, "group", index] : scopedPath))
      this.recordSource(outputs, node)
      return outputs
    }
    if (node.kind === "conditional") {
      const outputs = [this.lowerConditional(node, bindings, path, statePath)]
      this.recordSource(outputs, node)
      return outputs
    }
    const outputs = this.lowerCall(node, bindings, path, statePath)
    this.recordSource(outputs, node)
    return outputs
  }

  lower(
    node: MunBuilderNode,
    bindings: UiBindings = emptyBindings,
    path: UiIdentityPath,
    statePath: UiStateIdentityPath = path,
  ): MunUiNode {
    const nodes = this.lowerNodes(node, bindings, path, statePath)
    if (nodes.length !== 1) throw new SyntaxError("Expected exactly one View here; a Group expands to several")
    return nodes[0]
  }

  lowerProgram(
    program: MunBuilderProgram,
    bindings: UiBindings,
    path: UiIdentityPath,
    statePath: UiStateIdentityPath = path,
  ): MunUiNode[] {
    return program.statements.flatMap((statement, index) =>
      this.lowerNodes(
        statement,
        bindings,
        [...path, "child", index],
        childIdentityPath(statePath, "child", index),
      )
    )
  }

  lowerConditional(
    node: MunConditionalExpression,
    bindings: UiBindings,
    path: UiIdentityPath,
    statePath: UiStateIdentityPath,
  ): MunUiNode {
    const otherwise = node.otherwise
    return {
      kind: "conditional",
      id: this.id("conditional", path),
      condition: lowerValueExpression(node.condition.source, bindings),
      then: this.lowerProgram(
        node.then,
        bindings,
        [...path, "then"],
        childIdentityPath(statePath, "then"),
      ),
      otherwise: !otherwise
        ? []
        : otherwise.kind === "program"
          ? this.lowerProgram(
              otherwise,
              bindings,
              [...path, "otherwise"],
              childIdentityPath(statePath, "otherwise"),
            )
          : [this.lowerConditional(
              otherwise,
              bindings,
              [...path, "otherwise"],
              childIdentityPath(statePath, "otherwise"),
            )],
    }
  }

  applyModifiers(node: MunUiNode, modifiers: readonly ModifierCall[], bindings: UiBindings, path: UiIdentityPath): MunUiNode {
    if (modifiers.length === 0) return node
    const steps: ModifierStep[] = modifiers.map(modifier => {
      const symbols = nativeModifierSymbols(modifier.name)
      if (!symbols) throw new SyntaxError(unsupportedModifier(modifier.name))
      const supplied: ComponentSemanticArgument[] = modifier.arguments.map(argument => componentSemanticArgument(argument, bindings, this.#stateTypes))
      if (modifier.trailing) supplied.push({ type: "function", trailing: true, trailingClosure: modifier.trailing })
      const resolution = resolveContractCall(symbols, supplied, { kind: "modifier", owner: modifier.name, unsupported: swiftUIUnsupportedModifierSignatures(modifier.name) })
      if (!nativeModifiers[resolution.signature]) throw new SyntaxError(`Internal error: no native implementation for .${resolution.signature}`)
      return { modifier, signature: resolution.signature, args: resolution.arguments }
    })
    const animations = steps.flatMap((step, index) => {
      if (step.signature !== "animation(_:value:)") return []
      const plan = animationPlan(argumentSource(step, "animation")!)
      const trigger = argumentSource(step, "value")
      return [{ index, plan, ...(trigger ? { trigger: lowerValueExpression(trigger, bindings) } : {}) }]
    })
    const composer = new NodeComposer(node, animations)
    steps.forEach((step, index) => {
      nativeModifiers[step.signature]({ lowerer: this, composer, args: step.args, bindings, index, modifier: step.modifier, path })
    })
    return composer.finish()
  }

  lowerComponent(
    call: MunCallExpression,
    declaration: MunStructDeclaration,
    semanticView: MunSemanticView,
    callerBindings: UiBindings,
    path: UiIdentityPath,
    statePath: UiStateIdentityPath,
  ): MunUiNode {
    const qualifiedName = semanticView.qualifiedName
    if (this.#componentStack.includes(qualifiedName)) {
      throw new SyntaxError(
        `Recursive native View expansion is not supported: ${[...this.#componentStack, qualifiedName].join(" -> ")}`,
      )
    }

    const supplied: ComponentSemanticArgument[] = call.arguments.map(argument =>
      componentSemanticArgument(argument, callerBindings, this.#stateTypes)
    )
    if (call.trailing) {
      supplied.push({
        type: "function",
        trailing: true,
        trailingBodySource: call.trailing.bodySource,
      })
    }

    const result = resolveSemanticInitializer(
      semanticView.symbol.initializers,
      supplied,
      semanticView.genericParameters,
    )
    if (!result.ok) {
      const hidden = call.arguments.find(argument => argument.label !== undefined && declaration.fields.some(field =>
        field.name === argument.label && (field.access === "private" || field.access === "fileprivate" || field.kind === "state")))
      if (hidden?.label) {
        const field = declaration.fields.find(item => item.name === hidden.label)!
        throw new SyntaxError(field.kind === "state"
          ? `'${declaration.name}.${hidden.label}' is @State, owned by the View; a caller cannot initialize it (pass a @Binding instead)`
          : `'${declaration.name}.${hidden.label}' is ${field.access}; a caller cannot initialize it`)
      }
      const candidates = result.failure.candidates.map(candidate => candidate.signature).join("; ")
      const prefix = result.failure.kind === "ambiguous"
        ? "Ambiguous initializer"
        : "No matching initializer"
      throw new SyntaxError(
        `${prefix} for native View '${declaration.name}'.${candidates ? ` Available initializers: ${candidates}.` : ""}`,
      )
    }

    const selected = semanticView.initializers[result.resolution.initializerIndex]
    if (!selected) {
      throw new SyntaxError(`Native View '${declaration.name}' resolved an unknown initializer`)
    }


    const fieldBindings = new Map<string, MunUiExpression>()
    if (selected.synthesized === "memberwise") {
      for (let index = 0; index < selected.parameters.length; index += 1) {
        const parameter = selected.parameters[index]
        const field = declaration.fields.find(candidate => candidate.name === parameter.name)
        if (!field) continue

        const normalized = result.resolution.arguments[index] as ComponentSemanticArgument | undefined
        const sourceArgument = normalized?.sourceArgument
        if (field.kind === "binding" && sourceArgument?.value.kind === "raw") {
          const binding = bindingStateExpression(sourceArgument.value.source, callerBindings)
          const actualType = this.#stateTypes.get(binding.state)
          if (!actualType) {
            throw new SyntaxError(
              `Native @Binding '${declaration.name}.${field.name}' does not reference known state '${binding.state}'`,
            )
          }
          const expectedType = field.type?.trim()
          if (expectedType && !bindingTypeMatches(expectedType, actualType)) {
            throw new SyntaxError(
              `Native @Binding '${declaration.name}.${field.name}' expects ${expectedType} state, received ${swiftTypeName(actualType)}`,
            )
          }
          fieldBindings.set(field.name, binding)
          continue
        }
        if (sourceArgument?.value.kind === "raw") {
          fieldBindings.set(field.name, lowerValueExpression(sourceArgument.value.source, callerBindings))
          continue
        }
        if (field.initializer !== undefined) {
          fieldBindings.set(field.name, lowerValueExpression(field.initializer, fieldBindings))
          continue
        }
        throw new SyntaxError(
          `Initializer ${selected.signature} did not bind required field '${field.name}'`,
        )
      }
      // Private stored members are not parameters; they keep their defaults.
      for (const field of declaration.fields) {
        if (field.kind === "stored" && !fieldBindings.has(field.name) && field.initializer !== undefined) {
          fieldBindings.set(field.name, lowerValueExpression(field.initializer, fieldBindings))
        }
      }
    } else {
      const initializer = declaration.initializers[selected.index]
      if (!initializer) {
        throw new SyntaxError(`Native View '${declaration.name}' resolved an unknown explicit initializer`)
      }
      const parameterBindings = new Map<string, MunUiExpression>()
      const defaults = initializerDefaultSources(initializer.parametersSource, selected.parameters)
      for (let index = 0; index < selected.parameters.length; index += 1) {
        const parameter = selected.parameters[index]
        const name = parameter.name
        if (!name) throw new SyntaxError(`Native initializer ${selected.signature} has an unnamed parameter`)
        const normalized = result.resolution.arguments[index] as ComponentSemanticArgument | undefined
        const sourceArgument = normalized?.sourceArgument
        const source = sourceArgument?.value.kind === "raw"
          ? sourceArgument.value.source
          : defaults.get(name)
        if (!source) {
          throw new SyntaxError(`Native initializer ${selected.signature} could not resolve parameter '${name}'`)
        }
        if (parameter.kind === "binding") {
          const binding = bindingStateExpression(source, callerBindings)
          const actualType = this.#stateTypes.get(binding.state)
          if (!actualType) {
            throw new SyntaxError(`Native initializer binding '${name}' does not reference known state '${binding.state}'`)
          }
          const expectedType = parameter.type?.trim()
          if (expectedType && !bindingTypeMatches(expectedType, actualType)) {
            throw new SyntaxError(
              `Native initializer binding '${name}' expects ${expectedType} state, received ${actualType}`,
            )
          }
          parameterBindings.set(name, binding)
        } else {
          const scope = new Map<string, MunUiExpression>([...callerBindings, ...parameterBindings])
          parameterBindings.set(name, lowerValueExpression(source, scope))
        }
      }

      const initializerScope = new Map<string, MunUiExpression>([...callerBindings, ...parameterBindings])
      for (const [fieldName, expression] of explicitInitializerAssignments(initializer.bodySource)) {
        const field = declaration.fields.find(candidate => candidate.name === fieldName)
        if (!field) {
          throw new SyntaxError(`Native initializer ${selected.signature} assigns unknown field '${fieldName}'`)
        }
        if (field.kind === "state") {
          throw new SyntaxError(`Native initializer ${selected.signature} cannot replace @State storage '${fieldName}'`)
        }
        const value = lowerValueExpression(expression, initializerScope)
        if (field.kind === "binding" && value.kind !== "state") {
          throw new SyntaxError(`Native initializer ${selected.signature} must bind @Binding field '${fieldName}' to state`)
        }
        fieldBindings.set(fieldName, value)
      }

      for (const field of declaration.fields) {
        if (field.kind === "state" || fieldBindings.has(field.name)) continue
        const parameterValue = parameterBindings.get(field.name)
        if (parameterValue) {
          fieldBindings.set(field.name, parameterValue)
          continue
        }
        if (field.initializer !== undefined) {
          const scope = new Map<string, MunUiExpression>([...parameterBindings, ...fieldBindings])
          fieldBindings.set(field.name, lowerValueExpression(field.initializer, scope))
          continue
        }
        throw new SyntaxError(
          `Initializer ${selected.signature} did not initialize field '${field.name}'`,
        )
      }
    }
    const instancePath = childIdentityPath(statePath, "component", qualifiedName)
    // Everything below depends only on these inputs, the lowerer state the
    // cache key digests, and the declarations recorded as dependencies.
    const inputs = this.#cache
      ? JSON.stringify([identityPathKey(path), instancePath ? identityPathKey(instancePath) : null, [...fieldBindings]], cacheKeyValue)
      : ""
    return this.#lowerInstance(qualifiedName, declaration, inputs, () => {
      this.bindLocalStates(declaration, fieldBindings, instancePath)
      this.#componentStack.push(qualifiedName)
      try {
        return this.lowerBody(
          declaration,
          fieldBindings,
          [...path, "component", qualifiedName, "body"],
          childIdentityPath(instancePath, "body"),
        )
      } finally {
        this.#componentStack.pop()
      }
    })
  }

  lowerCall(
    call: MunCallExpression,
    bindings: UiBindings,
    path: UiIdentityPath,
    statePath: UiStateIdentityPath,
  ): MunUiNode[] {
    const component = this.resolveComponent(call.callee)
    if (component) {
      return [this.lowerComponent(call, component.declaration, component.semanticView, bindings, path, statePath)]
    }
    const supplied: ComponentSemanticArgument[] = call.arguments.map(argument =>
      componentSemanticArgument(argument, bindings, this.#stateTypes)
    )
    if (call.trailing) supplied.push({ type: "function", trailing: true, trailingClosure: call.trailing })

    if (call.callee === "Color") return [colorView(this, rawCallSource(call), path)]
    if (call.callee === "Window") {
      const resolution = resolveContractCall(windowSymbols, supplied, { kind: "view", owner: "Window" })
      const context: NativeCallContext = { lowerer: this, call, args: resolution.arguments, bindings, path, statePath }
      const title = staticTitle(argumentSource(context, "title"), bindings, "Window title")
      const children = stackChildren(context)
      if (children.length !== 1) throw new SyntaxError("Window requires exactly one root content view")
      return [{
        kind: "window",
        id: this.id("window", path),
        title,
        layout: {
          width: lowerValueExpression(argumentSource(context, "width") ?? "640", bindings),
          height: lowerValueExpression(argumentSource(context, "height") ?? "420", bindings),
        },
        accessibility: { role: "window", label: title },
        child: children[0],
      }]
    }

    const symbols = nativeViewInitializerSymbols(call.callee)
    if (symbols) {
      const resolution = resolveContractCall(symbols, supplied, {
        kind: "view",
        owner: call.callee,
        unsupported: swiftUIUnsupportedInitializerSignatures(call.callee),
        webOnly: swiftUIWebOnlyInitializerSignatures(call.callee),
      })
      const implementation = nativeViews[`${call.callee}.${resolution.signature}`]
      if (!implementation) throw new SyntaxError(`Internal error: no native implementation for ${call.callee}.${resolution.signature}`)
      return implementation({ lowerer: this, call, args: resolution.arguments, bindings, path, statePath })
    }

    throw new SyntaxError(
      unsupportedView(call.callee)
        ?? `View '${call.callee}' is neither a SwiftUI View implemented by Mün nor a View declared in this file`,
    )
  }
}

/** `Color.red`, `Color(red: …)`, `Color.red.opacity(0.5)` used as a View, followed by View modifiers. */
function colorViewChain(source: string): { readonly base: MunBuilderNode; readonly colorSource: string; readonly modifiers: readonly ModifierCall[] } | undefined {
  const text = source.trim()
  if (!/^Color\b/.test(text)) return undefined
  const chain = parseMemberChain(text)
  if (!chain) return undefined
  // Color members (named colors, opacity) bind to the Color; the rest are View modifiers.
  let consumed = 0
  if (!chain.ownerCall) {
    if (!chain.members[0] || chain.members[0].arguments) return undefined
    consumed = 1
  }
  while (chain.members[consumed]?.name === "opacity" && consumed > 0 && !chain.ownerCall) consumed += 1
  const colorLength = colorPrefixLength(text, chain.ownerCall ? 0 : consumed)
  const colorSource = text.slice(0, colorLength)
  const rest = text.slice(colorLength)
  const modifiers = rest.trim() ? splitViewChain(`M()${rest}`).modifiers : []
  return { base: { kind: "raw", source: colorSource, range: { start: 0, end: colorLength } }, colorSource, modifiers }
}

function colorPrefixLength(text: string, members: number): number {
  let cursor = "Color".length
  if (text[cursor] === "(") cursor = findMatchingParenthesis(text, cursor) + 1
  for (let index = 0; index < members; index += 1) {
    const name = /^\.[A-Za-z_]\w*/.exec(text.slice(cursor))
    if (!name) break
    cursor += name[0].length
    if (text[cursor] === "(") cursor = findMatchingParenthesis(text, cursor) + 1
  }
  return cursor
}

function rawCallSource(call: MunCallExpression): string {
  return `Color(${call.arguments.map(argument => `${argument.label ? `${argument.label}: ` : ""}${argument.value.kind === "raw" ? argument.value.source.trim() : ""}`).join(", ")})`
}

/** A SwiftUI Color used as a View: a rectangle filled with the color that fills its space. */
function colorView(lowerer: UiLowerer, source: string, path: UiIdentityPath): MunUiNode {
  return {
    kind: "panel",
    id: lowerer.id("panel", path),
    shape: "rectangle",
    layout: flexibleBoth,
    visual: { foreground: { kind: "solid", color: lowerColor(source) } },
  }
}

function stampAction(action: MunUiAction, lowerer: UiLowerer): MunUiAction {
  if (action.kind === "collection") return { ...action, keyPath: lowerer.collectionKeyPath(action.state) }
  if (action.kind === "sequence") {
    return { ...action, actions: action.actions.map(item => stampAction(item, lowerer)) }
  }
  if (action.kind === "conditional") {
    return {
      ...action,
      then: stampAction(action.then, lowerer),
      ...(action.otherwise ? { otherwise: stampAction(action.otherwise, lowerer) } : {}),
    }
  }
  return action
}

/** Resolve collection key paths and control typography after lowering the View tree. */
function finalizeNode<T extends MunUiNode>(node: T, lowerer: UiLowerer): T {
  const visit = (current: MunUiNode): MunUiNode => {
    switch (current.kind) {
      case "action":
        return {
          ...current,
          action: stampAction(current.action, lowerer),
          ...(current.children && {
            // macOS SwiftUI supplies a 13pt control font unless the label
            // already has an explicit or inherited font.
            children: current.children.map(child => visit(inheritTypography(child, { size: 13 }))),
          }),
        }
      case "window":
        return { ...current, child: visit(current.child) }
      case "conditional":
        return { ...current, then: current.then.map(visit), otherwise: current.otherwise.map(visit) }
      case "column":
      case "row":
      case "overlay":
      case "scroll":
      case "forEach":
        return { ...current, children: current.children.map(visit) } as MunUiNode
      default:
        return current
    }
  }
  return visit(node) as T
}

/**
 * Lower canonical Mün source into renderer-independent semantic UI IR.
 *
 * This pass intentionally runs from Mün's parsed builder/struct representation,
 * before the legacy web compiler materializes div/span/style templates.
 */
export function compileMunUiProgram(
  source: string,
  fileName = "mun-source.mun",
  options: MunUiCompileOptions = {},
): MunUiProgram {
  return lowerMunUiProgram(source, fileName, options).program
}

/** Development-only facts about a compiled program, never part of the IR. */
export interface MunDevProgramMetadata {
  readonly states: readonly { readonly name: string; readonly type: string; readonly scope?: string }[]
  readonly nodes: readonly {
    readonly id: string
    readonly start: number
    readonly end: number
    readonly component?: string
    readonly file?: string
    readonly line?: number
    readonly column?: number
    readonly endLine?: number
    readonly endColumn?: number
  }[]
}

/**
 * Compile for the development toolchain: the canonical production IR plus
 * separate metadata (declared state types) used for hot-reload compatibility.
 */
export interface MunDevCompileStats {
  /** View declarations canonically validated (unchanged, previously valid ones are skipped). */
  readonly declarationsChecked: number
  /** Distinct custom View declarations present in the lowered program. */
  readonly viewDeclarationsLowered: number
  /** Present when a lowering cache was supplied: what was lowered vs reused. */
  readonly lowering?: MunLoweringCacheStats
}

function countStructDeclarations(structs: readonly MunStructDeclaration[]): number {
  return structs.reduce((count, declaration) => count + 1 + countStructDeclarations(declaration.nested ?? []), 0)
}

function devCompileResult(
  program: MunUiProgram,
  lowerer: UiLowerer,
  declarationsChecked: number,
  lowering?: MunLoweringCacheStats,
): { program: MunUiProgram; metadata: MunDevProgramMetadata; stats: MunDevCompileStats } {
  const types = lowerer.declaredStateTypes()
  return {
    program,
    metadata: {
      states: program.states.map(state => ({
        name: state.name,
        type: types.get(state.name) ?? (state.initial === null ? "nil" : typeof state.initial),
        ...(state.scope ? { scope: state.scope } : {}),
      })),
      nodes: lowerer.sourceSpans(),
    },
    stats: {
      declarationsChecked,
      viewDeclarationsLowered: lowerer.loweredViewDeclarations().size,
      ...(lowering ? { lowering } : {}),
    },
  }
}

export function compileMunDevProgram(
  source: string,
  fileName = "mun-source.mun",
  options: MunUiCompileOptions = {},
): { program: MunUiProgram; metadata: MunDevProgramMetadata; stats: MunDevCompileStats } {
  const structs = parseMunStructs(source)
  const { program, lowerer, declarationsChecked, lowering } = lowerMunUiProgram(source, fileName, options, structs)
  return devCompileResult(program, lowerer, declarationsChecked, lowering)
}

/**
 * Development compile using an already-parsed struct forest. Project tooling
 * uses this to keep unchanged source files out of the struct-parser hot path.
 * Ranges in the provided structs must refer to offsets in source.
 */
export function compileMunDevProgramFromStructs(
  source: string,
  structs: readonly MunStructDeclaration[],
  fileName = "mun-source.mun",
  options: MunUiCompileOptions = {},
): { program: MunUiProgram; metadata: MunDevProgramMetadata; stats: MunDevCompileStats } {
  const { program, lowerer, declarationsChecked, lowering } = lowerMunUiProgram(source, fileName, options, structs)
  return devCompileResult(program, lowerer, declarationsChecked, lowering)
}

/**
 * Declaration texts that passed canonical validation. Validation of a
 * declaration depends only on its own text (offsets matter only for errors,
 * and failures are never cached), so unchanged declarations are not rechecked.
 */
const validatedDeclarations = new Set<string>()

/** Validate declarations not already proven valid; returns how many were checked. */
function validateChangedDeclarations(structs: readonly MunStructDeclaration[]): number {
  let checked = 0
  for (const declaration of structs) {
    if (validatedDeclarations.has(declaration.source)) continue
    validateCanonicalDeclarations([declaration])
    checked += countStructDeclarations([declaration])
    if (validatedDeclarations.size >= parsedExpressionLimit) validatedDeclarations.clear()
    validatedDeclarations.add(declaration.source)
  }
  return checked
}

/**
 * Custom layouts (`struct X: Layout`) run measure/place code against live DOM
 * boxes and exist only on the web renderers. The semantic UI IR (and every
 * native backend built on it) has no equivalent, so say so instead of
 * reporting the container as an unknown View.
 */
function assertNoCustomLayout(source: string, fileName: string): void {
  const [layout] = findLayoutStructs(source)
  if (!layout) return
  const line = source.slice(0, layout.start).split("\n").length
  throw new SyntaxError(
    `${fileName}:${line}: custom Layout '${layout.name}' is unsupported by the Mün semantic UI IR and native backends; `
    + "custom layouts are available only on the web family (@mun-ui/web, @mun-ui/react, @mun-ui/vue)",
  )
}

/** Native has no Text with several styles, so name the join instead of the `+` the lowerer stops at. */
function assertNoJoinedText(source: string): void {
  const joined = lowerJoinedText(source)
  if (joined === source) return
  let offset = 0
  while (joined[offset] === source[offset]) offset += 1
  throw syntaxError("Native Mün cannot join styled Texts yet. Use one Text, or an HStack of Texts.", offset)
}

/** The hidden states that the actions of a lowered tree write their `let` constants to. */
function actionLocalStates(root: unknown): MunUiState[] {
  const names = new Set<string>()
  const visit = (value: unknown): void => {
    if (typeof value !== "object" || value === null) return
    const { kind, state } = value as { kind?: unknown; state?: unknown }
    if (kind === "set-state" && typeof state === "string" && state.startsWith(localStatePrefix)) names.add(state)
    for (const nested of Object.values(value)) visit(nested)
  }
  visit(root)
  return [...names].map(name => ({ name, initial: null }))
}

function lowerMunUiProgram(
  source: string,
  fileName: string,
  options: MunUiCompileOptions,
  preparedStructs?: readonly MunStructDeclaration[],
): { program: MunUiProgram; lowerer: UiLowerer; declarationsChecked: number; lowering?: MunLoweringCacheStats } {
  assertCanonicalMunSource(source, fileName)
  assertNoCustomLayout(source, fileName)
  const structs = preparedStructs ?? parseMunStructs(source)
  if (structs.length === 0) throw new SyntaxError("Native Mün requires a View struct entry point")
  // Canonical declaration rules (Swift type spellings, access levels). The
  // legacy compatibility pipelines keep accepting TypeScript spellings.
  const declarationsChecked = validateChangedDeclarations(structs)

  const requestedEntry = entryName(source, structs[0].name)
  const entry = structs.find(structure => structure.name === requestedEntry) ?? structs[0]
  const states = stateDeclarations(source)
  const cache = options.loweringCache
  cache?.begin()
  const lowerer = new UiLowerer(structs, states, cache)
  let lowered
  try {
    lowered = finalizeNode(lowerer.lowerEntry(entry), lowerer)
  } catch (error) {
    // Looked for only once lowering failed: a program that lowers has no joined Text.
    assertNoJoinedText(source)
    throw error
  }
  const title = options.windowTitle ?? "Mün"
  const root: MunUiWindowNode = lowered.kind === "window"
    ? lowered
    : {
        kind: "window",
        id: "window-root",
        title,
        layout: {
          width: literal(options.windowWidth ?? 640),
          height: literal(options.windowHeight ?? 420),
        },
        accessibility: { role: "window", label: title },
        child: lowered,
      }

  return {
    program: {
      version: 1,
      sourceLanguage: "mun",
      entry: entry.name,
      states: [...lowerer.states(), ...actionLocalStates(root)],
      root,
    },
    lowerer,
    declarationsChecked,
    // Committed only after the whole program lowered: a failed compile keeps
    // the previous entries for reuse once the error is fixed.
    ...(cache ? { lowering: cache.commit(lowerer.dependencyGraph()) } : {}),
  }
}
