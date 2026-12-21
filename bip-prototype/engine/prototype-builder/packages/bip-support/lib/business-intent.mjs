// Bounded evidence normalization: named identities and receipt-progress fields only.
// These signals check explicit declarations; they never manufacture a business policy.
const strings = value => (Array.isArray(value) ? value : [value]).filter(x => typeof x === 'string' && x.trim()).map(x => x.trim());
const distinct = values => [...new Set(values)];
const escapeRE = value => value.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
const identityWord = /编号|编码|单号|身份|业务键|标识|改号|换号/;
const genericLabel = /^(?:编号|编码|单号|号码|号|ID|身份|业务身份|标识|业务键)$/i;
const historical = /历史|旧版|旧规则|旧方案|原方案|此前|曾经|原先|过去|假设|假如|如果|仅当|仅在|除非|待确认|未确认|未决定|待定|可能|示例|引用|原话|转述/;
const conditional = /(?:只有在|仅在|只有)[^。；;]{0,40}才|当[^，,；;。]{1,28}(?:才|则|方可|以后|之后|后才)/;
const uniqueNo = /(?:不要求|无需|不需要|不必|不强制|取消)[^，,；;。]{0,8}唯一|(?<!不)(?:允许|可以|准许)[^，,；;。]{0,8}(?:重复|重号)|(?:不再|不必|无需)(?:禁止|限制)[^，,；;。]{0,5}(?:重复|重号)|不(?:一定|保证)唯一/g;
const uniqueYes = /唯一|(?:不重复|不重号|不得[^，,；;。]{0,20}(?:重复|重号)|不能[^，,；;。]{0,12}(?:重复|重号)|不可重复|不允许重复|禁止重复|互不相同|互不重复)/;
const readonlyNo = /(?:不要求|无需|不需要|不必|取消)[^，,；;。]{0,8}(?:只读|锁定|不变|保持原值)|(?<!不)(?:允许|可以|准许)[^，,；;。]{0,16}(?:修改|编辑|更改|变更|改动|改写|改号|换号)|不再(?:禁止|限制)[^，,；;。]{0,5}(?:修改|编辑|改号|换号)/g;
const readonlyYes = /(?:不可|不得|不能|禁止|不允许|不准)(?:再|被|随意)?(?:修改|编辑|更改|改变|变更|改动|改写|改号|换号)|(?:保持|维持|保留)(?:为)?(?:原值|原编号|原单号|原编码|原号|原身份|不变|(?:编号|单号|编码|身份|业务身份)不变)|不(?:因|随)[^，,；;。]{0,18}(?:编辑|修改|更新)[^，,；;。]{0,8}(?:改变|变更|变化)|只读|不可变|(?:保存后|一经保存)[^，,；;。]{0,8}固定|(?:不可|不得|不能)改(?=[）)]|$)/;
const continuation = /^(?:并且|并|且|也|同时)?(?:不得|不能|不可|不允许|不准|禁止|允许|可以|准许|不要求|无需|不必|不需要|不强制|不再|取消|保持|维持|保留|只读|唯一|互不|编号|单号|编码|身份|编辑时|修改时|编辑后|修改后|保存后|一经保存|(?:已有|现有|已保存)(?:的)?(?:记录|单据)(?:的)?(?:编号|编码|单号|业务键|身份)?(?=(?:不得|不能|不可|不允许|禁止|允许|可以|准许|保持|维持|保留)))/;
const existingIdentityContinuation = /^(?:已有|现有|已保存)(?:的)?(?:编号|编码|单号|业务键|身份)(?=(?:不得|不能|不可|不允许|禁止|允许|可以|准许|保持|维持|保留))/;
const cleanClause = text => text.trim().replace(/^(?:[-*+]|\d+[.)、])\s*/, '').trim();

function scopeOptions({fieldLabel = '', entityLabel = [], otherFieldLabels = []} = {}) {
 const inferred = fieldLabel.replace(/(?:编号|编码|单号|号码|身份|标识|号|ID)$/i, '');
 const aliases = distinct([...strings(entityLabel), ...(inferred !== fieldLabel ? [inferred] : [])])
  .filter(x => x && !/^(?:业务|单据|记录|数据|编号|编码|单号|身份|标识)$/.test(x));
 return {fieldLabel, aliases, otherFieldLabels: strings(otherFieldLabels)};
}
function scopeScore(text, scope, progress = false) {
 const fieldPresent = scope.fieldLabel && text.includes(scope.fieldLabel);
 const withoutField = progress ? text.split(scope.fieldLabel).join('') : text;
 const matching = scope.aliases.filter(alias => progress ? withoutField.includes(alias)
  : new RegExp(escapeRE(alias) + '[^，,；;。！？!?\\n]{0,28}(?:编号|编码|单号|身份|业务键|标识|改号|换号)').test(text));
 if (matching.length) return 100 + Math.max(...matching.map(x => x.length));
 if (fieldPresent && (!genericLabel.test(scope.fieldLabel) || !scope.aliases.length)) return 10 + scope.fieldLabel.length;
 return 0;
}
function quotedReason(text, scope) {
 let rest = text;
 for (const label of distinct([scope.fieldLabel, ...scope.aliases]).filter(Boolean)) {
  const escaped = escapeRE(label);
  rest = rest.replace(new RegExp('[“‘"\\x27\\x60]' + escaped + '[”’"\\x27\\x60]', 'g'), label);
 }
 return /[“”‘’"'\x60]/.test(rest) ? 'quoted-or-example-text' : null;
}
function textReason(text, scope) {
 if (historical.test(text)) return 'historical-conditional-or-unconfirmed';
 if (conditional.test(text)) return 'conditional-requirement';
 return quotedReason(text, scope);
}
function sourceUnits(source) {
 const result = [], headings = [];
 let fence = false, offset = 0;
 for (const raw of String(source || '').split(/\n/)) {
  const text = raw.replace(/\r$/, ''), trimmed = text.trim(), start = offset; offset += raw.length + 1;
  if (/^(?:\x60{3,}|~{3,})/.test(trimmed)) { fence = !fence; result.push({text,start,end:start+text.length,reason:'code-example'}); continue; }
  const heading = trimmed.match(/^(#{1,6})\s+(.+)$/);
  if (!fence && heading) {
   while (headings.length && headings.at(-1).level >= heading[1].length) headings.pop();
   headings.push({level:heading[1].length,unsafe:historical.test(heading[2]) || /条件/.test(heading[2])});
   result.push({text,start,end:start+text.length,reason:'section-heading'}); continue;
  }
  result.push({text,start,end:start+text.length,reason:fence?'code-example':headings.some(x=>x.unsafe)?'historical-or-conditional-section':/^\s*>/.test(text)?'quoted-block':null});
 }
 return result;
}
function inspectQuote(sourceQuote, options = {}) {
 const scope = scopeOptions(options), positive = new Set(), negative = new Set(), unsupported = [];
 const text = String(sourceQuote || '').trim();
 if (!text || !scope.fieldLabel) return {positive,negative,unsupported:['missing-field-or-quote']};
 const reason = textReason(text, scope);
 if (reason || /^\s*>/m.test(text) || /^(?:\x60{3,}|~{3,})/m.test(text)) return {positive,negative,unsupported:[reason || 'quoted-or-code-block']};
 let bound = false, clauseStart = 0, sameSentence = false;
 for (const raw of text.split(/[，,；;。！？!?\n|]/)) {
  const previousDelimiter = text[clauseStart - 1] || ''; clauseStart += raw.length + 1;
  if (/[。！？!?\n|]/.test(previousDelimiter)) sameSentence = false;
  const part = cleanClause(raw);
  if (!part) continue;
  const direct = scopeScore(part, scope) > 0;
  const namesOtherField = scope.otherFieldLabels.some(label => label !== scope.fieldLabel && part.includes(label));
  const otherObject = part.match(/(?:允许|可以|准许|不得|不能|不可|禁止|不允许|不准)(?:再|被|随意)?(?:修改|编辑|更改|改变|变更|改动|改写)(.+)$/)?.[1]?.replace(/[）)\s]+$/, '');
  const unrelatedObject = otherObject && !/^(?:此|该|其|原)?(?:编号|编码|单号|身份|值)$/.test(otherObject.trim());
  // Requiredness is a neutral field annotation, not a new subject. Strip only
  // its affirmative prefix for continuation; keep the full clause for negation.
  const continuationPart = part.replace(/^(?:(?:必填|选填|可选)、\s*)+/, '');
  const continuing = bound && !namesOtherField && !unrelatedObject && (continuation.test(continuationPart) || (sameSentence && /[，,；;]/.test(previousDelimiter) && existingIdentityContinuation.test(part)) || /^(?:编辑|修改)[^，,；;。]{0,8}(?:不能|不得|不可)(?:改号|换号)$/.test(part));
  if (!direct && !continuing) { if (namesOtherField || identityWord.test(part)) bound = false; continue; }
  if (direct) { bound = true; sameSentence = true; }
  const noUnique = [...part.matchAll(uniqueNo)], noReadonly = [...part.matchAll(readonlyNo)];
  if (noUnique.length) negative.add('identity-unique');
  if (noReadonly.length) negative.add('identity-readonly');
  const positiveText = part.replace(uniqueNo, '').replace(readonlyNo, '');
  if (uniqueYes.test(positiveText)) positive.add('identity-unique');
  if (readonlyYes.test(positiveText)) positive.add('identity-readonly');
 }
 return {positive,negative,unsupported};
}
/** Classifies only the named identity; readonly alone never implies uniqueness. */
export function classifyBusinessKeyQuote(sourceQuote, options = {}) {
 const result = inspectQuote(sourceQuote, options);
 return {
  unique: result.positive.has('identity-unique') && !result.negative.has('identity-unique'),
  readonlyOnEdit: result.positive.has('identity-readonly') && !result.negative.has('identity-readonly'),
  contradictions: [...result.negative], unsupported: result.unsupported
 };
}
/** Verifies exact original quotation and its active Markdown context as well as both predicates. */
export function hasBusinessKeyEvidence(source, sourceQuote, options = {}) {
 if (typeof source !== 'string' || typeof sourceQuote !== 'string' || !sourceQuote.trim()) return false;
 const classified = classifyBusinessKeyQuote(sourceQuote, options);
 if (!classified.unique || !classified.readonlyOnEdit || classified.contradictions.length || classified.unsupported.length) return false;
 const units = sourceUnits(source), scope = scopeOptions(options);
 let at = source.indexOf(sourceQuote);
 while (at !== -1) {
  const intersecting = units.filter(unit => unit.end > at && unit.start < at + sourceQuote.length && unit.text.trim());
  if (intersecting.length && intersecting.every(unit => {
   if (unit.reason || historical.test(unit.text) || conditional.test(unit.text)) return false;
   // Quoted labels outside this exact assertion do not quote the assertion.
   // A quote enclosing it, or an unmatched quote anywhere in the line, still
   // blocks; historical and conditional context is checked above for the line.
   const localStart = Math.max(0, at - unit.start), localEnd = Math.min(unit.text.length, at + sourceQuote.length - unit.start);
   const quotedSpans = [...unit.text.matchAll(/“[^”]*”|‘[^’]*’|"[^"]*"|'[^']*'|\x60[^\x60]*\x60/gu)];
   let context = unit.text;
   for (const span of quotedSpans.reverse()) {
    const overlaps = span.index < localEnd && span.index + span[0].length > localStart;
    if (overlaps && quotedReason(span[0], scope)) return false;
    if (!overlaps) context = context.slice(0, span.index) + ' '.repeat(span[0].length) + context.slice(span.index + span[0].length);
   }
   return !quotedReason(context, scope);
  })) return true;
  at = source.indexOf(sourceQuote, at + 1);
 }
 return false;
}
function resolve(text, candidates, progress = false) {
 const scored = candidates.map(candidate => ({candidate,score:scopeScore(text,candidate.scope,progress)})).filter(x=>x.score);
 if (!scored.length) return [];
 const top = Math.max(...scored.map(x=>x.score));
 // Longer explicit entity names win over a short alias contained inside them.
 return scored.filter(x => x.score === top || (x.score >= 100 && !scored.some(y=>y.score>x.score && y.candidate.scope.aliases.some(a=>x.candidate.scope.aliases.some(b=>a.includes(b) && a!==b) && text.includes(a)))))
  .map(x=>x.candidate);
}
/**
 * Emits a small set of explicit obligations, opposite requirements, and reviewable ambiguity.
 * No policy or field mutation occurs here. Entity aliases are labels, never guesses from keys.
 */
export function normalizeBusinessIntent(source, {entities = {}, entityLabels = {}} = {}) {
 const requirements = [], contradictions = [], unsupported = [], identities = [], progressFields = [];
 for (const [entity, value] of Object.entries(entities || {})) {
  const fields = Array.isArray(value?.fields) ? value.fields : [];
  const identity = fields.find(field => field.key === value.identity && typeof field.label === 'string');
  const entityLabel = strings(entityLabels[entity]);
  if (identity) identities.push({entity,field:identity.key,scope:scopeOptions({fieldLabel:identity.label,entityLabel,otherFieldLabels:fields.map(x=>x.label)})});
  const aliases = distinct([...entityLabel, ...(identity ? scopeOptions({fieldLabel:identity.label}).aliases : [])]);
  for (const field of fields) if (typeof field.label === 'string' && /(?:收货|到货)(?:进度|完成度)/.test(field.label))
   progressFields.push({entity,field:field.key,scope:scopeOptions({fieldLabel:field.label,entityLabel:aliases})});
 }
 const pushUnsupported = (sourceQuote, reason) => { if (!unsupported.some(x=>x.sourceQuote===sourceQuote && x.reason===reason)) unsupported.push({sourceQuote,reason}); };
 const collectIdentity = (text, candidate) => {
  const result = inspectQuote(text,{fieldLabel:candidate.scope.fieldLabel,entityLabel:candidate.scope.aliases,otherFieldLabels:candidate.scope.otherFieldLabels});
  for (const reason of result.unsupported) pushUnsupported(text,reason);
  for (const kind of result.positive) requirements.push({kind,entity:candidate.entity,field:candidate.field,sourceQuote:text});
  for (const kind of result.negative) contradictions.push({kind,entity:candidate.entity,field:candidate.field,sourceQuote:text,conflictsWithPositive:false});
 };
 for (const unit of sourceUnits(source)) {
  const text = unit.text.trim();
  if (!text) continue;
  const relevantIdentity = identityWord.test(text) && /唯一|重复|重号|相同|改|变|原值|只读|锁定/.test(text);
  const dynamicProgress = /(?:更新|刷新|同步|重算|重新计算)/.test(text) && /逐笔|每笔|每次|保存|随[^。；;]{0,15}(?:收货|到货)/.test(text);
  const relevantProgress = /列表|表头|清单|台账/.test(text) && (/展示|显示|包含|包括|列出|列有|列示|呈现|设有|可见/.test(text) || dynamicProgress);
  if (unit.reason) {
   if (relevantIdentity || (relevantProgress && progressFields.some(x=>text.includes(x.scope.fieldLabel)))) pushUnsupported(text,unit.reason);
   continue;
  }
  if (relevantIdentity) {
   const matches = resolve(text,identities);
   if (matches.length === 1) collectIdentity(text,matches[0]);
   else if (matches.length > 1) {
    for (const part of text.split(/[，,；;。！？!?]/).map(x=>x.trim()).filter(Boolean)) {
     const scoped = resolve(part,identities);
     if (scoped.length === 1) collectIdentity(part,scoped[0]);
     else if (scoped.length > 1) pushUnsupported(part,'ambiguous-identity-scope');
    }
   }
  }
  if (relevantProgress) {
   const eligible = progressFields.filter(x=>text.includes(x.scope.fieldLabel));
   const matches = resolve(text,eligible,true);
   if (matches.length === 1) {
    const candidate = matches[0], reason = textReason(text,candidate.scope);
    if (reason) pushUnsupported(text,reason);
    else if (/(?:不显示|不展示|无需|不需要|不要求|取消)[^。；;]{0,12}(?:收货|到货)(?:进度|完成度)/.test(text))
     contradictions.push({kind:'receipt-progress',entity:candidate.entity,field:candidate.field,sourceQuote:text,conflictsWithPositive:false});
    else requirements.push({kind:'receipt-progress',entity:candidate.entity,field:candidate.field,sourceQuote:text,
     dynamic:dynamicProgress});
   } else if (matches.length > 1) pushUnsupported(text,'ambiguous-progress-scope');
  }
 }
 for (const negative of contradictions) negative.conflictsWithPositive = requirements.some(rule => rule.kind===negative.kind && rule.entity===negative.entity && rule.field===negative.field);
 const active = requirements.filter(rule => !contradictions.some(negative=>negative.conflictsWithPositive && rule.kind===negative.kind && rule.entity===negative.entity && rule.field===negative.field));
 const dedupe = values => values.filter((value,index)=>values.findIndex(other=>JSON.stringify(other)===JSON.stringify(value))===index);
 return {requirements:dedupe(active),contradictions:dedupe(contradictions),unsupported};
}