import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const EXCLUDED_PARTS = new Set(["node_modules", "dist", ".preview", "artifacts"]);

function shouldCopy(sourcePath, sourceRoot) {
  const relative = path.relative(sourceRoot, sourcePath);
  if (!relative) return true;
  const parts = relative.split(path.sep);
  if (parts.some((part) => EXCLUDED_PARTS.has(part))) return false;
  if (parts.includes("outputs")) {
    return parts.at(-1) !== "outputs" && !parts.at(-1).endsWith(".html");
  }
  const stat = fs.lstatSync(sourcePath);
  if (stat.isSymbolicLink()) throw new Error(`runtime contains unsupported symlink: ${relative}`);
  return true;
}

function manifestPath(runtimeRoot) {
  return path.join(runtimeRoot, "bip-runtime.manifest.json");
}

function assertShellAssets(runtimeRoot) {
  for (const name of ["shell-top-nav.svg", "shell-left-nav.svg"]) {
    const file = path.join(runtimeRoot, "src/assets", name);
    if (!fs.existsSync(file) || !/<svg\b/.test(fs.readFileSync(file, "utf8"))) {
      throw new Error(`固定外框资源缺失或损坏：${file}。停止生成；从当前 Skill 恢复该资源，保留项目业务源码，不要删除整个 runtime。`);
    }
  }
}

export function prepareRuntime({ skillRoot, workspace, force = false }) {
  const sourceRoot = path.resolve(skillRoot, "Tinper-UI-Kit/BIP-UI-Kit");
  const runtimeRoot = path.resolve(workspace, ".bip-design/runtime");
  if (!fs.existsSync(manifestPath(sourceRoot))) throw new Error(`runtime manifest missing: ${manifestPath(sourceRoot)}`);
  assertShellAssets(sourceRoot);
  if (!force && fs.existsSync(manifestPath(runtimeRoot))) {
    const sourceManifest = fs.readFileSync(manifestPath(sourceRoot), "utf8");
    const targetManifest = fs.readFileSync(manifestPath(runtimeRoot), "utf8");
    if (sourceManifest === targetManifest) {
      assertShellAssets(runtimeRoot);
      for (const relative of ["src/ListTemplatePages.tsx", "src/standard-runtime.css", "src/assets/shell-top-nav.svg", "src/assets/shell-left-nav.svg"]) {
        const source = path.join(sourceRoot, relative);
        const target = path.join(runtimeRoot, relative);
        if (!fs.existsSync(source) || !fs.existsSync(target) || !fs.readFileSync(source).equals(fs.readFileSync(target))) {
          throw new Error(`固定外框与当前 Skill 不一致：${relative}。停止复用；备份并检查差异后仅合并外框更新，保留业务源码。不得强制重建整个 runtime。`);
        }
      }
      const parsed = JSON.parse(sourceManifest);
      return { runtimeRoot, copied: false, runtimeVersion: parsed.version || "" };
    }
  }
  if (!force && fs.existsSync(runtimeRoot)) {
    throw new Error("已有项目 runtime 的版本或 manifest 与当前 Skill 不一致。停止覆盖，备份并合并外框更新，保留业务源码和本地依赖。");
  }
  const parent = path.dirname(runtimeRoot);
  fs.mkdirSync(parent, { recursive: true });
  const tempRoot = `${runtimeRoot}.tmp-${process.pid}`;
  fs.rmSync(tempRoot, { recursive: true, force: true });
  fs.cpSync(sourceRoot, tempRoot, {
    recursive: true,
    filter: (sourcePath) => shouldCopy(sourcePath, sourceRoot),
  });
  JSON.parse(fs.readFileSync(manifestPath(tempRoot), "utf8"));
  fs.rmSync(runtimeRoot, { recursive: true, force: true });
  fs.renameSync(tempRoot, runtimeRoot);
  const parsed = JSON.parse(fs.readFileSync(manifestPath(runtimeRoot), "utf8"));
  return { runtimeRoot, copied: true, runtimeVersion: parsed.version || "" };
}

const invokedFile = process.argv[1] && fs.existsSync(process.argv[1]) ? fs.realpathSync(process.argv[1]) : "";
const currentFile = fs.realpathSync(fileURLToPath(import.meta.url));
if (invokedFile === currentFile) {
  const [skillRoot, workspace] = process.argv.slice(2);
  console.log(JSON.stringify(prepareRuntime({ skillRoot: skillRoot || process.cwd(), workspace: workspace || process.cwd() }), null, 2));
}
