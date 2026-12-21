#!/usr/bin/env node
// Content boundary scanner: zero dependencies, rules externalised in
// references/content-rules.json so adding a rule never means editing code.
// Report-only by design at package/repo scope — the deliberately kept evidence files
// (parity history, verification records) are findings to classify, not build breaks.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DEFAULT_RULES = fileURLToPath(new URL('../references/content-rules.json', import.meta.url));

const readArgs = argv => {
  const options = { targets: [], rules: DEFAULT_RULES, scope: null, json: false, failOn: 'high', strict: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--rules') options.rules = path.resolve(argv[++i]);
    else if (arg === '--scope') options.scope = argv[++i];
    else if (arg === '--json') options.json = true;
    else if (arg === '--strict') options.strict = true;
    else if (arg === '--fail-on') options.failOn = argv[++i];
    else if (arg === '--help') { printUsage(); process.exit(0); }
    else if (arg.startsWith('-')) throw Error('Unknown option: ' + arg);
    else options.targets.push(path.resolve(arg));
  }
  if (!options.targets.length) throw Error('缺少扫描目标');
  // No default scope: the three levels differ in whether a hit blocks a build.
  if (!['delivery', 'package', 'repo'].includes(options.scope)) throw Error('--scope delivery|package|repo 必须显式给出');
  return options;
};

const printUsage = () => console.log([
  '用法: node content-scan.mjs <路径...> [--scope delivery|package|repo] [--rules <file>] [--json] [--fail-on low|medium|high]',
  '  退出码 0 = 无阻断级命中；1 = 存在达到 --fail-on 的命中；2 = 规则或参数错误',
].join('\n'));

const globToRegExp = fragment => new RegExp(fragment.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*'));

const compiles = rule => {
  try {
    return { ...rule, re: new RegExp(rule.pattern, 'g'), includes: (rule.includePaths || []).map(globToRegExp), excludes: (rule.excludePaths || []).map(globToRegExp) };
  } catch (error) {
    throw Error(`规则 ${rule.id} 的正则无法编译：${error.message}`);
  }
};

const wanted = (rule, relative) => {
  if (rule.excludes.some(test => test.test(relative))) return false;
  if (rule.includes.length && !rule.includes.some(test => test.test(relative))) return false;
  return true;
};

function* walk(target) {
  const stat = fs.statSync(target);
  if (stat.isFile()) { yield target; return; }
  const stack = [target];
  while (stack.length) {
    const dir = stack.pop();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (!['.git', 'node_modules', '.yondesign', '.smartbuilder'].includes(entry.name)) stack.push(full); }
      else if (entry.isFile()) yield full;
    }
  }
}

export function scan(targets, { rulesFile = DEFAULT_RULES, scope = 'delivery', maxBytes: maxBytesOverride } = {}) {
  const raw = fs.readFileSync(rulesFile);
  const config = JSON.parse(raw.toString());
  const rules = config.rules.map(compiles);
  const globalExclude = (config.globalExclude || []).map(globToRegExp);
  const skip = new Set(config.skipExtensions || []);
  const maxBytes = maxBytesOverride ?? config.maxBytes ?? 4 * 1024 * 1024;
  const findings = [];
  const scanned = [];
  for (const target of targets) {
    const absolute = path.resolve(target);
    const base = fs.statSync(absolute).isDirectory() ? absolute : path.dirname(absolute);
    for (const file of walk(absolute)) {
      const relative = path.relative(base, file).split(path.sep).join('/');
      if (skip.has(path.extname(file).toLowerCase())) continue;
      // The rule file and the scanner quote every pattern verbatim, so they always match.
      if (globalExclude.some(test => test.test(relative))) continue;
      if (fs.statSync(file).size > maxBytes) continue;
      const text = fs.readFileSync(file, 'utf8');
      if (text.includes('\u0000')) continue;
      scanned.push(relative);
      const lines = text.split('\n');
      for (const rule of rules) {
        if (!rule.scopes.includes(scope) || !wanted(rule, relative)) continue;
        lines.forEach((line, index) => {
          rule.re.lastIndex = 0;
          let match;
          while ((match = rule.re.exec(line))) {
            findings.push({
              rule: rule.id, severity: rule.severity, scope,
              file: relative, absolute: file, line: index + 1,
              excerpt: line.trim().slice(0, 160),
              matched: match[0].slice(0, 80),
            });
            if (match.index === rule.re.lastIndex) rule.re.lastIndex += 1;
          }
        });
      }
    }
  }
  return {
    ruleset: { version: config.version, sha256: crypto.createHash('sha256').update(raw).digest('hex'), rules: rules.length, file: path.relative(process.cwd(), rulesFile) },
    scope, filesScanned: scanned.length, findings,
  };
}

const LEVELS = { low: 0, medium: 1, high: 2 };

// Realpath on both sides: under a symlinked temp mount the literal comparison says "not the main file",
// and this tool then exits 0 having printed nothing - a green result with no check behind it.
const realPath = value => { try { return fs.realpathSync(value); } catch { return path.resolve(value); } };
const runAsSelf = entry => realPath(entry) === realPath(fileURLToPath(import.meta.url));
const invokedDirectly = process.argv[1] && runAsSelf(process.argv[1]);
if (invokedDirectly) try {
  const options = readArgs(process.argv.slice(2));
  const result = scan(options.targets, { rulesFile: options.rules, scope: options.scope || 'delivery' });
  // Only the delivery scope blocks by default: the package and the repo deliberately keep
  // evidence files that name developer paths, and those are findings to triage, not gate breaks.
  const gate = options.scope === 'delivery' || options.strict;
  const blocking = gate ? result.findings.filter(f => LEVELS[f.severity] >= LEVELS[options.failOn]) : [];
  if (options.json) console.log(JSON.stringify({ ...result, blocking: blocking.length }, null, 2));
  else {
    // Both counts, always: printing "命中 7（WARN 0）" above seven warning lines reads as though
    // the warnings did not exist, which is how a triaged finding becomes an ignored one.
    console.log(`规则集 ${result.ruleset.version} (${result.ruleset.sha256.slice(0, 12)}…) · 作用域 ${result.scope} · 扫描 ${result.filesScanned} 文件 · 命中 ${result.findings.length} 条（阻断 ${blocking.length} · 提示 ${result.findings.length - blocking.length}）`);
    for (const f of result.findings.slice(0, 200)) console.log(`  [${gate && LEVELS[f.severity] >= LEVELS[options.failOn] ? f.severity : 'warn'}] ${f.rule}  ${f.file}:${f.line}  ${f.matched}`);
    if (result.findings.length > 200) console.log(`  …另 ${result.findings.length - 200} 条，用 --json 查看全量`);
  }
  process.exitCode = blocking.length ? 1 : 0;
} catch (error) {
  console.error('content-scan: ' + error.message);
  process.exitCode = 2;
}
