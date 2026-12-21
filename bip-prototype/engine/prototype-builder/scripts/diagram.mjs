#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const entry = fileURLToPath(new URL('../assets/runtime/scripts/diagram/cli.mjs', import.meta.url));
const outcome = spawnSync(process.execPath, [entry, ...process.argv.slice(2)], { stdio: 'inherit' });
if (outcome.error) throw outcome.error;
process.exitCode = outcome.status ?? 1;
