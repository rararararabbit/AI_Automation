import {hasBusinessKeyEvidence, normalizeBusinessIntent} from './business-intent.mjs';

// A narrow literal check, not semantic or identity authentication. Unrecognized
// wording requires clarification; data uniqueness alone is not evidence.
export function hasExplicitUniqueEvidence(source, quote, label) {
  if(typeof source!=='string'||typeof quote!=='string'||typeof label!=='string'||!label.trim())return false;
  const clean=value=>value.trim().replace(/[。；;！？!?]+$/u,'').trim();
  const sentence=clean(quote);
  const parts=source.split(/[。；;！？!?\n]/u).map(clean).filter(Boolean);
  const escaped=label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const conflict=new RegExp(escaped+'(?:并不|不是|不|无需|无须|不必|允许|可以|可能)[^。；;！？!?\\n]{0,12}(?:唯一|重复)','u');
  const previousRisk=/^(?:历史方案|旧方案|旧规则|旧版|原方案|上一个版本|以前|此前|曾经|如果|假如|若(?!干)|仅当|仅在|只有|除非|视情况)/u;
  const nextRisk=/^(?:新方案|现行|当前|现在)[^。；;！？!?\n]{0,30}(?:未指定|不承诺|不保证|不限制|不唯一|允许重复)/u;
  if(!sentence||conflict.test(source))return false;
  const globalLiteral=new RegExp('^'+escaped+'(?:在本(?:演示)?应用内)?(?:(?:是|为)?全局唯一|(?:是|为)全局唯一键)$','u');
  const clauses=sentence.split(/[，,]/u).map(clean),scoped=new RegExp('^'+escaped+'在本(?:演示)?应用内','u').test(sentence);
  if((clauses.length===1&&scoped&&globalLiteral.test(sentence))||(clauses.length===2&&globalLiteral.test(clauses[0]))){
    if(!source.includes(quote.trim())||!parts.some((part,index)=>part===sentence&&!previousRisk.test(parts[index-1]||'')&&!nextRisk.test(parts[index+1]||'')))return false;
    const rules=normalizeBusinessIntent(source,{entities:{target:{identity:'key',fields:[{key:'key',label}]}}}).requirements;
    const active=kind=>rules.some(rule=>rule.kind===kind&&rule.sourceQuote.includes(quote.trim())&&!/[？?]/u.test(rule.sourceQuote));
    if(!active('identity-unique'))return false;
    if(clauses.length===1)return true;
    const stem=escaped.replace(/(?:编号|编码|号码|标识|身份|业务键|号|ID)$/iu,'');
    const readonly=new RegExp('^(?:已保存(?:'+stem+')?的)?'+escaped+'(?:不可|不得|不能|不允许)修改$','u');
    return readonly.test(clauses[1])&&active('identity-readonly')&&hasBusinessKeyEvidence(source,quote,{fieldLabel:label});
  }
  if(!new RegExp('^'+escaped+'(?:(?:是|为)?全局唯一|(?:是|为)(?:全局|业务)?唯一键)$','u').test(sentence))return false;
  return parts.some((part,index)=>{
    if(previousRisk.test(parts[index-1]||'')||nextRisk.test(parts[index+1]||''))return false;
    if(part===sentence)return true;
    // A directly stated association may be followed by the unique-key premise
    // in the same sentence. Do not promote conditional or historical context.
    const clauses=part.split(/[，,]/u).map(clean);
    if(clauses.length!==2||clauses[1]!==sentence)return false;
    const context=clauses[0];
    return context.includes(label)&&/(?:关联|匹配|对应)/u.test(context)
      && !/(?:不|未|无|仅|只|若|当|如|假|时|除非|条件|历史|旧|此前|曾经|可能|允许|示例|举例|假设|范围|地区|部分|特定|未来)/u.test(context);
  });
}
