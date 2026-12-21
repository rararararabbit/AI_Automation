#!/usr/bin/env node
// Compatibility forwarder: this module moved to packages/bip-support/scripts/review-production.mjs as part of the BIP-family package. Importing it
// from here still works, and running it as a program spawns the real file - the moved module only runs its
// CLI when it is the entry point itself, so a plain re-export would silently do nothing.
export * from '../../../packages/bip-support/scripts/review-production.mjs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = fileURLToPath(new URL('../../../packages/bip-support/scripts/review-production.mjs', import.meta.url));
  const outcome = spawnSync(process.execPath, [target, ...process.argv.slice(2)], { stdio: 'inherit' });
  if (outcome.error) throw outcome.error;
  process.exitCode = outcome.status ?? 1;
}
