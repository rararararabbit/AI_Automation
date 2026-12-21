import {exactDecimalProduct, roundedDecimalSum, roundedNonnegativeProduct} from './decimal-product.mjs';
import {validateDecimalProductPolicy} from './decimal-formula-policy.mjs';
import {isDeepStrictEqual} from 'node:util';
import {compileDetailDecisions, validateDetailDecisions, decisionRuleSourceQuotes} from './document-detail-decision-rules.mjs';

const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const identifier = value => typeof value === 'string' && /^[A-Za-z_][A-Za-z0-9_-]*$/.test(value) && !['__proto__', 'constructor', 'prototype'].includes(value);
const numeric = field => ['number', 'money'].includes(field?.type);
const blank = value => value == null || value === '';
const same = isDeepStrictEqual;
const ensure = (ok, message) => { if (!ok) throw Error('Detail rule: ' + message); };
const keys = (value, allowed, name) => ensure(plain(value) && Object.keys(value).every(key => allowed.includes(key)), 'unsupported ' + name + ' property');
const decimalText = value => { ensure(typeof value === 'string' || Number.isSafeInteger(value), 'formula values need exact decimal strings or safe integers'); return String(value); };
const conditionText = value => {
  ensure(typeof value === 'string' || typeof value === 'number' && Number.isFinite(value), 'condition needs a finite decimal');
  const text = String(value), small = typeof value === 'number' && /^(-?)(\d)(?:\.(\d+))?e-(\d+)$/u.exec(text);
  if (!small) return text; // User-entered exponent syntax remains unsupported.
  ensure(Number(small[4]) <= 12, 'condition exceeds twelve decimal places');
  return small[1] + '0.' + '0'.repeat(Number(small[4]) - 1) + small[2] + (small[3] || '');
};
const compact = value => value.replace(/[ \t]/gu, '');
const unquote = value => value.replace(/^["“「]|["”」]$/gu, '');
const statements = source => source.match(/[^。！？\r\n]+[。！？]?/gu)?.map(value => value.trim()).filter(Boolean) || [];

function activeSource(source) {
  let fence = null, inactiveBlock = false; const headings = [];
  return source.split(/(\r\n|\r|\n)/u).map(line => {
    const marker = /^[ \t]{0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
    if (fence) { if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null; return line.replace(/[^\r\n]/gu, ' '); }
    if (marker) { fence = marker[1]; return line.replace(/[^\r\n]/gu, ' '); }
    if (/^[ \t]*>/u.test(line)) return line.replace(/[^\r\n]/gu, ' ');
    const heading = /^[ \t]*(#{1,6})[ \t]+(.+)$/u.exec(line);
    if (heading || /^[ \t]*当前(?:需求|方案|规则)[：:]/u.test(line)) inactiveBlock = false;
    if (/^[ \t]*(?:(?:历史|旧版|旧方案|引用|引文|示例|备选|仅供参考)(?:需求|方案|原文|规则)?|(?:以下|下述|如下)(?:为|是)?(?:历史|旧版|引用|示例)(?:需求|方案|原文|规则)?)[：:]/u.test(line)) inactiveBlock = true;
    if (inactiveBlock) return line.replace(/[^\r\n]/gu, ' ');
    if (heading) { while (headings.length && headings.at(-1).level >= heading[1].length) headings.pop(); headings.push({level:heading[1].length, inactive:/历史|旧方案|旧版|引用|引文|示例|备选|候选|未来|下版本|待确认|已作废|仅供参考/u.test(heading[2])}); }
    return headings.some(heading => heading.inactive) ? line.replace(/[^\r\n]/gu, ' ') : line;
  }).join('');
}

function evidence(source, quote) {
  ensure(typeof source === 'string' && typeof quote === 'string' && quote.trim() && quote.length <= 1000, 'original sourceQuote required');
  const visible = activeSource(source), at = visible.indexOf(quote);
  ensure(at >= 0 && visible.indexOf(quote, at + quote.length) < 0, 'sourceQuote must occur once in active original source');
  const before = visible.slice(0, at), after = visible.slice(at + quote.length), start = Math.max(...['。','！','？','\n'].map(mark => before.lastIndexOf(mark))) + 1, end = after.search(/[。！？\n]/u);
  const context = visible.slice(start, at + quote.length + (end < 0 ? after.length : end));
  ensure(!/备选|未来|历史|下版本|待确认|仅供参考|不要采用|不要求|不需要|不使用|不计算|不自动计算|是否|能否|建议|考虑|或者|也可以|[?？]/u.test(context), 'source context requires review');
  return visible;
}

// Deliberately small source grammar. Other prose remains a review issue, rather
// than being promoted to a rule by a keyword or arbitrary expression evaluator.
export function parseDetailRuleStatement(quote) {
  const text = compact(quote).replace(/[。]$/u, '');
  const prefix = /^(?:当|仅当)?(表头|主表|明细行|本行)([^=＝，,:：]+)[=＝]([^，,]+?)时[，,]?/u.exec(text);
  const condition = prefix ? {scope:/表头|主表/u.test(prefix[1]) ? 'header' : 'row', label:prefix[2], value:unquote(prefix[3])} : null;
  const body = prefix ? text.slice(prefix[0].length) : text;
  const visible = /^显示(.+?)(列|单元格)(?:[，,](?:其他|不匹配时)(?:隐藏|不显示))?$/u.exec(body);
  if (visible && condition) return {kind:'visibility', condition, labels:visible[1].split(/[、,，]/u).map(unquote), surface:visible[2]};
  const sum = /^([^=＝，,]+)[=＝]([^，,]+)[，,](?:保留|精确到)(\d+)位小数[，,](?:采用)?四舍五入(?:[，,]任一项为空则结果为空)?(?:[，,]不匹配时结果为空)?$/u.exec(body);
  if (sum && /[+＋]/u.test(sum[2])) return {kind:'sum', condition, label:unquote(sum[1]), terms:sum[2].split(/[+＋]/u).map(unquote), scale:Number(sum[3])};
  return null;
}

function resolveCondition(parsed, {columns, headerFields, sourceQuote}) {
  const fields = parsed.scope === 'header' ? headerFields : columns, matches = fields.filter(field => field.label === parsed.label);
  ensure(matches.length === 1, 'condition field is missing or ambiguous: ' + parsed.label);
  const field = matches[0];
  ensure(identifier(field.key) && !field.control && !field.formula && !field.visibleWhen && !field.multiple && !field.percentage && ['text','select','number','money',undefined].includes(field.type), 'condition needs an independent scalar field without percentage conversion');
  let value = parsed.value;
  if (field.options) {
    const options = field.options.filter(option => (typeof option === 'string' ? option : option.label) === value || String(typeof option === 'string' ? option : option.value) === value);
    ensure(options.length === 1 && !options[0]?.disabled, 'condition value must identify one declared option');
    value = typeof options[0] === 'string' ? options[0] : options[0].value;
  } else if (numeric(field)) { exactDecimalProduct(value, '1', 12); }
  ensure(typeof value === 'string' && value.length > 0 || typeof value === 'number' && Number.isSafeInteger(value), 'condition value must be a nonempty scalar');
  return {scope:parsed.scope, field:field.key, operator:'eq', value, ...(numeric(field) ? {valueType:'decimal'} : {}), sourceQuote};
}

export function detailConditionMatches(condition, {header, row} = {}) {
  if (!condition) return true;
  const value = (condition.scope === 'header' ? header : row)?.[condition.field];
  if (blank(value)) return false;
  if (condition.valueType === 'decimal') {
    try { return exactDecimalProduct(conditionText(value), '1', 12) === exactDecimalProduct(conditionText(condition.value), '1', 12); } catch { return false; }
  }
  return condition.operator === 'in' ? condition.values.includes(value) : value === condition.value;
}

export const detailFormulaOperands = formula => formula?.op === 'case-sum' ? [...new Set(formula.cases.flatMap(branch => branch.terms))] : formula?.op === 'sum' ? formula.terms : formula?.factors || [];
export const detailRuleQuotes = column => [column.formula?.sourceQuote, column.formula?.rangeQuote, column.visibleWhen?.sourceQuote, ...decisionRuleSourceQuotes(column)].filter(Boolean);
export const detailRuleSource = columns => { const quotes = [...new Set(columns.flatMap(detailRuleQuotes))]; return quotes.filter(quote => !quotes.some(other => other !== quote && other.includes(quote))).join('\n\n'); };
export function computeDetailFormula(line, rule, header) {
  const formula = rule.formula;
  if (formula.op === 'case-sum') {
    const branch = formula.cases.find(item => item.values.includes(line[formula.field]));
    if (!branch) return formula.manualValues.includes(line[formula.field]) && !blank(line[rule.target]) ? exactDecimalProduct(decimalText(line[rule.target]), '1', formula.scale) : '';
    if (branch.terms.some(key => blank(line[key]))) return '';
    return roundedDecimalSum(branch.terms.map(key => exactDecimalProduct(decimalText(line[key]), '1', formula.scale)), formula.scale);
  }
  if (formula.op !== 'sum') return roundedNonnegativeProduct(...formula.factors.map(key => decimalText(line[key])));
  if (!detailConditionMatches(formula.when, {header, row:line}) || formula.terms.some(key => blank(line[key]))) return '';
  return roundedDecimalSum(formula.terms.map(key => decimalText(line[key])), formula.scale);
}

function validateCondition(condition, parsed, context) {
  keys(condition, ['scope','field','operator','value','valueType','sourceQuote'], 'condition');
  ensure(parsed, 'condition must be explicit in original rule');
  ensure(same(condition, resolveCondition(parsed, {...context, sourceQuote:condition.sourceQuote})), 'condition differs from original scope, field or value');
}

export function validateDetailColumnRules({columns, headerFields = [], source, where = 'detail', pocPreview = false}) {
  ensure(Array.isArray(columns) && new Set(columns.map(field => field.key)).size === columns.length, 'unique declared columns required');
  if (columns.some(column => column.visibleWhen?.operator === 'in' || column.formula?.op === 'case-sum')) validateDetailDecisions({columns, source:activeSource(source), evidence});
  for (const column of columns) {
    if (column.visibleWhen && column.visibleWhen.operator !== 'in') {
      const condition = column.visibleWhen, parsed = parseDetailRuleStatement(condition.sourceQuote);
      evidence(source, condition.sourceQuote);
      ensure(parsed?.kind === 'visibility' && parsed.labels.includes(column.label), 'visibility quote must name the target column');
      ensure(parsed.labels.length <= 16 && new Set(parsed.labels).size === parsed.labels.length && parsed.labels.every(label => {
        const matches = columns.filter(field => field.label === label);
        return matches.length === 1 && same(matches[0].visibleWhen, condition);
      }), 'every target in one visibility clause needs the same explicit condition exactly once');
      ensure(parsed.condition.scope === 'header' ? parsed.surface === '列' : parsed.surface === '单元格', 'header controls whole columns; row controls cells');
      validateCondition(condition, parsed.condition, {columns, headerFields});
      ensure(condition.scope !== 'row' || condition.field !== column.key, 'visibility cannot depend on its own hidden value');
    }
    const formula = column.formula;
    if (!formula || formula.op === 'case-sum') continue;
    if (formula.op !== 'sum') { validateDecimalProductPolicy({formula, targetKey:column.key, columns, source, pocPreview}); continue; }
    keys(formula, ['op','terms','scale','rounding','blank','when','inactive','sourceQuote'], 'sum formula');
    const visible = evidence(source, formula.sourceQuote), parsed = parseDetailRuleStatement(formula.sourceQuote);
    ensure(parsed?.kind === 'sum' && parsed.label === column.label, 'sum requires an explicit target equation');
    ensure([parsed.label,...parsed.terms].every(label => columns.filter(field => field.label === label).length === 1), 'sum source labels must identify unique columns');
    ensure(numeric(column) && !column.control && !column.percentage && column.editable === false && column.precision === formula.scale, 'sum target must be readonly numeric with matching precision and no value conversion');
    ensure(Array.isArray(formula.terms) && formula.terms.length >= 2 && formula.terms.length <= 16 && new Set(formula.terms).size === formula.terms.length, 'sum requires 2–16 distinct operands');
    ensure(formula.terms.every(key => identifier(key) && key !== column.key && columns.some(field => field.key === key && numeric(field) && !field.formula && !field.control && !field.percentage)), 'sum operands must be independent numeric columns of this table without value conversion');
    ensure(Number.isInteger(formula.scale) && formula.scale >= 0 && formula.scale <= 12 && formula.scale === parsed.scale && formula.rounding === 'half-up' && formula.blank === 'propagate', 'unsupported sum precision, rounding or blank policy');
    ensure(same(formula.terms.map(key => columns.find(field => field.key === key).label), parsed.terms) && new Set(parsed.terms).size === parsed.terms.length, 'sum operands differ from original equation');
    if (formula.when) {
      ensure(formula.inactive === 'blank' && formula.when.sourceQuote === formula.sourceQuote, 'conditional sum must explicitly clear only its inactive computed result');
      validateCondition(formula.when, parsed.condition, {columns, headerFields});
    } else ensure(!parsed.condition && formula.inactive == null, 'conditional equation requires explicit when and inactive result policy');
    for (const statement of statements(visible).filter(value => value !== formula.sourceQuote && compact(value).startsWith(column.label))) {
      if (/[=＝]/u.test(statement) || /手工|手动|不自动计算|截断|向下取整|银行家|不四舍五入/u.test(statement) || [...statement.matchAll(/(\d+)位小数/gu)].some(match => Number(match[1]) !== formula.scale)) throw Error('Detail rule: conflicting source for ' + where + '.' + column.key);
    }
  }
  return true;
}

/** Draft proposals only. Every recognized source rule remains a separate pending
 * decision; unsupported/ambiguous rules retain their original quote unchanged. */
export function applyDetailColumnRuleSuggestions(plan, source) {
  const pending = [], active = activeSource(source), candidates = statements(active).filter(quote => /(?:显示.+(?:列|单元格)|[=＝].*[+＋])/u.test(quote));
  const decisions = statements(active).filter(quote => /(?:只有|当)[^。]+选择[^。]+(?:显示|填写)/u.test(quote));
  if (decisions.length) {
    try {
      const seen = new Set(), matches = [], errors = [];
      for (const page of plan.pages) for (const tab of page.config?.tabs || []) {
        const id = page.entity + '\0' + (tab.source || tab.key); if (seen.has(id)) continue; seen.add(id);
        try { const result = compileDetailDecisions(page.config.tables['detail-' + tab.key].columns, active, evidence); if (result) matches.push({entity:page.entity, source:tab.source || tab.key, result}); } catch (error) { errors.push(error.message); }
      }
      ensure(matches.length === 1, matches.length ? 'conditional clauses identify multiple detail tables' : errors[0] || 'conditional clauses need source review');
      const match = matches[0], changes = [];
      for (const page of plan.pages.filter(page => page.entity === match.entity)) for (const tab of page.config?.tabs || []) if ((tab.source || tab.key) === match.source) {
        const table = page.config.tables['detail-' + tab.key], result = compileDetailDecisions(table.columns, active, evidence);
        validateDetailColumnRules({columns:result.columns, headerFields:plan.entities[match.entity].fields, source}); changes.push({table, columns:result.columns});
      }
      for (const {table, columns} of changes) table.columns = columns;
      for (const sourceQuote of match.result.sourceQuotes) pending.push({code:'DETAIL_RULE_REVIEW', message:'核对原文候选、当前行显隐及必填、分支求和与手填范围、金额精度；草案未自动签审。', sourceQuote, rule:'row-decision', collection:match.source});
    } catch (error) { for (const sourceQuote of decisions) pending.push({code:'DETAIL_RULE_UNRESOLVED', message:'明细分支规则仍需确认：' + error.message, sourceQuote}); }
  }
  for (const quote of candidates) {
    const parsed = parseDetailRuleStatement(quote), matches = [];
    try {
      ensure(parsed, 'unsupported or incomplete rule syntax; scope, precision and rounding need review');
      evidence(source, quote);
      const seen = new Set();
      for (const page of plan.pages) for (const tab of page.config?.tabs || []) {
        const id = page.entity + '\0' + (tab.source || tab.key); if (seen.has(id)) continue; seen.add(id);
        const columns = page.config.tables['detail-' + tab.key].columns, labels = parsed.kind === 'sum' ? [parsed.label, ...parsed.terms] : parsed.labels;
        if (labels.every(label => columns.filter(field => field.label === label).length === 1)) matches.push({entity:page.entity, source:tab.source || tab.key, columns});
      }
      ensure(matches.length === 1, 'rule must identify exactly one detail table');
      const match = matches[0], headerFields = plan.entities[match.entity].fields;
      const condition = parsed.condition ? resolveCondition(parsed.condition, {columns:match.columns, headerFields, sourceQuote:quote}) : null;
      const changes = [];
      for (const page of plan.pages.filter(page => page.entity === match.entity)) for (const tab of page.config?.tabs || []) {
        if ((tab.source || tab.key) !== match.source) continue;
        const table = page.config.tables['detail-' + tab.key], columns = structuredClone(table.columns);
        if (parsed.kind === 'visibility') {
          for (const label of parsed.labels) { const column = columns.find(column => column.label === label); ensure(!column.visibleWhen, 'duplicate visibility rule'); column.visibleWhen = structuredClone(condition); }
        } else {
          const column = columns.find(field => field.label === parsed.label);
          ensure(!column.formula, 'duplicate formula declaration');
          column.formula = {op:'sum', terms:parsed.terms.map(label => columns.find(field => field.label === label).key), scale:parsed.scale, rounding:'half-up', blank:'propagate', ...(condition ? {when:structuredClone(condition), inactive:'blank'} : {}), sourceQuote:quote};
          column.editable = false; column.precision = parsed.scale;
        }
        validateDetailColumnRules({columns, headerFields, source});
        changes.push({table, columns});
      }
      for (const {table, columns} of changes) table.columns = columns;
      pending.push({code:'DETAIL_RULE_REVIEW', message:'核对明细规则的原文、作用域、字段引用、空值和计算范围；草案没有自动签审。', sourceQuote:quote, rule:parsed.kind, collection:match.source});
    } catch (error) {
      pending.push({code:'DETAIL_RULE_UNRESOLVED', message:'明细规则仍需确认：' + error.message, sourceQuote:quote});
    }
  }
  return pending;
}
