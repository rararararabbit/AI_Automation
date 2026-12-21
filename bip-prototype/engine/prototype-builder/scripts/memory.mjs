#!/usr/bin/env node
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
if (process.argv.includes("--help")) console.log("register | record | build | query | lint | promote; all commands require --root <project directory>. See workflows/memory.md.");
else {const r=spawnSync(process.execPath,[fileURLToPath(new URL("../packages/bip-support/scripts/memory.mjs",import.meta.url)),...process.argv.slice(2)],{stdio:"inherit"});if(r.error)throw r.error;process.exitCode=r.status??1;}
