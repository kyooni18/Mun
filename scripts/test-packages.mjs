import { readdirSync, readFileSync } from "node:fs"
import { spawnSync } from "node:child_process"

// Runtime/DX suites have separate gates, and React is legacy (pnpm test:react). Browser suites require installed
// Playwright browsers and are covered by the release/browser CI jobs.
const { scripts } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
const separate = new Set(["test:runtime", "test:react", "test:dx", ...Object.keys(scripts).filter(key => key.startsWith("test:browser"))]
  .flatMap(key => scripts[key].match(/tests\/[\w-]+\.test\.mjs/g) ?? []))
const tests = readdirSync(new URL("../tests/", import.meta.url))
  .filter(name => name.endsWith(".test.mjs"))
  .map(name => `tests/${name}`)
  .filter(path => !separate.has(path))
  .sort()
// Time-sensitive animation assertions can miss entire frames on busy CI hosts.
const concurrency = process.env.MUN_TEST_CONCURRENCY ?? "4"
const result = spawnSync(process.execPath, ["--test", `--test-concurrency=${concurrency}`, ...tests], { stdio: "inherit" })
if (result.error) throw result.error
if (result.signal) throw new Error(`Test runner terminated by ${result.signal}`)
process.exitCode = result.status ?? 1
