import fs from "node:fs";
import path from "node:path";

function isInside(base, value) {
  const relative = path.relative(base, value);
  return Boolean(relative) && !relative.startsWith("..") && !path.isAbsolute(relative);
}

function assertNoSymlinks(base, output) {
  const relativeParent = path.relative(base, path.dirname(output));
  const candidates = [base];
  let cursor = base;
  for (const segment of relativeParent.split(path.sep).filter(Boolean)) {
    cursor = path.join(cursor, segment);
    candidates.push(cursor);
  }
  candidates.push(output);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.lstatSync(candidate).isSymbolicLink()) {
      throw new Error(`User HTML output path must not contain a symbolic link: ${candidate}`);
    }
  }
}

export function resolveUserHtmlOutput(runtimeRoot, requestedOutput, options = {}) {
  const platform = options.platform || process.env.BIP_PLATFORM ||
    (process.env.CODEBUDDY_PROJECT_DIR || process.env.CODEBUDDY_SESSION_ID ? "workbuddy" : "");
  const runtime = path.resolve(runtimeRoot);
  if (!requestedOutput || !path.isAbsolute(requestedOutput)) {
    throw new Error("User HTML output must be an absolute project .bip-design/outputs path");
  }
  const output = path.resolve(requestedOutput);
  if (path.extname(output).toLowerCase() !== ".html") {
    throw new Error(`User HTML output must end with .html: ${requestedOutput}`);
  }
  if (isInside(runtime, output)) {
    throw new Error(`User HTML must not be written into the runtime; use project .bip-design/outputs: ${requestedOutput}`);
  }

  const workRoot = path.dirname(runtime);
  const isProjectRuntime = path.basename(runtime) === "runtime" && path.basename(workRoot) === ".bip-design";
  if (platform === "workbuddy" && !isProjectRuntime) {
    throw new Error(`WorkBuddy export must run from project .bip-design/runtime: ${runtime}`);
  }
  if (isProjectRuntime) {
    const outputsRoot = path.join(workRoot, "outputs");
    if (!isInside(outputsRoot, output)) {
      throw new Error(`WorkBuddy user HTML must be inside project .bip-design/outputs: ${requestedOutput}`);
    }
    assertNoSymlinks(outputsRoot, output);
  }
  return output;
}
