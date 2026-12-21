// 保存去向引语判定（saveNavigation.sourceQuote → list|detail|stay）。
//
// 只做**词面**识别，必须保守：只有“单一、无否定、无条件、无并列、且就写在保存句里”的句子
// 才算 explicit；其余一律降级为 ambiguous / unspecified，交给人工澄清。宁可多问一次，
// 也不能把“不返回列表”“如果…则…”“取消返回列表”“之后进入详情页”读成明确支持。
//
// 安全复核后收紧的规则（每条都有对应测试）：
//  · 没有保存语境的句子（整段没有“保存/提交/确定/完成”）→ 不判 explicit；
//  · “取消返回列表”只描述另一个按钮：保存句内按逗号剔除“取消/关闭/放弃/作废”分句后再判定；
//  · 否定不限于近距离：同一分句内、去向短语之前的任何否定词都算否定修饰；
//  · 去向只出现在非保存句（跨句指代）→ 不判 explicit；
//  · 条件/可选措辞出现在引语任何位置 → 不判 explicit；
//  · “关闭弹窗”不再等同 stay：关掉弹窗后落到哪里取决于真实页面（可能回到列表、也可能留在原地），
//    词面无法确定，故不再映射到任何去向。
const ZIEL = {
  detail: [
    /(?:进入|跳转至|跳转到|转到|回到|返回|打开|显示|展示|看到)[^，。；;、！？!?]{0,12}?详情(?:页)?/g,
    /详情页/g,
  ],
  list: [
    /(?:返回|回到|跳转至|跳转到|转到|进入|打开|显示|展示)[^，。；;、！？!?]{0,12}?列表(?:页)?/g,
    /列表页/g,
  ],
  stay: [
    /留在(?:当前|本)页/g, /停留(?:在)?(?:当前|本)页/g, /保持(?:在)?(?:当前|本)页/g,
    /(?:不|无需|无须)跳转/g,
  ],
};
const SAVE_VERB = /保存|提交|确定|完成|成功后/;
const CONDITIONAL = /如果|假如|若(?!干)|除非|否则|或者|仅当|只有当|保存失败|保存出错|保存异常|视情况|视条件|取决于|根据|可选|可以|是否|待定|需确认|按条件/;
const NEGATION = /不|无|没|未|别|勿|禁止|避免/;
const OTHER_BUTTON = /^\s*(取消|关闭|放弃|作废)/;

const splitSentences = text => text.split(/(?<=[。；;！？!?\n])/).map(s => s.trim()).filter(Boolean);
const clausesOf = text => text.split(/[，,]/);

function destinations(text) {
  const found = [];
  for (const [target, patterns] of Object.entries(ZIEL)) {
    for (const pattern of patterns) {
      pattern.lastIndex = 0;
      for (let m = pattern.exec(text); m; m = pattern.exec(text)) found.push({ target, index: m.index, text: m[0] });
    }
  }
  return found;
}

export function classifySaveNavigationQuote(quote) {
  if (typeof quote !== 'string' || !quote.trim()) {
    return { state: 'unspecified', target: null, claims: [], reasons: ['引语为空'] };
  }
  if (/^(?:支持)?保存、取消和返回列表[。！？!?]?$/.test(quote.trim())) return { state: 'ambiguous', target: null, claims: ['list'], reasons: ['此句列举保存、取消与返回列表，未写明保存成功后的去向'] };
  const sentences = splitSentences(quote);
  const saveSentences = sentences.filter(s => SAVE_VERB.test(s));
  if (!saveSentences.length) {
    const anywhere = destinations(quote);
    return anywhere.length
      ? { state: 'ambiguous', target: null, claims: [...new Set(anywhere.map(c => c.target))], reasons: ['整段没有保存语境（没有“保存/提交/确定/完成”），去向无法归给保存动作'] }
      : { state: 'unspecified', target: null, claims: [], reasons: ['整段没有保存语境，也没有写去向'] };
  }
  // 保存句内再按逗号切分，丢掉“取消/关闭/放弃/作废”开头的分句：那描述的是另一个按钮。
  const scopes = saveSentences
    .map(s => clausesOf(s).filter(c => !OTHER_BUTTON.test(c)).join('，'))
    .filter(s => s.trim());
  const scopeText = scopes.join('');

  const claims = destinations(scopeText);
  const outside = sentences.filter(s => !SAVE_VERB.test(s)).flatMap(destinations);
  if (!claims.length) {
    return outside.length
      ? { state: 'ambiguous', target: null, claims: [...new Set(outside.map(c => c.target))], reasons: ['去向只出现在非保存句（跨句指代），不能当成保存动作的落点'] }
      : { state: 'unspecified', target: null, claims: [], reasons: ['保存句没有写出明确去向（未命名详情、列表或停留）'] };
  }

  const reasons = [];
  const targets = [...new Set(claims.map(c => c.target))];
  if (targets.length > 1) reasons.push('同句并列多个去向：' + targets.join('/'));
  // 否定：同一分句内、去向短语之前的任何否定词都算修饰，不再只看向往前 8 字。
  for (const claim of claims) {
    const clause = clausesOf(scopeText).find(c => c.includes(claim.text));
    const before = clause ? clause.slice(0, clause.indexOf(claim.text)) : scopeText.slice(0, claim.index);
    const kept = claim.text.startsWith('不') || claim.text.startsWith('无需') || claim.text.startsWith('无须');
    if (!kept && NEGATION.test(before)) reasons.push('去向被否定修饰：“' + (clause || (before + claim.text)).trim().slice(0, 40) + '”');
  }
  // 条件/可选：看整段引语，不只看保存句（“保存后进入详情。如果金额过大则返回列表。”同样不算明确）。
  const conditional = sentences.map(s => s.match(CONDITIONAL)).find(Boolean);
  if (conditional) reasons.push('含条件或可选措辞：' + conditional[0]);
  if (/历史方案|旧方案|原方案|以前|曾经|原先|过去/.test(quote)) reasons.push('含历史或旧方案措辞，不能确定为当前要求');
  const quoted = [...quote.matchAll(/“([^”]*)”|‘([^’]*)’|「([^」]*)」|『([^』]*)』|"([^"]*)"/g)];
  if (quoted.some(match => destinations(match.slice(1).find(Boolean) || '').length)) reasons.push('去向出现在引用文本中，不能确定为当前要求');

  if (reasons.length) return { state: 'ambiguous', target: null, claims: targets, reasons: [...new Set(reasons)] };
  return { state: 'explicit', target: targets[0], claims: targets, reasons: [] };
}

// 人工澄清的唯一合法来源：plan.userConfirmations 中**绑定本页 save 动作**、且引语明确指向同一去向的条目。
// 不再接受“任意一条列表确认”去覆盖多个编辑页。
export function confirmedTarget(userConfirmations, { target, page, action = 'save' } = {}) {
  for (const confirmation of userConfirmations || []) {
    if (page && confirmation?.page !== page) continue;
    if (action && confirmation?.action !== action) continue;
    const verdict = classifySaveNavigationQuote(confirmation?.quote);
    if (verdict.state === 'explicit' && verdict.target === target) return confirmation;
  }
  return null;
}
