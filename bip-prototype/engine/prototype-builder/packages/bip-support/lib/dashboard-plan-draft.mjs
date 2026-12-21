import {bindWorksheetFacts,worksheetSemantic,decimalRoundTrips} from './requirement-input-planning.mjs';
import {suggestTitleSourceQuote} from './source-title-ownership.mjs';
import crypto from 'node:crypto';
import {validateUsageIntent,applyUsageIntent} from './usage-intent.mjs';
import {buildDocumentPlanDraft,draftDiagramChoice} from './document-plan-draft.mjs';
import {suggestDocumentFields,suggestedPlanField} from './document-field-semantics.mjs';
import {resolveDeliveryScope,createSharedSnapshot,planMetrics,suggestDashboardMetrics,suggestDashboardFilters,dashboardAnalysisRequests} from './dashboard-metric-planning.mjs';

const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const copy=v=>structuredClone(v);
const hash=v=>crypto.createHash('sha256').update(typeof v==='string'?v:JSON.stringify(v)).digest('hex');
const validKey=v=>typeof v==='string'&&/^[A-Za-z][A-Za-z0-9_-]*$/.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const issue=(code,message,extra={})=>({code,message,...extra});
const escape=v=>v.replace(/[.*+?^{}()|[\]\\$]/g,'\\$&');
const unique=values=>[...new Set(values)];
const location=(source,start,end,sha)=>({kind:'text',documentSha256:sha,start,end});
const scalar=v=>v===null||['string','number','boolean'].includes(typeof v);
const sentences=source=>[...source.matchAll(/[^\n。；;]+/gu)].map(m=>({quote:m[0].trim(),start:m.index,end:m.index+m[0].length}));
const knownType=type=>({text:'text',date:'date',number:'number',money:'number',decimal:'number'})[type];

function sourceContext(source,at){
 const headings=[],unsafe=/历史|旧版|旧方案|此前|曾经|假设|假如|如果|仅当|除非|条件|引用|摘录|参考/u;let fence=null,previousLine='';
 for(const line of source.slice(0,at).split(/\r?\n/u)){
  const marked=/^\s*(?:>\s*)?(\x60{3,}|~{3,})(\w*)\s*$/u.exec(line);
  if(marked){if(!fence)fence=marked[1];else if(marked[1][0]===fence[0]&&marked[1].length>=fence.length&&!marked[2])fence=null;previousLine='';continue;}
  if(fence)continue;
  let heading=/^[ ]{0,3}(#{1,6})[ \t]+(.+)$/u.exec(line);
  const setext=/^[ ]{0,3}(=+|-+)[ \t]*$/u.exec(line);
  if(!heading&&setext&&previousLine.trim()&&!/^(?: {4}|\t|[ ]{0,3}>)/u.test(previousLine))heading=[null,setext[1][0]==='='?'#':'##',previousLine.trim()];
  if(heading){while(headings.length&&headings.at(-1).level>=heading[1].length)headings.pop();headings.push({level:heading[1].length,excluded:unsafe.test(heading[2])});}
  previousLine=line;
 }
 const start=source.lastIndexOf('\n',at-1)+1,end=source.indexOf('\n',at),line=source.slice(start,end<0?source.length:end);
 const previous=source.slice(0,start).trimEnd().split(/\r?\n/u).at(-1)||'';
 return {active:!headings.some(h=>h.excluded)&&!/^\s*>/u.test(line)&&!(/[：:]\s*$/u.test(previous)&&unsafe.test(previous)),fenced:!!fence};
}
function jsonBlocks(source){
 const blocks=[];let cursor=0,open=null;
 for(const line of source.split('\n')){
  const marker=/^\s*(?:>\s*)?(\x60{3,}|~{3,})(\w*)\s*$/u.exec(line);
  if(marker){
   if(!open)open={fence:marker[1],lang:marker[2],at:cursor,start:Math.min(source.length,cursor+line.length+1)};
   else if(marker[1][0]===open.fence[0]&&marker[1].length>=open.fence.length&&!marker[2]){
    if(open.lang==='json')blocks.push({...open,end:cursor,finish:Math.min(source.length,cursor+line.length)});
    open=null;
   }
  }
  cursor+=line.length+1;
 }
 return blocks;
}

/** Explicit declarations only. Values and review credentials are never taken from a catalog fixture. */
function flatFields(source,sha,pending){
 const datasets=new Map();
 const add=(dataset,key,type,label,quote,start)=>{
  if(!sourceContext(source,start).active||sourceContext(source,start).fenced)return;
  if(!validKey(dataset)||!validKey(key)){pending.push(issue('INVALID_DATASET_KEY','数据集与字段必须是稳定安全的标识。',{sourceQuote:quote}));return;}
  if(!datasets.has(dataset))datasets.set(dataset,[]);
  const fields=datasets.get(dataset),previous=fields.find(f=>f.key===key);
  const field={key,label,type,semantic:worksheetSemantic(key,label),scope:'detail',sourceQuote:quote,source:location(source,start,start+quote.length,sha)};
  if(/（元）|\(元\)|费用|金额/u.test(label)||/单位为元/u.test(source)&&['amount','profit'].includes(key))field.unit='元';
  if(type==='number')field.precision=2;
  if(previous){if(previous.type!==type||previous.label!==label)pending.push(issue('CONFLICTING_DATASET_FIELD','同一数据集字段存在不一致声明。',{dataset,key,declarations:[previous,field]}));}
  else fields.push(field);
 };
 for(const m of source.matchAll(/数据集\s+([A-Za-z][A-Za-z0-9_-]*)\s+字段\s+([A-Za-z][A-Za-z0-9_-]*)\s+类型\s+(text|date|number|money|decimal)(?=[\s。；;]|$)/gu))add(m[1],m[2],knownType(m[3]),m[2],m[0],m.index);
 if(!datasets.size){
  const m=/(?:事实)?数据集\s*([A-Za-z][A-Za-z0-9_-]*)\s*[：:]\s*字段([^\n。]+)/u.exec(source);
  if(m){
   let cursor=m.index+m[0].indexOf(m[2]);
   for(const part of m[2].split(/[、，,]/u)){
    const item=/^\s*([A-Za-z][A-Za-z0-9_-]*)\s*(?:为|是)\s*(.+?)\s*$/u.exec(part);
    if(!item){pending.push(issue('DATASET_FIELD_DECLARATION_REVIEW','行内数据集字段声明不能可靠拆解。',{sourceQuote:part}));continue;}
    const label=item[2],type=/费用|金额|数量|用量/u.test(label)?'number':/日期/u.test(label)?'date':'text';
    const at=source.indexOf(part,cursor),trimmed=part.trim();add(m[1],item[1],type,label,trimmed,at+part.indexOf(trimmed));cursor=at+part.length;
   }
  }
 }
 if(datasets.size>1)pending.push(issue('MULTIPLE_DATASETS_REQUIRE_REVIEW','多个数据集的连接与指标映射需显式审查，草案不自动合并。',{datasets:[...datasets.keys()]}));
 const [dataset,fields]=datasets.entries().next().value||[];
 return {dataset,fields:fields||[],multiple:datasets.size>1};
}
// Compare canonical decimal text after Number round-trip; reject discarded digits.
// A deliberately narrow current-source grammar; it never reads a prepared fixture.
// Ordinary calendar months and accounting periods share a snapshot dimension,
// while retaining their separately declared editor controls and review rules.
const isMonthOrAccountingPeriod=field=>field.semantic==='period'||(field.control==='temporal'&&field.temporal?.kind==='month'&&field.temporal.range!==true);
function naturalSnapshotFacts(source,fields,sha,pending){
 const declarations=[...source.matchAll(/^[ ]{0,3}(?:两份[ \t]*HTML[ \t]*从)?同一受控验收快照生成[：:](?<body>[^。\r\n]+)(?:。|$)/gmu)].filter(m=>{
  const c=sourceContext(source,m.index),prefix=source.slice(0,m.index);
  return c.active&&!c.fenced&&prefix.lastIndexOf('<!--')<=prefix.lastIndexOf('-->');
 });
 if(!declarations.length)return {};
 const reject=(code,message,quote=declarations.map(m=>m[0]).join('\n'))=>{pending.push(issue(code,message,{sourceQuote:quote}));return {ambiguous:true};};
 if(declarations.length!==1)return reject('MULTIPLE_FACT_BLOCKS_REQUIRE_REVIEW','多段自然语言快照需显式选择，不能静默选取或合并。');
 const declaration=declarations[0],body=declaration.groups.body;
 const locate=test=>{const matches=fields.filter(test);return matches.length===1?matches[0]:null;};
 const company=locate(f=>f.scope==='header'&&/公司$/u.test(f.label)),period=locate(f=>f.scope==='header'&&isMonthOrAccountingPeriod(f));
 const quantity=locate(f=>f.scope==='detail'&&f.semantic==='quantity'),expense=locate(f=>f.scope==='detail'&&f.semantic==='amount');
 if(!company||!period||!quantity?.unit||!expense)return reject('NATURAL_SNAPSHOT_FIELDS_REVIEW','自然语言快照需要唯一公司、期间、带单位用量及费用字段。');
 const expenseUnit=expense.unit||/[（(]([^()（）]+)[）)]$/u.exec(expense.label)?.[1];
 const parts=body.split(/[；;]/u),records=[],recordSources=[];
 if(parts.some(part=>!part.trim()))return reject('NATURAL_SNAPSHOT_ROW_REVIEW','快照存在空白或不完整行，不能丢弃后继续生成。');
 let cursor=declaration.index+declaration[0].indexOf(body);
 const number='[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)';
 const rowPattern=new RegExp('^(?<company>[^；;，,、。\\r\\n]+?公司)\\s*(?<period>\\d{4}-(?:0[1-9]|1[0-2]))\\s*用量\\s*(?<quantity>'+number+')\\s*(?<unit>[^\\d\\s、，,；;。]+)\\s*[、，,]\\s*费用\\s*(?<expense>'+number+')\\s*(?<currency>元)$','du');
 for(const [index,part] of parts.entries()){
  const text=part.trim(),start=cursor+part.indexOf(text),end=start+text.length,match=rowPattern.exec(text);cursor+=part.length+1;
  if(!match)return reject('NATURAL_SNAPSHOT_ROW_REVIEW','快照每行必须明确公司、有效年月、用量单位及元费用；未猜测缺失或不支持的值。',text);
  const values=match.groups,q=Number(values.quantity),a=Number(values.expense);
  if(!decimalRoundTrips(values.quantity,q)||!decimalRoundTrips(values.expense,a))return reject('NATURAL_SNAPSHOT_NUMBER_REVIEW','快照数值不能无损映射到有限安全数值。',text);
  if(values.unit!==quantity.unit)return reject('NATURAL_SNAPSHOT_UNIT_REVIEW','原文快照单位与用量字段单位不一致，需显式换算或分开来源。',text);
  if(expenseUnit&&expenseUnit!==values.currency)return reject('NATURAL_SNAPSHOT_CURRENCY_REVIEW','原文费用货币单位与字段单位不一致，不能覆盖单位或静默换算。',text);
  const recordId='src-record-'+hash([sha,start,end,'record']).slice(0,24),lineId='src-line-'+hash([sha,start,end,'line']).slice(0,24);
  records.push({id:recordId,[company.label]:values.company,[period.label]:values.period,lines:[{id:lineId,[quantity.label]:q,[expense.label]:a}]});
  const valueSources=[['company',company,values.company,'text'],['period',period,values.period,'text'],['quantity',quantity,q,'number'],['expense',expense,a,'number']].map(([name,field,value,valueType])=>{
   const [from,to]=match.indices.groups[name];
   return {...location(source,start+from,start+to,sha),field:field.key,label:field.label,scope:field.scope,valueType,value,sourceQuote:source.slice(start+from,start+to)};
  });
  const unitSources=['unit','currency'].map(name=>{const [from,to]=match.indices.groups[name];return {...location(source,start+from,start+to,sha),role:name,value:values[name],sourceQuote:source.slice(start+from,start+to)};});
  recordSources.push({...location(source,start,end,sha),format:'natural-snapshot-row',rowIndex:index,sourceQuote:text,valueSources,unitSources,
   identities:{kind:'derived-source-location',algorithm:'sha256(sourceSha256,start,end,record-or-line):24',recordId,lineId,literalInSource:false}});
 }
 const identityPolicy={kind:'derived-source-location',literalInSource:false,businessIdentifierSupplied:false};
 pending.push(issue('DERIVED_TECHNICAL_IDENTITIES_REVIEW','自然语言事实未提供业务编号；仅按原文摘要与行位置派生关联技术ID，须审查且不能声称字面原文已给定。',{sourceQuote:declaration[0],identityPolicy}));
 return {records,recordSources,identityPolicy,fieldUnits:{[expense.key]:'元'},origin:'simulated',source:{...location(source,declaration.index,declaration.index+declaration[0].length,sha),format:'natural-snapshot'},sourceQuote:declaration[0]};
}
function explicitFacts(source,fields,sha,pending){
 const blocks=[];
 for(const block of jsonBlocks(source)){
  const text=source.slice(block.start,block.end),quote=source.slice(block.at,block.finish),context=sourceContext(source,block.at);
  if(!context.active){pending.push(issue('EXCLUDED_NONCURRENT_FACT_BLOCK','历史或引用JSON未作为本次事实，保留来源供审查。',{source:location(source,block.start,block.end,sha),sourceQuote:quote}));continue;}
  let value;try{value=JSON.parse(text);}catch{pending.push(issue('INVALID_FACT_JSON','JSON原始事实无法解析。',{sourceQuote:quote,source:location(source,block.start,block.end,sha)}));continue;}
  if(!Array.isArray(value))continue;
  const relevant=value.length===0||value.every(row=>row&&typeof row==='object'&&!Array.isArray(row))&&value.some(row=>fields.some(f=>own(row,f.key)||own(row,f.label))||Array.isArray(row.lines));
  if(relevant)blocks.push({records:value,source:{...location(source,block.start,block.end,sha),format:'json-array'},sourceQuote:quote});
 }
 const natural=naturalSnapshotFacts(source,fields,sha,pending);
 if(natural.ambiguous)return natural;
 const texts=[...source.matchAll(/事实为[：:]([^\n。]+)/gu)].filter(m=>sourceContext(source,m.index).active&&!sourceContext(source,m.index).fenced);
 if(blocks.length+(natural.records?1:0)>1||natural.records&&texts.length){pending.push(issue('MULTIPLE_FACT_BLOCKS_REQUIRE_REVIEW','多个事实来源必须显式选择或声明合并，不能静默选第一份。'));return {ambiguous:true};}
 if(pending.some(p=>p.code==='INVALID_FACT_JSON'))return {ambiguous:true};
 if(blocks.length)return blocks[0];
 if(natural.records)return natural;
 if(texts.length>1){pending.push(issue('MULTIPLE_FACT_BLOCKS_REQUIRE_REVIEW','多份行内事实需要明确选择，不能静默合并。'));return {ambiguous:true};}
 const text=texts[0];if(!text)return {};
 const content=text[1].trim();
 if(content==='[]')return {records:[],source:{...location(source,text.index,text.index+text[0].length,sha),format:'delimited-facts'},sourceQuote:text[0]};
 const records=[];
 for(const rowText of content.split(/[；;]/u).filter(s=>s.trim())){
  const cells=rowText.trim().split(/[，,]/u).map(s=>s.trim());
  if(cells.length!==fields.length){pending.push(issue('FACT_COLUMN_COUNT','原始事实列数与声明字段不一致，未猜测缺列。',{sourceQuote:rowText}));return {ambiguous:true};}
  const row={};
  for(const [index,field] of fields.entries()){
   let value=cells[index];
   if(field.type==='number'){
    if(field.unit&&value.endsWith(field.unit))value=value.slice(0,-field.unit.length).trim();
    if(!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/u.test(value)){pending.push(issue('FACT_NUMBER_REQUIRED','事实数值无法无损转换。',{field:field.key,sourceQuote:cells[index]}));return {ambiguous:true};}
    value=Number(value);
   }
   row[field.key]=value;
  }
  records.push(row);
 }
 return {records,source:{...location(source,text.index,text.index+text[0].length,sha),format:'delimited-facts'},sourceQuote:text[0]};
}
function factOrigin(source,facts){
 const candidates=sentences(source).filter(s=>sourceContext(source,s.start).active&&/数据|事实|记录|原始/u.test(s.quote)&&/(?:模拟|演示)/u.test(s.quote)&&!/(?:禁止|不要|不提供|不允许|不使用|不是|非|无需|未提供|不补造).{0,18}(?:模拟|演示)/u.test(s.quote));
 return candidates.length?'simulated':'provided';
}
function sourceOptions(source,label){
 const alias=/公司/u.test(label)?'公司':/部门/u.test(label)?'部门':/经办人|人员/u.test(label)?'人员':label;
 const match=new RegExp(escape(alias)+'(?:候选)?(?:为|是|只有)([^。；;，,\\n]+)','u').exec(source);
 if(!match)return null;
 const words=match[1].replace(/这[一些个]+模拟候选.*$/u,'').trim().split(/[、和与]/u).map(s=>s.trim()).filter(Boolean);
 return words.length?unique(words).map(value=>({value,label:value})):null;
}
function enrichDocumentFields(fields,records,source){
 return fields.map(input=>{
  const field={...suggestedPlanField(input),semantic:input.semantic,scope:input.scope,...(input.collection?{collection:input.collection}:{}),source:copy(input.source)};
  const values=records?unique(records.flatMap(row=>input.scope==='header'?[row[field.label]]:(row.lines||row.details?.[input.collection||'lines']||[]).map(line=>line[field.label])).filter(v=>typeof v==='string'&&v)): [];
  if(field.control==='reference'||field.control==='period'){
   const explicit=sourceOptions(source,field.label);
   if(explicit||records){field.options=explicit||values.map(value=>({value,label:value}));field.optionSource={kind:'provided',label:explicit?'原文明示候选':'原始事实已出现的值；不推定完整业务域'};}
  }
  if(field.semantic==='quantity'&&/用量[^。；\n]*保留两位/u.test(source))field.precision=2;
  if(field.semantic==='amount'&&/费用单位为元/u.test(source))field.unit='元';
  return field;
 });
}
function mapDocumentRecords(records,fields,pending){
 if(records===undefined)return undefined;
 const mapped=[];
 for(const row of records){
  if(!row||typeof row!=='object'||row.id==null||!Array.isArray(row.lines||row.details?.lines)){
   pending.push(issue('DOCUMENT_FACT_SHAPE','主子表事实需显式id和lines数组，未自动补造标识。'));return null;
  }
  const value={id:row.id};
  for(const f of fields.filter(f=>f.scope==='header'))if(own(row,f.label)||own(row,f.key))value[f.key]=copy(own(row,f.label)?row[f.label]:row[f.key]);
  value.details={lines:[]};
  for(const line of row.lines||row.details.lines){
   if(!line||typeof line!=='object'||line.id==null){pending.push(issue('DOCUMENT_LINE_ID_REQUIRED','明细事实需显式行id。'));return null;}
   const target={id:line.id};
   for(const f of fields.filter(f=>f.scope==='detail'))if(own(line,f.label)||own(line,f.key))target[f.key]=copy(own(line,f.label)?line[f.label]:line[f.key]);
   value.details.lines.push(target);
  }
  mapped.push(value);
 }
 return mapped;
}
function factSources(records,factSource,nested,recordSources=[]){
 if(records===undefined)return undefined;
 return records.map((row,index)=>{
  const current=recordSources[index],source=current?copy(current):{...copy(factSource||{}),pointer:'#/'+index};
  if(!nested)return {...copy(row),source};
  const result=copy(row);result.source=source;
  result.details.lines=result.details.lines.map((line,at)=>({...line,source:current?{...copy(source),lineIndex:at}:{...source,pointer:source.pointer+'/lines/'+at}}));return result;
 });
}
function requestedFilters(source,fields,records,pending){
 const suggestion=suggestDashboardFilters(source,fields);
 pending.push(...suggestion.pending.map(p=>issue(p.code,'筛选字段绑定仍有歧义，需显式选择。',copy(p))));
 const result=[];
 for(const proposed of suggestion.filters){
  const field=fields.find(f=>f.key===proposed.field);
  const semantic=isMonthOrAccountingPeriod(field)||field.key==='period'||field.label==='所属期间'?'period':field.type==='date'?'time':field.key==='region'?'region':/公司/u.test(field.label)?'company':/部门/u.test(field.label)?'department':proposed.key;
  const filter={key:semantic,field:field.key,label:field.label==='region'?'区域':field.label==='date'?'期间':field.label,sourceQuote:proposed.sourceQuote,source:proposed.source};
  if(proposed.type==='dateRange'||field.type==='date'){
   const dates=unique((records||[]).map(r=>r[field.key]).filter(v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/u.test(v))).sort();
   if(!dates.length){pending.push(issue('DATE_RANGE_REQUIRED','没有可用事实日期或明确日期边界，不能编造日期范围。',{sourceQuote:proposed.sourceQuote}));continue;}
   filter.type='dateRange';filter.default=[dates[0],dates.at(-1)];
   pending.push(issue('OBSERVED_DATE_RANGE_REVIEW','默认日期范围取本次已提供事实的最小/最大日期，需审查业务窗口。',{field:field.key,range:copy(filter.default),sourceQuote:proposed.sourceQuote}));
  }else{
   filter.options=field.options?copy(field.options):unique((records||[]).map(r=>r[field.key]).filter(v=>v!=null&&v!=='')).map(value=>({value:String(value),label:String(value)}));
   if(semantic==='period'&&/期间选择[^。]*包含|包含上述[^。]*月/u.test(source)){
    const months=unique([...source.matchAll(/\b\d{4}-\d{2}\b/gu)].map(m=>m[0]));filter.options=months.map(value=>({value,label:value}));
   }
  }
  if(result.some(f=>f.key===filter.key)){pending.push(issue('AMBIGUOUS_FILTER_FIELD','多个字段候选同一筛选维度，需显式选择。',{dimension:filter.key}));continue;}
  result.push(filter);
 }
 return result;
}
function chooseMetrics(source,fields,pending){
 const amount=fields.filter(f=>f.semantic==='amount'),quantity=fields.filter(f=>f.semantic==='quantity');
 const declaredAmount=fields.find(f=>f.key==='amount'&&f.type==='number'),declaredProfit=fields.find(f=>f.key==='profit'&&f.type==='number');
 const sales=declaredAmount&&declaredProfit&&/销售收入/u.test(source)&&/利润率/u.test(source)&&/利润合计除以收入合计|利润合计除以收入|profit\s*合计\s*\/\s*amount/u.test(source);
 if(sales){
  const quote=sentences(source).find(s=>/利润合计除以收入|profit\s*合计/u.test(s.quote))?.quote||source;
  return {kind:'sales',metrics:[
   {key:'amount',label:'销售收入',op:'sum',field:declaredAmount.key,unit:declaredAmount.unit||'',precision:2,sourceQuote:quote,source:declaredAmount.source},
   {key:'profit',label:'利润合计',op:'sum',field:declaredProfit.key,unit:declaredProfit.unit||'',precision:2,sourceQuote:quote,source:declaredProfit.source},
   {key:'margin',label:'利润率',op:'ratio',numerator:'profit',denominator:'amount',precision:4,sourceQuote:quote,definition:'按当前筛选，以利润合计除以收入合计；分母为零未定义。百分数只在展示时按100倍换算。'}
  ]};
 }
 const explicit=fields.filter(f=>f.type==='number'&&new RegExp(escape(f.key)+'(?:求和|之和|合计)','u').test(source));
 if(/只显示一个汇总指标/u.test(source)&&explicit.length===1){
  const field=explicit[0],m=/汇总指标[“"]([^”"]+)[”"]/u.exec(source);
  return {kind:'summary',metrics:[{key:field.key,label:m?.[1]||field.label,op:'sum',field:field.key,unit:field.unit||'',precision:2,sourceQuote:sentences(source).find(s=>s.quote.includes(field.key+'求和'))?.quote||source,source:field.source}]};
 }
 const suggested=suggestDashboardMetrics(source,fields);
 pending.push(...suggested.pending.map(p=>issue(p.code,'指标来源或单位仍需核对。',copy(p))));
 const metrics=copy(suggested.metrics);
 if(amount.length===1&&quantity.length===1&&metrics.some(m=>m.op==='ratio')){
  const q=metrics.find(m=>m.field===quantity[0].key),a=metrics.find(m=>m.field===amount[0].key),ratio=metrics.find(m=>m.op==='ratio');
  if(q&&a){q.key='usage';q.label=/总用量/u.test(source)?'总用量':q.label;a.key='expense';a.label=/费用合计/u.test(source)?'费用合计':a.label;ratio.key='unitCost';ratio.numerator='expense';ratio.denominator='usage';}
 }
 return {kind:'metrics',metrics};
}
function customize(planned,kind,source,fields,pending){
 const config=planned.config,allBlocks=config.views[0].blocks,detail=allBlocks.find(b=>b.type==='table');
 if(kind==='summary'){
  config.views[0].blocks=allBlocks.filter(b=>b.type==='metric');
  config.queries=config.queries.filter(q=>config.views[0].blocks.some(b=>b.query===q.key));
  planned.actions=['refresh','definitions',...(config.filters.length?['search']:[])];return;
 }
 if(kind!=='sales'){
  if(!/明细|下钻|钻取/u.test(source)){config.views[0].blocks=allBlocks.filter(b=>b!==detail);config.queries=config.queries.filter(q=>!q.key.startsWith('detail-'));planned.actions=planned.actions.filter(a=>!['sort','paginate','detail'].includes(a));}
  return;
 }
 const field=key=>fields.find(f=>f.key===key),summary=config.queries.find(q=>q.key==='summary-1'),trend=config.queries.find(q=>q.key==='trend-1');
 const revenue=allBlocks.find(b=>b.field==='amount'),margin=allBlocks.find(b=>b.field==='margin');
 revenue.key='revenue';margin.key='margin';margin.unit='%';margin.scale=0.01;margin.precision=1;
 const defaultView={key:'overview',title:'经营概览',blocks:[revenue,margin]};
 if(trend){const b=allBlocks.find(block=>block.query===trend.key);b.title='收入趋势';b.chart.series=b.chart.series.filter(s=>s.field==='amount');defaultView.blocks.push(b);}
 config.views=[defaultView];
 const group=(key,sourceField)=>{const query={...copy(summary),key,groupBy:[sourceField],orderBy:[{field:sourceField,direction:'asc'}]};config.queries.push(query);return query;};
 if(field('region')&&/区域分析|区域销售明细/u.test(source)){
  group('regions','region');
  config.views.push({key:'organization',title:'区域分析',blocks:[{key:'regions',title:'区域销售明细',type:'table',query:'regions',span:4,pageSize:10,
   columns:[{key:'region',label:'区域'},{key:'amount',label:'销售收入',unit:field('amount').unit||'',precision:2},{key:'margin',label:'利润率',unit:'%',scale:0.01,precision:1}],action:{type:'detail'},sourceQuote:sentences(source).find(s=>/区域销售明细/u.test(s.quote))?.quote||source}]});
 }
 if(field('product')&&/产品排行|产品销售结构/u.test(source)){
  group('products','product');
  config.views.push({key:'ranking',title:'产品排行',blocks:[{key:'products',title:'产品销售结构',type:'chart',query:'products',span:4,height:320,
   chart:{type:'donut',x:'product',series:[{field:'amount',label:'销售收入',unit:field('amount').unit||'',precision:2}]},sourceQuote:sentences(source).find(s=>/产品销售结构/u.test(s.quote))?.quote||source}]});
 }
 config.queries=config.queries.filter(q=>!q.key.startsWith('detail-'));
 if(/环比|同比/u.test(source)&&config.filters.some(f=>f.type==='dateRange')){config.comparison={default:'off'};revenue.comparison='period';pending.push(issue('COMPARISON_WINDOW_REVIEW','同比/环比从声明事实与所选期间计算；未给前期事实时保留缺失，不预填增长数值。'));}
 planned.actions=unique(['refresh','fullscreen','definitions',...(config.filters.length?['search']:[]),...(config.views.length>1?['switch-tab']:[]),...(config.views.some(v=>v.blocks.some(b=>b.type==='table'))?['sort','paginate','detail']:[])]);
}
// Preserve unresolved requests, but do not turn an explicit exclusion into a new obligation.
function requestedBehaviorOccurrence(source,quote,at,sha){
 const context=sourceContext(source,at);
 if(!context.active||context.fenced)return null;
 const boundaries=['\n','。','；',';','！','？','!','?'];
 const start=Math.max(...boundaries.map(mark=>source.lastIndexOf(mark,at-1)))+1;
 const tail=source.slice(at+quote.length),tailBoundary=tail.search(/[\n。；;！？!?]/u);
 const end=tailBoundary<0?source.length:at+quote.length+tailBoundary;
 const requestQuote=source.slice(start,end).trim();
 const clean=value=>value.replace(/[*_\x60~]/gu,'').trim();
 if(/^(?:历史|旧版|此前|原方案|引用|参考)[：:]/u.test(clean(requestQuote)))return null;
 const before=clean(source.slice(start,at)),after=clean(source.slice(at+quote.length,end)).split(/[，,、]/u)[0].trim();
 // A postfix must exclude the whole capability, not just its defaults or confirmations.
 const postfix=after.replace(/^[：:]\s*/u,'');
 if(/^(?:(?:本次|当前|本轮|暂时)\s*)?(?:不需要|不提供|不支持|不要求|不实现|不启用|不做|无需|不要|禁止)(?:(?:实现|提供|支持|生成|启用|功能|能力))*$/u.test(postfix))return null;
 const positivePostfix=/^(?:(?:本次|当前|本轮)\s*)?(?:需要|要求|必须|应当|支持|提供|实现|启用)/u.test(postfix);
 // Keep an explicitly negated auxiliary and its adjacent implementation verbs together:
 // "不需要额外提供" stays negative; a later independent "但需要" starts a new control.
 const controls=[...before.matchAll(/(?:暂不(?:需要|要求|提供|支持|生成|实现|启用|包含|做)?|不(?:需要|要求|提供|支持|生成|实现|启用|包含|做)|无需|不要|禁止|不允许)(?:\s*(?:(?:额外|另外|再|另行|专门)\s*)?(?:提供|支持|生成|实现|启用|包含|做))*|(?:需要|要求|提供|支持|实现|启用|包含|必须|应当)/gu)];
 const last=controls.at(-1);
 if(!positivePostfix&&last&&/^(?:不|暂不|无需|不要|禁止)/u.test(last[0])){
  const prefix=before.slice(0,last.index).trim(),object=before.slice(last.index+last[0].length);
  const doubleNegative=/(?:不是|并非|不能|不可|不得|不允许|禁止)$/u.test(prefix);
  const negatedRemoval=/关闭|取消|禁用|删除|移除|忽略|省略|隐藏/u.test(object);
  const qualifiedObject=/(?:的\s*$|即可|也可|就可)/u.test(object);
  if(!doubleNegative&&!negatedRemoval&&!qualifiedObject)return null;
 }
 return {sourceQuote:quote,requestQuote,source:location(source,at,at+quote.length,sha)};
}
function unresolvedBehaviors(source){
 const rules=[
  ['THRESHOLD_CONFIGURATION_REQUIRED','阈值配置','未提供阈值指标、数值与范围，草案保留待确认，不编造阈值。'],
  ['CARD_VARIANTS_REQUIRED','卡片切换','未声明同卡片的多个内容或图形变体，需补明确配置。'],
  ['ORGANIZATION_HIERARCHY_REQUIRED','组织下钻可返回','只有平级事实维度，未声明组织父子层级及返回路径。'],
  ['LOCAL_ACTION_CONFIGURATION_REQUIRED','处理或复核只保存在本地会话','未声明待处理对象、动作及状态规则，未编造业务处理流。']
 ];
 const sha=hash(source);
 return rules.flatMap(([code,quote,message])=>{
  for(let at=source.indexOf(quote);at>=0;at=source.indexOf(quote,at+quote.length)){
   const evidence=requestedBehaviorOccurrence(source,quote,at,sha);
   if(evidence)return [issue(code,message,evidence)];
  }
  return [];
 });
}
function planAnalysisCharts(planned,source,fields,metrics,pending){
 const {interactions,tasks}=dashboardAnalysisRequests(source);
 const config=planned.config,view=config.views[0],aggregate=config.queries.find(q=>q.key==='summary-1');
 if(!aggregate)return;
 if(config.queries.filter(q=>/^summary-\d+$/u.test(q.key)).length>1&&(tasks.length||interactions.length)){
  pending.push(issue('CHART_UNIT_PARTITION_REVIEW','图表维度和交互须分别绑定到实际单位分区。',{sourceQuote:tasks[0]?.sourceQuote||interactions[0].sourceQuote}));return;
 }
 const addIssue=(code,quote,message)=>pending.push(issue(code,message,{sourceQuote:quote}));
 const fieldMention=(input)=>fields.filter(f=>f.label&&input.includes(f.label));
 const charts=()=>view.blocks.filter(b=>b.type==='chart');
 const add=(key,title,query,chart,sourceQuote)=>{
  config.queries.push(query);const block={key,title,type:'chart',query:query.key,chart,span:4,height:320,sourceQuote};
  view.blocks.push(block);return block;
 };
 const sums=metrics.filter(m=>m.op==='sum'),series=m=>({field:m.key,label:m.label,unit:m.unit||'',precision:m.precision??2});
 for(const [i,t] of tasks.entries()){
  if(t.task==='趋势'&&charts().some(b=>b.chart?.type==='line'))continue;
  const mention=fieldMention(t.sourceQuote),dims=mention.filter(f=>f.type==='text'),numeric=mention.filter(f=>['number','money'].includes(f.type));
  const measure=sums.filter(m=>mention.some(f=>f.key===m.field));
  if(t.task==='关联'){
   const axis=(pattern)=>numeric.filter(f=>pattern.test(t.sourceQuote.replaceAll(f.label,'【字段】')));
   const x=axis(/(?:横轴|X轴)(?:为|是|使用)?[：:]?\s*【字段】/iu),y=axis(/(?:纵轴|Y轴)(?:为|是|使用)?[：:]?\s*【字段】/iu),size=axis(/(?:气泡(?:大小|尺寸)|点大小)(?:为|是|表示)?[：:]?\s*【字段】/u);
   if(x.length===1&&y.length===1&&x[0].key!==y[0].key&&size.length<2&&(!/气泡/u.test(t.sourceQuote)||size.length===1)){
    const q={key:'analysis-'+i,dataset:aggregate.dataset,filters:copy(aggregate.filters),select:[...new Set([x[0].key,y[0].key,...size.map(f=>f.key)])],...(aggregate.where?{where:copy(aggregate.where)}:{}),...(aggregate.factPolicy?{factPolicy:copy(aggregate.factPolicy)}:{})};
    add(q.key,t.task+'分析',q,{type:'scatter',x:x[0].key,xLabel:x[0].label,yLabel:y[0].label,series:[{field:y[0].key,label:y[0].label}],...(size.length?{size:size[0].key}:{})},t.sourceQuote);
   }else addIssue('CHART_AXIS_BINDING_REQUIRED',t.sourceQuote,t.binding);
   continue;
  }
  if(t.task==='分布'){addIssue('DISTRIBUTION_BIN_DEFINITION_REQUIRED',t.sourceQuote,t.binding);continue;}
  const dim=t.task==='趋势'?mention.filter(f=>f.type==='date'):dims;
  if(dim.length!==1||measure.length!==1){addIssue('CHART_TASK_BINDING_REQUIRED',t.sourceQuote,t.binding);continue;}
  const m=measure[0],dimension=dim[0].key;
  if(charts().some(b=>b.chart?.type===t.chartType&&b.chart.x===dimension&&b.chart.series.some(v=>v.field===m.key)))continue;
  const q={...copy(aggregate),key:'analysis-'+i,groupBy:[dimension],orderBy:[{field:t.task==='排序'?m.key:dimension,direction:t.task==='排序'?'desc':'asc'}]};
  add(q.key,t.task+' · '+m.label,q,{type:t.chartType,x:dimension,series:[series(m)],...(t.task==='排序'?{horizontal:true}:{})},t.sourceQuote);
 }
 for(const request of interactions){
  const quote=request.sourceQuote;
  let applied=false;
  const targetCharts=charts().filter(b=>quote.includes(b.title));
  const targets=targetCharts.length?targetCharts:charts().length===1||/所有图表|每张图表|各图表/u.test(quote)?charts():[];
  if(request.kind==='maximize'&&targets.length){targets.forEach(b=>{b.maximizable=true;});applied=true;}
  if(request.kind==='drill-levels'){
   const dim=fieldMention(quote).filter(f=>f.type==='text').sort((a,b)=>quote.indexOf(a.label)-quote.indexOf(b.label));
   if(dim.length>=2&&new Set(dim.map(f=>f.label)).size===dim.length&&sums.length===1){
    const first=dim[0].key,m=sums[0];
    const existing=charts().find(b=>b.chart?.x===first&&b.chart.series.some(v=>v.field===m.key)&&!b.action&&!b.linkage);
    const query={...copy(aggregate),key:'level-analysis',groupBy:[first]};
    const block=existing||add(query.key,m.label+'分级分析',query,{type:'bar',x:first,series:[series(m)]},quote);
    block.drill={levels:dim.map(f=>({key:f.key,label:f.label}))};
    if(!planned.actions.includes('drill'))planned.actions.push('drill');
    applied=true;
   }
  }
  if(request.kind==='scoped-filter'){
   const filters=config.filters.filter(f=>quote.includes(f.label)),subscribers=view.blocks.filter(b=>quote.includes(b.title));
   if(filters.length===1&&subscribers.length&&subscribers.every(b=>(b.variants||[b]).every(v=>typeof config.queries.find(q=>q.key===v.query)?.filters[filters[0].key]==='string'))){
    filters[0].scope={blocks:subscribers.map(b=>b.key)};applied=true;
   }
  }
  if(request.kind==='linkage'){
   const split=quote.search(/联动|带动|使其余|使其他/u);
   const from=split>0?charts().filter(b=>quote.slice(0,split).includes(b.title)):[],to=split>0?view.blocks.filter(b=>quote.slice(split).includes(b.title)):[];
   if(from.length===1&&!from[0].action&&!from[0].drill&&!from[0].variants&&to.length&&to.every(b=>b!==from[0]&&['chart','metric','table'].includes(b.type))){
    const field=from[0].chart.x;
    const valid=to.every(b=>(b.variants||[b]).every(v=>config.sources[config.queries.find(q=>q.key===v.query)?.dataset]?.[field]===config.sources[aggregate.dataset][field]));
    if(valid){from[0].linkage={field,targets:to.map(b=>({block:b.key,field}))};applied=true;}
   }
  }
  if(request.kind==='legend-action'||request.kind==='field-action'){
   const destination=config.views.filter(v=>v!==view&&quote.includes(v.title));
   if(destination.length===1){
    const action={type:'view',target:destination[0].key};
    if(request.kind==='legend-action'&&targets.length===1&&targets[0].chart&&!['pie','donut'].includes(targets[0].chart.type)){
     const series=targets[0].chart.series.filter(s=>quote.includes(s.label));
     if(series.length===1){series[0].legendAction=action;applied=true;}
    }
    if(request.kind==='field-action'){
     const columns=view.blocks.filter(b=>b.type==='table'&&quote.includes(b.title)).flatMap(b=>b.columns.filter(c=>quote.includes(c.label)));
     if(columns.length===1){columns[0].action=action;applied=true;}
    }
   }
  }
  if(applied){
   if(['linkage','legend-action','field-action'].includes(request.kind)&&!planned.actions.includes('drill'))planned.actions.push('drill');
   for(let i=pending.length-1;i>=0;i--)if(pending[i].code==='DASHBOARD_INTERACTION_BINDINGS_REQUIRED'&&pending[i].kind===request.kind)pending.splice(i,1);
  }else if(!pending.some(p=>p.code==='DASHBOARD_INTERACTION_BINDINGS_REQUIRED'&&p.kind===request.kind)){
   pending.push(issue('DASHBOARD_INTERACTION_BINDINGS_REQUIRED',request.requirement,{kind:request.kind,sourceQuote:quote}));
  }
 }
}
/** One actual renderer plan, pending review; both scopes share explicit source records. */
export function buildDashboardPlanDraft(recommendation,options={}){
 const pending=[],source=options.source,sha=typeof source==='string'?hash(source):null,requestedScope=recommendation?.deliveryScope?.scope;
 const usageIntent=validateUsageIntent(options.usageIntent,{source});
 const base={version:1,status:'NEEDS_SOURCE_REVIEW',plan:null,pending,requestedScope,generatedScope:null,requirementSha256:sha,fieldMapping:[],metricMapping:[],snapshotReport:null};
 const stop=(status,code,message,extra={})=>{base.status=status;pending.push(issue(code,message,extra));return base;};
 if(recommendation?.terminal&&recommendation.terminal!=='pc')return stop('NOT_APPLICABLE','PC_ONLY','看板草案只适用于当前PC离线渲染器。');
 if(!['dashboard','both'].includes(requestedScope))return stop('NOT_APPLICABLE','NO_DASHBOARD_REQUEST','推荐范围未请求经营看板，不自动增加交付物。');
 if(typeof source!=='string'||!source.trim())return stop('NEEDS_SOURCE_REVIEW','ORIGINAL_SOURCE_REQUIRED','看板草案必须提供本次原始文本，不能以摘要或旧计划替代。');
 if(recommendation.requirementSha256&&recommendation.requirementSha256!==sha)return stop('NEEDS_SOURCE_REVIEW','SOURCE_SHA_MISMATCH','原文与推荐摘要不一致，需重新prepare。');
 if(resolveDeliveryScope(source).scope!==requestedScope)return stop('NEEDS_SOURCE_REVIEW','SCOPE_SOURCE_MISMATCH','原文范围与本次推荐不一致，保留差异待审。');
 const parsed=requestedScope==='dashboard'?options.parsedInput:null;
 const hasWorkbook=parsed?.documents?.some(doc=>doc.kind==='xlsx');
 const intent=hasWorkbook?parsed.documents.filter(doc=>doc.kind==='text').map(doc=>doc.normalizedText).join('\n'):source;
 const flat=flatFields(intent,sha,pending),document=suggestDocumentFields(intent);
 const sheet=bindWorksheetFacts(parsed,source,flat.fields);
 if(sheet?.error)return stop('NEEDS_SOURCE_REVIEW','WORKSHEET_SOURCE_REVIEW',sheet.error);
 if(flat.multiple||pending.some(p=>p.code==='CONFLICTING_DATASET_FIELD'))return base;
 const nested=!sheet&&!flat.fields.length&&document.header.length>0&&document.details.length>0;
 let fields=sheet?.fields||(flat.fields.length?flat.fields:document.fields);
 if(!fields.length)return stop('NEEDS_FIELD_REVIEW','DATASET_FIELDS_REQUIRED','未找到可定位的数据集或主子表字段声明。');
 if(nested&&document.details.length!==1)return stop('NEEDS_FIELD_REVIEW','DETAIL_JOIN_REQUIRES_REVIEW','多个明细集合需显式事实粒度与连接声明。');
 const textFacts=explicitFacts(sheet?intent:source,fields,sha,pending);if(textFacts.ambiguous)return base;
 if(sheet&&textFacts.records!==undefined)return stop('NEEDS_SOURCE_REVIEW','FACT_SOURCE_CONFLICT','附件与文本均声明事实，需要明确采用哪一份。');
 const facts=sheet||textFacts;
 if(facts.records){
  const header=new Set(fields.filter(f=>f.scope==='header').flatMap(f=>[f.key,f.label])),detail=new Set(fields.filter(f=>f.scope==='detail').flatMap(f=>[f.key,f.label]));
  const flatKeys=new Set(fields.map(f=>f.key));
  for(const row of facts.records){
   const unknown=Object.keys(row||{}).filter(k=>nested?!['id','lines','details'].includes(k)&&!header.has(k):!(sheet&&k==='id')&&!flatKeys.has(k));
   if(nested)for(const line of row.lines||row.details?.lines||[])unknown.push(...Object.keys(line||{}).filter(k=>k!=='id'&&!detail.has(k)));
   if(unknown.length)return stop('NEEDS_SOURCE_REVIEW','UNMAPPED_FACT_FIELD','事实含未声明字段，需明确映射，不能丢弃或新增展示列。',{fields:unique(unknown)});
  }
 }
 if(own(options,'records')&&facts.records!==undefined&&JSON.stringify(options.records)!==JSON.stringify(facts.records))return stop('NEEDS_SOURCE_REVIEW','FACT_SOURCE_CONFLICT','调用方记录与原始事实不一致，不能静默覆盖。');
 if(own(options,'records')&&facts.records===undefined)return stop('NEEDS_SOURCE_REVIEW','FACT_SOURCE_REQUIRED','外部记录需要关联原始附件/文本来源后再建立草案。');
 fields=(nested?enrichDocumentFields(fields,facts.records,source):fields).map(f=>({...copy(f),...(facts.fieldUnits?.[f.key]?{unit:facts.fieldUnits[f.key]}:{}),source:sheet?copy(f.source):{...copy(f.source),documentSha256:sha}}));
 let records=nested?mapDocumentRecords(facts.records,fields,pending):copy(facts.records);if(records===null)return base;
 if(records)for(const row of records)if(!nested&&(!row||typeof row!=='object'||Array.isArray(row)||Object.values(row).some(v=>!scalar(v))))return stop('NEEDS_SOURCE_REVIEW','FLAT_FACT_REQUIRED','平面数据集事实含未声明嵌套结构，需显式映射。');
 const dataset=options.dashboardEntityKey||flat.dataset||(nested?'documentFacts':'facts');
 if(!validKey(dataset))return stop('NEEDS_FIELD_REVIEW','INVALID_DATASET_KEY','看板数据集标识无效。');
 let doc=null;
 if(requestedScope==='both'){
  if(records===undefined)return stop('NEEDS_SOURCE_REVIEW','COMBINED_FACTS_REQUIRED','组合交付必须声明共享事实或显式空数组，不能为缺失数据自动补造样例。');
  if(!nested)return stop('NEEDS_FIELD_REVIEW','COMBINED_DOCUMENT_SCHEMA_REQUIRED','组合交付需要同源的表头/明细字段和记录连接，不能只返回看板。');
  doc=buildDocumentPlanDraft(recommendation,{...options,source,records:records??[],entityKey:options.entityKey||'document',pagePrefix:options.pagePrefix||'Document'});
  if(!doc.plan)return stop('NEEDS_FIELD_REVIEW','DOCUMENT_DRAFT_REQUIRED','组合请求的单据部分尚不能形成草案。',{documentPending:doc.pending});
  const entity=doc.plan.entities[options.entityKey||'document'];
  if(facts.identityPolicy?.kind==='derived-source-location')entity.identity='id';
  const identityLink=entity.fields.find(f=>f.key===entity.identity)?.linkTarget;
  entity.fields=fields.filter(f=>f.scope==='header').map(({scope,semantic,collection,...f})=>copy(f));
  const identityField=entity.fields.find(f=>f.key===entity.identity);
  if(identityField&&identityLink)Object.assign(identityField,{display:'link',linkTarget:identityLink});
  for(const page of doc.plan.pages.filter(p=>p.kind==='edit'||p.kind==='detail'))page.config.tables['detail-lines'].columns=fields.filter(f=>f.scope==='detail').map(({scope,semantic,collection,sourceQuote,default:unused,...f})=>({...copy(f),type:f.type==='select'?'text':f.type,width:f.control?145:125,editable:page.kind==='edit'&&!f.readonly}));
  pending.push(...doc.pending.filter(p=>!['DASHBOARD_SEPARATE_PLAN','DEMONSTRATION_SCOPE','FLOW_DIAGRAM_CHOICE'].includes(p.code)));
  if(!doc.plan.pages.some(p=>p.kind==='list')&&/提供列表|列表.*(?:打开|查看|编辑)/u.test(source)){
   const prefix=options.pagePrefix||'Document',edit=doc.plan.pages.find(p=>p.kind==='edit'),detail=doc.plan.pages.find(p=>p.kind==='detail');
   doc.plan.pages.unshift({key:prefix+'List',title:detail.title+'列表',kind:'list',entity:edit.entity,actions:['browse','edit',...(edit.actions.includes('create')?['create']:[])],sourceQuote:sentences(source).find(s=>/提供列表|列表.*(?:打开|查看|编辑)/u.test(s.quote))?.quote||source,routes:{detail:detail.key,edit:edit.key}});
   doc.plan.entry=prefix+'List';edit.routes={...edit.routes,list:prefix+'List'};detail.routes={...detail.routes,list:prefix+'List'};
  }
 }
 const snapshotFields=fields.map(copy);let snapshot;
 try{snapshot=createSharedSnapshot({fields:snapshotFields,records:factSources(records,facts.source,nested,facts.recordSources),dataset,origin:facts.records===undefined?'missing':facts.origin||factOrigin(source,facts),...(nested?{detailCollection:'lines'}:{factPolicy:fields.some(f=>f.key==='id')?{identity:['id']}:{}}),source:facts.source||{kind:'text',documentSha256:sha}});}
 catch(error){return stop('NEEDS_SOURCE_REVIEW','FACT_SNAPSHOT_REVIEW',error.message);}
 if(snapshot.conflicts.length)return stop('NEEDS_SOURCE_REVIEW','CONFLICTING_FACT_IDENTITY','相同标识有冲突事实，保留原始差异待审。',{conflicts:copy(snapshot.conflicts)});
 const business=sheet?sheet.request:source;
 const selected=chooseMetrics(business,fields,pending);
 if(sheet){
  const clauses=sentences(business);
  for(const metric of selected.metrics){
   if(metric.op!=='sum'||metric.sourceQuote!==business)continue;
   const matching=clauses.filter(item=>item.quote.includes(metric.label)&&!/(?:不要|不显示|无需|不需要|禁止)/u.test(item.quote));
   if(matching.length===1)metric.sourceQuote=matching[0].quote;
  }
 }
 const countQuote=sheet&&sentences(business).find(item=>/每行一笔|每行是(?:一笔|一条)/u.test(item.quote));
 if(countQuote&&/显示[^。；;]*笔数/u.test(business))selected.metrics.push({key:'rowCount',label:'笔数',op:'count',unit:'笔',precision:0,sourceQuote:countQuote.quote});
 if(!selected.metrics.length)return stop('NEEDS_METRIC_REVIEW','METRIC_DEFINITION_REQUIRED','指标字段、计算口径或聚合尚不能确定。');
 const filters=requestedFilters(business,fields,snapshot.records,pending),temporal=fields.find(isMonthOrAccountingPeriod)||fields.find(f=>f.type==='date');let planned;
 const namedBoard=sheet&&/生成\s*[“「"]([^”」"\n]+(?:看板|仪表盘))[”」"]/u.exec(business);
 const title=options.title||namedBoard?.[1]||recommendation.pages.find(p=>p.kind==='dashboard')?.title||'经营分析';
 try{planned=planMetrics({snapshot,metrics:selected.metrics,filters,sourceQuote:business,title,...(/趋势/u.test(business)&&temporal?{trendField:temporal.key}:{})});}
 catch(error){return stop('NEEDS_METRIC_REVIEW','METRIC_PLAN_REVIEW',error.message);}
 customize(planned,selected.kind,business,fields,pending);
 if(sheet&&selected.kind==='metrics'){
  const detail=planned.config.views[0].blocks.find(block=>block.type==='table');
  const clauses=sentences(business),declaration=clauses.filter(item=>/明细/u.test(item.quote));
  if(detail&&declaration.length===1)detail.sourceQuote=declaration[0].quote;
  if(detail&&!clauses.some(item=>/(?:点击|查看|打开|下钻|钻取)[^，。；]{0,12}(?:明细|详情)|(?:明细|图表)[^，。；]{0,10}(?:下钻|钻取)/u.test(item.quote)&&!/(?:不要|不需要|禁止|无需)[^，。；]{0,8}(?:下钻|钻取|详情)/u.test(item.quote))){
   delete detail.action;
   planned.actions=planned.actions.filter(action=>action!=='detail');
  }
 }
 const barQuote=sheet&&sentences(business).find(item=>/(?:用|以|按)[^，。；;]*柱状图|柱状图(?:比较|展示|对比)/u.test(item.quote)&&!/(?:不要|不用|不使用|不需要)[^，。；;]*柱状图/u.test(item.quote));
 if(barQuote){
  const dimensions=fields.filter(field=>field.type==='text'&&(barQuote.quote.includes(field.label)||unique(records.map(row=>row[field.key])).filter(value=>typeof value==='string'&&value&&barQuote.quote.includes(value)).length>=2));
  const measures=selected.metrics.filter(metric=>metric.op==='sum'&&barQuote.quote.includes(fields.find(field=>field.key===metric.field)?.label));
  if(dimensions.length!==1||measures.length!==1)return stop('NEEDS_METRIC_REVIEW','CHART_BINDING_REQUIRED','柱状图分组维度或汇总指标不唯一，需要明确映射。');
  const config=planned.config,dimension=dimensions[0].key,metric=measures[0],summary=config.queries.find(query=>query.key==='summary-1');
  const categories=unique(records.map(row=>row[dimension])).filter(value=>typeof value==='string'&&value&&barQuote.quote.includes(value));
  const where=[...(summary.where||[]),...(!barQuote.quote.includes(dimensions[0].label)&&categories.length? [{field:dimension,op:'in',value:categories}]:[])];
  config.queries.push({...copy(summary),key:'bars',groupBy:[dimension],orderBy:[{field:dimension,direction:'asc'}],...(where.length?{where}:{})});
  const blocks=config.views[0].blocks,position=blocks.filter(block=>block.type==='metric').length;
  blocks.splice(position,0,{key:'bars',title:'按'+dimensions[0].label+'比较'+metric.label,type:'chart',query:'bars',span:4,height:320,chart:{type:'bar',x:dimension,series:[{field:metric.key,label:metric.label,unit:metric.unit||'',precision:metric.precision??2}]},sourceQuote:barQuote.quote});
 }
 planAnalysisCharts(planned,business,fields,selected.metrics,pending);
 pending.push(...planned.report.pending.map(p=>issue(p.code,'数据或筛选候选范围待确认。',copy(p))));
 const missingBehavior=unresolvedBehaviors(source);pending.push(...missingBehavior);
 if(usageIntent&&!pending.some(p=>p.code==='USAGE_INTENT_REVIEW'))pending.push(issue('USAGE_INTENT_REVIEW','核对使用场景、工作台范围与交付格式；无工作台交付仍需原文支持的 shell:frame=none 审查。',{sourceQuote:usageIntent.sourceQuotes[0]}));
 if(!pending.some(p=>p.code==='SEMANTIC_REVIEW_REQUIRED'))pending.unshift(issue('SEMANTIC_REVIEW_REQUIRED','草案必须由本次执行者核对原文、事实、指标、页面和动作后签署。'));
 const diagram=draftDiagramChoice(options,recommendation.requirementSha256);
 if(!diagram.decision)pending.push(issue('FLOW_DIAGRAM_CHOICE','生成前明确流程图generate/skip选择，草案不会代替用户确认。'));
 const plan=doc?copy(doc.plan):{version:1,name:options.name||'dashboard-'+sha.slice(0,12),terminal:'pc',title,requirement:options.requirement||'requirements.md',frame:'workbench',theme:options.theme||'red',entities:{},pages:[],entry:options.dashboardPageKey||'Dashboard'};
 if(own(plan.entities,dataset))return stop('NEEDS_FIELD_REVIEW','DATASET_ENTITY_COLLISION','看板事实数据集与单据实体同名，需要不同稳定标识。');
 plan.entities[dataset]=planned.entity;
 plan.pages.push({key:options.dashboardPageKey||'Dashboard',title,kind:'dashboard',entity:dataset,actions:planned.actions,sourceQuote:recommendation.deliveryScope.requests?.find(p=>p.kind==='dashboard')?.sourceQuote||source,config:{dashboard:planned.config}});
 const titleQuote=suggestTitleSourceQuote({source,page:plan.pages.at(-1)});
 if(titleQuote)plan.pages.at(-1).titleSourceQuote=titleQuote;
 if(diagram.decision)plan.businessFlowDiagram=diagram.decision;
 plan.requirementCoverage={unimplemented:missingBehavior.map(p=>({sourceQuote:p.sourceQuote,reason:p.message})),approximated:[]};
 plan.requirementAttestation={delivered:'PARTIAL',reason:'本次原始输入生成的待审草案；字段、事实、指标与交付范围仍需实际语义审查及操作验证。'};
 plan.semanticReview={status:'pending',method:'agent',reviewer:'',findings:[],rules:[],unresolved:pending.map(p=>p.message||p.code)};
 applyUsageIntent(plan,usageIntent,{source});
 return {...base,status:'DRAFT_REQUIRES_REVIEW',plan,...(diagram.evidence?{businessFlowDiagramEvidence:diagram.evidence}:{}),generatedScope:requestedScope,
  fieldMapping:fields.map(f=>({key:f.key,label:f.label,scope:f.scope,collection:f.collection,type:f.type,sourceQuote:f.sourceQuote,source:copy(f.source)})),
  metricMapping:planned.report.metrics,snapshotReport:{...planned.report,factSource:facts.source||null,recordSources:copy(facts.recordSources||[]),identityPolicy:copy(facts.identityPolicy||null),sourceFactsProvided:facts.records!==undefined,sourceRecordCount:facts.records?.length??null,recordCount:snapshot.records.length},
  documentDraft:doc?{status:doc.status,generatedScope:doc.generatedScope,fieldMapping:doc.fieldMapping}:null,
  defaults:{records:facts.records===undefined?'missing':facts.records.length?'provided':'explicit-empty',dateRange:'observed-source-min-max-when-needed',synchronization:requestedScope==='both'?'initial-snapshot-only':null},
  note:'A draft contains no approval, precomputed business totals, fabricated facts, or native host test evidence.'};
}
