import assert from "node:assert/strict";
import test from "node:test";

import { validateStandaloneHtml } from "./validate-standalone-html.mjs";

function standaloneHtml(script) {
  return `<!doctype html><html><head><style>body{margin:0}</style></head><body><div id="root"></div><script type="module">${script}</script></body></html>`;
}

test("rejects unresolved relative JavaScript chunks in inline modules", () => {
  const errors = validateStandaloneHtml(
    standaloneHtml('const chunks = ["./PurchaseBidApprovalDetailPage-abc123.js"];')
  );

  assert.ok(
    errors.includes("found unresolved relative JavaScript module reference"),
    `expected unresolved module error, received: ${JSON.stringify(errors)}`
  );
});

test("rejects unresolved chunks hidden inside inlined JavaScript data URLs", () => {
  const childModule = Buffer.from('import "./index-abc123.js";', "utf8").toString("base64");
  const errors = validateStandaloneHtml(
    standaloneHtml(`const child = "data:text/javascript;base64,${childModule}";`)
  );

  assert.ok(
    errors.includes("found unresolved relative JavaScript module reference"),
    `expected unresolved module error, received: ${JSON.stringify(errors)}`
  );
});

test("accepts an inline module without runtime asset references", () => {
  assert.deepEqual(validateStandaloneHtml(standaloneHtml('document.querySelector("#root").textContent = "ready";')), []);
});
