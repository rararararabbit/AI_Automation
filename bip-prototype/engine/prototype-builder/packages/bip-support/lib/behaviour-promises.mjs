// 需求文本里承诺过的行为，本轮没人断言时必须在报告里点名（评审 B 路 P2-6）。
//
// 已有的未覆盖机制只管"想断没断成"：它从已经存在的 NOT_COVERED 行反推。需求里写着"支持拖拽、收起恢复、
// 窄屏单工作区和主题一致"而没有任何一行去判它，这种"承诺了但根本没人断"的东西天然不会露面，
// 于是 23/23、37/37 读起来像需求已经被验完。
//
// 判据只有两个来源：需求文本本身，和浏览器自己写下的断言行。这里不写死"哪四项没被断言"——
// 那等于把结论种进代码；换一份需求，清单必须跟着变。
import { ACTION_ALIASES } from '../browser/contract.mjs';

// 中文动作词 → 家族库已发布的行为动词。动词只有一份（ACTION_ALIASES），这里做的是语言映射，
// 不在别处新增产品词汇。
const CHINESE_VERB = {
  查询: 'search', 浏览: 'browse', 查看: 'browse', 详情: 'browse', 新增: 'create', 新建: 'create',
  编辑: 'edit', 复制: 'copy', 删除: 'delete', 保存: 'save', 取消: 'cancel', 返回: 'return',
  切换: 'switch', 重置: 'reset', 清空: 'clear', 导出: 'export', 导入: 'import', 刷新: 'refresh',
};
const KNOWN_VERBS = new Set(Object.keys(ACTION_ALIASES));
// 一句之内只要出现这些标记，整句都在承诺行为；没有标记的句子是字段说明，不算承诺。
const PROMISE_MARKERS = ['支持', '应', '必须', '需要', '不允许'];
const CLAUSE_SPLIT = /[，、；；;]|和|与/;

const clean = value => String(value ?? '').trim().replace(/^[并并在可]+/, '').replace(/[；;：:。.]+$/, '').trim();
const latinOf = phrase => (phrase.match(/[a-zA-Z][a-zA-Z-]{2,}/g) ?? []).map(word => word.toLowerCase());
const verbsOf = phrase => {
  const verbs = new Set(latinOf(phrase).filter(word => KNOWN_VERBS.has(word)));
  for (const [chinese, verb] of Object.entries(CHINESE_VERB)) if (phrase.includes(chinese)) verbs.add(verb);
  return [...verbs].sort();
};

// 需求文本 → 逐条承诺（页面标题带着，因为"哪一页承诺的"是读报告的人要问的第一件事）。
export function promisesFrom(requirementText) {
  const promises = [];
  let page = null;
  for (const line of String(requirementText ?? '').split('\n')) {
    const heading = /^#{1,4}\s/.test(line) ? line.match(/^#{1,4}\s*(?:页面)?[：:]?\s*(.+)$/) : null;
    if (heading) { page = clean(heading[1]) || null; continue; }
    for (const sentence of line.split(/。/)) {
      if (!PROMISE_MARKERS.some(marker => sentence.includes(marker))) continue;
      for (const clause of sentence.split(CLAUSE_SPLIT)) {
        const phrase = clean(clause);
        if (phrase.length < 2 || phrase.length > 40) continue;
        // 标点是给人看的，匹配用去掉标记后的核心：断言行写"拖拽"就该认下"支持拖拽"这条承诺，
        // 要求逐字带"支持"两个字等于把判据写成字符串游戏。
        const core = phrase.replace(/^(支持|应|必须|需要|不允许|并)/, '').trim();
        if (core.length < 2) continue;
        promises.push({ page, phrase, core, verbs: verbsOf(phrase) });
      }
    }
  }
  const seen = new Set();
  return promises.filter(item => {
    const key = `${item.page}｜${item.phrase}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// 一条断言能不能算"判过这条承诺"：原话被逐字点名，或者同一行动作里出现了这条承诺映射到的任一动词。
export function judgedBy(row, promise) {
  const haystack = `${row.id ?? ''} ${row.name ?? ''} ${row.page ?? ''} ${row.action ?? ''} ${row.interaction ?? ''} ${row.trigger ?? ''} ${row.reason ?? ''}`.toLowerCase();
  const text = promise.core ?? promise.phrase.replace(/^(支持|应|必须|需要|不允许|并)/, '').trim();
  return haystack.includes(text.toLowerCase()) || promise.verbs.some(verb => haystack.includes(verb));
}

// 返回没人断言的承诺清单；judged 的那些不出现（清单不是越大越好，它只该说真话）。
export function unjudgedPromises({ requirementText, rows = [], hypotheses = [] }) {
  const claims = hypotheses
    .map(hypothesis => ({ id: (hypothesis.assertedBy ?? []).join(' '), name: String(hypothesis.reason ?? '') }));
  return promisesFrom(requirementText).filter(promise => {
    if (rows.some(row => judgedBy(row, promise))) return false;
    if (claims.some(row => judgedBy(row, promise))) return false;
    return true;
  });
}
