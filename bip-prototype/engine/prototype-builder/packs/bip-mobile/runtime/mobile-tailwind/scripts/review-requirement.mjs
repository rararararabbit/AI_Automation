#!/usr/bin/env node
/**
 * mobile-tailwind 需求审查（生成链路第 2 步 Review）
 *
 * 用法: node scripts/review-requirement.mjs <需求文件.md>
 *       node scripts/review-requirement.mjs --text "需求文本"
 *
 * 输出: stdout = 人类可读结论 + JSON（以 ---JSON--- 分隔）；stderr = 阻断/重定向提示
 * 退出码: 0 = 稳定命中当前目录允许的列表或详情；2 = 阻断（none / 冲突 / 输入缺失）
 * 纯本地规则（关键词 + 结构词表），0 网络依赖。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const MODES = {
  'mobile-workbench': {
    goal: ['工作台', '首页', '入口', '门户', '磁贴', '宫格', '概览', '摘要', '驾驶舱', '看板'],
    structure: ['grid', '轮播', 'swiper', '九宫格', '应用入口', '待办卡片', '统计卡片'],
    flow: ['跳转', '点击进入', '快捷发起'],
  },
  'mobile-list-card': {
    goal: ['列表', '单据列表', '查询', '筛选', '搜索', '检索', '浏览', '待办列表', '台账'],
    structure: ['searchbar', '搜索栏', '标签页', 'tabs', '状态筛选', '卡片列表', '下拉刷新', '分页', '悬浮球'],
    flow: ['筛选条件', '排序', '整行点击', '批量', '新增'],
  },
  'mobile-detail-flow-browse': {
    goal: ['流式布局详情', '流式布局', '流式详情', '流式浏览态'],
    structure: ['连续分组', '折叠分组', '履约进度'],
    flow: ['查看明细', '展开分组'],
  },
  'mobile-detail-browse': {
    goal: ['浏览态', '只读详情', '单据浏览', '详情浏览'],
    structure: ['只读字段', '单据摘要', '明细合计'],
    flow: ['查看明细'],
  },
  'mobile-detail-edit': {
    goal: ['详情', '编辑', '新增', '复制新增', '表单', '单据详情', '录入', '填写'],
    structure: ['form', '表单项', '必填', '附件', '上传', '子表', '明细', '日期选择', '选择器', '开关'],
    flow: ['保存', '取消', '校验', '展开收起', '审批'],
  },
};

/* 单据状态机真源（references/voucher-status-machine.json）：
   canonical 五态 / aliases 业务口语映射 / exemptions 无状态机豁免判据。
   真源存在时一律以真源为准；下方常量仅在真源缺失时兜底，杜绝人工语义映射。 */
const FALLBACK_STATUS = {
  canonical: ['开立', '审批中', '已驳回', '已审核', '已取消'],
  forbiddenInPage: ['待审批', '执行中', '已完成', '已关闭'],
  aliases: {},
  exemptions: { phrases: [] },
};

function loadStatusMachine() {
  try {
    const url = new URL('../references/voucher-status-machine.json', import.meta.url);
    const raw = JSON.parse(fs.readFileSync(url, 'utf8'));
    return {
      ...FALLBACK_STATUS,
      ...raw,
      source: 'references/voucher-status-machine.json',
      fallback: false,
    };
  } catch {
    return { ...FALLBACK_STATUS, source: '<内置兜底：真源缺失>', fallback: true };
  }
}

const NONE_HINT = [
  ['pc', 'PC / 桌面端', '本生产线只覆盖当前移动列表/详情范围；PC 页面请走 bip-tailwind 生产线'],
  ['后台', '后台管理系统', '后台页面不属于当前移动列表/详情范围'],
  ['官网', '官网 / 落地页', '营销页面不属于当前移动列表/详情范围'],
  ['图表', '图表 / 数据可视化大屏', '大屏与图表看板不属于当前移动列表/详情范围'],
];

function readInput(argv) {
  const args = argv.slice(2);
  const textIdx = args.indexOf('--text');
  if (textIdx >= 0) return { name: '<inline>', text: args[textIdx + 1] || '' };
  const file = args.find((a) => !a.startsWith('--'));
  if (!file) return { name: '', text: '' };
  if (!fs.existsSync(file)) return { name: file, text: '', missing: true };
  return { name: file, text: fs.readFileSync(file, 'utf8') };
}

function score(text, dict) {
  const hits = { goal: [], structure: [], flow: [] };
  for (const k of Object.keys(hits)) {
    for (const w of dict[k]) {
      if (text.toLowerCase().includes(w.toLowerCase())) hits[k].push(w);
    }
  }
  /* 业务目标权重最高：目标 3 分、结构 2 分、闭环 1 分 */
  const total = hits.goal.length * 3 + hits.structure.length * 2 + hits.flow.length;
  return { total, hits };
}

export function reviewPage(text, name = '<inline>') {
  const results = [];
  for (const [mode, dict] of Object.entries(MODES)) {
    const s = score(text, dict);
    results.push({ mode, score: s.total, evidence: s.hits });
  }
  results.sort((a, b) => b.score - a.score);
  const [top, second] = results;
  const hit = top.score > 0 ? top.mode : 'none';
  const conflict = top.score > 0 && second.score > 0 && top.score - second.score <= 1;
  const evidenceFlat = [...top.evidence.goal, ...top.evidence.structure, ...top.evidence.flow];
  const confidence = top.score >= 8 ? 'high' : top.score >= 4 ? 'medium' : top.score > 0 ? 'low' : 'none';

  const machine = loadStatusMachine();
  const canonical = machine.canonical || [];
  const forbidden = machine.forbiddenInPage || [];
  const aliasKeys = Object.keys(machine.aliases || {}).filter((k) => !canonical.includes(k));
  const canonicalHits = canonical.filter((w) => text.includes(w));
  const aliasHits = aliasKeys.filter((w) => text.includes(w)).map((w) => ({ term: w, mapsTo: machine.aliases[w] }));
  const forbiddenHits = forbidden.filter((w) => text.includes(w));
  const mappedStatus = [...new Set([...canonicalHits, ...aliasHits.map((h) => h.mapsTo)])];
  const exemptPhrase = ((machine.exemptions && machine.exemptions.phrases) || []).find((p) => text.includes(p)) || '';
  const statusMode = exemptPhrase ? 'exempt' : mappedStatus.length ? 'declared' : 'none';
  const noneHits = NONE_HINT.filter(([k]) => text.includes(k)).map(([, label, advice]) => ({ label, advice }));

  const terminalMismatch = /\bpc\b|桌面端|后台管理系统/i.test(text.replace(/(?:不要|不做|无需)\s*(?:PC|桌面端)/gi, ''));
  const blocked = terminalMismatch || hit === 'none' || conflict;
  const redirect = terminalMismatch ? '终端不匹配：PC / 桌面需求请进入 bip-tailwind 生产线' : conflict
    ? `判定冲突：${top.mode}(${top.score}) 与 ${second.mode}(${second.score}) 接近，请先明确页面主目标（入口聚合 / 集合浏览 / 单对象编辑），再重跑本步骤`
    : hit === 'none'
      ? (noneHits[0] ? `${noneHits[0].label}：${noneHits[0].advice}` : '未命中支持的页面类型，请补充页面目标、骨架与交互闭环描述，或先走创意收敛链路')
      : '';

  return {
    input: name,
    hit,
    confidence,
    routingConfidence: confidence,
    semanticReview: 'NOT_PERFORMED',
    blocked,
    redirect,
    candidates: results,
    evidence: evidenceFlat,
    status: {
      mode: statusMode,
      good: canonicalHits,
      mapped: mappedStatus,
      aliasHits,
      nonStandard: forbiddenHits,
      standardSet: canonical,
      exemption: exemptPhrase,
      machine: machine.source,
    },
  };
}

export function reviewRequirement(text, name = '<inline>') {
  const source = text || '';
  const headings = [...source.matchAll(/^##\s+页面[：:]\s*(.+)$/gm)];
  const pages = headings.length ? headings.map((match, index) => {
    const end = headings[index + 1]?.index ?? source.length;
    return reviewPage(source.slice(match.index + match[0].length, end), match[1].trim());
  }) : [reviewPage(source, name)];
  const duplicate = new Set(pages.map(page => page.input)).size !== pages.length;
  return { version: 1, input: name, purpose: 'routing-only', semanticReview: 'NOT_PERFORMED',
    inputSha256: crypto.createHash('sha256').update(source).digest('hex'),
    blocked: !source.trim() || duplicate || pages.some(page => page.blocked),
    pages, reason: !source.trim() ? '需求为空' : duplicate ? '页面名称重复' : '' };
}

function main() {
  const input = readInput(process.argv);
  const review = reviewRequirement(input.text, input.name);
  const outIndex = process.argv.indexOf('--out');
  if (outIndex >= 0) {
    if (!process.argv[outIndex + 1]) throw new Error('Missing --out path');
    const out = path.resolve(process.argv[outIndex + 1]);
    if (input.name !== '<inline>' && input.name) review.requirementFile = path.relative(path.dirname(out), path.resolve(input.name));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(review, null, 2) + '\n');
  }
  console.log(JSON.stringify(review, null, 2));
  process.exitCode = review.blocked ? 2 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
