#!/usr/bin/env node
// Compatibility forwarder: the production pipeline moved to packages/bip-support/scripts/produce.mjs as part of the
// BIP-family package. This module exports nothing and spawns rather than re-exports, because the real file parses
// `process.argv` and runs the whole generation at module scope - a re-export here would execute the pipeline once on
// import and a second time from the spawn.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

if (!process.argv[1] || path.resolve(process.argv[1]) !== fileURLToPath(import.meta.url)) {
  throw new Error('assets/runtime/scripts/produce.mjs 只是兼容转发：请直接使用 packages/bip-support/scripts/produce.mjs');
}
const target = fileURLToPath(new URL('../../../packages/bip-support/scripts/produce.mjs', import.meta.url));
const outcome = spawnSync(process.execPath, [target, ...process.argv.slice(2)], { stdio: 'inherit' });
if (outcome.error) throw outcome.error;
process.exitCode = outcome.status ?? 1;
