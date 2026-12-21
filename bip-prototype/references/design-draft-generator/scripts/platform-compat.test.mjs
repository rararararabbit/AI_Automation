import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";

import { detectPlatform } from "./detect-platform.mjs";
import { resolveWorkspace } from "./resolve-workspace.mjs";

test("detects WorkBuddy from CODEBUDDY_PROJECT_DIR", () => {
  assert.equal(detectPlatform({ CODEBUDDY_PROJECT_DIR: "/tmp/wb" }), "workbuddy");
});

test("explicit BIP workspace wins over WorkBuddy project", () => {
  const result = resolveWorkspace({
    env: {
      BIP_WORKSPACE_DIR: "/tmp/explicit",
      CODEBUDDY_PROJECT_DIR: "/tmp/wb",
    },
    cwd: "/tmp/cwd",
    findGitRoot: () => null,
  });
  assert.equal(result.projectRoot, path.resolve("/tmp/explicit"));
  assert.equal(result.workRoot, path.resolve("/tmp/explicit/.bip-design"));
});

test("WorkBuddy uses its project instead of the skill install directory", () => {
  const result = resolveWorkspace({
    env: { CODEBUDDY_PROJECT_DIR: "/tmp/workbuddy-project" },
    cwd: "/tmp/installed-skill",
    findGitRoot: () => "/tmp/installed-skill",
  });
  assert.equal(result.projectRoot, "/tmp/workbuddy-project");
  assert.equal(result.outputsRoot, "/tmp/workbuddy-project/.bip-design/outputs");
});

test("Claude Code explicit platform wins over inherited host variables", () => {
  assert.equal(detectPlatform({ BIP_PLATFORM: "claude-code", CODEX_HOME: "/tmp/codex", CODEBUDDY_PROJECT_DIR: "/tmp/wb" }), "claude-code");
});

test("Claude project environment is recognized", () => {
  assert.equal(detectPlatform({ CLAUDE_PROJECT_DIR: "/tmp/claude" }), "claude-code");
  const result = resolveWorkspace({ env: { BIP_PLATFORM: "claude-code", CLAUDE_PROJECT_DIR: "/tmp/中文 项目", CODEBUDDY_PROJECT_DIR: "/tmp/stale" }, cwd: "/tmp/skill", findGitRoot: () => null });
  assert.equal(result.projectRoot, "/tmp/中文 项目");
});

test("Claude explicit workspace wins, with cwd fallback", () => {
  assert.equal(resolveWorkspace({ env: { BIP_PLATFORM: "claude-code", BIP_WORKSPACE_DIR: "/tmp/explicit", CLAUDE_PROJECT_DIR: "/tmp/claude" }, findGitRoot: () => null }).projectRoot, "/tmp/explicit");
  assert.equal(resolveWorkspace({ env: { BIP_PLATFORM: "claude-code", CODEBUDDY_PROJECT_DIR: "/tmp/stale" }, cwd: "/tmp/current", findGitRoot: () => null }).projectRoot, "/tmp/current");
});
