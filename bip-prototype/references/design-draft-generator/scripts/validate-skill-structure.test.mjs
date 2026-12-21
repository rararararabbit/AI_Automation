import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { validateSkillStructure } from "./validate-skill-structure.mjs";

function fixture(frontmatter = "---\nname: fixture\ndescription: fixture\n---\n") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bip-skill-structure-"));
  fs.writeFileSync(path.join(root, "SKILL.md"), frontmatter);
  return root;
}

test("accepts valid WorkBuddy-compatible frontmatter without Codex metadata", () => {
  const result = validateSkillStructure(fixture());
  assert.deepEqual(result, { valid: true, errors: [] });
});

test("reports missing description", () => {
  const result = validateSkillStructure(fixture("---\nname: fixture\n---\n"));
  assert.equal(result.valid, false);
  assert.match(result.errors.join("\n"), /missing required frontmatter field: description/);
});
