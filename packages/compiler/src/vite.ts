import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import * as ts from "typescript"
import { createMunSourceMap } from "./source-map.js"
import { hasMunSyntax, transformMunSource } from "./pipeline.js"
import { staticModifierNames } from "./specialization.js"
import { createMunExecutionPlan } from "./execution-plan.js"
import { generateVueHostModule } from "./vue-host.js"
import { assertCanonicalMunSource } from "./analysis.js"
import type { MunSourceMap, MunTransformResult, MunVitePluginOptions } from "./types.js"
import { munDeclarationPath, writeMunDeclarations } from "./declarations.js"

const MUN_SOURCE_RE = /\.mun(?:\.tsx?)?$/i
const HOST_SCRIPT_RE = /\.[cm]?[jt]sx?$/i
const DEFAULT_RESOLVE_EXTENSIONS = [".mjs", ".js", ".mts", ".ts", ".jsx", ".tsx", ".json"]
const MUN_BINDING_HINT_RE = /\$[A-Za-z_$]/
const MUN_STRUCT_HINT_RE = /\bstruct\s+[A-Z][A-Za-z0-9_$]*(?:\s*<[^>{}]*>)?\s*:\s*View\b/
const MUN_BUILDER_HINT_RE = /\b[A-Z][A-Za-z0-9_$]*(?:\.[A-Z][A-Za-z0-9_$]*)?\s*\([^{}\n]*\)\s*\{/
const MUN_LABELED_CALL_HINT_RE = /\b[A-Z][A-Za-z0-9_$]*(?:\.[A-Z][A-Za-z0-9_$]*)?\s*\([^()\n]*:[^()\n]*\)/
const MUN_MODIFIER_HINT_RE = new RegExp(`\\.(?:${[...staticModifierNames].join("|")})\\s*\\(`)

function hasCheapMunHint(source: string, fileName: string, allowRawHtml: boolean): boolean {
  if (MUN_SOURCE_RE.test(fileName)) return true
  if (MUN_BINDING_HINT_RE.test(source) || MUN_STRUCT_HINT_RE.test(source)
    || MUN_BUILDER_HINT_RE.test(source) || MUN_LABELED_CALL_HINT_RE.test(source)
    || MUN_MODIFIER_HINT_RE.test(source)) return true
  return allowRawHtml && /<[A-Za-z][^>]*>/.test(source)
}

function isMunVueScript(attributes: string): boolean {
  const language = /\blang\s*=\s*(["'])([^"']+)\1/i.exec(attributes)?.[2]
  return !language || /^(?:mun|js|jsx|ts|tsx|mts|cts)$/i.test(language)
}

function isGeneratedVueScript(source: string): boolean {
  return /\b_defineComponent\(\{/.test(source)
    && /\bsetup\(__props(?:\s*,|\s*\))/.test(source)
    && /\b(?:_openBlock|_createBlock|_createElementBlock)\b/.test(source)
}

function transformVueSfcSource(source: string, fileName: string): string {
  const script = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi
  let output = source
  let changed = false
  let match: RegExpExecArray | null
  while ((match = script.exec(source))) {
    if (!isMunVueScript(match[1])) continue
    const language = /\blang\s*=\s*(["'])([^"']+)\1/i.exec(match[1])?.[2] ?? "ts"
    if (!hasMunSyntax(match[2], !/^(?:tsx|jsx)$/i.test(language))) continue
    const transformed = transformMunSource(match[2], `${fileName}#script`)
    if (transformed === match[2]) continue
    const bodyStart = match.index + match[0].indexOf(match[2])
    const outputStart = bodyStart + (output.length - source.length)
    output = output.slice(0, outputStart) + transformed + output.slice(outputStart + match[2].length)
    changed = true
  }
  return changed ? output : source
}

function emptySourceMap(id: string): MunSourceMap {
  return {
    version: 3,
    file: id,
    sources: [id],
    sourcesContent: [],
    names: [],
    mappings: "",
    x_mun: { lineMappings: [], segments: [] },
  }
}


function emitCanonicalMunJavaScript(code: string, fileName: string): string {
  return ts.transpileModule(code, {
    fileName: fileName + ".ts",
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      verbatimModuleSyntax: true,
    },
  }).outputText
}

/**
 * Wrap a compiled .mun module for hot replacement. The prefix stays on the
 * first line so later lines keep their source-map positions.
 */
function withHotReplacement(code: string): string {
  return `import { hotScope as __munHotScope, hotUpdated as __munHotUpdated } from "@mun-ui/core/internal/hot"; __munHotScope(import.meta.url); ${code}
__munHotScope(undefined)
if (import.meta.hot) import.meta.hot.accept(() => __munHotUpdated())
`
}

/**
 * Give a compiler error the `loc` and `frame` that Vite's overlay and terminal print, and put
 * the position in the message. An offset outside the authored file belongs to generated code.
 */
function locateError(error: unknown, source: string, id: string): unknown {
  if (!(error instanceof Error)) return error
  const located = error as Error & { offset?: unknown; id?: string; loc?: object; frame?: string }
  if (located.loc || typeof located.offset !== "number" || located.offset < 0 || located.offset > source.length) return error
  const before = source.slice(0, located.offset).split("\n")
  const line = before.length
  const column = before[line - 1].length
  const lines = source.split("\n")
  const from = Math.max(0, line - 3)
  const width = String(line + 2).length
  located.id = id
  located.loc = { file: id, line, column }
  located.frame = lines.slice(from, line + 2).flatMap((text, index) => {
    const number = from + index + 1
    const row = `${String(number).padStart(width)} | ${text}`
    return number === line ? [row, `${" ".repeat(width)} | ${" ".repeat(column)}^`] : [row]
  }).join("\n")
  located.message = `${located.message} (${line}:${column + 1})`
  return located
}

/**
 * Parts of the web renderer an app only pays for when it uses them. By default the
 * renderer brings all of them. A client build drops that import and names, in each
 * module that mentions a feature, the ones to load with it. The renderer loads
 * anything missed here on first use, which is too late for an animation that starts
 * at once, while a needless match only costs bytes: the patterns are broad.
 */
const WEB_FEATURES: readonly (readonly [name: string, mention: RegExp])[] = [
  // Both switches animate without being asked to.
  ["motion", /animat|transition|transaction|matchedGeometry|keyframe|\b(?:Toggle|Switch)\b/i],
  ["controls", /\bMenu\b|contextMenu|RadioGroup|\bNavigation[A-Z]/],
  // The stylesheet of named control styles, also behind menus, dialogs and semantic host tags.
  ["control-styles", /(?:button|toggle|picker|form|textField|textEditor|list|label|progressView)Style|controlSize|imageScale|containerRelativeFrame|buttonBorderShape|redacted|\bdestructive\b|\bcancel\b|accessibility(?:Heading|Container)|[mM]enu\b|\b[sS]heet\b|\b[aA]lert\b|[cC]onfirmationDialog|\b[pP]opover\b|fullScreenCover/],
  ["presentation", /\bsheet\b|\bSheet\b|\balert\b|\bAlert\b|[cC]onfirmationDialog|\b[pP]opover\b|fullScreenCover/],
  ["corners", /\bCapsule\b|\bcapsule\b|RoundedRectangle|roundedRectangle|[cC]ontinuous/],
  ["effects", /colorMultiply|luminanceToAlpha|scrollBounceBehavior|scaleEffect|rotationEffect|rotation3DEffect|\.offset\s*\(|transformEffect|projectionEffect/],
  ["text-layout", /truncationMode|minimumScaleFactor|allowsTightening/],
  // Rows patched one by one; also hosts whose children come from an array.
  ["collections", /ForEach|\bList\b|\.map\s*\(/],
  // Virtualized stacks. A missed one stays empty until this is there.
  ["lazy", /Lazy[A-Z]|lazyView/],
]
/** The same for modifiers whose code lives in `@mun-ui/core`. A missed one shows its content unmodified until it loads. */
const CORE_FEATURES: typeof WEB_FEATURES = [
  ["input", /onKeyPress|onContinuousHover|onExitCommand|\bfocused\b/],
  ["dialogs", /\bsheet\b|\balert\b|confirmationDialog|contextMenu/],
  ["text-input", /textContentType|keyboardType|autocorrectionDisabled|textInputAutocapitalization|submitLabel|fieldName/],
  ["traits", /accessibility(?:Add|Remove)Traits/],
]
const WEB_FEATURE_PREFIX = "virtual:mun-web/"
const CORE_FEATURE_PREFIX = "virtual:mun-core/"
const MISSING_WEB_FEATURE = "\0mun-web-feature-missing"

const ALL_FEATURES_RE = /[\\/](web|core)[\\/]dist[\\/]all-features\.js$/

const ownPackages = new Map<string, boolean>()
/** Mün's own packages define every feature's names without using them. */
function isMunPackage(directory: string): boolean {
  const known = ownPackages.get(directory)
  if (known !== undefined) return known
  const manifest = join(directory, "package.json")
  let own = false
  if (existsSync(manifest)) {
    const { name } = JSON.parse(readFileSync(manifest, "utf8")) as { name?: string }
    own = name?.startsWith("@mun-ui/") ?? false
    // A nameless manifest only sets the module type of a build folder.
    if (!name && dirname(directory) !== directory) own = isMunPackage(dirname(directory))
  } else if (dirname(directory) !== directory) own = isMunPackage(dirname(directory))
  ownPackages.set(directory, own)
  return own
}

function webFeatureImports(source: string, id: string): string {
  const fileName = id.split("?", 1)[0]
  // `?raw`, `?url` and the Vue host module do not run this source.
  if (/[?&](?:raw|url|vue-host)\b/.test(id)) return ""
  if (!MUN_SOURCE_RE.test(fileName)) {
    if (!HOST_SCRIPT_RE.test(fileName) || !source.includes("@mun-ui/")) return ""
    if (/[\\/](?:node_modules|dist)[\\/]/.test(fileName) && isMunPackage(dirname(fileName))) return ""
  }
  const imports = (features: typeof WEB_FEATURES, prefix: string): string => features.filter(([, mention]) => mention.test(source))
    .map(([name]) => `\nimport ${JSON.stringify(prefix + name)}`).join("")
  return imports(CORE_FEATURES, CORE_FEATURE_PREFIX) + imports(WEB_FEATURES, WEB_FEATURE_PREFIX)
}

interface ResolveContext {
  resolve(source: string, importer?: string, options?: { skipSelf?: boolean }): Promise<{ id: string } | null>
}

export function createMunVitePlugin(options: MunVitePluginOptions = {}) {
  const cache = new Map<string, { source: string; result: MunTransformResult | null }>()
  const maximumCacheEntries = 128
  const remember = (key: string, value: { source: string; result: MunTransformResult | null }): void => {
    cache.delete(key)
    cache.set(key, value)
    while (cache.size > maximumCacheEntries) {
      const oldest = cache.keys().next().value as string | undefined
      if (oldest === undefined) break
      cache.delete(oldest)
    }
  }
  let sourceMapEnabled = options.sourceMap !== false
  // Dev server only: .mun modules accept their own updates and re-run under
  // a hot scope, so View types keep their identity and mounted State survives.
  let serving = false
  // Set by a Vite client build. The dev server and other callers keep every web feature.
  let buildRoot: string | undefined
  const transform = (source: string, id: string): MunTransformResult | null => {
    const fileName = id.split("?", 1)[0]
    const query = id.slice(fileName.length + (id.includes("?") ? 1 : 0))
    // Compiled workspace packages are already TypeScript output. Re-running
    // Mun lowering over their JavaScript can mistake ordinary method calls
    // for authoring syntax and corrupt otherwise valid module code.
    if (/[\\/]node_modules[\\/]/.test(fileName) || /[\\/]dist[\\/]/.test(fileName)) return null
    const isVue = /\.vue$/i.test(fileName)
    const isVueHostModule = MUN_SOURCE_RE.test(fileName) && /(?:^|&)vue-host(?:=1)?(?:&|$)/.test(query)
    if (isVueHostModule) {
      if (!options.vueHost?.factoryImport) {
        throw new TypeError(`Mun Vue host import requires vite option vueHost.factoryImport (${id})`)
      }
      if (options.include) {
        options.include.lastIndex = 0
        if (!options.include.test(fileName)) return null
      }
      const generated = generateVueHostModule(source, fileName, {
        viewImport: fileName,
        hostFactoryImport: options.vueHost.factoryImport,
        // Vite sees this module under a custom .mun id. Emit executable JS
        // rather than relying on a later TypeScript loader to strip host-only
        // interfaces/assertions from that custom extension.
        emitTypes: false,
      })
      return {
        code: generated.code,
        map: sourceMapEnabled ? createMunSourceMap(source, generated.code, id) : emptySourceMap(id),
      }
    }
    const isVueTemplate = isVue && /(?:^|&)type=template(?:&|$)/.test(query)
    const isVueStyle = isVue && /(?:^|&)type=style(?:&|$)/.test(query)
    const isVueScript = isVue && (
      /(?:^|&)type=script(?:&|$)/.test(query)
      || (!isVueTemplate && !isVueStyle && !/<(?:script|template)\b/i.test(source))
    )
    if (!isVue && !MUN_SOURCE_RE.test(fileName) && !HOST_SCRIPT_RE.test(fileName)) return null
    if (options.include) {
      options.include.lastIndex = 0
      if (!options.include.test(fileName)) return null
    }
    if (isVue && (isVueTemplate || isVueStyle)) return null
    const cacheKey = isVue ? id : fileName
    // Check the exact-source cache before any parser-backed syntax probe. This
    // is especially important for Vite's dependency scan, which can invoke
    // the same transform hook again for unchanged plain TS/JS modules.
    const cached = cache.get(cacheKey)
    if (cached?.source === source) {
      remember(cacheKey, cached)
      return cached.result
    }
    if (isVueScript && isGeneratedVueScript(source)) {
      remember(cacheKey, { source, result: null })
      return null
    }
    const vueSource = isVue && !isVueScript
      ? transformVueSfcSource(source, fileName)
      : source
    const allowRawHtml = isVueScript
      ? !/(?:^|&)lang\.(?:tsx|jsx)(?:&|$)/.test(query)
      : false
    if (!isVue && !hasCheapMunHint(source, fileName, false)) {
      remember(cacheKey, { source, result: null })
      return null
    }
    if (!isVue && !MUN_SOURCE_RE.test(fileName) && !hasMunSyntax(source, false)) {
      remember(cacheKey, { source, result: null })
      return null
    }
    if (isVue && vueSource === source && !isVueScript) {
      remember(cacheKey, { source, result: null })
      return null
    }
    if (isVueScript && !hasCheapMunHint(source, fileName, allowRawHtml)) {
      remember(cacheKey, { source, result: null })
      return null
    }
    if (isVueScript && !hasMunSyntax(source, allowRawHtml)) {
      remember(cacheKey, { source, result: null })
      return null
    }
    if (!isVue && /\.mun$/i.test(fileName)) assertCanonicalMunSource(source, fileName)
    if (options.declarations && /\.mun$/i.test(fileName)) {
      // Types are a convenience for the editor and tsc; never fail the build on them.
      try { writeMunDeclarations(fileName, source) } catch (error) { console.warn(`[mun] ${munDeclarationPath(fileName)}: ${error instanceof Error ? error.message : String(error)}`) }
    }
    let lowered: string
    try {
      lowered = isVue && !isVueScript ? vueSource : transformMunSource(source, fileName)
    } catch (error) {
      throw locateError(error, source, fileName)
    }
    const emitted = !isVue && /\.mun$/i.test(fileName)
      ? emitCanonicalMunJavaScript(lowered, fileName)
      : lowered
    const code = serving && /\.mun$/i.test(fileName) ? withHotReplacement(emitted) : emitted
    const transformed = code === source ? null : {
      code,
      map: sourceMapEnabled ? createMunSourceMap(source, code, fileName) : emptySourceMap(fileName),
    }
    if (transformed && options.onExecutionPlan) {
      options.onExecutionPlan(createMunExecutionPlan(code, fileName), id)
    }
    remember(cacheKey, { source, result: transformed })
    return transformed
  }
  const dependencyScanPlugin = {
    name: "mun-compiler:dependency-scan",
    transform,
  }
  return {
    name: "mun-compiler",
    enforce: "pre" as const,
    configResolved(resolvedConfig: { command?: string; root?: string; build?: { ssr?: unknown; sourcemap?: boolean | "inline" | "hidden" } }) {
      buildRoot = resolvedConfig.command === "build" && !resolvedConfig.build?.ssr ? resolvedConfig.root : undefined
      serving = resolvedConfig.command === "serve"
      // Direct unit tests and non-Vite callers have no resolved config, so the
      // option defaults to the historical detailed-map behavior. In a real
      // Vite build, honor build.sourcemap unless explicitly overridden.
      if (options.sourceMap === undefined) sourceMapEnabled = Boolean(resolvedConfig.build?.sourcemap)
    },
    config(userConfig: { resolve?: { extensions?: readonly string[] } } = {}) {
      const hostExtensions = userConfig.resolve?.extensions ?? DEFAULT_RESOLVE_EXTENSIONS
      return {
        resolve: {
          extensions: [...new Set([".mun", ".mun.ts", ".mun.tsx", ...hostExtensions])],
        },
        optimizeDeps: {
          rolldownOptions: {
            plugins: [dependencyScanPlugin],
          },
        },
      }
    },
    handleHotUpdate(context: { file: string; modules?: unknown[] }) {
      // Invalidate only modules derived from the changed authoring file. Vite
      // keeps the live module graph and renderer state while the compiler drops
      // stale source/codegen entries for the next transform. Query modules such
      // as .mun?vue-host are invalidated together with the source module.
      const normalized = context.file.replace(/\\/g, "/")
      for (const key of [...cache.keys()]) {
        const candidate = key.split("?", 1)[0].replace(/\\/g, "/")
        if (candidate === normalized) cache.delete(key)
      }
      return context.modules
    },
    async resolveId(this: ResolveContext, source: string) {
      const prefix = [WEB_FEATURE_PREFIX, CORE_FEATURE_PREFIX].find(prefix => source.startsWith(prefix))
      if (!prefix) return undefined
      // Beside the package the app really uses, also when an alias points it elsewhere.
      const entry = await this.resolve(prefix === CORE_FEATURE_PREFIX ? "@mun-ui/core" : "@mun-ui/web", join(buildRoot ?? ".", "index.html"), { skipSelf: true })
      const feature = entry && join(dirname(entry.id.split("?", 1)[0]), "features", `${source.slice(prefix.length)}.js`)
      // Without one (a React or Vue host, or an older web renderer) there is nothing to load.
      if (!feature || !existsSync(feature)) return MISSING_WEB_FEATURE
      return { id: feature.replace(/\\/g, "/"), moduleSideEffects: true }
    },
    load(id: string) {
      return id === MISSING_WEB_FEATURE ? "" : undefined
    },
    transform(source: string, id: string, transformOptions?: { ssr?: boolean }) {
      const result = transform(source, id)
      if (buildRoot === undefined || transformOptions?.ssr) return result
      const all = ALL_FEATURES_RE.exec(id)
      // Core has the code that fetches a missed feature in a module of its own.
      if (all) return { code: all[1] === "core" ? 'import "./on-demand.js"' : "export {}", map: null }
      // Appended, so the source keeps its positions and its map.
      const imports = webFeatureImports(source, id)
      return imports ? { code: (result?.code ?? source) + imports, map: result?.map ?? null } : result
    },
  }
}
