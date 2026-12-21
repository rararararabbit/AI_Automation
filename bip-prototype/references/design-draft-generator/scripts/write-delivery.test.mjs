import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { writeDelivery } from "./write-delivery.mjs";

function createWorkBuddyWorkspace() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "bip-delivery-"));
  const workRoot = path.join(temp, ".bip-design");
  const runtimeRoot = path.join(workRoot, "runtime");
  fs.mkdirSync(runtimeRoot, { recursive: true });
  fs.writeFileSync(
    path.join(runtimeRoot, ".bip-bootstrap-state.json"),
    `${JSON.stringify({
      platform: "workbuddy",
      runtimeRoot,
      runtimeVersion: "2026.8.5-candidate.1",
      initializedAt: "2026-09-03T00:00:00.000Z",
    })}\n`,
  );
  return { temp, workRoot, runtimeRoot };
}

test("writes a WorkBuddy delivery contract for project outputs after bootstrap", () => {
  const { workRoot, runtimeRoot } = createWorkBuddyWorkspace();
  const output = path.join(workRoot, "outputs/delivery.json");
  const result = writeDelivery({
    outputPath: output,
    platform: "workbuddy",
    pageId: "approval-page",
    runtimeRoot,
    previewUrl: "",
    standaloneHtml: path.join(workRoot, "outputs/approval.html"),
    validationReport: path.join(workRoot, "reports/validation-report.json"),
    skillVersion: "2026.08.11",
    runtimeVersion: "2026.8.5-candidate.1",
  });
  assert.equal(result.standaloneHtml, "outputs/approval.html");
  assert.equal(result.validationReport, "reports/validation-report.json");
  assert.equal(result.preview.status, "unavailable");
});

test("rejects WorkBuddy delivery HTML written into the runtime design system", () => {
  const { workRoot, runtimeRoot } = createWorkBuddyWorkspace();
  assert.throws(
    () => writeDelivery({
      outputPath: path.join(workRoot, "outputs/delivery.json"),
      platform: "workbuddy",
      pageId: "approval-page",
      runtimeRoot,
      standaloneHtml: path.join(runtimeRoot, "outputs/approval.html"),
      skillVersion: "2026.09.03",
      runtimeVersion: "2026.8.5-candidate.1",
    }),
    /\.bip-design\/outputs/,
  );
});

test("rejects WorkBuddy delivery before explicit bootstrap completes", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "bip-delivery-no-bootstrap-"));
  const workRoot = path.join(temp, ".bip-design");
  const runtimeRoot = path.join(workRoot, "runtime");
  fs.mkdirSync(runtimeRoot, { recursive: true });
  assert.throws(
    () => writeDelivery({
      outputPath: path.join(workRoot, "outputs/delivery.json"),
      platform: "workbuddy",
      pageId: "approval-page",
      runtimeRoot,
      standaloneHtml: path.join(workRoot, "outputs/approval.html"),
      skillVersion: "2026.09.03",
      runtimeVersion: "2026.8.5-candidate.1",
    }),
    /bootstrap-runtime\.sh/,
  );
});

test("rejects a WorkBuddy outputs symlink that points into runtime", () => {
  const { workRoot, runtimeRoot } = createWorkBuddyWorkspace();
  const leak = path.join(runtimeRoot, "leak");
  fs.mkdirSync(leak, { recursive: true });
  fs.symlinkSync(leak, path.join(workRoot, "outputs"));
  assert.throws(
    () => writeDelivery({
      outputPath: path.join(workRoot, "outputs/delivery.json"),
      platform: "workbuddy",
      pageId: "approval-page",
      runtimeRoot,
      standaloneHtml: path.join(workRoot, "outputs/approval.html"),
      skillVersion: "2026.09.03",
      runtimeVersion: "2026.8.5-candidate.1",
    }),
    /symbolic link/,
  );
});
