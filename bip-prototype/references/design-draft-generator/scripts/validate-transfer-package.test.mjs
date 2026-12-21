import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

test("transfer validation is blocked by the unified package profile", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "bip-transfer-test-"));
  const packageRoot = path.join(temp, "fixture-skill");
  const runtime = path.join(packageRoot, "Tinper-UI-Kit/BIP-UI-Kit");
  fs.mkdirSync(path.join(packageRoot, "scripts"), { recursive: true });
  fs.mkdirSync(path.join(runtime, "scripts"), { recursive: true });
  fs.writeFileSync(
    path.join(packageRoot, "scripts/validate-staged-workflow.mjs"),
    'console.log("[OK] staged workflow valid");\n'
  );
  fs.writeFileSync(
    path.join(packageRoot, "scripts/validate-all.mjs"),
    'console.error("unified validation sentinel"); process.exit(7);\n'
  );
  fs.writeFileSync(path.join(runtime, "bip-runtime.manifest.json"), JSON.stringify({ name: "fixture" }));
  fs.writeFileSync(
    path.join(runtime, "scripts/validate-bip-runtime.mjs"),
    'console.log(JSON.stringify({valid:true}));\n'
  );
  const archive = path.join(temp, "fixture.tar.gz");
  const tarResult = spawnSync("tar", ["-czf", archive, "fixture-skill"], { cwd: temp, encoding: "utf8" });
  assert.equal(tarResult.status, 0, tarResult.stderr);

  const result = spawnSync(
    "bash",
    [path.resolve("scripts/validate-transfer-package.sh"), archive, "lean"],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 7);
  assert.match(`${result.stdout}\n${result.stderr}`, /unified validation sentinel/);
});
