// A title quote owns only the displayed page title. It never proves field,
// calculation, validation, workflow or other business-rule implementation.
const validKey = value => typeof value === 'string' &&
  /^[A-Za-z][A-Za-z0-9_-]*$/.test(value) &&
  !['constructor', 'prototype', '__proto__'].includes(value);
const normalizeTitle = value => value.normalize('NFC').replace(/\s+/gu, ' ').trim();
const pagePrefix = /^页面[ \t]*[：:][ \t]*/u;
// These four explicit categories are aliases only within an actual title line.
// They never turn body text or other colon-prefixed context into title evidence.
const categoryPrefix = /^(?:简单单据|复杂单据|简单看板|复杂看板)[ \t]*[：:][ \t]*/u;
const fail = detail => { throw new Error('titleSourceQuote: ' + detail); };

function titleText(line) {
  const atx = /^ {0,3}#{1,6}[ \t]+(.+?)[ \t]*$/u.exec(line);
  if (atx) {
    const text = atx[1].replace(/[ \t]+#+[ \t]*$/u, '').trim();
    return text || null;
  }
  const explicit = /^ {0,3}(页面[ \t]*[：:][ \t]*.+?)[ \t]*$/u.exec(line);
  return explicit ? explicit[1] : null;
}

// A numbered page label is an explicit naming form, not a Word outline claim.
// Only this short, punctuation-free form may omit its number and 页面 suffix.
function numberedPageLabel(line) {
  const match = /^ {0,3}[1-9]\d{0,2}、[ \t]*(.+?)页面[ \t]*$/u.exec(line);
  if (!match) return null;
  const name = normalizeTitle(match[1]);
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _-]{0,59}$/u.test(name) || name.includes('页面')) return null;
  // A numbered instruction must retain business-rule ownership, even if it ends
  // in 页面 or the caller copies the instruction into the displayed page title.
  if (/(?:请|生成|打开|关闭|点击|单击|双击|进入|浏览|查看|新增|添加|删除|修改|编辑|复制|保存|提交|导入|导出|返回|跳转|展示|显示|实现|支持|设置|配置|选择|选中|维护|加载|渲染|填写|填入|搜索|更新|重置|刷新|启用|停用|调用|执行|提供|完成|校验|检查|处理|变更|移除|传入|传出|可以|能够|然后)/u.test(name)) return null;
  if (/^(?:查询|将|把|先|再)/u.test(name) || /\b(?:open|close|click|generate|create|add|delete|edit|copy|save|submit|import|export|return|navigate|show|display|render|select|update|refresh|enable|disable|execute|call|must|should|please)\b/iu.test(name)) return null;
  return {text:line.trim(), aliases:[name, name + '页面']};
}

function titleNames(text, aliases = []) {
  const names = [normalizeTitle(text), ...aliases];
  if (pagePrefix.test(text)) names.push(normalizeTitle(text.replace(pagePrefix, '')));
  if (categoryPrefix.test(text)) names.push(normalizeTitle(text.replace(categoryPrefix, '')));
  return [...new Set(names.filter(Boolean))];
}

function hasRule(text) {
  // Fail closed for obligations and conditional/numeric rules, including when
  // the caller displays the entire rule as its page title.
  if (/(?:必须|必填|只读|禁止|不得|不允许|不能|应当|需要|须要|需填|应填|如果|仅当|只有.{0,32}才|当.{0,32}时|自动(?:计算|带出|赋值|校验|更新|生成|联动|汇总))/u.test(text)) return true;
  if (/(?:不支持|无需|无须|不必|不可)/u.test(text)) return true;
  if (/(?:保存|提交|删除|新增|导入|导出|刷新|重置|修改|编辑|切换|关闭|打开|重开|重载|返回|确认|取消|查询|审核|审批|选择|复制)(?:成功|失败|完成)?后.{0,24}(?:刷新|保留|清空|显示|更新|恢复|重置|跳转|返回|关闭|保存|执行|删除|生成|重新|继续)/u.test(text)) return true;
  if (/(?:保留|精确到|四舍五入到|精度(?:为)?)\s*\d+\s*位(?:小数)?/u.test(text)) return true;
  if (/(?:\bmust\b|\brequired\b|\bread[ -]?only\b|\bprohibit(?:ed)?\b|\bonly\s+if\b|\bif\b|\bshall\b)/iu.test(text)) return true;
  if (/(?:大于|小于|等于|不少于|不多于|不超过|不低于|不高于|至少|至多|最多|最少|超过|低于|高于|>=|<=|!=|==|[≥≤≠<>])\s*[-+]?(?:\d|零|一|二|三|四|五|六|七|八|九|十)/u.test(text)) return true;
  if (/(?:数量|金额|费用|税率|余额|用量|单价|比例|比率|折扣|重量|长度|总额|合计).{0,24}(?:为|是|取值|设为|=)\s*[-+]?\d/u.test(text)) return true;
  return false;
}

function sourceHeadings(source) {
  const lines = source.split(/\r\n|\n|\r/u);
  const headings = [];
  let fence = null;
  let comment = false;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (fence) {
      const closing = /^ {0,3}(\x60{3,}|~{3,})[ \t]*$/u.exec(line);
      if (closing && closing[1][0] === fence.char && closing[1].length >= fence.length) fence = null;
      continue;
    }
    if (comment) {
      if (line.includes('-->')) comment = false;
      continue;
    }
    if (line.includes('<!--')) {
      if (!line.slice(line.indexOf('<!--') + 4).includes('-->')) comment = true;
      continue;
    }
    const opening = /^ {0,3}(\x60{3,}|~{3,})(.*)$/u.exec(line);
    if (opening) {
      fence = {char: opening[1][0], length: opening[1].length};
      continue;
    }
    const text = titleText(line);
    if (text) headings.push({index, line, text});
    else {
      const label = numberedPageLabel(line);
      if (label) headings.push({index, line, ...label});
    }
  }
  return {lines, headings};
}

/**
 * Validate an opt-in complete title-line quote against a real page key/title.
 * The same flat shape is used for a plan page and an actual contract definition.
 * Absence preserves the existing ownership path; malformed declarations throw.
 * No input, attestation or review status is modified.
 */
export function validateTitleSourceQuote({source, page} = {}) {
  if (page?.titleSourceQuote === undefined) return null;
  if (!page || typeof page !== 'object' || Array.isArray(page) || !validKey(page.key)) fail('a valid page key is required');
  if (typeof page.title !== 'string' || !normalizeTitle(page.title) || /[\r\n\u0000-\u001f\u007f]/u.test(page.title)) fail('a non-empty one-line page title is required');
  const quote = page.titleSourceQuote;
  if (typeof quote !== 'string' || !quote.trim() || /[\r\n\u0000-\u001f\u007f]/u.test(quote.replace(/\t/g, ''))) fail('must be a non-empty complete source title line');
  if (typeof source !== 'string') fail('the exact source is required');
  const {lines, headings} = sourceHeadings(source);
  const occurrences = lines.filter(line => line === quote).length;
  if (occurrences !== 1) fail(occurrences ? 'duplicate source title lines are ambiguous' : 'the exact complete title line is absent from source');
  const heading = headings.find(item => item.line === quote);
  if (!heading) fail('the quote must be an actual title outside fenced code, comments and body text');
  if (hasRule(heading.text)) fail('a rule-bearing title cannot discharge business rules');
  const expected = normalizeTitle(page.title);
  if (!titleNames(heading.text, heading.aliases).includes(expected)) fail('source title does not match the actual page title');
  const matching = headings.filter(item => titleNames(item.text, item.aliases).includes(expected));
  if (matching.length !== 1) fail('duplicate or equivalent source titles are ambiguous');
  return quote;
}

/**
 * Suggest only a quote that the same validator accepts. This assists an unsigned
 * draft; semantic review and all business ownership requirements remain intact.
 */
export function suggestTitleSourceQuote({source, page} = {}) {
  if (typeof source !== 'string' || !page || typeof page !== 'object') return null;
  const accepted = [];
  for (const {line} of sourceHeadings(source).headings) {
    try {
      const quote = validateTitleSourceQuote({source, page: {...page, titleSourceQuote: line}});
      if (quote !== null) accepted.push(quote);
    } catch {
      // An invalid, ambiguous or rule-bearing title has no automatic candidate.
    }
  }
  return accepted.length === 1 ? accepted[0] : null;
}
