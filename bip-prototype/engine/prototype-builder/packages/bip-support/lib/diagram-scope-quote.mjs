// Only a complete pair of affirmative clauses is a compound scope. No free
// suffix is accepted, so extra features still require their own evidence.
const DIAGRAM = '(?:(?:本次|此次|这次)[ \\t]*)?(?:(?:需要|请|希望|要求|需)[ \\t]*)?(?:生成|绘制|画|制作)[ \\t]*(?:业务)?流程图';
const NAVIGATION = '(?:(?:并|且|同时)[ \\t]*)?(?:(?:支持|可以|能够|允许|需要|可|能|需)[ \\t]*)?(?:通过[ \\t]*)?(?:点击|单击|点选)[ \\t]*(?:(?:流程图|图|流程)[ \\t]*(?:中|中的|的)?[ \\t]*)?(?:节点|各节点)[ \\t]*(?:(?:后|时)[ \\t]*)?(?:(?:可|可以|能够|会)[ \\t]*)?(?:直接[ \\t]*)?(?:打开|进入|跳转(?:到|至)?)[ \\t]*(?:(?:相应|对应|相关|目标)(?:的)?[ \\t]*)?(?:业务)?(?:原型)?页面';
const COMPOUND = new RegExp(`^(?<diagram>${DIAGRAM})[，,][ \\t]*(?<navigation>${NAVIGATION})$`);

// Sealing and ownership require exact independent clauses, retaining denial, example, condition and history guards.
const SIMPLE_SCOPE = {
  skip: /^(?:本次|此次|这次)?(?:不生成|不绘制|不画|无需生成|无需绘制|无需画|跳过|不需要|无需|无须|不必|不要求)(?:独立)?(?:业务)?流程图$/,
  generate: /^(?:本次|此次|这次)?(?:需要|请)?(?:生成|绘制|画)(?:独立)?(?:业务)?流程图$/,
};
// These whole-clause denials detect conflicting source instructions only;
// they do not expand the grammar accepted for the attested source quote.
const DENIED_SCOPE = {
  skip: /^(?:本次|此次|这次)?(?:不要|不得|不能|禁止|不允许|不需要|无需|无须|不必|不要求)(?:生成|绘制|画)(?:独立)?(?:业务)?流程图$/,
  generate: /^(?:本次|此次|这次)?(?:不要|不得|不能|禁止|不允许)(?:跳过|不生成|不绘制|不画)(?:独立)?(?:业务)?流程图$/,
};
const negatedScopeFrame = text => /不允许|不要|不得|禁止|不能|不应|不再|不需要|无需|无须|不必|不要求|不希望|未要求|没有(?:要求|必要)|取消|忽略|并非|不是|是否/.test(text);
const scopeText = text => text.trim().replace(/[。！？.!?]$/, '').trim();
const scopeClause = text => scopeText(text.replace(/^\s*(?:[-*]\s+|\d+[.)、]\s*)/, ''));
// Context markers retain frame boundaries; only complete typed basic/audit inventories disambiguate the quantity word 只有.
const contextualScope = text => {
 if (/^(?:基本|审计)信息[：:]?只有[\p{L}\p{N} _、-]+[，,](?:均)?为普通文本$/u.test(text)&&!/才|方可|方能|时|前|后|确认|满足|通过|完成|同意|批准/.test(text))text=text.replace('只有','');
 return /^示例[，,]|历史(?:方案|需求|记录)|旧(?:版|方案|需求|规则)|原(?:方案|规则)|上(?:一)?个版本|此前|之前|以前|曾(?:经|计划|要求)|假如|如果|仅当|仅在|只有|除非|(?:^|[：:，,\s])(?:历史|条件(?=[：:\s]|$|(?:成立|不成立|满足|不满足|未满足|为|是|通过|未通过|触发))|假设|若(?!干)|当(?!前)|前提|示例(?=[：:\s]|$)|例如|比如|引用|引文|不允许|不应执行|不得|不要执行|禁止(?=[：:\s]|$|(?:执行|运行|使用|操作|以下|下列|这样|此|上述|这些))|不是要求|并非要求)/.test(text);
};
function scopeClauses(line) {
  const clauses = []; let start = 0, depth = 0;
  for (let i = 0; i < line.length; i++) {
    if ('（('.includes(line[i])) depth++;
    else if ('）)'.includes(line[i])) depth = Math.max(0, depth - 1);
    else if (!depth && '。！？!?；;'.includes(line[i])) { clauses.push(line.slice(start, i)); start = i + 1; }
  }
  clauses.push(line.slice(start));
  return clauses.map(scopeClause).filter(Boolean);
}
export function simpleDiagramScope(scope, source) {
  if (!Object.hasOwn(SIMPLE_SCOPE, scope?.choice) || typeof scope.sourceQuote !== 'string' || typeof source !== 'string' || !source.includes(scope.sourceQuote)) return false;
  const quote = scopeText(scope.sourceQuote);
  if (!SIMPLE_SCOPE[scope.choice].test(quote)) return false;
  const occurrences = [], activeChoices = new Set();
  let fenced = false, sectionBlocked = false;
  for (const paragraph of source.split(/\r?\n[ \t]*\r?\n/)) {
    const clauses = [];
    for (const raw of paragraph.split(/\r?\n/)) {
      const line = raw.trim();
      if (/^(?:`{3,}|~{3,})/.test(line)) { fenced = !fenced; continue; }
      if (fenced || /^>/.test(line)) continue;
      if (/^#{1,6}\s*/.test(line)) { sectionBlocked = contextualScope(line.replace(/^#{1,6}\s*/, '')); continue; }
      if (/^[^。！？!?；;]+[：:]$/.test(line) && contextualScope(line)) { sectionBlocked = true; continue; }
      if (/^(?:本次|此次|这次|当前|现行|新)(?:需求|方案|要求|范围)[：:]$/.test(line)) { sectionBlocked = false; continue; }
      for (const text of scopeClauses(line)) clauses.push({text, sectionBlocked});
    }
    const paragraphBlocked = clauses.some(({text}) => contextualScope(text));
    for (const {text, sectionBlocked: blocked} of clauses) {
      const candidates = [{text, framed: false}];
      for (const match of text.matchAll(/（([^（）]+)）|\(([^()]+)\)/g)) {
        const frame = text.slice(0, match.index) + text.slice(match.index + match[0].length);
        candidates.push({text: scopeText(match[1] || match[2]), framed: negatedScopeFrame(frame)});
      }
      for (const candidate of candidates) {
        const active = !blocked && !paragraphBlocked && !candidate.framed;
        for (const choice of ['skip', 'generate']) if (active && (SIMPLE_SCOPE[choice].test(candidate.text) || DENIED_SCOPE[choice].test(candidate.text))) activeChoices.add(choice);
        if (candidate.text === quote) occurrences.push(active);
      }
    }
  }
  return occurrences.length > 0 && occurrences.every(Boolean) && ![...activeChoices].some(choice => choice !== scope.choice);
}

export function compoundDiagramScope(scope, source) {
  if (scope?.choice !== 'generate' || typeof scope.sourceQuote !== 'string' || typeof source !== 'string') return null;
  const sentences = source.split(/[。！？!?；;\n]/).map(x => x.trim()).filter(Boolean);
  const hits = [];
  for (const [index, sentence] of sentences.entries()) {
    const match = sentence.match(COMPOUND);
    if (!match) continue;
    if (/^(?:历史(?:方案|需求|记录)|此前(?:方案|需求)|如果|假如|若|当)(?:[：:].*)?$/.test(sentences[index-1] || '')) continue;
    const quote = scope.sourceQuote.trim().replace(/[。！？.!?]$/, '');
    if ((quote === match.groups.diagram || quote === sentence) && source.includes(scope.sourceQuote)) hits.push(match.groups);
  }
  return hits.length === 1 ? hits[0] : null;
}

export function hasCompoundDiagramOccurrence(scope, source) {
  if (scope?.choice !== 'generate' || typeof scope.sourceQuote !== 'string' || typeof source !== 'string') return false;
  return new RegExp(`${DIAGRAM}[，,][ \\t]*${NAVIGATION}`).test(source) && new RegExp(`^${DIAGRAM}`).test(scope.sourceQuote.trim());
}

// A colon followed solely by a chain of named nodes is a diagram scope, not
// evidence of navigation or arbitrary additional requirements.
export function nodeChainDiagramScope(scope, source) {
  if (scope?.choice !== 'generate' || typeof scope.sourceQuote !== 'string' || typeof source !== 'string' || !source.includes(scope.sourceQuote)) return false;
  const quote = scope.sourceQuote.trim().replace(/[。！？.!?]$/, '');
  const node = '[\\p{L}\\p{N} _-]{1,30}';
  const pattern = new RegExp(`^${DIAGRAM}[：:][ \t]*${node}(?:[ \t]*(?:→|->)[ \t]*${node}){1,9}$`, 'u');
  if (!pattern.test(quote) || /不|无需|不得|不可|取消|暂缓|假如|如果|若|历史|此前|之前|不要|并|同时|以及|然后|删除|发送|修改/.test(quote)) return false;
  // Blank lines delimit paragraphs: a condition in a previous paragraph does
  // not silently turn an independent request into a conditional request.
  const matches = [], paragraphs = source.split(/\r?\n[ \t]*\r?\n/);
  for (let p = 0; p < paragraphs.length; p++) {
    const pieces = paragraphs[p].split(/[。！？!?；;\n]/).map(x => x.trim()).filter(Boolean);
    for (let i = 0; i < pieces.length; i++) if (pieces[i] === quote) {
      const previousParagraph = (paragraphs[p-1] || '').split(/[。！？!?；;\n]/).map(x => x.trim()).filter(Boolean);
      const prior = previousParagraph.filter(x => /^(?:历史|此前|之前|如果|假如|若|当)/.test(x));
      matches.push({previous: pieces.slice(0, i), priorParagraph: prior});
    }
  }
  if (matches.length !== 1 || matches[0].previous.some(x => /^(?:历史|此前|之前|如果|假如|若|当)/.test(x))) return false;
  const prior = matches[0].priorParagraph;
  if (!matches[0].previous.length && prior.length) {
    // Only a completed, explicit calculation-gap-reporting instruction is
    // independent; generic conditions and history remain conservatively blocked.
    const independent = /^(?:如果|假如|若).*(?:明细|金额|数量|字段).*自动计算.*[，,](?:必须|应|需要)(?:明确)?(?:报告|记录|说明|提示)/.test(prior[0]) && prior.length === 1 && !/(?:流程图|流程|生成|下一步|随后|之后|然后|才|再|方可|继续|执行|运行|作为前提|依赖)/.test(prior[0]);
    if (!independent) return false;
  }
  return true;
}
