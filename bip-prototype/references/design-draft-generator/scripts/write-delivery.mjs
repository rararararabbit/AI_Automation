import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

function relativeFile(base, value) {
  if (!value) return "";
  const resolved = path.isAbsolute(value) ? path.resolve(value) : path.resolve(base, value);
  const relative = path.relative(base, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`delivery path must be inside workspace: ${value}`);
  }
  return relative || path.basename(resolved);
}

function assertInside(base, value, label) {
  const resolvedBase = path.resolve(base);
  const resolvedValue = path.resolve(value);
  const relative = path.relative(resolvedBase, resolvedValue);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`${label} must be inside ${resolvedBase}: ${value}`);
  }
  return resolvedValue;
}

function assertNoSymlinks(base, value, label) {
  const resolvedBase = path.resolve(base);
  const resolvedValue = path.resolve(value);
  const relativeParent = path.relative(resolvedBase, path.dirname(resolvedValue));
  const candidates = [resolvedBase];
  let cursor = resolvedBase;
  for (const segment of relativeParent.split(path.sep).filter(Boolean)) {
    cursor = path.join(cursor, segment);
    candidates.push(cursor);
  }
  candidates.push(resolvedValue);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.lstatSync(candidate).isSymbolicLink()) {
      throw new Error(`${label} must not contain a symbolic link: ${candidate}`);
    }
  }
}

function verifyWorkBuddyBootstrap(runtimeRoot, runtimeVersion) {
  if (!runtimeRoot) {
    throw new Error("WorkBuddy delivery requires runtimeRoot from an explicit bootstrap-runtime.sh run");
  }
  const resolvedRuntime = path.resolve(runtimeRoot);
  const statePath = path.join(resolvedRuntime, ".bip-bootstrap-state.json");
  if (!fs.existsSync(statePath)) {
    throw new Error(`WorkBuddy bootstrap state is missing; run bootstrap-runtime.sh first: ${statePath}`);
  }
  let state;
  try {
    state = JSON.parse(fs.readFileSync(statePath, "utf8"));
  } catch (error) {
    throw new Error(`WorkBuddy bootstrap state is invalid; rerun bootstrap-runtime.sh: ${error.message}`);
  }
  if (state.platform !== "workbuddy" || path.resolve(state.runtimeRoot || "") !== resolvedRuntime) {
    throw new Error("WorkBuddy bootstrap state does not match this runtime; rerun bootstrap-runtime.sh");
  }
  if (runtimeVersion && state.runtimeVersion !== runtimeVersion) {
    throw new Error(`WorkBuddy runtime version mismatch; rerun bootstrap-runtime.sh (expected ${runtimeVersion}, got ${state.runtimeVersion || "unknown"})`);
  }
  return resolvedRuntime;
}

export function writeDelivery({
  outputPath,
  platform,
  pageId,
  runtimeRoot = "",
  previewUrl = "",
  standaloneHtml = "",
  validationReport = "",
  skillVersion,
  runtimeVersion,
}) {
  if (!outputPath || !platform || !pageId) throw new Error("outputPath, platform, and pageId are required");
  let base = path.dirname(path.resolve(outputPath));
  if (platform === "workbuddy") {
    const resolvedRuntime = verifyWorkBuddyBootstrap(runtimeRoot, runtimeVersion);
    const workRoot = path.dirname(resolvedRuntime);
    const outputsRoot = path.join(workRoot, "outputs");
    assertInside(outputsRoot, outputPath, "WorkBuddy delivery manifest");
    if (standaloneHtml) assertInside(outputsRoot, standaloneHtml, "WorkBuddy user HTML (.bip-design/outputs)");
    assertNoSymlinks(outputsRoot, outputPath, "WorkBuddy delivery manifest");
    if (standaloneHtml) assertNoSymlinks(outputsRoot, standaloneHtml, "WorkBuddy user HTML (.bip-design/outputs)");
    base = workRoot;
  }
  const delivery = {
    platform,
    pageId,
    skillVersion,
    runtimeVersion,
    preview: previewUrl ? { status: "available", url: previewUrl } : { status: "unavailable", url: "" },
    standaloneHtml: relativeFile(base, standaloneHtml),
    validationReport: relativeFile(base, validationReport),
  };
  fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
  const tempPath = `${outputPath}.tmp-${process.pid}`;
  fs.writeFileSync(tempPath, `${JSON.stringify(delivery, null, 2)}\n`);
  fs.renameSync(tempPath, outputPath);
  return delivery;
}

const invokedFile = process.argv[1] && fs.existsSync(process.argv[1]) ? fs.realpathSync(process.argv[1]) : "";
const currentFile = fs.realpathSync(fileURLToPath(import.meta.url));
if (invokedFile === currentFile) {
  throw new Error("Use writeDelivery from a page-generation flow");
}
