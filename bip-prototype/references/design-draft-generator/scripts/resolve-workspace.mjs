import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { detectPlatform } from "./detect-platform.mjs";

function normalizeDirectory(value) {
  return path.resolve(value);
}

function defaultFindGitRoot(cwd) {
  try {
    return execFileSync("git", ["-C", cwd, "rev-parse", "--show-toplevel"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim() || null;
  } catch {
    return null;
  }
}

export function resolveWorkspace({ env = process.env, cwd = process.cwd(), findGitRoot = defaultFindGitRoot } = {}) {
  const platform = detectPlatform(env);
  const projectRoot = normalizeDirectory(
    env.BIP_WORKSPACE_DIR || (platform === "claude-code" ? env.CLAUDE_PROJECT_DIR : env.CODEBUDDY_PROJECT_DIR) || findGitRoot(cwd) || cwd
  );
  const workRoot = path.join(projectRoot, ".bip-design");
  const runtimeRoot = path.join(workRoot, "runtime");
  const outputsRoot = path.join(workRoot, "outputs");
  const reportsRoot = path.join(workRoot, "reports");
  return {
    platform,
    projectRoot,
    workRoot,
    runtimeRoot,
    outputsRoot,
    reportsRoot,
    statePath: path.join(workRoot, "workflow-state.json"),
  };
}

export function ensureWorkspaceDirectories(workspace) {
  for (const directory of [workspace.workRoot, workspace.runtimeRoot, workspace.outputsRoot, workspace.reportsRoot]) {
    fs.mkdirSync(directory, { recursive: true });
  }
  return workspace;
}

const invokedFile = process.argv[1] && fs.existsSync(process.argv[1]) ? fs.realpathSync(process.argv[1]) : "";
const currentFile = fs.realpathSync(fileURLToPath(import.meta.url));
if (invokedFile === currentFile) {
  const workspace = resolveWorkspace();
  if (!process.argv.includes("--no-create")) ensureWorkspaceDirectories(workspace);
  const fieldIndex = process.argv.indexOf("--field");
  const field = fieldIndex >= 0 ? process.argv[fieldIndex + 1] : "";
  if (field) {
    if (!(field in workspace)) process.exit(2);
    console.log(workspace[field]);
  } else {
    console.log(JSON.stringify(workspace, null, 2));
  }
}
