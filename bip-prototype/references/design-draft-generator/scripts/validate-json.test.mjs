import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const script = path.resolve("scripts/validate-json.mjs");

test("accepts a document that satisfies required types and enums", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bip-json-schema-test-"));
  const schemaPath = path.join(root, "schema.json");
  const dataPath = path.join(root, "data.json");
  fs.writeFileSync(
    schemaPath,
    JSON.stringify({
      type: "object",
      required: ["valid", "checks"],
      additionalProperties: false,
      properties: {
        valid: { type: "boolean" },
        checks: {
          type: "array",
          minItems: 1,
          items: {
            type: "object",
            required: ["status"],
            properties: { status: { enum: ["passed", "failed", "skipped"] } },
          },
        },
      },
    })
  );
  fs.writeFileSync(dataPath, JSON.stringify({ valid: true, checks: [{ status: "passed" }] }));

  const result = spawnSync(process.execPath, [script, schemaPath, dataPath], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).valid, true);
});

test("rejects a document with a missing required field and wrong enum", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bip-json-schema-test-"));
  const schemaPath = path.join(root, "schema.json");
  const dataPath = path.join(root, "data.json");
  fs.writeFileSync(
    schemaPath,
    JSON.stringify({
      type: "object",
      required: ["valid", "status"],
      properties: { valid: { type: "boolean" }, status: { enum: ["passed"] } },
    })
  );
  fs.writeFileSync(dataPath, JSON.stringify({ status: "unknown" }));

  const result = spawnSync(process.execPath, [script, schemaPath, dataPath], { encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /required property valid/);
  assert.match(result.stderr, /must equal one of/);
});

test("runs the CLI when the script path crosses the macOS tmp symlink", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bip-json-symlink-test-"));
  const linkRoot = path.join(os.tmpdir(), `bip-json-validator-link-${Date.now()}`);
  fs.symlinkSync(path.resolve("."), linkRoot, "dir");
  const schemaPath = path.join(root, "schema.json");
  const dataPath = path.join(root, "data.json");
  fs.writeFileSync(schemaPath, JSON.stringify({ type: "boolean" }));
  fs.writeFileSync(dataPath, "true");
  const result = spawnSync(
    process.execPath,
    [path.join(linkRoot, "scripts/validate-json.mjs"), schemaPath, dataPath],
    { encoding: "utf8" }
  );
  assert.match(result.stdout, /"valid":true/);
});
