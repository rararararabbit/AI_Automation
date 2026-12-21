import crypto from 'node:crypto';
import {readFileSync} from 'node:fs';
import {analyzeDocumentSource} from './document-source-policy.mjs';
import {flattenDocumentOptions,documentFieldAllowsArray} from './document-field-semantics.mjs';
import {documentScenarioDefinitionSource} from './document-reference-scenarios.mjs';
const documentDemoDictionaryBytes=readFileSync(new URL('./document-demo-dictionaries.json',import.meta.url));
export const documentDemoDictionaries=JSON.parse(documentDemoDictionaryBytes);
export const documentDemoDictionarySha256=crypto.createHash('sha256').update(documentDemoDictionaryBytes).digest('hex');
const copy=value=>structuredClone(value);
const hash=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const has=(value,key)=>Object.prototype.hasOwnProperty.call(value,key);

const plainLabel=label=>String(label||'').replace(/[（(][^）)]*[）)]/g,'').trim();
const sourceTypeReferenceField=field=>['类型','能源类型','用能类型'].includes(field.label)&&field.control==='reference'&&!field.reference?.multiple&&[undefined,'list'].includes(field.reference?.kind);
// Explicit initial facts can retain an ordinary type value without turning its
// finite sample labels into an archive or inferring a renderer from row count.
const sourceTypeField=field=>sourceTypeReferenceField(field)||['类型','能源类型','用能类型'].includes(field.label)&&field.control==null&&['text','select'].includes(field.type);
const sourceQuantityField=field=>['用量','数量'].includes(plainLabel(field.label))&&['number','money'].includes(field.type);
const sourceAmountField=field=>['费用','金额'].includes(plainLabel(field.label))&&['number','money'].includes(field.type);
const sourceUnitField=field=>['计量单位','业务单位','单位'].includes(plainLabel(field.label));
function applySourceConfiguration(fields,policy){
 const applied=[],pending=[...(policy.pending||[])],dictionary=policy.dictionary;
 for(const field of fields){
  if(!has(field,'default')&&(policy.defaults.blankPrice&&/单价|价格|成本价/u.test(field.label)||policy.defaults.blankTax&&field.percentage||['forbidden','pending','provided'].includes(dictionary.status)&&field.percentage||dictionary.status==='provided'&&sourceUnitField(field)))field.default='';
 }
 const refs=fields.filter(['provided','pending'].includes(dictionary.status)?sourceTypeReferenceField:sourceTypeField);
 if(refs.length!==1)return {applied,pending};
 const reference=refs[0];
 if(has(reference,'options')||has(reference,'backfill'))return {applied,pending};
 const rates=fields.filter(field=>field.percentage&&['number','money'].includes(field.type));
 if(dictionary.status==='pending'){
  reference.options=[];
  reference.optionSource={kind:'provided',label:'本次原文字典尚待确认',sourceQuote:dictionary.sourceQuote,source:copy(dictionary.source)};
  return {applied,pending};
 }
 if(dictionary.status==='provided'){
  if(rates.length>1){
   reference.options=[];reference.optionSource={kind:'provided',label:'本次原文字典的税率落点待确认'};
   pending.push({code:'SOURCE_POLICY_REVIEW',message:'原文字典对应多个税率字段，请明确行内落点。',sourceQuote:dictionary.sourceQuote});
   return {applied,pending};
  }
  reference.options=copy(dictionary.entries);
  const target=rates[0],units=fields.filter(sourceUnitField),hasTaxMapping=dictionary.entries.some(option=>has(option.data||{},'taxRate')),hasUnitMapping=dictionary.entries.some(option=>has(option.data||{},'unit'));
  if(target&&!has(target,'default'))target.default='';
  if(units.length===1&&!has(units[0],'default'))units[0].default='';
  if(target?.percentage.storage==='percent')for(const option of reference.options)if(typeof option.data?.taxRate==='number')option.data.taxRate*=100;
  reference.optionSource={kind:'provided',label:'本次需求原文给定的本地字典',sourceQuote:dictionary.sourceQuote,source:copy(dictionary.source),requirementSha256:policy.sourceSha256};
  if(dictionary.source)reference.sourceRef??='requirement:'+policy.sourceSha256+'#'+dictionary.source.start+'-'+dictionary.source.end;
  reference.backfill=[];
  if(target&&hasTaxMapping)reference.backfill.push({from:'taxRate',to:target.key,policy:'preserve-manual'});
  if(units.length===1&&hasUnitMapping)reference.backfill.push({from:'unit',to:units[0].key,policy:'preserve-manual'});
  else if(units.length>1)pending.push({code:'SOURCE_POLICY_REVIEW',message:'原文字典对应多个计量单位字段，请明确行内落点。',sourceQuote:dictionary.sourceQuote});
  const quantity=fields.filter(sourceQuantityField);
  for(const field of quantity)if(hasUnitMapping&&!has(field,'unitSource'))field.unitSource={reference:reference.key,from:'unit',mode:field.unit?'fixed':'per-row'};
  applied.push({dictionaryId:'requirement-specified-types',dictionarySha256:hash(dictionary.entries),provenance:{kind:'requirement',label:'本次需求明确给定',sourceQuote:dictionary.sourceQuote,source:copy(dictionary.source)},reference:reference.key,target:target?.key,unitTarget:units.length===1?units[0].key:null,quantityFields:quantity.map(field=>field.key)});
 }else if(policy.demoFacts.status==='provided'){
  const options=new Map();
  for(const row of policy.demoFacts.rows)if(!options.has(row.typeValue))options.set(row.typeValue,{value:row.typeValue,label:row.typeLabel});
  reference.options=[...options.values()];
  reference.optionSource={kind:'provided',label:'本次原文演示明细给定的类型',sourceQuote:policy.demoFacts.sourceQuote,source:copy(policy.demoFacts.source)};
 }
 return {applied,pending};
}
function sourceRows(policy,fields,{seed}){
 const one=(predicate,label)=>{const matches=fields.filter(predicate);if(matches.length!==1)throw Error('Document source data requires explicit reviewed records: '+label+' has no unambiguous declared field');return matches[0];};
 const type=one(sourceTypeField,'type'),quantity=one(sourceQuantityField,'quantity'),amount=one(sourceAmountField,'amount'),units=fields.filter(sourceUnitField);
 if(units.length>1)throw Error('Document source data requires explicit reviewed records: ambiguous unit fields');
 const prefix='demo-'+hash(seed).slice(0,10);
 return policy.demoFacts.rows.map((fact,index)=>{
  if(!type.options?.some(option=>String(option.value)===String(fact.typeValue)))throw Error('Document source data requires explicit reviewed records: source type is absent from the reviewed candidate domain');
  if(quantity.unit&&fact.unit&&quantity.unit!==fact.unit)throw Error('Document source data requires explicit reviewed records: original quantity unit conflicts with the provided row');
  const row={id:prefix+'-line-'+(index+1),...Object.fromEntries(fields.map(field=>[field.key,has(field,'default')?copy(field.default):documentFieldAllowsArray(field)?[]:'']))};
  row[type.key]=fact.typeValue;row[quantity.key]=fact.quantity;row[amount.key]=fact.amount;
  if(units.length===1)row[units[0].key]=fact.unit??'';
  for(const field of fields)for(const rule of field.backfill||[]){
   const option=flattenDocumentOptions(field.options||[]).find(item=>String(item.value)===String(row[field.key]));
   if(option?.data&&has(option.data,rule.from)&&row[rule.to]==='')row[rule.to]=copy(option.data[rule.from]);
  }
  return row;
 });
}

export function demoOptions(field,{year=2026}={}){
  if(has(field,'options'))return copy(field.options);
  if(field.reference&&['tree','table','tree-table'].includes(field.reference.kind))return [];
  if(field.control==='period'||field.control==='reference')return [];
  if(field.type==='select'||field.control==='reference')return ['A','B'].map((code,index)=>({value:'DEMO-'+code,label:field.label+'示例'+(index?'乙':'甲')}));
  return undefined;
}
export function withDocumentDemoOptions(fields,options={}){
  return fields.map(field=>{
    const result=copy(field),candidates=demoOptions(field,options);
    if(field.referenceObject&&!has(field,'options')){result.options=[];return result;}
    if(candidates&&!has(field,'options')){result.options=candidates;result.optionSource={kind:'demo',label:field.control==='reference'||field.control==='period'?'尚未提供真实候选，仅展示控件空态':'本地模拟候选，可由企业配置替换'};}
    return result;
  });
}
function valueFor(field,index,{date,year}){
  if(has(field,'default'))return copy(field.default);
  if(field.control==='temporal')return field.temporal?.range?[]:'';
  if(field.control==='reference'&&field.reference){
    const items=flattenDocumentOptions(field.options||[]).filter(option=>!option.disabled&&(field.reference.kind!=='tree'||!option.children?.length));
    const option=items[Math.min(index,items.length-1)],value=option==null?'':String(option.value??option);
    return field.reference.multiple?(value?[value]:[]):value;
  }
  const options=field.options?.filter(option=>!option.disabled);
  if(Array.isArray(field.options)&&!options.length)return '';
  if(options?.length)return options[Math.min(index,options.length-1)].value??options[Math.min(index,options.length-1)];
  if(field.type==='date')return date;
  if(field.percentage)return field.percentage.storage==='ratio'?0.1:10;
  if(field.type==='number'||field.type==='money')return Math.max(index?20:10,field.min??-Infinity,field.exclusiveMin!=null?field.exclusiveMin+1:-Infinity);
  if(/备注|说明/u.test(field.label))return '本地模拟数据';
  if(/编号|单号|编码/u.test(field.label))return 'DEMO-'+String(index+1).padStart(3,'0');
  return field.label+'示例'+(index?'乙':'甲');
}
export function createDocumentDemoSnapshot(config){
  const {identity,seed='document-preview',referenceDate='2026-01-01',detailKey='lines'}=config;
  const year=Number(referenceDate.slice(0,4));if(!Number.isInteger(year)||!/^\d{4}-\d{2}-\d{2}$/.test(referenceDate))throw Error('A deterministic referenceDate is required');
  const supplied=has(config,'records');
  const fields=supplied?copy(config.fields):withDocumentDemoOptions(config.fields,{year});
  const detailFields=supplied?copy(config.detailFields||[]):withDocumentDemoOptions(config.detailFields||[],{year});
  if(supplied)return {version:1,source:'provided',fields,detailFields,records:copy(config.records),snapshotSha256:hash(config.records),seed:null};
  const rowId='demo-'+hash(seed).slice(0,10),header=Object.fromEntries(fields.map(field=>[field.key,valueFor(field,0,{date:referenceDate,year})]));
  if(identity&&!header[identity])header[identity]='DEMO-001';
  const detailRows=has(config,'detailRows')?copy(config.detailRows):Array.from({length:config.rowCount??2},(_,index)=>{
    const row={id:rowId+'-line-'+(index+1),...Object.fromEntries(detailFields.map(field=>[field.key,valueFor(field,index,{date:referenceDate,year})]))};
    for(const field of detailFields.filter(item=>item.unitSource?.mode==='fixed')){const reference=detailFields.find(item=>item.key===field.unitSource.reference),options=reference?.options||[],compatible=options.filter(option=>option.data?.[field.unitSource.from]===field.unit);if(compatible.length&&!compatible.some(option=>String(option.value)===String(row[reference.key])))row[reference.key]=compatible[0].value;}
    for(const field of detailFields)for(const rule of field.backfill||[]){const option=flattenDocumentOptions(field.options||[]).find(option=>String(option.value)===String(row[field.key]));if(option?.data&&has(option.data,rule.from))row[rule.to]=copy(option.data[rule.from]);}
    return row;
  });
  const records=[{id:rowId,...header,prototypeDataSource:'demo',details:{[detailKey]:detailRows}}];
  return {version:1,source:'demo',label:'本地模拟数据',fields,detailFields,records,seed,snapshotSha256:hash(records),newRecordDetails:{[detailKey]:[]}};
}

// Row count is never document count. Only a current, singly owned source
// document can promote parsed fact rows into a record; candidates remain domains.
function ownsProvidedDocument(source,facts,pages){
 const {start,end}=facts.source||{},quote=facts.sourceQuote;
 if(!Number.isInteger(start)||!Number.isInteger(end)||source.slice(start,end)!==quote)return false;
 const mask=text=>text.replace(/[^\r\n]/g,' ');
 const definitions=documentScenarioDefinitionSource(source).replace(/<!--[\s\S]*?(?:-->|$)/gu,mask);
 if(definitions.slice(start,end)!==quote)return false;
 const inactive=/(?:^|[：:，,；;])\s*(?:历史(?:方案|设计|数据|要求)?|旧版本?|以往|以前|原先|未来|后续|将来|假设|如果|假如|倘若|若(?:需|启用|使用|选择|有|无)|仅当|仅在|仅供参考|参考(?:示例|模板)|当[^，,；;。]{1,40}时)/u;
 if(/^\s*>/u.test(quote)||inactive.test(quote)||/(?:不提供|不创建|不要|禁止|不得|无需|不需要).*(?:示例|初始|演示|模拟)?单据/u.test(quote))return false;
 const name=value=>String(value||'').trim().replace(/[【】]/gu,'').replace(/(?:详情|编辑|列表)(?:页面|页)?$/u,'');
 const titles=new Set(pages.map(page=>name(page.title)).filter(Boolean));
 const headings=[];let owner=null;
 for(const line of definitions.slice(0,start).split(/\r\n|\n|\r/u)){
  const markdown=/^ {0,3}(#{1,6})[ \t]+(.+?)[ \t]*$/u.exec(line);
  const text=(markdown?markdown[2].replace(/[ \t]+#+[ \t]*$/u,''):line.trim());
  const explicit=/^(?:页面|page|单据)[ \t]*[:：][ \t]*(.+)$/iu.exec(text);
  if(!markdown&&!explicit)continue;
  const level=markdown?markdown[1].length:0;
  while(headings.length&&headings.at(-1).level>=level)headings.pop();
  headings.push({level,inactive:inactive.test(text)});
  const label=name(explicit?explicit[1]:text.replace(/^(?:简单|复杂)单据[：:]\s*/u,''));
  const generic=/^(?:明细|表体|子表|字段|详情|列表|编辑|查询)(?:字段|列表|页面|页)?$/u.test(text);
  if(explicit||titles.has(label)||!generic&&/(?:详情|列表|编辑|查询|看板|工作台)(?:页面|页)?$/u.test(text))owner=titles.has(label);
 }
 if(headings.some(heading=>heading.inactive)||owner===false)return false;
 const named=[...quote.matchAll(/(?:初始|示例|演示|模拟)(?:的)?单据【([^】]+)】/gu),
  ...quote.matchAll(/【([^】]+)】的?(?:初始|示例|演示|模拟)(?:的)?单据/gu)];
 if(named.some(match=>!titles.has(name(match[1]))))return false;
 const counts=[...quote.matchAll(/([一二两三四五六七八九十百\d]+|多|若干)(?:张|笔|份|个)(?:(?:初始|示例|演示|模拟)(?:的)?)?(?:业务)?单据/gu)];
 if(counts.length>1||counts.some(match=>!['一','1'].includes(match[1])))throw Error('Document source data requires explicit reviewed records: multiple sample documents need explicit row ownership');
 const singular=/(?:(?:一|1)(?:张|笔|份|个)(?:(?:初始|示例|演示|模拟)(?:的)?)?(?:业务)?单据|(?:初始|示例|演示|模拟)(?:的)?单据)(?:【[^】]+】)?(?:有|包含)[一二两三四五六七八九十\d]+条/u.test(quote);
 if(!singular&&/单据/u.test(quote))throw Error('Document source data requires explicit reviewed records: sample document ownership is ambiguous');
 return singular;
}

/**
 * Fill only an omitted PC document dataset. An explicit records property,
 * including [], is caller data and is never merged with demonstration rows.
 * Table schemas continue to be reviewed plan input; this adds data, not rules.
 */
export function populateDocumentDemoRecords(plan,{referenceDate='2026-01-01',source=''}={}){
  if(plan.terminal!=='pc')return [];
  const audits=[],sourcePolicy=analyzeDocumentSource(source);
  const sourceEntities=new Set((plan.pages||[]).filter(page=>['edit','detail','flow','switch'].includes(page.kind)&&(page.config?.tabs||[]).some(tab=>tab.source&&page.config?.tables?.['detail-'+tab.key]?.columns?.length)).map(page=>page.entity));
  for(const [entityKey,entity] of Object.entries(plan.entities||{})){
    if(has(entity,'records'))continue;
    const pages=(plan.pages||[]).filter(page=>page.entity===entityKey&&['edit','detail','flow','switch'].includes(page.kind));
    const sources=new Map();
    for(const page of [...pages].sort((a,b)=>(b.kind==='edit')-(a.kind==='edit'))){
      for(const tab of page.config?.tabs||[]){
        const table=page.config?.tables?.['detail-'+tab.key];
        if(tab.source&&table?.columns?.length&&!sources.has(tab.source))sources.set(tab.source,table.columns);
      }
    }
    if(!sources.size)continue;
    if(sourcePolicy.dictionary.status==='pending'||sourcePolicy.demoFacts.status==='pending')throw Error('Document source data requires explicit reviewed records: '+(sourcePolicy.dictionary.reason||sourcePolicy.demoFacts.reason||'original source policy needs review'));
    if(['absent','forbidden'].includes(sourcePolicy.demoFacts.status)){
      entity.records=[];entity.details={...Object.fromEntries([...sources.keys()].map(key=>[key,[]])),...(entity.details||{})};
      audits.push({entity:entityKey,source:'provided-empty',reason:sourcePolicy.demoFacts.status==='forbidden'?'original requirement explicitly excludes initial demonstration data':'original requirement supplies no initial rows; omitted records remain empty',sourceQuote:sourcePolicy.demoFacts.sourceQuote,sourceLocator:copy(sourcePolicy.demoFacts.source),records:[],newRecordDetails:copy(entity.details)});
      continue;
    }
    if(sourcePolicy.demoFacts.status!=='provided')throw Error('Document source data requires explicit reviewed records: initial rows must be supplied by the original requirement');
    if(sources.size!==1||sourceEntities.size!==1)throw Error('Document source data requires explicit reviewed records: provided rows need an unambiguous detail collection');
    if(entity.lifecycle||entity.receiptLink||entity.detailTotal||[...sources.values()].some(fields=>fields.some(field=>field.formula))){
      throw Error('Document demo data needs explicit records when lifecycle, receipt linkage, or formulas are declared: '+entityKey);
    }
    const preserveCandidates=fields=>fields.map(field=>{
      const result=copy(field);
      if(['reference','period'].includes(field.control)&&!has(field,'options'))result.options=[];
      return result;
    });
    const fields=preserveCandidates(entity.fields||[]);
    const sample=ownsProvidedDocument(source,sourcePolicy.demoFacts,pages);
    const linked=Object.entries(plan.entities).some(([key,item])=>(item.fields||[]).some(field=>field.linkTarget?.relation==='foreign-key'&&(key===entityKey||field.linkTarget.entity===entityKey)));
    const pageIdentity=pages.some(page=>page.config?.identity!=null&&page.config.identity!=='id');
    if(sample&&(entity.businessKeyPolicy||linked||pageIdentity||fields.some(field=>field.key==='id')))throw Error('Document source data requires explicit reviewed records: sample internal identity cannot replace a declared business key or linked identity');
    const records=sample?[{...Object.fromEntries(fields.map(field=>[field.key,documentFieldAllowsArray(field)?[]:''])),
      id:'demo-'+hash({source:sourcePolicy.sourceSha256,entity:entityKey}).slice(0,12)+'-record-1',
      prototypeDataSource:'demo',details:{}}]:[];
    const details={},sourceAudits=[];
    for(const [sourceKey,columns] of sources){
      const dictionary=applyDocumentDemoDictionaries(source,columns,{allowDemo:false});
      const detailFields=preserveCandidates(dictionary.fields);
      const seedKey=(plan.name||'document-preview')+':'+entityKey+':'+sourceKey;
      const sourceFactRows=sourceRows(sourcePolicy,detailFields,{seed:seedKey});
      const preservedExistingDetails=has(entity.details||{},sourceKey);
      details[sourceKey]=preservedExistingDetails?copy(entity.details[sourceKey]):sample?[]:sourceFactRows;
      if(sample)records[0].details[sourceKey]=sourceFactRows;
      for(const page of pages)for(const tab of page.config?.tabs||[]){
        if(tab.source!==sourceKey)continue;
        const table=page.config?.tables?.['detail-'+tab.key];if(!table?.columns)continue;
        table.columns=table.columns.map(column=>{
          const provided=detailFields.find(field=>field.key===column.key);
          const additions={};for(const key of ['options','optionSource','backfill','unitSource','sourceRef'])if(provided&&has(provided,key)&&!has(column,key))additions[key]=copy(provided[key]);
          return {...column,...additions};
        });
      }
      sourceAudits.push({source:sourceKey,dictionaries:dictionary.applied,providedFactRowCount:sourceFactRows.length,appliedFactRowCount:sample||!preservedExistingDetails?sourceFactRows.length:0,recordRowCount:sample?sourceFactRows.length:0,preservedExistingDetails,rowCount:details[sourceKey].length,fields:detailFields.map(field=>field.key)});
    }
    entity.fields=fields;entity.records=records;
    // The internal row identity is not an invented value for the business code.
    if(sample)entity.identity='id';
    entity.details={...details,...(entity.details||{})};
    audits.push({entity:entityKey,source:'provided-demonstration',label:sample?'原文提供的示例单据':'原文提供的明细',reason:sample?'original requirement supplies one owned sample document; unspecified header fields remain empty':'original requirement supplies source detail facts without a current document owner; document records remain empty',sourceQuote:sourcePolicy.demoFacts.sourceQuote,sourceLocator:copy(sourcePolicy.demoFacts.source),snapshotSha256:hash({records,defaultDetails:entity.details}),records:copy(records),sources:sourceAudits,newRecordDetails:copy(entity.details)});
  }
  return audits;
}

/** Apply separately versioned, visibly labelled demonstration configuration only. */
export function applyDocumentDemoDictionaries(source,fields,{dictionaries=documentDemoDictionaries.dictionaries,allowDemo=true}={}){
 const result=copy(fields),policy=analyzeDocumentSource(source),configuration=applySourceConfiguration(result,policy),applied=configuration.applied;
 const text=String(source||''),plain=plainLabel;
 if(policy.dictionary.status!=='absent'||policy.demoFacts.status!=='absent'||!allowDemo)return {fields:result,applied,pending:configuration.pending,sourcePolicy:policy};
 for(const dictionary of dictionaries){
  const match=dictionary.match;
  if(!match.sourceAny.some(term=>text.includes(term))||match.sourceNone?.some(term=>text.includes(term)))continue;
  const refs=result.filter(field=>match.referenceLabels.includes(field.label)&&field.control==='reference'&&!field.reference?.multiple&&[undefined,'list'].includes(field.reference?.kind));
  const targets=result.filter(field=>match.targetLabels.includes(field.label)&&field.percentage&&['number','money'].includes(field.type));
  if(refs.length!==1||targets.length!==1)continue;
  const reference=refs[0],target=targets[0];
  if(has(reference,'options')||has(reference,'backfill'))continue;
  const mapping=dictionary.mapping;
  reference.options=copy(dictionary.entries).map(option=>{
   if(mapping.storage==='ratio'&&target.percentage.storage==='percent'&&typeof option.data?.[mapping.property]==='number')option.data[mapping.property]*=100;
   return option;
  });
  reference.optionSource={kind:'demo',label:dictionary.provenance.label+' · 非企业税务规则',dictionaryId:dictionary.id,dictionarySha256:documentDemoDictionarySha256};
  reference.sourceRef??='packages/bip-support/lib/document-demo-dictionaries.json#'+dictionary.id;
  reference.backfill=[{from:mapping.property,to:target.key,policy:mapping.policy}];
  const quantityFields=result.filter(field=>match.quantityLabels.includes(plain(field.label))&&['number','money'].includes(field.type));
  for(const field of quantityFields)if(!has(field,'unitSource'))field.unitSource={reference:reference.key,from:mapping.unitProperty,mode:field.unit?'fixed':'per-row'};
  applied.push({dictionaryId:dictionary.id,dictionarySha256:documentDemoDictionarySha256,provenance:copy(dictionary.provenance),reference:reference.key,target:target.key,quantityFields:quantityFields.map(field=>field.key),unitPolicy:'Preserve explicit field units; show any candidate-unit mismatch for review.'});
 }
 return {fields:result,applied,pending:configuration.pending,sourcePolicy:policy};
}
