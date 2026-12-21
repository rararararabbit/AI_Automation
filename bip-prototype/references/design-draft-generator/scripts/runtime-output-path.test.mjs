import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { resolveUserHtmlOutput } from "../Tinper-UI-Kit/BIP-UI-Kit/scripts/resolve-user-html-output.mjs";
import { findRuntimeHtmlMirrors } from "../Tinper-UI-Kit/BIP-UI-Kit/scripts/find-runtime-html-mirrors.mjs";

const runtimeRoot = "/tmp/中文项目/.bip-design/runtime";
const outputsRoot = "/tmp/中文项目/.bip-design/outputs";

test("resolves a WorkBuddy user HTML only in the project outputs directory", () => {
  assert.equal(
    resolveUserHtmlOutput(runtimeRoot, path.join(outputsRoot, "approval-design.html")),
    path.join(outputsRoot, "approval-design.html"),
  );
});

for (const target of [
  path.join(runtimeRoot, "outputs/approval-design.html"),
  path.join(runtimeRoot, "public/outputs/approval-design.html"),
  path.join(runtimeRoot, "dist/outputs/approval-design.html"),
]) {
  test(`rejects runtime HTML mirror ${target}`, () => {
    assert.throws(() => resolveUserHtmlOutput(runtimeRoot, target), /.bip-design\/outputs/);
  });
}

test("standalone exporter writes one external file without runtime mirrors or HTML URL", () => {
  const source = fs.readFileSync(
    path.resolve("Tinper-UI-Kit/BIP-UI-Kit/scripts/export-standalone-html.mjs"),
    "utf8",
  );
  assert.doesNotMatch(source, /outputDirs|mirroredOutputs|htmlUrl|previewUrl|bip-standalone-export-debug\.html/);
  assert.match(source, /deliveryMode: "external-file"/);
});

test("rejects an outputs symlink that points back into the runtime", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "bip-output-link-"));
  const runtime = path.join(temp, ".bip-design/runtime");
  const leak = path.join(runtime, "leak");
  const outputs = path.join(temp, ".bip-design/outputs");
  fs.mkdirSync(leak, { recursive: true });
  fs.symlinkSync(leak, outputs);
  assert.throws(
    () => resolveUserHtmlOutput(runtime, path.join(outputs, "page.html")),
    /symbolic link/,
  );
});

test("WorkBuddy refuses export from a runtime outside the project workspace", () => {
  assert.throws(
    () => resolveUserHtmlOutput("/tmp/skill-runtime", "/tmp/project/.bip-design/outputs/page.html", { platform: "workbuddy" }),
    /project \.bip-design\/runtime/,
  );
});

test("finds nested and legacy runtime HTML mirrors", () => {
  const runtime = fs.mkdtempSync(path.join(os.tmpdir(), "bip-runtime-mirrors-"));
  for (const relative of [
    "outputs/nested/a.html",
    "public/outputs/b.HTML",
    "dist/outputs/deep/c.html",
    "public/generated/legacy.html",
  ]) {
    const file = path.join(runtime, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "<!doctype html>");
  }
  assert.deepEqual(findRuntimeHtmlMirrors(runtime), [
    "dist/outputs/deep/c.html",
    "outputs/nested/a.html",
    "public/generated/legacy.html",
    "public/outputs/b.HTML",
  ]);
});
