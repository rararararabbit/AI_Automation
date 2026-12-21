#!/usr/bin/env node
/**
 * 三层同步检查（Master → Developer → User）。
 *
 * 解决：改动 bip-tailwind/ref/*.md（Master）后，Developer 不会收到通知，
 * 产物可能基于旧规范生成，而三层 manifest 看不出来。
 *
 * 做法：对 Master 真源算 hash 快照，与上次构建的快照比对。
 * 若规范在上次构建之后又变了 → 提示需要重建。
 *
 * 用法：
 *   node layers/sync-check.mjs              # 检查是否需要重建
 *   node layers/sync-check.mjs --stamp      # 记录当前构建快照（构建后调用）
 *   node layers/sync-check.mjs --json
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = path.resolve(HERE, '..');
// 三层 manifest 里的 `bip-tailwind/...` 条目现在指向 BIP Web Pack 的运行闭包：路径按所属制品解析，
// 其余条目仍在 runtime 挂载里。少这一句，规范文件会被算成"不存在"，同步检查就悄悄失去信号。
const PACK_RUNTIME = path.resolve(SKILL_ROOT, '..', '..', 'packs/bip-web/runtime');
const resolveLayer = rel => path.join(rel.startsWith('bip-tailwind' + path.sep) ? PACK_RUNTIME : SKILL_ROOT, rel);
const MASTER_MANIFEST = path.join(HERE, 'master', 'manifest.json');
const STATE_FILE = path.join(HERE, '.sync-state.json');

function hashFile(p) {
  try {
    return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').slice(0, 12);
  } catch {
    return null;
  }
}

function mtime(p) {
  try { return fs.statSync(p).mtimeMs; } catch { return 0; }
}

// manifest 条目按所属制品解析：bip-tailwind/** 在 Pack 的运行闭包里，其余在挂载里。
const at = rel => resolveLayer(rel);

// 累积型文件：每次构建都会变，但它们不是"规范"，不应触发重建告警
const EXCLUDE = [
  'bip-tailwind/ref/50-decision-log.md',   // 构建时由 pre-build-checklist 自动追加
  'bip-tailwind/CORRECTION.md',            // 更正记录，累积型
];

function loadMasterSources() {
  if (!fs.existsSync(MASTER_MANIFEST)) return [];
  const m = JSON.parse(fs.readFileSync(MASTER_MANIFEST, 'utf8'));
  return (m.sources?.present || [])
    .filter(rel => !EXCLUDE.includes(rel))
    .map(rel => ({
      rel,
      hash: hashFile(at(rel)),
      mtime: mtime(at(rel)),
    })).filter(s => s.hash);
}

function loadState() {
  if (!fs.existsSync(STATE_FILE)) return null;
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return null; }
}

const sources = loadMasterSources();
const state = loadState();
const asJson = process.argv.includes('--json');
const doStamp = process.argv.includes('--stamp');

if (doStamp) {
  const snap = { stampedAt: new Date().toISOString(), sources: {} };
  for (const s of sources) snap.sources[s.rel] = s.hash;
  fs.writeFileSync(STATE_FILE, JSON.stringify(snap, null, 2) + '\n');
  if (asJson) console.log(JSON.stringify(snap, null, 2));
  else console.log(`[sync] stamped ${sources.length} master sources at ${snap.stampedAt}`);
  process.exit(0);
}

if (!asJson) console.log('\n=== Three-layer sync check ===\n');

if (!state) {
  if (asJson) {
    console.log(JSON.stringify({ status: 'no-baseline', sources: sources.length }, null, 2));
  } else {
    console.log('  [info] no build baseline yet.');
    console.log(`  Run after your next build: node layers/sync-check.mjs --stamp`);
  }
  process.exit(0);
}

const changed = [];
for (const s of sources) {
  const prev = state.sources?.[s.rel];
  if (prev && prev !== s.hash) changed.push({ rel: s.rel, from: prev, to: s.hash, mtime: new Date(s.mtime).toISOString() });
}

if (asJson) {
  console.log(JSON.stringify({ lastBuild: state.stampedAt, changed, needRebuild: changed.length > 0 }, null, 2));
} else {
  console.log(`  Last build stamp : ${state.stampedAt}`);
  console.log(`  Master sources   : ${sources.length}`);
  console.log('');
  if (changed.length === 0) {
    console.log('  [OK] Master sources unchanged since last build.');
  } else {
    console.log(`  [ACTION] ${changed.length} master source(s) changed after last build:`);
    console.log('');
    console.log('  ' + 'file'.padEnd(46) + 'changed at');
    console.log('  ' + '-'.repeat(46) + '-'.repeat(26));
    for (const c of changed) {
      console.log('  ' + c.rel.padEnd(46) + c.mtime);
    }
    console.log('\n  Developer artifacts may be built from an older spec.');
    console.log('  Rebuild, then run: node layers/sync-check.mjs --stamp');
  }
}

process.exit(changed.length > 0 ? 2 : 0);
