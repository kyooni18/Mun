#!/usr/bin/env node
// mun-types [--check] [paths...]: write x.d.mun.ts beside every x.mun so `tsc`
// type-checks imports of .mun modules. --check writes nothing and fails when a
// sidecar is missing or stale.
import { findMunFiles, munDeclarationPath, writeMunDeclarations } from "./declarations.js"

const args = process.argv.slice(2)
const check = args.includes("--check")
const roots = args.filter(arg => arg !== "--check")
let stale = 0
let failed = 0
for (const file of (roots.length ? roots : ["src"]).flatMap(findMunFiles)) {
  try {
    if (writeMunDeclarations(file, undefined, check)) {
      stale += 1
      console.log(`${check ? "stale" : "wrote"} ${munDeclarationPath(file)}`)
    }
  } catch (error) {
    failed += 1
    console.error(`${file}: ${error instanceof Error ? error.message : String(error)}`)
  }
}
if (failed || (check && stale)) process.exit(1)
