import { readState, assertReadyForProduction } from "./workflow-state.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const currentFile = fileURLToPath(import.meta.url);

function parseArgs(argv) {
  const options = { runtime: "", source: "", component: "", pageId: "", mountId: "", html: "", requireDeps: false, requireBootstrap: false, requiredComponents: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--runtime") options.runtime = argv[++index] || "";
    else if (argument === "--source") options.source = argv[++index] || "";
    else if (argument === "--component") options.component = argv[++index] || "";
    else if (argument === "--page-id") options.pageId = argv[++index] || "";
    else if (argument === "--mount-id") options.mountId = argv[++index] || "";
    else if (argument === "--html") options.html = argv[++index] || "";
    else if (argument === "--required-component") options.requiredComponents.push(argv[++index] || "");
    else if (argument === "--require-deps") options.requireDeps = true;
    else if (argument === "--require-bootstrap") options.requireBootstrap = true;
  }
  return options;
}

function read(file, errors, label = file) {
  if (!fs.existsSync(file)) {
    errors.push(`${label} 不存在`);
    return "";
  }
  return fs.readFileSync(file, "utf8");
}

function assertContains(text, fragment, label, errors) {
  if (!text.includes(fragment)) errors.push(`${label} 缺少 ${fragment}`);
}

function assertNotContains(text, fragment, label, errors) {
  if (text.includes(fragment)) errors.push(`${label} 包含禁止的 ${fragment}`);
}

function validateRuntime(options) {
  const runtime = path.resolve(options.runtime || process.cwd());
  const errors = [];
  const warnings = [];
  if (options.requireBootstrap) {
    const stateFile = path.join(runtime, ".bip-bootstrap-state.json");
    const stateText = read(stateFile, errors, "BIP bootstrap state（请先执行 bootstrap-runtime.sh）");
    if (stateText) {
      try {
        const state = JSON.parse(stateText);
        if (!["workbuddy", "codex", "claude-code", "generic"].includes(state.platform) || path.resolve(state.runtimeRoot || "") !== runtime) {
          errors.push("BIP bootstrap state 与当前 runtime 不匹配；请重新执行 bootstrap-runtime.sh");
        }
      } catch (error) {
        errors.push(`BIP bootstrap state 不是有效 JSON；请重新执行 bootstrap-runtime.sh：${error.message}`);
      }
    }
  }
  const manifestFile = path.join(runtime, "bip-runtime.manifest.json");
  const manifestText = read(manifestFile, errors, "BIP runtime manifest");
  if (manifestText) {
    try {
      JSON.parse(manifestText);
    } catch (error) {
      errors.push(`BIP runtime manifest 不是有效 JSON：${error.message}`);
    }
  }

  const requiredFiles = [
    "package.json",
    "index.html",
    "src/main.tsx",
    "src/ListTemplatePages.tsx",
    "src/standard-runtime.css",
    "scripts/export-page.mjs",
    "scripts/validate-build-output.mjs",
    "scripts/validate-standalone-html.mjs",
    "scripts/export-standalone-html.mjs",
    "scripts/resolve-user-html-output.mjs",
    "scripts/find-runtime-html-mirrors.mjs",
  ];
  for (const relative of requiredFiles) read(path.join(runtime, relative), errors, `runtime/${relative}`);
  for (const name of ["shell-top-nav.svg", "shell-left-nav.svg"]) {
    const asset = read(path.join(runtime, "src/assets", name), errors, `固定外框 ${name}`);
    if (asset && !/<svg\b/.test(asset)) errors.push(`固定外框 ${name} 不是有效 SVG 资源`);
  }

  const mainFile = path.join(runtime, "src/main.tsx");
  const mainText = fs.existsSync(mainFile) ? fs.readFileSync(mainFile, "utf8") : "";
  const shellFile = path.join(runtime, "src/ListTemplatePages.tsx");
  const shellText = fs.existsSync(shellFile) ? fs.readFileSync(shellFile, "utf8") : "";
  const indexFile = path.join(runtime, "index.html");
  const indexText = fs.existsSync(indexFile) ? fs.readFileSync(indexFile, "utf8") : "";
  assertContains(shellText, "StandardWorkbenchShell", "src/ListTemplatePages.tsx", errors);
  // A loaded SVG does not prove that its visible rail reaches both edges.
  const cssFile = path.join(runtime, "src/standard-runtime.css");
  const cssText = fs.existsSync(cssFile) ? fs.readFileSync(cssFile, "utf8").replace(/\/\*[\s\S]*?\*\//g, "") : "";
  const rules = selector => [...cssText.matchAll(new RegExp("\\." + selector + "\\s*\\{([^}]+)\\}", "g"))].map(match => match[1]).join("\n");
  const declarations = text => Object.fromEntries([...text.matchAll(/([\w-]+)\s*:\s*([^;]+);/g)].map(match => [match[1], match[2].trim()]));
  const rail = declarations(rules("bip-standard-shell-left-rail")), art = declarations(rules("bip-standard-shell-left"));
  const stage = declarations(rules("bip-standard-scale-stage")), canvas = declarations(rules("bip-standard-scale-canvas"));
  if (stage.width !== "100%" || stage.height !== "100dvh" || stage["min-height"] !== "0" || canvas.transform !== "none") {
    errors.push("标准外框未满足宽高自适应约束：stage 应随容器宽度与可视区高度伸缩，min-height 为 0，canvas 不得缩放。");
  }

  if (!/className="bip-standard-shell-left-rail"[^>]*>[\s\S]*?<img\b[^>]*className="bip-standard-shell-left"/.test(shellText)
      || rail.position !== "absolute" || rail.top !== "var(--bip-standard-top-height)" || rail.bottom !== "0"
      || rail.width !== "var(--bip-standard-side-width)" || rail.overflow !== "hidden"
      || !rail.background || rail.background === "transparent"
      || art.left !== "-24px" || art.top !== "-24px" || art.width !== "96px" || art.height !== "848px"
      || art["clip-path"] !== "inset(24px)") {
    errors.push("左侧导航未满足上下贴边约束：需要从顶部栏底边延伸至外框底部的满高 rail、延伸背景及保持原尺寸的裁切图层。备份并合并当前 Skill 外框源码后重新构建导出；不得仅凭 SVG 存在或 manifest 版本判定通过。");
  }

  assertContains(mainText, "@tinper/next-ui", "src/main.tsx", errors);
  assertContains(mainText, "tne-tinpernextpro-fe", "src/main.tsx", errors);
  // Project page registration is validated below by its actual mount and component.
  // A design-system instance gallery is neither required nor allowed.
  assertNotContains(indexText, 'id="generated-pages"', "index.html", errors);
  assertNotContains(indexText, 'href="#generated-pages"', "index.html", errors);

  const gate = read(path.join(runtime, "scripts/workflow-state.mjs"), errors, "runtime confirmation gate");
  if (gate !== fs.readFileSync(path.join(path.dirname(currentFile), "workflow-state.mjs"), "utf8")) {
    errors.push("运行态确认门禁缺失或版本不一致；保留业务源码，合并当前 Skill scripts 后再生成，禁止复用旧导出器。");
  }
  for (const file of ["export-page.mjs", "export-standalone-html.mjs"]) {
    const exporter = read(path.join(runtime, "scripts", file), errors, file);
    assertContains(exporter, "assertReadyForProduction({state: readState(workflowPath)})", file, errors);
  }

  const nodeModules = path.join(runtime, "node_modules");
  if (fs.existsSync(nodeModules) && fs.lstatSync(nodeModules).isSymbolicLink()) {
    errors.push("WorkBuddy runtime 禁止使用 node_modules 符号链接");
  }
  if (options.requireDeps) {
    if (!fs.existsSync(nodeModules)) errors.push("WorkBuddy 页面生成需要已安装的 runtime/node_modules");
    for (const relative of [
      "node_modules/.bin/vite",
      "node_modules/typescript/bin/tsc",
      "node_modules/@tinper/next-ui/package.json",
      "node_modules/tne-tinpernextpro-fe/package.json",
    ]) {
      if (!fs.existsSync(path.join(runtime, relative))) errors.push(`依赖文件缺失：${relative}`);
    }
  } else if (!fs.existsSync(nodeModules)) {
    warnings.push("runtime/node_modules 尚未安装；包校验通过不代表可以直接生成页面");
  }

  const runtimeText = [mainText, indexText].join("\n");
  for (const forbidden of ["/Users/", "file:///Users/", "127.0.0.1", "localhost"]) {
    assertNotContains(runtimeText, forbidden, "runtime 页面入口", errors);
  }

  const pageMode = Boolean(options.source || options.component || options.pageId || options.mountId || options.html);
  let sourceText = "";
  if (pageMode) {
    if (!options.source || !options.component || !options.pageId || !options.mountId) {
      errors.push("页面级 WorkBuddy 校验必须同时提供 --source、--component、--page-id 和 --mount-id");
    } else {
      try { assertReadyForProduction({ state: readState(path.resolve(runtime, "..", "workflow-state.json")) }); }
      catch (error) { errors.push(`Workflow confirmation blocked: ${error.message}`); }
      const sourceFile = path.resolve(runtime, options.source);
      sourceText = read(sourceFile, errors, `页面源码 ${options.source}`);
      assertContains(sourceText, "StandardWorkbenchShell", options.source, errors);
      // Structural evidence only: comments, imports and quoted examples are not rendered JSX.
      const jsxText = sourceText.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g, "");
      if (!/<StandardWorkbenchShell\b[^>]*>/.test(jsxText) || !/<\/StandardWorkbenchShell\s*>/.test(jsxText)) {
        errors.push(`${options.source} 必须在实际 JSX 中用 StandardWorkbenchShell 包裹业务内容；仅 import、注释或字符串不算外框证据`);
      }
      if (!/import\s*\{[^}]*\bStandardWorkbenchShell\b[^}]*\}\s*from\s*["'][^"']*ListTemplatePages(?:\.tsx)?["']/.test(sourceText)) {
        errors.push(`${options.source} 必须从 ListTemplatePages 导入标准外框，不得手写同名替代组件`);
      }
      if (!(sourceText.includes("@tinper/next-ui") || sourceText.includes("tne-tinpernextpro-fe"))) {
        errors.push(`${options.source} 未使用 BIP-UI-Kit 标准组件源码包`);
      }
      for (const component of options.requiredComponents.filter(Boolean)) {
        assertContains(sourceText, component, options.source, errors);
      }
      const mountPattern = new RegExp(`(?:import\\(|from\\s+)[^\\n]*${options.component.replace(/[.*+?^${}()|[\\]\\]/g, "\\$&")}`);
      if (!mountPattern.test(mainText)) errors.push(`src/main.tsx 未注册页面组件 ${options.component}`);
      assertContains(mainText, options.pageId, "src/main.tsx", errors);
      assertContains(indexText, `id="${options.mountId}"`, "index.html", errors);
      assertContains(indexText, options.pageId, "index.html", errors);
      for (const forbidden of ["<table", "file:///Users/", "/Users/", "127.0.0.1", "localhost"]) {
        assertNotContains(sourceText, forbidden, options.source, errors);
      }
    }
  }

  if (options.html) {
    const htmlFile = path.resolve(options.html);
    const outputsRoot = path.join(path.dirname(runtime), "outputs");
    const outputRelative = path.relative(outputsRoot, htmlFile);
    if (!outputRelative || outputRelative.startsWith("..") || path.isAbsolute(outputRelative)) {
      errors.push(`WorkBuddy 用户 HTML 必须写入项目 .bip-design/outputs，不能写入 runtime：${options.html}`);
    }
    const htmlText = read(htmlFile, errors, `独立 HTML ${options.html}`);
    if (htmlText) {
      assertContains(htmlText, options.pageId, options.html, errors);
      for (const forbidden of ["<script src=", "<link rel=\"stylesheet\"", "127.0.0.1", "localhost", "/Users/", "dist/assets/", "new URL("]) {
        assertNotContains(htmlText, forbidden, options.html, errors);
      }
    }
  }

  return {
    valid: errors.length === 0,
    mode: pageMode ? "page" : "runtime",
    runtime,
    page: pageMode ? { pageId: options.pageId, component: options.component, source: options.source, mountId: options.mountId } : null,
    dependencies: fs.existsSync(nodeModules) && !fs.lstatSync(nodeModules).isSymbolicLink() ? "installed" : "not-installed",
    errors,
    warnings,
    shellVerification: { source: errors.length ? "blocked" : "passed", rendered: "not-run" },
  };
}

function main() {
  const result = validateRuntime(parseArgs(process.argv.slice(2)));
  console.log(JSON.stringify(result, null, 2));
  if (!result.valid) process.exit(1);
}

const invokedFile = process.argv[1] && fs.existsSync(process.argv[1]) ? fs.realpathSync(process.argv[1]) : "";
if (invokedFile === fs.realpathSync(currentFile)) main();

export { validateRuntime };
