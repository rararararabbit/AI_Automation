#!/usr/bin/env node
// Compatibility forwarder: the project-memory CLI moved to packages/bip-support/scripts/memory.mjs as part of the
// BIP-family package. Spawn rather than re-export: the real file reads `process.argv` at module scope, so importing
// it from here would run a command that was never asked for.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

if (!process.argv[1] || path.resolve(process.argv[1]) !== fileURLToPath(import.meta.url)) {
  throw new Error('assets/runtime/scripts/memory.mjs 只是兼容转发：请使用 packages/bip-support/scripts/memory.mjs 或直接导入 memory/store.mjs');
}
const target = fileURLToPath(new URL('../../../packages/bip-support/scripts/memory.mjs', import.meta.url));
const outcome = spawnSync(process.execPath, [target, ...process.argv.slice(2)], { stdio: 'inherit' });
if (outcome.error) throw outcome.error;
process.exitCode = outcome.status ?? 1;
