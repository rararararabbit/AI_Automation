import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const script = path.resolve("scripts/validate-all.mjs");

function makeFixture({ failBuild = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bip-validate-all-test-"));
  const runtime = path.join(root, "Tinper-UI-Kit/BIP-UI-Kit");
  fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
  fs.mkdirSync(path.join(root, "skills/bip-requirement-analyst"), { recursive: true });
  fs.mkdirSync(path.join(root, "skills/bip-template-router"), { recursive: true });
  fs.mkdirSync(path.join(root, "skills/bip-interactive-page-builder"), { recursive: true });
  fs.mkdirSync(path.join(runtime, "scripts"), { recursive: true });

  for (const skillPath of [
    "SKILL.md",
    "skills/bip-requirement-analyst/SKILL.md",
    "skills/bip-template-router/SKILL.md",
    "skills/bip-interactive-page-builder/SKILL.md",
  ]) {
    fs.writeFileSync(path.join(root, skillPath), "---\nname: fixture\ndescription: fixture skill\n---\n");
  }

  fs.writeFileSync(
    path.join(root, "scripts/validate-staged-workflow.mjs"),
    'console.log("[OK] staged workflow valid");\n'
  );
  fs.writeFileSync(
    path.join(root, "scripts/validate-skill-structure.mjs"),
    'console.log(JSON.stringify({valid:true, errors:[]}));\n'
  );
  fs.mkdirSync(path.join(root, "assets"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "scripts/validate-interaction-flow-html.mjs"),
    'console.log("[OK] interaction flow HTML valid");\n'
  );
  fs.writeFileSync(path.join(root, "assets/interaction-flow-swimlane-template.html"), "<!doctype html>\n");
  fs.writeFileSync(
    path.join(root, "scripts/validate-structure-wireframe-html.mjs"),
    'console.log("[OK] structure wireframe HTML valid");\n'
  );
  fs.writeFileSync(path.join(root, "assets/structure-wireframe-template.html"), "<!doctype html>\n");
  fs.writeFileSync(path.join(root, "scripts/package-transfer-skill.sh"), "#!/usr/bin/env bash\nexit 0\n");
  fs.writeFileSync(path.join(root, "scripts/validate-transfer-package.sh"), "#!/usr/bin/env bash\nexit 0\n");
  fs.writeFileSync(
    path.join(runtime, "scripts/validate-job-workbench-operation-entry.mjs"),
    'console.log(JSON.stringify({valid:true}));\n'
  );
  fs.writeFileSync(path.join(runtime, "bip-runtime.manifest.json"), JSON.stringify({ name: "fixture" }));
  fs.writeFileSync(
    path.join(runtime, "package.json"),
    JSON.stringify({
      scripts: {
        typecheck: "node -e \"process.exit(0)\"",
        "build:verify": `node -e "process.exit(${failBuild ? 2 : 0})"`,
        "validate:runtime": "node -e \"process.exit(0)\"",
      },
    })
  );

  const quickValidate = path.join(root, "quick-validate.py");
  fs.writeFileSync(quickValidate, 'print("Skill is valid!")\n');
  return { root, quickValidate };
}

test("writes a valid report after every configured gate passes", () => {
  const fixture = makeFixture();
  execFileSync(process.execPath, [script, "--root", fixture.root], {
    env: { ...process.env, BIP_QUICK_VALIDATE: fixture.quickValidate },
    encoding: "utf8",
  });

  const report = JSON.parse(
    fs.readFileSync(path.join(fixture.root, "reports/validation-report.json"), "utf8")
  );
  assert.equal(report.valid, true);
  assert.equal(report.source_root, path.basename(fixture.root));
  assert.deepEqual(
    report.checks.map((check) => check.id),
    [
      "staged-workflow",
      "skill-structure",
      "skill-main",
      "skill-requirement-analyst",
      "skill-template-router",
      "skill-interactive-page-builder",
      "interaction-flow-html-template",
      "structure-wireframe-html-template",
      "shell-package-transfer",
      "shell-validate-transfer",
      "runtime-manifest",
      "runtime-typecheck",
      "runtime-build",
      "template-browser-matrix",
      "job-workbench-operation-entry",
    ]
  );
  assert.equal(report.checks.find((check) => check.id === "template-browser-matrix").status, "skipped");
  assert.ok(
    report.checks
      .filter((check) => check.id !== "template-browser-matrix")
      .every((check) => check.status === "passed")
  );
  assert.ok(report.checks.every((check) => !check.command.includes(fixture.root)));
});

test("collects later checks and exits nonzero when one gate fails", () => {
  const fixture = makeFixture({ failBuild: true });
  const result = spawnSync(process.execPath, [script, "--root", fixture.root], {
    env: { ...process.env, BIP_QUICK_VALIDATE: fixture.quickValidate },
    encoding: "utf8",
  });

  assert.equal(result.status, 1);
  const report = JSON.parse(
    fs.readFileSync(path.join(fixture.root, "reports/validation-report.json"), "utf8")
  );
  assert.equal(report.valid, false);
  assert.equal(report.checks.find((check) => check.id === "runtime-build").status, "failed");
  assert.equal(
    report.checks.find((check) => check.id === "job-workbench-operation-entry").status,
    "passed"
  );
});

test("package profile skips dependency-backed checks but still validates source gates", () => {
  const fixture = makeFixture({ failBuild: true });
  fs.writeFileSync(
    path.join(fixture.root, "Tinper-UI-Kit/BIP-UI-Kit/scripts/validate-bip-runtime.mjs"),
    'console.log(JSON.stringify({valid:true}));\n'
  );
  execFileSync(
    process.execPath,
    [script, "--root", fixture.root, "--profile", "package"],
    {
      env: { ...process.env, BIP_QUICK_VALIDATE: fixture.quickValidate },
      encoding: "utf8",
    }
  );

  const report = JSON.parse(
    fs.readFileSync(path.join(fixture.root, "reports/validation-report.json"), "utf8")
  );
  assert.equal(report.valid, true);
  assert.equal(report.checks.find((check) => check.id === "runtime-typecheck").status, "skipped");
  assert.equal(report.checks.find((check) => check.id === "runtime-build").status, "skipped");
  assert.equal(report.checks.find((check) => check.id === "runtime-manifest").status, "passed");
  assert.equal(report.warnings.length, 3);
});

test("package profile accepts a core package without a runtime tree", () => {
  const fixture = makeFixture();
  fs.rmSync(path.join(fixture.root, "Tinper-UI-Kit"), { recursive: true });
  execFileSync(
    process.execPath,
    [script, "--root", fixture.root, "--profile", "package"],
    {
      env: { ...process.env, BIP_QUICK_VALIDATE: fixture.quickValidate },
      encoding: "utf8",
    }
  );

  const report = JSON.parse(
    fs.readFileSync(path.join(fixture.root, "reports/validation-report.json"), "utf8")
  );
  assert.equal(report.valid, true);
  for (const id of [
    "runtime-manifest",
    "runtime-typecheck",
    "runtime-build",
    "template-browser-matrix",
    "job-workbench-operation-entry",
  ]) {
    assert.equal(report.checks.find((check) => check.id === id).status, "skipped");
  }
});

test("runs the CLI when the script path crosses the macOS tmp symlink", () => {
  const fixture = makeFixture();
  const linkRoot = path.join(os.tmpdir(), `bip-validator-link-${Date.now()}`);
  fs.symlinkSync(path.resolve("."), linkRoot, "dir");
  execFileSync(
    process.execPath,
    [path.join(linkRoot, "scripts/validate-all.mjs"), "--root", fixture.root],
    {
      env: { ...process.env, BIP_QUICK_VALIDATE: fixture.quickValidate },
      encoding: "utf8",
    }
  );
  assert.equal(fs.existsSync(path.join(fixture.root, "reports/validation-report.json")), true);
});
