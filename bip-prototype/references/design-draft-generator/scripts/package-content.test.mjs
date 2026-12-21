import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const transferScript = fs.readFileSync(path.join(root, "scripts/package-transfer-skill.sh"), "utf8");
const runtimePackageScript = fs.readFileSync(path.join(root, "scripts/package-bip-runtime.sh"), "utf8");
const runtimeIndex = fs.readFileSync(path.join(root, "Tinper-UI-Kit/BIP-UI-Kit/index.html"), "utf8");
const runtimeMain = fs.readFileSync(path.join(root, "Tinper-UI-Kit/BIP-UI-Kit/src/main.tsx"), "utf8");

test("transfer packages exclude generated outputs", () => {
  assert.match(transferScript, /--exclude 'outputs'/);
  assert.doesNotMatch(transferScript, /--exclude 'outputs\/\*\.html'/);
});

test("transfer packages exclude project runtime workspaces", () => {
  const packageDir = fs.mkdtempSync(path.join(os.tmpdir(), "bip-transfer-package-"));
  try {
    execFileSync("bash", [path.join(root, "scripts/package-transfer-skill.sh")], {
      cwd: root,
      env: {
        ...process.env,
        BIP_SKILL_PACKAGE_DIR: packageDir,
        BIP_SKILL_PACKAGE_NAME: "test-transfer",
      },
      stdio: "pipe",
    });
    const archive = path.join(packageDir, "test-transfer.tar.gz");
    const contents = execFileSync("tar", ["-tzf", archive], { encoding: "utf8" });
    assert.doesNotMatch(contents, /(^|\/)\.bip-design(\/|$)/m);
  } finally {
    fs.rmSync(packageDir, { recursive: true, force: true });
  }
});

test("transfer packages remove historical runtime page sections", () => {
  for (const pageId of [
    "purchase-order-page",
    "purchase-bid-approval-page",
    "purchase-bid-approval-detail-page",
    "sales-contract-receive-agreement-page",
    "staged-sales-invoice-page",
    "unified-writeoff-workbench-page",
    "multilateral-trade-dispatch-log-page",
  ]) {
    assert.match(transferScript, new RegExp(`\\"${pageId}\\"`));
  }
});

test("base runtime has no active business page instances", () => {
  for (const marker of [
    "采购定标审批",
    "定标审批",
    "多角贸易",
    "purchase-bid",
    "multilateral",
    "staged-sales",
    "sales-contract",
    "unified-writeoff",
    "purchaseOrderReactPage",
    "stagedSalesInvoiceReactPage",
    "multilateralTradeDispatchLogReactPage",
    "salesContractReceiveAgreementReactPage",
    "unifiedWriteoffWorkbenchReactPage",
  ]) {
    assert.doesNotMatch(runtimeIndex, new RegExp(marker));
    assert.doesNotMatch(runtimeMain, new RegExp(marker));
  }
  assert.doesNotMatch(runtimeIndex, /generated-pages|generatedPages/);
  assert.match(runtimePackageScript, /runtime contains historical page instance markers/);
});
