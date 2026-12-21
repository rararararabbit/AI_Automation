#!/usr/bin/env node
/**
 * resolve-requirement-doc.mjs
 * --------------------------
 * 需求文档路径解析（契约来源：原附件 MANIFEST.json 的
 * `workflowContracts.supportedRequirementDocPaths`）。
 *
 * 支持三种入参形态：
 *   1) input-default        — 不传路径，落到 <workspace>/input/ 里全局扫描 *.md / *.markdown / *.txt
 *   2) user-relative-path   — 传相对路径，自动以 process.cwd() 为基准
 *   3) user-absolute-path   — 传绝对路径，直接用
 *
 * 用法：
 *   node resolve-requirement-doc.mjs [--workspace <dir>] [path]
 *   node resolve-requirement-doc.mjs                  # 扫 input-default
 *   node resolve-requirement-doc.mjs ./PRD.md         # user-relative-path
 *   node resolve-requirement-doc.mjs /abs/PRD.md      # user-absolute-path
 *
 * 输出（stdout JSON）：
 *   {
 *     "mode": "input-default|user-relative-path|user-absolute-path",
 *     "path": "...绝对路径...",
 *     "exists": true|false,
 *     "title": "...从首个 # 标题或文件名提取...",
 *     "bytes": 1234,
 *     "hint": "...错误或提示..."
 *   }
 *
 * 退出码：
 *   0 — 找到且文件存在
 *   2 — 找到但文件不存在
 *   3 — 没找到（input-default 模式下没扫到任何 .md）
 */

import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
let workspace = process.cwd();
let userPath = null;

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--workspace' && args[i + 1]) {
    workspace = path.resolve(args[++i]);
  } else if (args[i] === '--help' || args[i] === '-h') {
    printHelp();
    process.exit(0);
  } else {
    userPath = args[i];
  }
}

let result;
let exitCode = 0;

try {
  if (!userPath) {
    // mode 1: input-default
    result = resolveDefault(workspace);
    exitCode = result.exists ? 0 : 3;
  } else if (path.isAbsolute(userPath)) {
    // mode 3: user-absolute-path
    result = resolveAbsolute(userPath);
    exitCode = result.exists ? 0 : 2;
  } else {
    // mode 2: user-relative-path
    const abs = path.resolve(process.cwd(), userPath);
    result = { ...resolveAbsolute(abs), mode: 'user-relative-path' };
    exitCode = result.exists ? 0 : 2;
  }
} catch (err) {
  result = {
    mode: 'error',
    path: null,
    exists: false,
    title: null,
    bytes: 0,
    hint: String(err && err.message || err)
  };
  exitCode = 3;
}

process.stdout.write(JSON.stringify(result, null, 2) + '\n');
process.exit(exitCode);

function printHelp() {
  console.log(`resolve-requirement-doc.mjs — 解析需求文档路径（input-default / user-relative-path / user-absolute-path）

用法：
  node resolve-requirement-doc.mjs [--workspace <dir>] [path]

无 path：扫 <workspace>/input/*.{md,markdown,txt}
相对 path：相对当前 cwd
绝对 path：直接用
`);
}

function resolveDefault(workspace) {
  const dir = path.join(workspace, 'input');
  if (!fs.existsSync(dir)) {
    return {
      mode: 'input-default',
      path: dir,
      exists: false,
      title: null,
      bytes: 0,
      hint: 'workspace 下找不到 input/ 目录，请手动指定路径或创建 input/PRD.md'
    };
  }
  const files = fs.readdirSync(dir).filter(f => /\.(md|markdown|txt)$/i.test(f) && fs.statSync(path.join(dir,f)).isFile());
  if (files.length === 0) {
    return {
      mode: 'input-default',
      path: dir,
      exists: false,
      title: null,
      bytes: 0,
      hint: 'input/ 里没有 .md/.markdown/.txt 文件，请手动指定'
    };
  }
  // 取第一个
  const first = files.sort()[0];
  const abs = path.join(dir, first);
  return { ...resolveAbsolute(abs), mode: 'input-default' };
}

function resolveAbsolute(abs) {
  if (!fs.existsSync(abs)) {
    return {
      mode: 'user-absolute-path',
      path: abs,
      exists: false,
      title: null,
      bytes: 0,
      hint: '文件不存在：' + abs
    };
  }
  const stat = fs.statSync(abs);
  if (!stat.isFile()) {
    return {
      mode: 'user-absolute-path',
      path: abs,
      exists: false,
      title: null,
      bytes: 0,
      hint: '路径不是文件：' + abs
    };
  }
  if (!/\.(md|markdown|txt)$/i.test(abs)) return {mode:'user-absolute-path',path:abs,exists:false,title:null,bytes:stat.size,hint:'仅支持 .md/.markdown/.txt 需求材料，请先转换其他格式'};
  const text = fs.readFileSync(abs, 'utf8');
  return {
    mode: 'user-absolute-path',
    path: abs,
    exists: true,
    title: extractTitle(text, abs),
    bytes: stat.size,
    hint: null
  };
}

function extractTitle(text, fallbackPath) {
  // 1) 首个 # 标题
  const m = text.match(/^\s*#\s+(.+)$/m);
  if (m) return m[1].trim().slice(0, 80);
  // 2) 文件名去掉扩展
  return path.basename(fallbackPath).replace(/\.(md|markdown|txt)$/i, '');
}
