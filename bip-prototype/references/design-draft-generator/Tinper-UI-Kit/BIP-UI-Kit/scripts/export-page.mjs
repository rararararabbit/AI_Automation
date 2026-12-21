import { readState, assertReadyForProduction } from "./workflow-state.mjs";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { resolveUserHtmlOutput } from "./resolve-user-html-output.mjs";

const projectRoot = fs.realpathSync(fileURLToPath(new URL("..", import.meta.url)));

const args = new Map();
for (let index = 2; index < process.argv.length; index += 1) {
  const arg = process.argv[index];
  if (arg.startsWith("--")) {
    const key = arg.slice(2);
    const next = process.argv[index + 1];
    if (next && !next.startsWith("--")) {
      args.set(key, next);
      index += 1;
    } else {
      args.set(key, "true");
    }
  }
}

// User-page export always requires the project-local review receipts.
const workflowPath = path.join(projectRoot, "..", "workflow-state.json");
try { assertReadyForProduction({state: readState(workflowPath)}); }
catch (error) { console.error(`Workflow confirmation blocked: ${error.message}`); process.exit(1); }

const pageId = args.get("page-id") || "";
const out = args.get("out") || "";

if (!pageId || !out) {
  console.error("Usage: node scripts/export-page.mjs --page-id <hash-id> --out <file.html> [--title <title>]");
  process.exit(1);
}

let outputFile;
try {
  outputFile = resolveUserHtmlOutput(projectRoot, out);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

run("npm", ["run", "build"]);
run("node", ["scripts/validate-build-output.mjs", "--page-id", pageId, "--forbid-standalone-outputs"]);
run("npm", ["run", "build"], { BIP_STANDALONE_BUILD: "1" });
run("node", [
  "scripts/export-standalone-html.mjs",
  "--page-id",
  pageId,
  "--out",
  outputFile,
  "--title",
  args.get("title") || "BIP 标准页面草案",
]);
run("node", ["scripts/validate-standalone-html.mjs", "--file", outputFile, "--page-id", pageId]);

function run(command, commandArgs, envOverrides = {}) {
  const result = spawnSync(command, commandArgs, {
    cwd: projectRoot,
    env: { ...process.env, ...envOverrides },
    stdio: "inherit",
    shell: false
  });
  if (result.status !== 0) process.exit(result.status || 1);
}
