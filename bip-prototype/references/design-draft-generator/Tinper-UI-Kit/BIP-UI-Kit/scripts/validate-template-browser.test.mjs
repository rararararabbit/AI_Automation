import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));

const templateIds = [
  "template-standard-list",
  "template-tree-list",
  "template-left-table-right-card",
  "template-job-workbench",
  "template-master-detail-edit",
  "template-master-detail-browse",
  "template-tree-card-edit",
  "template-tree-card-browse",
  "template-flow-detail",
];

function fixtureHtml() {
  return `<!doctype html><html><body>${templateIds
    .map(
      (id) =>
        `<article id="${id}"><div data-source-runtime="react-components"><main class="bip-standard-frame" style="position:relative;height:900px">
          <div class="bip-standard-shell-top" style="height:64px"><img class="bip-standard-shell-top-left" width="1440" height="64" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1440' height='64'%3E%3Crect width='1440' height='64' fill='blue'/%3E%3C/svg%3E"></div>
          <div class="bip-standard-shell-active-tab">业务</div>
          <div class="bip-standard-shell-left-rail" style="position:absolute;top:64px;bottom:0;width:48px;background:black"><img class="bip-standard-shell-left" width="48" height="796" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='48' height='796'%3E%3Crect width='48' height='796' fill='black'/%3E%3C/svg%3E"></div>
          <div class="bip-standard-body"><div class="bip-standard-main"><button type="button" aria-label="${id} action">Action</button></div></div>
        </main></div></article>`
    )
    .join("")}</body></html>`;
}

function run(command, args, options) {
  return new Promise((resolve) => {
    const child = spawn(command, args, options);
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

test("checks all nine templates through a real browser and writes the matrix", async (t) => {
  if (!process.env.BIP_PLAYWRIGHT_MODULE_DIR) {
    t.skip("BIP_PLAYWRIGHT_MODULE_DIR is required when Playwright is not installed locally");
    return;
  }
  const server = http.createServer((request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(fixtureHtml());
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());

  const port = server.address().port;
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), "bip-template-browser-test-"));
  const matrixPath = path.join(outputDir, "matrix.json");
  const qaPath = path.join(outputDir, "qa.md");
  const result = await run(
    process.execPath,
    [
      path.join(scriptDir, "validate-template-browser.mjs"),
      "--base-url",
      `http://127.0.0.1:${port}/`,
      "--out",
      matrixPath,
      "--qa",
      qaPath,
    ],
    { env: process.env }
  );

  assert.equal(result.status, 0, result.stderr);
  const matrix = JSON.parse(fs.readFileSync(matrixPath, "utf8"));
  assert.equal(matrix.valid, true);
  assert.deepEqual(matrix.templates.map((entry) => entry.id), templateIds);
  assert.ok(matrix.templates.every((entry) => entry.status === "passed"));
  assert.ok(matrix.templates.every((entry) => entry.mount && entry.shell && entry.interaction));
  assert.equal(matrix.console.errors.length, 0);
  assert.match(fs.readFileSync(qaPath, "utf8"), /result: passed/);
});

test("rejects a mounted business-only page in shell-only mode", async (t) => {
  if (!process.env.BIP_PLAYWRIGHT_MODULE_DIR) {
    t.skip("BIP_PLAYWRIGHT_MODULE_DIR is required for real browser validation");
    return;
  }
  const server = http.createServer((request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end('<article id="custom-page"><div data-source-runtime="react-components"><div class="bip-standard-frame">业务内容，但没有导航外框</div></div></article>');
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const output = fs.mkdtempSync(path.join(os.tmpdir(), "bip-missing-shell-"));
  const result = await run(process.execPath, [path.join(scriptDir, "validate-template-browser.mjs"),
    "--base-url", `http://127.0.0.1:${server.address().port}/`, "--page-id", "custom-page", "--shell-only",
    "--out", path.join(output, "report.json"), "--qa", path.join(output, "qa.md")], { env: process.env });
  assert.equal(result.status, 1);
  const report = JSON.parse(fs.readFileSync(path.join(output, "report.json"), "utf8"));
  assert.equal(report.valid, false);
  assert.equal(report.templates[0].mount, true);
  assert.equal(report.templates[0].shell, false);
});
