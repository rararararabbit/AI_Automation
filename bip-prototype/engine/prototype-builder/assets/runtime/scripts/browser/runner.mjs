#!/usr/bin/env node
// Compatibility forwarder for the moved browser acceptance runner. This one spawns rather than
// re-exports, because the real module runs its acceptance when executed as a program.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const target = fileURLToPath(new URL('../../../../packages/bip-support/browser/runner.mjs', import.meta.url));
const outcome = spawnSync(process.execPath, [target, ...process.argv.slice(2)], { stdio: 'inherit' });
if (outcome.error) throw outcome.error;
process.exitCode = outcome.status ?? 1;
