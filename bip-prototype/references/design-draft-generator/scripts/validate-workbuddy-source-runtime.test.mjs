import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { validateRuntime } from "./validate-workbuddy-source-runtime.mjs";

const skillRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("rejects a page that imports the shell but renders only business content", () => {
  const runtime = fs.mkdtempSync(path.join(os.tmpdir(), "bip-shell-page-"));
  fs.mkdirSync(path.join(runtime, "src"));
  fs.writeFileSync(path.join(runtime, "src/Page.tsx"), `import { StandardWorkbenchShell } from './ListTemplatePages';
import { Button } from '@tinper/next-ui';
// <StandardWorkbenchShell activeTabLabel="业务"></StandardWorkbenchShell>
export function Page() { return <Button>查询</Button>; }`);
  const result = validateRuntime({ runtime, source: "src/Page.tsx", component: "Page", pageId: "page", mountId: "page", requiredComponents: [] });
  assert.ok(result.errors.some((error) => error.includes("实际 JSX")));
});

test("runtime preflight rejects missing shell SVG assets", () => {
  const runtime = fs.mkdtempSync(path.join(os.tmpdir(), "bip-shell-assets-"));
  const result = validateRuntime({ runtime, requiredComponents: [] });
  assert.ok(result.errors.some((error) => error.includes("shell-top-nav.svg")));
  assert.ok(result.errors.some((error) => error.includes("shell-left-nav.svg")));
});

test("accepts actual standard shell JSX evidence but rejects a quoted example", () => {
  const runtime = fs.mkdtempSync(path.join(os.tmpdir(), "bip-shell-jsx-"));
  fs.mkdirSync(path.join(runtime, "src"));
  const file = path.join(runtime, "src/Page.tsx");
  const prefix = `import { StandardWorkbenchShell } from './ListTemplatePages';\nimport { Button } from '@tinper/next-ui';\n`;
  const options = { runtime, source: "src/Page.tsx", component: "Page", pageId: "page", mountId: "page", requiredComponents: [] };
  fs.writeFileSync(file, prefix + `export function Page() { return <StandardWorkbenchShell activeTabLabel="审批"><Button>查询</Button></StandardWorkbenchShell>; }`);
  assert.equal(validateRuntime(options).errors.some((error) => error.includes("实际 JSX")), false);
  fs.writeFileSync(file, prefix + `const example = '<StandardWorkbenchShell></StandardWorkbenchShell>'; export function Page() { return <Button>查询</Button>; }`);
  assert.equal(validateRuntime(options).errors.some((error) => error.includes("实际 JSX")), true);
});

test("publishes the user HTML boundary in the orchestration contract", () => {
  const contract = JSON.parse(
    fs.readFileSync(path.join(skillRoot, "references/orchestration-contract.json"), "utf8")
  );
  const capability = contract.capabilities.find((item) => item.capability_id === "generate_design_draft");

  assert.match(capability.quality_gate, /\.bip-design\/outputs/);
  assert.match(capability.boundary, /禁止将用户 HTML/);
  assert.match(capability.boundary, /\.bip-design\/runtime/);
});

test("rejects user HTML located anywhere inside the WorkBuddy runtime", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "bip-runtime-output-"));
  const runtime = path.join(temp, ".bip-design/runtime");
  const html = path.join(runtime, "outputs/page.html");
  fs.mkdirSync(path.dirname(html), { recursive: true });
  fs.writeFileSync(html, '<!doctype html><div id="approval-page"></div>');

  const result = validateRuntime({
    runtime,
    source: "src/ApprovalPage.tsx",
    component: "ApprovalPage",
    pageId: "approval-page",
    mountId: "approval-page",
    html,
    requireDeps: false,
    requiredComponents: [],
  });

  assert.ok(result.errors.some((error) => error.includes(".bip-design/outputs")));
});

test("requires evidence from an explicit WorkBuddy bootstrap when requested", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "bip-runtime-bootstrap-"));
  const runtime = path.join(temp, ".bip-design/runtime");
  fs.mkdirSync(runtime, { recursive: true });

  const result = validateRuntime({
    runtime,
    source: "",
    component: "",
    pageId: "",
    mountId: "",
    html: "",
    requireDeps: false,
    requireBootstrap: true,
    requiredComponents: [],
  });

  assert.ok(result.errors.some((error) => error.includes("bootstrap-runtime.sh")));
});


test("preflight rejects legacy fixed-height navigation", (t) => {
  const runtime = fs.mkdtempSync(path.join(os.tmpdir(), "bip-legacy-navigation-"));
  t.after(() => fs.rmSync(runtime, { recursive: true, force: true }));
  fs.mkdirSync(path.join(runtime, "src"));
  const source = path.join(skillRoot, "Tinper-UI-Kit/BIP-UI-Kit");
  for (const file of ["ListTemplatePages.tsx", "standard-runtime.css"]) {
    fs.copyFileSync(path.join(source, "src", file), path.join(runtime, "src", file));
  }
  const errors = () => validateRuntime({ runtime, requiredComponents: [] }).errors.filter(error => error.includes("上下贴边约束"));
  assert.deepEqual(errors(), []);
  const stageCss = path.join(runtime, "src/standard-runtime.css");
  const goodCss = fs.readFileSync(stageCss, "utf8");
  fs.writeFileSync(stageCss, goodCss + "\n.bip-standard-scale-stage { min-height: 720px; }\n");
  assert.ok(validateRuntime({runtime, requiredComponents: []}).errors.some(error => error.includes("宽高自适应约束")));
  fs.writeFileSync(stageCss, goodCss);

  const css = path.join(runtime, "src/standard-runtime.css");
  const original = fs.readFileSync(css, "utf8");
  fs.writeFileSync(css, original + "\n.bip-standard-shell-left { top: 44px; }\n");
  assert.equal(errors().length, 1, "legacy image offset must fail");
  fs.writeFileSync(css, original + "\n.bip-standard-shell-left-rail { bottom: 80px; }\n");
  assert.equal(errors().length, 1, "footer-sized gap must fail");
  fs.writeFileSync(css, original);
  const shell = path.join(runtime, "src/ListTemplatePages.tsx");
  fs.writeFileSync(shell, fs.readFileSync(shell, "utf8").replace('className="bip-standard-shell-left-rail"', 'className="old-rail"'));
  assert.equal(errors().length, 1, "an unmounted rail rule must fail");
});

test("bootstrap validation accepts Claude Code and still rejects mismatched runtime", (t) => {
  const runtime = fs.mkdtempSync(path.join(os.tmpdir(), "claude-bootstrap-"));
  t.after(() => fs.rmSync(runtime, { recursive: true, force: true }));
  const check = (runtimeRoot) => {
    fs.writeFileSync(path.join(runtime, ".bip-bootstrap-state.json"), JSON.stringify({platform: "claude-code", runtimeRoot}));
    return validateRuntime({ runtime, source: "", component: "", pageId: "", mountId: "", html: "", requireDeps: false, requireBootstrap: true, requiredComponents: [] });
  };
  assert.equal(check(runtime).errors.some(error => error.includes("bootstrap state")), false);
  assert.equal(check(path.join(runtime, "wrong")).errors.some(error => error.includes("bootstrap state")), true);
});
