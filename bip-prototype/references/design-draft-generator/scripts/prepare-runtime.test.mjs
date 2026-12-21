import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { prepareRuntime } from "./prepare-runtime.mjs";

function makeFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bip-runtime-"));
  const runtime = path.join(root, "Tinper-UI-Kit/BIP-UI-Kit");
  fs.mkdirSync(path.join(runtime, "src"), { recursive: true });
  fs.mkdirSync(path.join(runtime, "node_modules"), { recursive: true });
  fs.mkdirSync(path.join(runtime, "dist"), { recursive: true });
  fs.mkdirSync(path.join(runtime, "outputs"), { recursive: true });
  fs.writeFileSync(path.join(runtime, "src/main.tsx"), "export {};");
  fs.writeFileSync(path.join(runtime, "src/ListTemplatePages.tsx"), "export function StandardWorkbenchShell() {}");
  fs.writeFileSync(path.join(runtime, "src/standard-runtime.css"), ".bip-standard-frame {}");
  fs.writeFileSync(path.join(runtime, "bip-runtime.manifest.json"), JSON.stringify({ name: "fixture", version: "1" }));
  fs.writeFileSync(path.join(runtime, "node_modules/should-not-copy.txt"), "no");
  fs.writeFileSync(path.join(runtime, "dist/index.html"), "no");
  fs.writeFileSync(path.join(runtime, "outputs/example.html"), "no");
  fs.mkdirSync(path.join(runtime, "src/assets"), { recursive: true });
  for (const name of ["shell-top-nav.svg", "shell-left-nav.svg"]) {
    fs.writeFileSync(path.join(runtime, "src/assets", name), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  }
  return { root, runtime };
}

test("copies lean runtime into the task workspace without generated or dependency folders", () => {
  const fixture = makeFixture();
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "bip-workspace-"));
  const result = prepareRuntime({ skillRoot: fixture.root, workspace, force: false });
  assert.equal(result.runtimeRoot, path.join(workspace, ".bip-design/runtime"));
  assert.equal(fs.existsSync(path.join(result.runtimeRoot, "src/main.tsx")), true);
  assert.equal(fs.existsSync(path.join(result.runtimeRoot, "node_modules")), false);
  assert.equal(fs.existsSync(path.join(result.runtimeRoot, "dist")), false);
  assert.equal(fs.existsSync(path.join(result.runtimeRoot, "outputs/example.html")), false);
});

test("does not overwrite an existing matching runtime", () => {
  const fixture = makeFixture();
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "bip-workspace-"));
  const first = prepareRuntime({ skillRoot: fixture.root, workspace, force: false });
  const second = prepareRuntime({ skillRoot: fixture.root, workspace, force: false });
  assert.equal(first.copied, true);
  assert.equal(second.copied, false);
});

test("blocks reuse of a matching runtime with a missing shell without deleting user pages", () => {
  const fixture = makeFixture();
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "bip-workspace-"));
  const { runtimeRoot } = prepareRuntime({ skillRoot: fixture.root, workspace });
  const page = path.join(runtimeRoot, "src/UserPage.tsx");
  fs.writeFileSync(page, "user work");
  fs.unlinkSync(path.join(runtimeRoot, "src/assets/shell-top-nav.svg"));
  assert.throws(() => prepareRuntime({ skillRoot: fixture.root, workspace }), /shell-top-nav.svg/);
  assert.equal(fs.readFileSync(page, "utf8"), "user work");
});

test("blocks silent reuse when same-version shell implementation has drifted", () => {
  const fixture = makeFixture();
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "bip-workspace-"));
  const { runtimeRoot } = prepareRuntime({ skillRoot: fixture.root, workspace });
  const target = path.join(runtimeRoot, "src/ListTemplatePages.tsx");
  fs.writeFileSync(target, "user modified shell");
  assert.throws(() => prepareRuntime({ skillRoot: fixture.root, workspace }), /外框.*不一致/);
  assert.equal(fs.readFileSync(target, "utf8"), "user modified shell");
});


test("preserves user work when the runtime version changes", () => {
  const fixture = makeFixture();
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "bip-version-drift-"));
  const { runtimeRoot } = prepareRuntime({ skillRoot: fixture.root, workspace });
  const userPage = path.join(runtimeRoot, "src/UserPage.tsx"); fs.writeFileSync(userPage, "user work");
  fs.writeFileSync(path.join(fixture.runtime, "bip-runtime.manifest.json"), JSON.stringify({name:"fixture",version:"2"}));
  assert.throws(() => prepareRuntime({ skillRoot: fixture.root, workspace }), /停止覆盖/);
  assert.equal(fs.readFileSync(userPage, "utf8"), "user work");
});
