import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";

const installer = path.resolve("scripts/install-workbuddy.sh");

function makeFixture() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "bip-install-"));
  const source = path.join(temp, "source");
  const target = path.join(temp, "workbuddy/skills/yonbip-ue-design-draft-generator");
  fs.mkdirSync(path.join(source, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(source, "skill.manifest.json"), JSON.stringify({ name: "fixture", skillVersion: "1", runtimeVersion: "1" }));
  fs.writeFileSync(path.join(source, "SKILL.md"), "---\nname: fixture\ndescription: fixture\n---\n");
  fs.writeFileSync(path.join(source, "scripts/validate-all.mjs"), "import fs from 'node:fs';\nif (fs.existsSync('FAIL')) process.exit(1);\n");
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, "sentinel.txt"), "old");
  return { source, target };
}

test("replaces an old WorkBuddy skill only after staged validation passes", () => {
  const fixture = makeFixture();
  const result = spawnSync("bash", [installer, "--source", fixture.source], {
    env: { ...process.env, BIP_WORKBUDDY_SKILL_DIR: fixture.target },
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.existsSync(path.join(fixture.target, "sentinel.txt")), false);
  assert.equal(fs.existsSync(path.join(fixture.target, "skill.manifest.json")), true);
});

test("keeps the old WorkBuddy skill when staged validation fails", () => {
  const fixture = makeFixture();
  fs.writeFileSync(path.join(fixture.source, "FAIL"), "fail");
  const result = spawnSync("bash", [installer, "--source", fixture.source], {
    env: { ...process.env, BIP_WORKBUDDY_SKILL_DIR: fixture.target },
    encoding: "utf8",
  });
  assert.notEqual(result.status, 0);
  assert.equal(fs.readFileSync(path.join(fixture.target, "sentinel.txt"), "utf8"), "old");
});
