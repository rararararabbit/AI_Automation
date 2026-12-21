import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const skillRoot = fs.realpathSync(fileURLToPath(new URL("..", import.meta.url)));
const runtimeRoot = path.join(skillRoot, "Tinper-UI-Kit/BIP-UI-Kit");

for (const script of ["validate-bip-runtime.mjs", "validate-job-workbench-operation-entry.mjs"]) {
  test(`${script} resolves a runtime under non-ASCII paths`, () => {
    const result = spawnSync(process.execPath, [path.join(runtimeRoot, "scripts", script)], {
      cwd: runtimeRoot,
      encoding: "utf8",
    });
    assert.equal(result.status, 0, [result.stdout, result.stderr].filter(Boolean).join("\n"));
  });
}

test("runtime build and export scripts do not use encoded URL pathnames", () => {
  for (const script of [
    "validate-bip-runtime.mjs",
    "validate-build-output.mjs",
    "export-page.mjs",
    "export-standalone-html.mjs",
    "validate-job-workbench-operation-entry.mjs",
  ]) {
    const source = fs.readFileSync(path.join(runtimeRoot, "scripts", script), "utf8");
    assert.doesNotMatch(source, /import\.meta\.url\)\.pathname/);
    assert.match(source, /fileURLToPath/);
  }
});
