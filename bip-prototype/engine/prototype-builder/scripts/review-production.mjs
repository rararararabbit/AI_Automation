#!/usr/bin/env node
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
if (process.argv.includes("--help")) console.log("See assets/runtime/references/production-workflow.md and the terminal INSTANCE-CONTRACT.md for review arguments.");
else {const r=spawnSync(process.execPath,[fileURLToPath(new URL("../packages/bip-support/scripts/review-production.mjs",import.meta.url)),...process.argv.slice(2)],{stdio:"inherit"});if(r.error)throw r.error;process.exitCode=r.status??1;}
