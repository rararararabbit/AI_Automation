#!/usr/bin/env node
/**
 * 子 Skill 自动发现与健康检查。
 *
 * 说明：9 个子 Skill 随包分发在 <skill_root>/subskills/，不再依赖本机绝对安装位。
 * 本脚本扫描候选目录（UXSMART_SKILL_ROOT/subskills 或包内 subskills/），输出「已装 / 缺失 / 版本」矩阵。
 *
 * 用法：
 *   node scripts/list-subskills.mjs
 *   node scripts/list-subskills.mjs --json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const EXPECTED = [
  { id: 'creative-brain',                  role: '通用视觉方向',        entry: 'SKILL.md',            min: '1.0.0' },
  { id: 'ui-ue-governance',                role: 'UI/UX 治理',          entry: 'scripts/check.py',    min: '1.0.0' },
  { id: 'tinper-debug-process',            role: '故障定位',            entry: 'scripts/diagnose.py', min: '1.0.0' },
  { id: 'ui-structure-analyzer',           role: '页面模式识别',        entry: 'scripts/analyze.py',  min: '1.0.0' },
  { id: 'ui-restore-guard',                role: '还原度校验',          entry: 'scripts/guard.py',    min: '1.0.0' },
  { id: 'metaui-web-guide',                role: '元数据建模',          entry: 'scripts/meta.py',     min: '1.0.0' },
  { id: 'design-research-operator',        role: '证据调研（离+公网）', entry: 'SKILL.md',            min: '2.0.0' },
  { id: 'creative-brain-vscode',           role: '开发者工具视觉',      entry: 'scripts/vscode.py',   min: '1.0.0' },
  { id: 'uxmaster-adversarial-review',     role: '交付前对审门禁',      entry: 'scripts/review.py',   min: '1.0.0' },
];

/** 读 SKILL.md frontmatter 的 version 字段 */
function readVersion(skillDir) {
  const p = path.join(skillDir, 'SKILL.md');
  if (!fs.existsSync(p)) return null;
  try {
    const text = fs.readFileSync(p, 'utf8');
    const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!m) return null;
    const v = m[1].match(/^version:\s*(\S+)/m);
    return v ? v[1] : null;
  } catch { return null; }
}

/** semver 比较：a >= b ? */
function gte(a, b) {
  if (!a || !b) return false;
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x > y) return true;
    if (x < y) return false;
  }
  return true;
}

function candidateRoots() {
  const roots = [];
  // 1) 显式指定：UXSMART_SKILL_ROOT 指向本 skill 根（ux-yondesign-tailwind/）
  if (process.env.UXSMART_SKILL_ROOT) roots.push(path.join(process.env.UXSMART_SKILL_ROOT, 'subskills'));
  // 2) 自动推断：本脚本位于 <skill_root>/scripts/，子 Skill 随包位于 <skill_root>/subskills/
  const inferred = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'subskills');
  if (fs.existsSync(inferred)) roots.push(inferred);
  return roots;
}

function countFiles(dir) {
  let n = 0;
  try {
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else n++;
      }
    };
    walk(dir);
  } catch { /* ignore */ }
  return n;
}

function countRefs(dir) {
  const r = path.join(dir, 'references');
  if (!fs.existsSync(r)) return 0;
  try { return fs.readdirSync(r).filter(f => f.endsWith('.md')).length; }
  catch { return 0; }
}

const roots = candidateRoots();
const results = [];

for (const item of EXPECTED) {
  let found = null;
  for (const root of roots) {
    const p = path.join(root, item.id);
    if (fs.existsSync(p)) { found = p; break; }
  }
  if (!found) {
    results.push({ ...item, status: 'missing', path: null, files: 0, refs: 0, entryOk: false, version: null });
    continue;
  }
  const entryOk = fs.existsSync(path.join(found, item.entry));
  const version = readVersion(found);
  const versionOk = gte(version, item.min);
  const status = !entryOk ? 'incomplete' : (versionOk ? 'ok' : 'outdated');
  results.push({
    ...item,
    status,
    path: found,
    files: countFiles(found),
    refs: countRefs(found),
    entryOk,
    version,
    versionOk,
  });
}

const asJson = process.argv.includes('--json');

if (asJson) {
  console.log(JSON.stringify({ roots, results }, null, 2));
} else {
  console.log('\n=== Sub-skill discovery ===\n');
  console.log('Search roots:');
  for (const r of roots) console.log(`  - ${r}`);
  console.log('');
  console.log('  ' + 'id'.padEnd(34) + 'status'.padEnd(12) + 'ver'.padEnd(9) + 'min'.padEnd(8) + 'files  refs  role');
  console.log('  ' + '-'.repeat(34) + '-'.repeat(12) + '-'.repeat(9) + '-'.repeat(8) + '------  ----  ----');
  for (const r of results) {
    const mark = r.status.toUpperCase();
    console.log('  ' + r.id.padEnd(34) + mark.padEnd(12)
      + String(r.version || '-').padEnd(9) + String(r.min).padEnd(8)
      + String(r.files).padEnd(7) + String(r.refs).padEnd(6) + r.role);
  }
  const ok = results.filter(r => r.status === 'ok').length;
  const inc = results.filter(r => r.status === 'incomplete').length;
  const out = results.filter(r => r.status === 'outdated').length;
  const miss = results.filter(r => r.status === 'missing').length;
  console.log(`\n  Total ${results.length}: OK ${ok} / OUTDATED ${out} / INCOMPLETE ${inc} / MISSING ${miss}`);

  if (out) {
    console.log('\n  [action] outdated sub-skills (version < min):');
    for (const o of results.filter(r => r.status === 'outdated')) {
      console.log(`    - ${o.id}: ${o.version} < ${o.min}`);
    }
  }

  // 薄壳告警：文件数 < 4 视为内容偏薄
  const thin = results.filter(r => r.status === 'ok' && r.files < 4);
  if (thin.length) {
    console.log(`\n  [warn] thin sub-skills (files < 4):`);
    for (const t of thin) console.log(`    - ${t.id} (${t.files} files, ${t.refs} refs)`);
  }

  if (miss) {
    console.log('\n  [action] missing sub-skills:');
    for (const m of results.filter(r => r.status === 'missing')) {
      console.log(`    - ${m.id}  (${m.role})`);
    }
  }
}

process.exit(results.some(r => r.status !== 'ok') ? 2 : 0);
