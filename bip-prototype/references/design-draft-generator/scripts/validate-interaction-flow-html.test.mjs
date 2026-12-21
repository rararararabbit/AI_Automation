import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { validateInteractionFlowHtml } from "./validate-interaction-flow-html.mjs";

const templatePath = path.resolve("assets/interaction-flow-swimlane-template.html");

test("accepts the bundled self-contained swimlane template", () => {
  const result = validateInteractionFlowHtml(fs.readFileSync(templatePath, "utf8"));
  assert.deepEqual(result, { valid: true, errors: [] });
});

test("rejects external dependencies and missing feedback IDs", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "interaction-flow-html-"));
  const file = path.join(temp, "invalid.html");
  const html = `<!doctype html><html><body><main><div data-phase-id="PH-001" data-confirmation="pending" data-source-ref="PRD"></div><svg role="img" aria-label="flow"><text class="lane-title" id="LANE-001" data-lane-type="role" data-confirmation="pending" data-source-ref="PRD">Lane</text><path marker-end="url(#arrow)">P-001 A-001 S-001</path><script src="https://example.com/app.js"></script></svg></main></body></html>`;
  fs.writeFileSync(file, html);
  const result = validateInteractionFlowHtml(fs.readFileSync(file, "utf8"));
  assert.equal(result.valid, false);
  assert.match(result.errors.join("\n"), /external script dependency/);
  assert.match(result.errors.join("\n"), /missing F-\* feedback ID/);
});
