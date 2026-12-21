import {isDeepStrictEqual} from 'node:util';

const need=(ok,message)=>{if(!ok)throw Error('Detail decision: '+message);};
const sentences=source=>source.match(/[^。！？\r\n]+[。！？]?/gu)?.map(s=>s.trim()).filter(Boolean)||[];
const list=text=>text.split('、').map(s=>s.trim()).filter(Boolean);
const value=option=>typeof option==='string'?option:option.value;
const label=option=>typeof option==='string'?option:option.label;
const numeric=field=>['number','money'].includes(field.type);
const quoteText=s=>s.replace(/[。]$/u,'').trim();
const priceAlias=s=>s.replace(/(?:单价|价格)$/u,'');
const distinct=items=>new Set(items).size===items.length;
const operandCount=text=>text==='两'?2:/^\d+$/u.test(text)?Number(text):['零','一','二','三','四','五','六','七','八','九','十','十一','十二','十三','十四','十五','十六'].indexOf(text);
const fieldsFor=(labels,columns)=>labels.map(name=>{const found=columns.filter(c=>c.label===name);need(found.length===1,'missing or ambiguous field: '+name);return found[0];});
const optionsFor=(text,field)=>{
 const names=list(text);need(names.length&&distinct(names),'distinct condition values required');
 return names.map(name=>{
  let matches=field.options.filter(o=>label(o)===name||String(value(o))===name);
  if(!matches.length&&/(?:单价|价格)$/u.test(name))matches=field.options.filter(o=>/(?:单价|价格)$/u.test(label(o))&&priceAlias(label(o))===priceAlias(name));
  need(matches.length===1&&!matches[0]?.disabled,'condition must identify one declared option: '+name);
  return value(matches[0]);
 });
};
function controller(name,values,columns){
 const matches=columns.filter(c=>(!name||c.label===name)&&Array.isArray(c.options)&&c.options.length&&!c.control&&!c.multiple&&!c.percentage&&!c.formula&&!c.visibleWhen).filter(c=>{try{optionsFor(values,c);return true;}catch{return false;}});
 need(matches.length===1,'condition controller is missing or ambiguous');
 return {field:matches[0],values:optionsFor(values,matches[0])};
}
export const decisionRuleSourceQuotes=column=>[
 ...(column.visibleWhen?.sourceQuotes||[]),...(column.formula?.sourceQuotes||[]),
 column.formula?.precisionSourceQuote,column.optionSource?.kind==='provided'?column.optionSource.sourceQuote:null
].filter(Boolean);
export function compileDetailDecisions(input,source,evidence){
 const columns=structuredClone(input),quotes=sentences(source),used=[],visibility=new Map(),sums=new Map();
 // A finite option declaration is a source fact. It does not grant permission to
 // create records, choose enterprise targets, or silently confirm a review.
 for(const quote of quotes){
  const text=quoteText(quote),match=/^([^，,：:]+?)包含([^，,：:]+)(?=[，,]|$)/u.exec(text);
  if(!match)continue;const targets=columns.filter(c=>c.label===match[1]);if(!targets.length)continue;
  need(targets.length===1,'option field is ambiguous');const column=targets[0],names=list(match[2]);
  need(names.length>=2&&names.length<=32&&distinct(names)&&names.every(name=>name.length<=80&&!/选择|填写|时|才|等于|之和|[=＝+＋]/u.test(name)),'unsupported finite option declaration');
  const sourceQuote=quote.slice(0,match[0].length);evidence(source,sourceQuote);
  need(!column.control&&!column.multiple&&!column.percentage&&!column.formula,'option declaration conflicts with a specialized control');
  const declared=names.map(name=>({value:name,label:name}));
  if(column.options?.length)need(isDeepStrictEqual(column.options.map(o=>[value(o),label(o)]),declared.map(o=>[o.value,o.label])),'declared options conflict with source');
  Object.assign(column,{type:'text',editorType:'select',options:declared,optionSource:{kind:'provided',label:'原文明确候选',sourceQuote}});
  delete column.precision;
 }
 const precision=quotes.filter(quote=>/^金额字段(?:统一)?保留\d+位小数[。]?$/u.test(quote));
 const register=(target,control,sourceQuote,required)=>{
  need(target.key!==control.field.key,'visibility cannot hide its own controller');
  const prior=visibility.get(target.key)||{scope:'row',field:control.field.key,operator:'in',values:[],sourceQuotes:[],required:false};
  need(prior.field===control.field.key,'one controller required per conditional field');
  prior.values.push(...control.values);prior.sourceQuotes.push(sourceQuote);prior.required||=required;visibility.set(target.key,prior);
 };
 for(const quote of quotes){
  const body=quoteText(quote),declaration=columns.map(c=>c.optionSource?.sourceQuote).find(prefix=>prefix&&[',','，'].some(mark=>body.startsWith(prefix+mark+'只有')));
  const text=declaration?body.slice(declaration.length+1):body;
  const visible=/^只有([^，,]*?)选择([^，,]+?)时[，,]?才?显示并需要(?:填写|选择)([^，,]+)(?:[，,](.+))?$/u.exec(text);
  const manual=/^当([^，,]*?)选择([^，,]+)[，,]只显示([^，,]+?)供填写$/u.exec(text);
  if(!visible&&!manual)continue;
  evidence(source,quote);const match=visible||manual,control=controller(match[1],match[2],columns);
  const targets=fieldsFor(list(match[3]),columns);need(targets.length<=16,'too many conditional targets');
  for(const target of targets)register(target,control,quote,Boolean(visible));
  if(visible?.[4]){
   const sum=/^([^，,]+?)等于(.+?)(?:([一二两三四五六七八九十百\d]+)者)?之和$/u.exec(visible[4]);
   need(sum,'unsupported conditional arithmetic');const target=fieldsFor([sum[1]],columns)[0],operands=fieldsFor(list(sum[2]),columns);
   need(operands.length>=2&&operands.length<=16&&distinct(operands.map(c=>c.key))&&!operands.includes(target),'sum needs 2–16 independent operands');
   need(sum[3]==null||operandCount(sum[3])===operands.length,'declared operand count differs from named columns');
   need(operands.every(c=>targets.includes(c)),'sum operands must be explicitly shown by the same branch');
   const entry=sums.get(target.key)||{field:control.field.key,cases:[],manualValues:[],sourceQuotes:[]};
   need(entry.field===control.field.key,'formula controller mismatch');
   entry.cases.push({values:control.values,terms:operands.map(c=>c.key)});entry.sourceQuotes.push(quote);sums.set(target.key,entry);
   register(target,control,quote,false);
  }
  used.push(quote);
 }
 const candidates=quotes.filter(q=>/(?:只有|当)[^。]+选择[^。]+(?:显示|填写)/u.test(q));
 need(candidates.every(q=>used.includes(q)),'unsupported or ambiguous conditional clause');
 if(!used.length)return null;
 for(const quote of used){
  const match=/^当([^，,]*?)选择([^，,]+)[，,]只显示([^，,]+?)供填写$/u.exec(quoteText(quote));if(!match)continue;
  const control=controller(match[1],match[2],columns);
  for(const target of fieldsFor(list(match[3]),columns)){
   const entry=sums.get(target.key);need(entry&&entry.field===control.field.key,'manual branch needs an explicitly declared conditional sum target');
   entry.manualValues.push(...control.values);entry.sourceQuotes.push(quote);
  }
 }
 for(const [key,rule]of visibility){
  const field=columns.find(c=>c.key===rule.field),target=columns.find(c=>c.key===key);
  const required=rule.required;delete rule.required;
  rule.values=field.options.map(value).filter(v=>rule.values.includes(v));rule.sourceQuotes=[...new Set(rule.sourceQuotes)];
  target.visibleWhen=rule;if(required)target.required=true;
 }
 for(const [key,entry]of sums){
  need(precision.length===1,'a unique explicit amount precision statement is required');
  const precisionSourceQuote=precision[0],scale=Number(precisionSourceQuote.match(/\d+/u)[0]);evidence(source,precisionSourceQuote);
  need(scale<=12,'amount precision must be between zero and twelve');
  const all=entry.cases.flatMap(c=>c.values).concat(entry.manualValues);
  need(distinct(all),'conditional sum and manual branches must be disjoint');
  const target=columns.find(c=>c.key===key);
  for(const quote of quotes.filter(q=>!used.includes(q)&&q.includes(target.label)))need(!/(?:不需要|不要|无需|禁止|不允许|不采用|不自动|取消)[^。]*(?:求和|计算|合计|之和)/u.test(quote),'negative source conflicts with '+target.label);
  for(const quote of quotes.filter(q=>!used.includes(q)&&quoteText(q).startsWith(target.label)))need(!/[=＝]|等于|之和|手工|手动|供填写|不自动计算|截断|取整|舍入/u.test(quote)&&![...quote.matchAll(/(\d+)位小数/gu)].some(m=>Number(m[1])!==scale),'conflicting source for '+target.label);
  const operands=[...new Set(entry.cases.flatMap(c=>c.terms))].map(k=>columns.find(c=>c.key===k));
  for(const column of [...operands,target]){
   need(!column.control&&!column.percentage&&!column.multiple&&!column.options&&!column.readonly,'arithmetic needs independent scalar numeric fields');
   column.type=numeric(column)?column.type:'number';column.precision=scale;
  }
  target.formula={op:'case-sum',...entry,scale,blank:'propagate',precisionSourceQuote};
 }
 return {columns,sourceQuotes:used};
}
export function validateDetailDecisions({columns,source,evidence}){
 const expected=compileDetailDecisions(columns,source,evidence);need(expected,'conditional rules need explicit original source');
 const changed=columns.filter(c=>c.visibleWhen?.operator==='in'||c.formula?.op==='case-sum');
 for(const column of expected.columns.filter(c=>c.visibleWhen?.operator==='in'||c.formula?.op==='case-sum')){
  const actual=columns.find(c=>c.key===column.key);
  for(const key of ['visibleWhen','formula'])need(isDeepStrictEqual(actual[key],column[key]),'incomplete or altered '+key+' for '+column.label);
  if(column.required)need(actual.required===true,'conditional required field missing: '+column.label);
  if(column.formula)need(numeric(actual)&&actual.precision===column.formula.scale,'conditional sum precision/type mismatch');
 }
 need(changed.length===expected.columns.filter(c=>c.visibleWhen?.operator==='in'||c.formula?.op==='case-sum').length,'unexpected conditional rule');
 for(const target of expected.columns.filter(c=>c.formula?.op==='case-sum'))for(const key of new Set(target.formula.cases.flatMap(c=>c.terms))){
  const actual=columns.find(c=>c.key===key);need(numeric(actual)&&!actual.formula&&!actual.control&&!actual.percentage&&actual.precision===target.formula.scale,'sum operand must be independent and preserve declared precision');
 }
 return true;
}
