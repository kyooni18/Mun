import ts from "typescript"
import { compileMunFile } from "../../packages/compiler/dist/index.js"

const dist = path => new URL(`../../packages/${path}`, import.meta.url).href
const specifiers = {
  "@mun-ui/core/compat": dist("core/dist/compat.js"),
  "@mun-ui/core/internal/runtime": dist("core/dist/internal-runtime.js"),
  "@mun-ui/core/router": dist("core/dist/router.js"),
  "@mun-ui/core/form": dist("core/dist/form.js"),
  "@mun-ui/core/query": dist("core/dist/query.js"),
  "@mun-ui/core": dist("core/dist/index.js"),
}

/** Compiles one `.mun` source and imports it, resolving @mun-ui/core specifiers to dist. */
export async function loadMun(source, name = "Test", extraSpecifiers = {}) {
  const { code } = compileMunFile(source, `${name}.mun`)
  let js = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
  for (const [specifier, url] of Object.entries({ ...extraSpecifiers, ...specifiers })) js = js.replaceAll(JSON.stringify(specifier), JSON.stringify(url))
  return import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`)
}

export const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve() }
