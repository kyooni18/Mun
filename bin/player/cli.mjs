#!/usr/bin/env bun
import { playerMain } from './player.mjs'
import { collectRuntime } from './runtime.mjs'

await playerMain(process.argv.slice(2), collectRuntime())
