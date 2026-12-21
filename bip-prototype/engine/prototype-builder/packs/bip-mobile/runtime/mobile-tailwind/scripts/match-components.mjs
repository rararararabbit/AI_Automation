#!/usr/bin/env node
/**
 * mobile-tailwind 组件匹配（生成链路第 4 步 Component Match）
 *
 * 用法: node scripts/match-components.mjs <组件语义关键字...>
 *       node scripts/match-components.mjs --list            # 列出全部分组（JSON）
 *       node scripts/match-components.mjs --json 导航 列表   # 机器可读输出
 *
 * 输出: 表格「语义 → 分组 → mt-* 类 → mui-* 对应 → 映射出处」
 * 退出码: 0 = 全部命中；1 = 存在无命中的「待确认组件」（阻断 Build）
 * 纯本地规则，读 component-map.json（0 网络依赖）。
 *
 * component-map.json 真实结构（由上游 tinper-m CSS 文本级映射生成）：
 *   { source, conversion, total_mt_classes: 839,
 *     groups: { "<分组id>": { cn, mt_count, classes: ["mt-*"], mq: { "mt-*": "mui-*" } } } }
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MAP_PATH = path.resolve(HERE, '..', 'component-map.json');

const argv = process.argv.slice(2);
const asJson = argv.includes('--json');
const listOnly = argv.includes('--list');
const requireRuntime = argv.includes('--require-runtime');
const keys = argv.filter((a) => !a.startsWith('--'));

if (!fs.existsSync(MAP_PATH)) {
  console.error(`[match] 阻断：缺少映射真值 ${MAP_PATH}`);
  process.exit(1);
}
const map = JSON.parse(fs.readFileSync(MAP_PATH, 'utf8'));
const runtime = JSON.parse(fs.readFileSync(path.resolve(HERE, '../references/runtime-capabilities.json'), 'utf8'));
const modeGroups = {navbar: ['mobile-list-card','mobile-detail-edit','mobile-detail-browse','mobile-detail-flow-browse'], list:['mobile-list-card','mobile-detail-browse','mobile-detail-flow-browse'], card:['mobile-list-card','mobile-detail-browse','mobile-detail-flow-browse']};
function runtimeSupport(group) {
  const fields = Object.entries(runtime.fields).filter(([,value]) => value.group === group && value.generation && value.behavior).map(([name]) => name);
  const modes = (modeGroups[group] || []).filter(mode => runtime.modes[mode]?.generation && runtime.modes[mode]?.behavior);
  return {generation: fields.length > 0 || modes.length > 0, fields, modes,
    scope:'仅登记的字段/页型及状态；类名命中不表示全部组件 API 可用', visualScope:runtime.visualScope};
}
const rawGroups = map.groups && !Array.isArray(map.groups) ? map.groups : {};
const groups = Object.entries(rawGroups).map(([id, v]) => ({
  id,
  cn: v.cn || id,
  mt: v.classes || [],
  mq: v.mq || {},
  mui: Object.values(v.mq || {}),
}));

/**
 * 中文/英文语义词 → 分组 id 别名表。
 * 键取自 component-map.json 的真实分组 id，避免用「猜测的组件名」去匹配。
 */
const ALIAS = {
  导航: ['navbar'], 导航栏: ['navbar'], 顶栏: ['navbar'],
  搜索: ['search'], 搜索栏: ['search'],
  列表: ['list'], 卡片: ['card'], 表单: ['form'], 按钮: ['button'],
  标签: ['tag'], 徽标: ['badge'], 头像: ['avatar'],
  弹层: ['popup'], 弹出层: ['popup'], 对话框: ['dialog'], 弹窗: ['dialog', 'popup'],
  遮罩: ['mask'], 面板: ['floating', 'popup'], 悬浮球: ['floating'],
  图片: ['image'], 上传: ['image'], 附件: ['image'], 图片上传: ['image'],
  日期: ['datepicker', 'calendar', 'date'], 时间: ['time'], 日期时间: ['datepicker', 'calendar'],
  选择器: ['picker', 'radio', 'selector', 'select'], 单选: ['radio'],
  下拉筛选: ['dropdown'], 下拉: ['dropdown', 'pull'], 下拉刷新: ['pull'],
  栅格: ['grid'], 宫格: ['grid'], 磁贴: ['grid'],
  轮播: ['swiper'], 滑动: ['swipe', 'slider'],
  空态: ['empty'], 结果页: ['result'], 工具栏: ['toolbar'],
  页签: ['tabs', 'tab'], 选项卡: ['tabs'], 开关: ['switch'],
  复选: ['checkbox'], 复选框: ['checkbox'],
  提示: ['toast'], 轻提示: ['toast'], 通知: ['notice'],
  加载: ['loading'], 骨架: ['skeleton'], 进度: ['progress'],
  步骤: ['step', 'steps'], 步进器: ['stepper'], 分割线: ['divider'],
  间距: ['space'], 安全区: ['safe'], 输入框: ['input'], 文本域: ['input'],
  表格: ['table'], 折叠面板: ['accordion'], 评分: ['rate'], 滑块: ['slider'],
};

const norm = (s) => String(s).toLowerCase().replace(/[\s_/·-]+/g, '');

/** 一个分组是否被语义关键字命中：别名表优先，其次分组 id / cn / mt-* 类名包含关键字 */
function matchGroup(group, key) {
  const k = norm(key);
  if (!k) return false;
  if (ALIAS[key] && ALIAS[key].includes(group.id)) return true;
  if (norm(group.id).includes(k) || norm(group.cn).includes(k)) return true;
  return group.mt.some((c) => norm(c).replace(/^mt/, '').includes(k) && norm(c).replace(/^mt/, '').length > 1);
}

if (!keys.length) {
  console.log('== mobile-tailwind match-components ==');
  console.log(`来源: ${map.source}  total_mt_classes: ${map.total_mt_classes}  分组: ${groups.length}`);
  console.log('用法: node scripts/match-components.mjs <组件语义关键字...> [--list] [--json]');
  console.log('\n可用分组:');
  for (const g of groups) console.log(`  - ${g.id.padEnd(14, ' ')} ${g.cn}  (mt: ${g.mt.length})`);
  process.exit(0);
}

if (listOnly) {
  console.log(JSON.stringify({ source: map.source, total_mt_classes: map.total_mt_classes, groups }, null, 2));
  process.exit(0);
}

const out = [];
let unresolved = 0;

for (const key of keys) {
  const hits = groups.filter((g) => matchGroup(g, key));
  if (!hits.length) {
    unresolved += 1;
    out.push({ key, status: 'unresolved', note: 'component-map.json 无候选；禁止凭想象造 mt-* 类名，须先补规范或标记待确认后阻断 Build' });
    continue;
  }
  for (const g of hits) {
    out.push({ key, status: 'hit', group: g.id, cn: g.cn, mt: g.mt, mui: g.mui, evidence: `component-map.json#${g.id}`, runtime:runtimeSupport(g.id) });
  }
}

const runtimeMissing = out.filter(item => item.status !== 'hit' || !item.runtime.generation).map(item => ({key:item.key,group:item.group || '',status:'RUNTIME_NOT_ESTABLISHED'}));
if (asJson) {
  console.log(JSON.stringify({ total_mt_classes: map.total_mt_classes, queries: keys, results: out, unresolved, runtimeMissing }, null, 2));
} else {
  console.log('== mobile-tailwind match-components ==');
  console.log(`来源: ${map.source}  total_mt_classes: ${map.total_mt_classes}`);
  console.log('| 语义 | 分组 | mt-* 类 | mui-* 对应 | 映射出处 |');
  console.log('| --- | --- | --- | --- | --- |');
  for (const r of out) {
    if (r.status !== 'hit') {
      console.log(`| ${r.key} | — | **待确认组件** | — | ${r.note} |`);
      continue;
    }
    console.log(`| ${r.key} | ${r.group}（${r.cn}） | ${r.mt.join(' ')} | ${r.mui.join(' ') || '—'} | ${r.evidence} |`);
  }
  console.log(`\n命中 ${out.filter((r) => r.status === 'hit').length} 项 / 待确认 ${unresolved} 项`);
  if (unresolved) console.log('结论：存在待确认组件 → 阻断 Build（先补规范或回到第 2 步 Review）。');
  if (runtimeMissing.length) console.log('运行支持尚未建立：'+runtimeMissing.map(item=>item.key+'/'+item.group).join('、'));
}

process.exit(unresolved ? 1 : requireRuntime && runtimeMissing.length ? 2 : 0);
