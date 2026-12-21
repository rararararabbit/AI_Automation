// Validate source evidence for the supported local two-factor decimal product.
// This does not approve a plan or replace its independent semantic review.
const identifier = value => typeof value === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(value);
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const allowedKeys = ['op', 'factors', 'scale', 'rounding', 'sourceQuote', 'rangeQuote'];
const safeLabel = label => typeof label === 'string' && label.length > 0 && label.length <= 60 && !/[=＝×，,。\n\r]/.test(label) && !/等于|乘以/.test(label);

const escapePattern = value => value.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
const compact = value => value.replace(/[ \t]/gu, '');
const clauses = value => value.split(/[，,；;。\r\n]/u).map(compact).filter(Boolean);
const uncertain = /(?:备选|候选|下版本|下.{0,4}迭代|未来|历史|旧方案|仅供参考|不要采用|禁止采用|无需采用|不采用|不要求|不需要|不使用|不要计算|不计算|不自动计算|不得自动计算|禁止自动计算|待确认|假设|如果|若|仅在|只在|除非|用户.{0,6}(?:疑问|提问)|提问如下|疑问如下|是否|能否|建议|考虑|或者|也可以|不应|并非|不是|[?？])/u;
function uniqueOccurrence(source, quote) {
  const at = source.indexOf(quote);
  return at >= 0 && source.indexOf(quote, at + quote.length) < 0 ? at : -1;
}
function visibleSource(source) {
  let fence = null;
  const sections = [];
  return source.split(/(\r\n|\r|\n)/u).map(line => {
    const mark = /^[ \t]{0,3}(\x60{3,}|~{3,})(.*)$/u.exec(line);
    if (fence) {
      if (mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) fence = null;
      return line.replace(/[^\r\n]/gu, ' ');
    }
    if (mark) { fence = mark[1]; return line.replace(/[^\r\n]/gu, ' '); }
    const heading = /^[ \t]*(#{1,6})[ \t]+(.+)$/u.exec(line);
    if (heading) {
      const level = heading[1].length;
      while (sections.length && sections.at(-1).level >= level) sections.pop();
      sections.push({ level, inactive: /历史|旧方案|备选|候选|未来|下版本|待确认|已作废|仅供参考/u.test(heading[2]) });
    }
    if (sections.some(section => section.inactive)) return line.replace(/[^\r\n]/gu, ' ');
    return line;
  }).join('');
}
function evidenceContext(source, quote, at) {
  const before = source.slice(0, at), after = source.slice(at + quote.length);
  const start = Math.max(...['。', '！', '？'].map(mark => before.lastIndexOf(mark))) + 1;
  const end = after.search(/[。！？]/u);
  return source.slice(start, at + quote.length + (end < 0 ? after.length : end));
}
function naturalProductEvidence({ formula, target, factors, source }) {
  const quote = formula.sourceQuote, range = formula.rangeQuote;
  if (typeof range !== 'string' || !range.trim() || range.length > 256) return false;
  const names = factors.map(field => escapePattern(field.label)), targetName = escapePattern(target.label);
  const orders = [names, [...names].reverse()];
  const products = orders.flatMap(([left, right]) => [
    new RegExp('^' + targetName + '(?:=|＝|等于|为)' + left + '(?:×|乘以|\\*|＊)' + right + '$', 'u'),
    new RegExp('^' + left + '(?:与|和)' + right + '相乘(?:得到|计算得到|等于|为)' + targetName + '$', 'u'),
    new RegExp('^' + targetName + '由' + left + '(?:乘以|×)' + right + '计算(?:得到)?$', 'u')
  ]);
  const bounds = orders.some(([left, right]) => new RegExp('^' + left + '(?:和|与|及|、)' + right + '(?:均|都)?(?:不允许(?:为)?负数|不得为负数?|不小于0|大于等于0|>=0|≥0|(?:为|是)?非负数?)[。]?$','u').test(compact(range)));
  const parts = clauses(quote), productParts = parts.filter(part => products.some(pattern => pattern.test(part)));
  const subject = '(?:' + targetName + (/金额$/u.test(target.label) ? '|金额' : '') + ')?';
  const precision = new RegExp('^' + subject + '(?:(?:保留|精确到)(?:2|两|二)位小数|四舍五入(?:到|为)(?:2|两|二)位小数|(?:2|两|二)位小数(?:采用|按)?四舍五入)$', 'u');
  const rounding = new RegExp('^' + subject + '(?:采用|按)?四舍五入(?:到(?:2|两|二)位小数)?$|^' + subject + '(?:2|两|二)位小数(?:采用|按)?四舍五入$', 'u');
  if (!bounds || productParts.length !== 1 || !parts.some(part => precision.test(part)) || !parts.some(part => rounding.test(part))) return false;
  const raw = visibleSource(source);
  for (const evidence of [quote, range]) {
    const at = uniqueOccurrence(raw, evidence);
    if (at < 0) throw Error('Formula evidence must occur once in the original active source');
    const context = evidenceContext(raw, evidence, at);
    if (uncertain.test(context) || /(?:但|但是|除外).*(?:允许|可以|可为).*负/u.test(context) || /(?:最终(?:计算)?结果|计算结果|该公式|该规则|上述公式).*(?:截断|向下取整|银行家舍入|不四舍五入)/u.test(context)) throw Error('Formula context requires review');
    const prior = raw.slice(0, at).split(/\r?\n[\t ]*\r?\n/u).slice(-2, -1)[0] || '';
    if (uncertain.test(prior)) throw Error('Formula context requires review');
  }
  // A different field ending in 金额 is not the current target. Only the exact
  // subject or an unqualified rule/result can override this product.
  const targetMention = new RegExp('^(?:该|上述|当前|最终|全部|所有)?(?:' + targetName + '|公式|计算规则|计算结果|结果' + (/金额$/u.test(target.label) ? '|金额' : '') + ')', 'u');
  for (const part of clauses(raw)) {
    const permission = part.replace(/(?:不允许|不得|不可以|不可|不能|禁止|不支持|不接受)(?:为|出现|使用|取)?负数?/gu, '');
    if (factors.some(field => part.includes(compact(field.label))) && /(?:允许|支持|可为|可以为|可以是|接受|可取)(?:为)?(?:负数?|负值)/u.test(permission)) throw Error('Formula bounds conflict with another source requirement');
    if (!targetMention.test(part)) continue;
    if (/(?:手工填写|手动填写|人工填写|(?:人工|手工|手动|用户|采购员).{0,10}(?:录入|填写|填入)|不自动计算|不得自动计算|禁止自动计算|不采用该公式|禁止使用该公式|仅供参考|备选方案|下版本|截断|银行家舍入|向下取整|四舍六入|不四舍五入)/u.test(part)) throw Error('Formula conflicts with another source requirement');
    if ([...part.matchAll(/([0-9]+|[一二两三四五六七八九十]+)位小数/gu)].some(match => !['2', '两', '二'].includes(match[1]))) throw Error('Formula precision conflicts with another source requirement');
    if (part.includes(compact(target.label)) && /[=＝]|等于|相乘|乘以|×/u.test(part) && !products.some(pattern => pattern.test(part)) && !productParts.includes(part)) throw Error('Formula has another or qualified arithmetic declaration');
  }
  if (factors.some(column => (column.min != null && (!Number.isFinite(column.min) || column.min < 0)) || (column.exclusiveMin != null && (!Number.isFinite(column.exclusiveMin) || column.exclusiveMin < 0)))) throw Error('Formula factors must remain nonnegative');
  return true;
}

// Intentionally recognize a narrow unambiguous quotation, rather than infer
// arithmetic, precision or rounding from general prose or example values.
export function validateDecimalProductPolicy({ formula, targetKey, columns, source, pocPreview = false }) {
  if (!plain(formula) || Object.keys(formula).length !== allowedKeys.length || Object.keys(formula).some(key => !allowedKeys.includes(key))) throw Error('Invalid formula declaration');
  if (formula.op !== 'multiply' || !Array.isArray(formula.factors) || formula.factors.length !== 2 || !formula.factors.every(identifier)) throw Error('Unsupported formula operation or factors');
  if (formula.scale !== 2 || formula.rounding !== 'half-up') throw Error('Invalid formula precision');
  if (!identifier(targetKey) || !Array.isArray(columns) || typeof source !== 'string') throw Error('Invalid formula context');
  const keys = columns.map(column => column?.key);
  if (columns.some(column => !plain(column) || !identifier(column.key) || !safeLabel(column.label)) || new Set(keys).size !== keys.length || new Set(columns.map(column => column.label)).size !== columns.length) throw Error('Ambiguous columns');
  const target = columns.find(column => column.key === targetKey);
  const factors = formula.factors.map(key => columns.find(column => column.key === key));
  if (!target || !['number', 'money'].includes(target.type) || target.editable !== false || factors.some(column => !column || !['number', 'money'].includes(column.type) || column.key === targetKey || column.formula != null)) throw Error('Invalid formula fields');
  const quote = formula.sourceQuote;
  if (typeof quote !== 'string' || quote.length > 256) throw Error('Formula quotation missing from source');
  if(pocPreview===true){
    if(!quote.trim()||!source.includes(quote)||typeof formula.rangeQuote!=='string'||!formula.rangeQuote.trim()||!source.includes(formula.rangeQuote))throw Error('POC formula quotations must exist in the original source');
    if(factors.some(column=>(column.min!=null&&(!Number.isFinite(column.min)||column.min<0))||(column.exclusiveMin!=null&&(!Number.isFinite(column.exclusiveMin)||column.exclusiveMin<0))))throw Error('POC formula factors must remain nonnegative');
    return {op:'multiply',factors:[...formula.factors],scale:2,rounding:'half-up'};
  }
  if (naturalProductEvidence({ formula, target, factors, source })) return {op:'multiply',factors:[...formula.factors],scale:2,rounding:'half-up'};
  const paragraphs=source.split(/\r?\n[\t ]*\r?\n/).map(part=>part.trim()).filter(Boolean);
  if(paragraphs.filter(part=>part===quote).length!==1)throw Error('Formula must be a unique standalone paragraph');
  const rangeQuote=formula.rangeQuote;
  if(typeof rangeQuote!=='string'||paragraphs.filter(part=>part===rangeQuote).length!==1||rangeQuote!==`${factors[0].label}和${factors[1].label}均不小于0。`)throw Error('Nonnegative bounds need explicit source');
  const quoteIndex=paragraphs.indexOf(quote),prior=paragraphs[quoteIndex-1]||'';
  // The preceding paragraph can qualify the formula; normal unrelated business
  // statements are not rejected solely for containing a negative word.
  if(/(?:备选|候选|下版本|下.{0,4}迭代|未来|历史|旧方案|仅供参考|不要采用|禁止采用|无需采用|不采用|用户.{0,6}(?:疑问|提问)|若|如果|除非|待确认|假设)/.test(prior))throw Error('Formula context requires review');
  for(const part of paragraphs){
    if(part===quote||part===rangeQuote)continue;
    if(/(?:公式|计算规则|金额)/.test(part)&&/(?:手工填写|手动填写|人工填写|(?:采购员|用户|人工|手工|手动).{0,10}(?:录入|填写|填入)|不自动计算|不得自动计算|禁止自动计算|不采用该公式|禁止使用该公式|仅供参考|备选方案|下版本)/.test(part))throw Error('Formula conflicts with another source requirement');
  }
  const declarations = [];
  for (const equal of ['=', '＝', '等于']) for (const multiply of ['×', '乘以']) for (const comma of ['，', ',']) {
    declarations.push(`${target.label}${equal}${factors[0].label}${multiply}${factors[1].label}${comma}保留${formula.scale}位小数${comma}四舍五入`);
  }
  if (!declarations.some(declaration => quote === declaration || quote === declaration + '。')) throw Error('Unrecognized or ambiguous formula quotation');
  return { op: 'multiply', factors: [...formula.factors], scale: formula.scale, rounding: formula.rounding };
}
