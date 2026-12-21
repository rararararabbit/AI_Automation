import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const currentFile = fileURLToPath(import.meta.url);

function parseArgs(argv) {
  const options = { root: process.cwd(), profile: "full", platform: process.env.BIP_PLATFORM || "codex" };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--root") options.root = argv[index + 1];
    if (argv[index] === "--profile") options.profile = argv[index + 1];
    if (argv[index] === "--platform") options.platform = argv[index + 1];
  }
  if (!new Set(["full", "package"]).has(options.profile)) {
    throw new Error(`Unsupported validation profile: ${options.profile}`);
  }
  if (!new Set(["codex", "workbuddy", "claude-code", "generic"]).has(options.platform)) {
    throw new Error(`Unsupported validation platform: ${options.platform}`);
  }
  return options;
}

function cleanOutput(output, root) {
  return String(output || "")
    .replaceAll(path.resolve(root), ".")
    .replaceAll(os.homedir(), "~")
    .trim()
    .slice(0, 4000);
}

function commandLabel(command, args) {
  return [command, ...args].join(" ");
}

function executeCheck(check, root) {
  const started = performance.now();
  if (check.skip) {
    return {
      id: check.id,
      command: cleanOutput(check.label, root),
      status: "skipped",
      duration_ms: 0,
      output: check.skip,
    };
  }
  if (check.missing) {
    return {
      id: check.id,
      command: cleanOutput(check.label, root),
      status: "failed",
      duration_ms: 0,
      output: check.missing,
    };
  }
  const result = spawnSync(check.command, check.args, {
    cwd: check.cwd,
    encoding: "utf8",
    env: process.env,
  });
  const output = cleanOutput([result.stdout, result.stderr].filter(Boolean).join("\n"), root);
  return {
    id: check.id,
    command: cleanOutput(commandLabel(check.command, check.args), root),
    status: result.status === 0 ? "passed" : "failed",
    duration_ms: Math.round(performance.now() - started),
    output,
  };
}

function buildChecks(root, profile, platform) {
  const runtime = path.join(root, "Tinper-UI-Kit/BIP-UI-Kit");
  const hasRuntime = fs.existsSync(path.join(runtime, "bip-runtime.manifest.json"));
  const configuredQuick = process.env.BIP_QUICK_VALIDATE;
  const defaultQuick = path.join(root, "scripts/quick_validate.py");
  const quickValidate = configuredQuick || defaultQuick;
  const quickMissing = fs.existsSync(quickValidate) ? "" : "quick_validate.py is unavailable";
  const quick = (id, relative) => ({
    id,
    command: "python3",
    args: [quickValidate, path.join(root, relative)],
    cwd: root,
    label: `python3 quick_validate.py ${relative}`,
    missing: quickMissing,
  });
  const packageProfile = profile === "package";
  const checks = [
    {
      id: "staged-workflow",
      command: process.execPath,
      args: [path.join(root, "scripts/validate-staged-workflow.mjs"), root, "--platform", platform],
      cwd: root,
    },
    {
      id: "skill-structure",
      command: process.execPath,
      args: [path.join(root, "scripts/validate-skill-structure.mjs"), root],
      cwd: root,
      missing: fs.existsSync(path.join(root, "scripts/validate-skill-structure.mjs"))
        ? ""
        : "validate-skill-structure.mjs is unavailable",
    },
    {
      id: "interaction-flow-html-template",
      command: process.execPath,
      args: [
        path.join(root, "scripts/validate-interaction-flow-html.mjs"),
        "--file",
        path.join(root, "assets/interaction-flow-swimlane-template.html"),
      ],
      cwd: root,
      missing:
        fs.existsSync(path.join(root, "scripts/validate-interaction-flow-html.mjs")) &&
        fs.existsSync(path.join(root, "assets/interaction-flow-swimlane-template.html"))
          ? ""
          : "interaction flow HTML validator or template is unavailable",
    },
    {
      id: "structure-wireframe-html-template",
      command: process.execPath,
      args: [
        path.join(root, "scripts/validate-structure-wireframe-html.mjs"),
        "--file",
        path.join(root, "assets/structure-wireframe-template.html"),
      ],
      cwd: root,
      missing:
        fs.existsSync(path.join(root, "scripts/validate-structure-wireframe-html.mjs")) &&
        fs.existsSync(path.join(root, "assets/structure-wireframe-template.html"))
          ? ""
          : "structure wireframe HTML validator or template is unavailable",
    },
    {
      id: "shell-package-transfer",
      command: "bash",
      args: ["-n", path.join(root, "scripts/package-transfer-skill.sh")],
      cwd: root,
    },
    {
      id: "shell-validate-transfer",
      command: "bash",
      args: ["-n", path.join(root, "scripts/validate-transfer-package.sh")],
      cwd: root,
    },
    packageProfile && !hasRuntime
      ? { id: "runtime-manifest", label: "validate runtime manifest", skip: "core package has no runtime" }
      : packageProfile
      ? {
          id: "runtime-manifest",
          command: process.execPath,
          args: [path.join(runtime, "scripts/validate-bip-runtime.mjs"), runtime],
          cwd: runtime,
        }
      : { id: "runtime-manifest", command: "npm", args: ["run", "validate:runtime"], cwd: runtime },
    packageProfile
      ? {
          id: "runtime-typecheck",
          label: "npm run typecheck",
          skip: hasRuntime ? "package profile has no node_modules" : "core package has no runtime",
        }
      : { id: "runtime-typecheck", command: "npm", args: ["run", "typecheck"], cwd: runtime },
    packageProfile
      ? {
          id: "runtime-build",
          label: "npm run build:verify",
          skip: hasRuntime ? "package profile has no node_modules" : "core package has no runtime",
        }
      : { id: "runtime-build", command: "npm", args: ["run", "build:verify"], cwd: runtime },
    packageProfile
      ? {
          id: "template-browser-matrix",
          label: "npm run validate:browser-templates",
          skip: "package profile has no browser runtime",
        }
      : process.env.BIP_BROWSER_BASE_URL
      ? {
          id: "template-browser-matrix",
          command: process.execPath,
          args: [
            path.join(runtime, "scripts/validate-template-browser.mjs"),
            "--base-url",
            process.env.BIP_BROWSER_BASE_URL,
          ],
          cwd: runtime,
        }
      : {
          id: "template-browser-matrix",
          label: "npm run validate:browser-templates",
          skip: "BIP_BROWSER_BASE_URL is not set; start preview to enable the browser gate",
        },
    packageProfile && !hasRuntime
      ? {
          id: "job-workbench-operation-entry",
          label: "validate job workbench operation entry",
          skip: "core package has no runtime",
        }
      : {
          id: "job-workbench-operation-entry",
          command: process.execPath,
          args: [path.join(runtime, "scripts/validate-job-workbench-operation-entry.mjs")],
          cwd: runtime,
      },
  ];
  checks.push({
    id: "navigation-preflight-regression",
    command: process.execPath,
    args: ["--test", path.join(root, "scripts/workflow-state.test.mjs"), path.join(root, "scripts/validate-workbuddy-source-runtime.test.mjs"), path.join(root, "scripts/prepare-runtime.test.mjs"), ...(hasRuntime ? [path.join(runtime, "scripts/standard-shell-geometry.test.mjs"), path.join(runtime, "scripts/standard-left-navigation-responsive.test.mjs")] : [])],
    cwd: root,
  });
  if (platform === "workbuddy") {
    const runtimeManifestIndex = checks.findIndex((check) => check.id === "runtime-manifest");
    checks.splice(runtimeManifestIndex + 1, 0,
      !hasRuntime
        ? {
            id: "workbuddy-source-runtime-preflight",
            label: "validate WorkBuddy source runtime",
            skip: "core package has no BIP-UI-Kit runtime",
          }
        : {
            id: "workbuddy-source-runtime-preflight",
            command: process.execPath,
            args: [
              path.join(root, "scripts/validate-workbuddy-source-runtime.mjs"),
              "--runtime",
              runtime,
            ],
            cwd: root,
            missing: fs.existsSync(path.join(root, "scripts/validate-workbuddy-source-runtime.mjs"))
              ? ""
              : "validate-workbuddy-source-runtime.mjs is unavailable",
          }
    );
  }
  if (platform === "codex") {
    checks.splice(2, 0,
      quick("skill-main", "."),
      quick("skill-requirement-analyst", "skills/bip-requirement-analyst"),
      quick("skill-template-router", "skills/bip-template-router"),
      quick("skill-interactive-page-builder", "skills/bip-interactive-page-builder")
    );
  }
  return checks;
}

export function runValidation({ root, profile = "full", platform = process.env.BIP_PLATFORM || "codex" }) {
  const resolvedRoot = path.resolve(root);
  const checks = buildChecks(resolvedRoot, profile, platform).map((check) => executeCheck(check, resolvedRoot));
  const warnings = checks
    .filter((check) => check.status === "skipped")
    .map((check) => `${check.id}: ${check.output}`);
  const report = {
    generated_at: new Date().toISOString(),
    source_root: path.basename(resolvedRoot),
    platform,
    checks,
    warnings,
    valid: checks.every((check) => check.status !== "failed"),
  };
  const reportDir = path.join(resolvedRoot, "reports");
  fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(path.join(reportDir, "validation-report.json"), `${JSON.stringify(report, null, 2)}\n`);
  return report;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const report = runValidation(options);
  console.log(JSON.stringify(report, null, 2));
  if (!report.valid) process.exit(1);
}

const invokedFile = process.argv[1] && fs.existsSync(process.argv[1]) ? fs.realpathSync(process.argv[1]) : "";
if (invokedFile === fs.realpathSync(currentFile)) main();
