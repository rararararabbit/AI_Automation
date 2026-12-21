import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const reference = fs.readFileSync(path.join(root, "references/bip-npm-registry-config.md"), "utf8");
const installer = fs.readFileSync(path.join(root, "scripts/ensure-bip-ui-kit-deps.sh"), "utf8");
const skill = fs.readFileSync(path.join(root, "SKILL.md"), "utf8");

test("BIP npm registry rules are discoverable and executable", () => {
  assert.match(skill, /references\/bip-npm-registry-config\.md/);
  assert.match(reference, /@tinper\/next-ui@15\.13\.0/);
  assert.match(reference, /tne-tinpernextpro-fe@15\.13\.15/);
  assert.match(reference, /repo\.yyrd\.com\/artifactory\/api\/npm\/ynpm-all/);
  assert.match(reference, /--audit/);
  assert.match(reference, /SAFE_DELETE_BULK_CONFIRM_REQUIRED/);
  assert.match(reference, /@esbuild:registry=https:\/\/registry\.npmjs\.org\//);
  assert.match(installer, /ynpm install/);
  assert.match(installer, /@esbuild:registry=https:\/\/registry\.npmjs\.org\//);
  assert.match(installer, /CODEBUDDY_SAFE_DELETE_BULK_STATE_DIR/);
  assert.match(installer, /CODEBUDDY_TOOL_CALL_ID/);
});
