import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { validateStructureWireframeHtml } from "./validate-structure-wireframe-html.mjs";

test("accepts the bundled low-fidelity structure wireframe template", () => {
  const html = fs.readFileSync("assets/structure-wireframe-template.html", "utf8");
  assert.deepEqual(validateStructureWireframeHtml(html), { valid: true, errors: [] });
});

test("rejects an external stylesheet and a non-wireframe page", () => {
  const result = validateStructureWireframeHtml('<!doctype html><html><main><link rel="stylesheet" href="https://example.com/a.css"></main></html>');
  assert.equal(result.valid, false);
  assert.match(result.errors.join("\n"), /wireframe root/);
  assert.match(result.errors.join("\n"), /external stylesheet/);
});
