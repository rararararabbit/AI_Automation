import crypto from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {verifiedRequirementInput} from './requirement-input.mjs';
import {sourceArtifactNeed as need,sourceArtifactShape as shape,currentReferenceRecord,catalogReferenceRecord,entityXmlColumns,originalSourceSpan} from './source-artifact-records.mjs';

const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const rx=value=>value.replace(/[.*+?^${}()|[\]\\]/gu,'\\$&');
const objectNames={组织:'organization',员工:'person',部门:'department'};
const empty=()=>({indices:new Set(),sourceProvenance:[],fieldProofs:[]});
export function actualReferenceFields(instance,dataset,key){
 const fields=[];
 for(const page of instance.pages||[])if(page.dataset===dataset){
  const config=page.config||{},surfaces=[['groups',(config.groups||[]).flatMap(group=>group.fields||[])],['queryFields',config.queryFields||[]],['main-table',config.tables?.['main-table']?.columns||[]]];
  for(const [surface,rows] of surfaces)for(const field of rows)if(field.key===key)fields.push({page:page.key,surface,field});
 }
 need(fields.length>0&&fields.every(row=>row.field.label===fields[0].field.label),'target field is missing or labels disagree across actual pages');return fields;
}
function fieldSourceContext(span,label,entityName,pageTitles){
 const prefix=span.text.slice(0,span.start),heading=[...prefix.matchAll(/^#{1,6}\s*页面[：:]\s*([^\r\n]+)$/gmu)].at(-1);
 need(!heading||pageTitles.includes(heading[1].trim()),'technical source belongs to another explicit business page');
 const line=span.sourceQuote,first=new RegExp('^'+rx(label)+'[：:]采用(组织|员工|部门)(树|表格)参照[。]','u').exec(line);
 if(first)return {object:objectNames[first[1]],kind:first[2]==='树'?'tree':'table',role:first[1],type:'field-definition'};
 if(line.startsWith(label+'后续 SDK 绑定的技术派生标识为 '))return {type:'sdk-derivation'};
 if(line.startsWith(label+'的原型识别列采用 '))return {type:'column-map'};
 const scope=[...prefix.matchAll(/^适用字段[：:]([^\r\n；;]+)(?:[；;].*)?$/gmu)].at(-1);
 need(scope&&scope[1]===entityName+'表头的'+label,'technical source needs its own explicit same-entity field scope');
 return {type:'field-scoped-fact'};
}
function actualProjection(rows,expected,sourceLines,xml){
 const labels=[];
 for(const {field} of rows){
  need(field.control==='reference'&&field.referenceObject===expected.object&&field.reference?.kind===expected.kind,'actual field/reference/query projection differs from original field definition');
  need(Array.isArray(field.options)&&field.options.length===0,'definition-only artifact proof cannot supply or certify candidate rows');
  shape(field.reference,expected.kind==='tree'?['kind']:['kind','columns'],'actual reference presentation');
  need(!['default','defaultValue','refCode','entityUri','backfill','autoFill','dependsOn','filters','referenceBackfill'].some(key=>Object.hasOwn(field,key)),'definition-only artifact proof cannot authorize defaults, backend binding, filters or backfill');
  if(expected.kind==='table'){
   need(Array.isArray(field.reference.columns)&&field.reference.columns.length===2,'table definition requires two declared identity columns');
   if(xml)need(isDeepStrictEqual(field.reference.columns,xml.columns),'actual column keys/titles differ from frozen entity XML');
   else{
    const keys=/识别字段采用\s*([A-Za-z][A-Za-z0-9_]*)、([A-Za-z][A-Za-z0-9_]*)[。]/u.exec(sourceLines.join('\n'));
    const titles=/原型中文显示标题映射为([^，。；;\n]+)、([^，。；;\n]+)[，。]/u.exec(sourceLines.join('\n'));
    need(keys&&titles&&isDeepStrictEqual(field.reference.columns,[{key:keys[1],label:titles[1]},{key:keys[2],label:titles[2]}]),'table column mapping lacks exact same-field original key/title evidence');
   }
   labels.push(field.reference.columns);
  }
 }
 return {object:expected.object,kind:expected.kind,columns:labels[0]||null,candidateRows:0,consumers:rows.map(({page,surface,field})=>({page,surface,field:field.key}))};
}
function sdkDerivation(line,label,current){
 const pattern=new RegExp('^'+rx(label)+'后续 SDK 绑定的技术派生标识为 ([A-Za-z0-9_.-]+)[：:]旧 ([A-Za-z0-9_.-]+) 的实际描述明确对应新参照 ([A-Za-z0-9_.-]+)[；;]','u'),m=pattern.exec(line);
 if(!m)return false;
 const latest=current[0],old=current.find(row=>row.definition.code.split('.').at(-1)===m[2]);
 need(m[1]===latest.definition.code&&m[3]===latest.definition.code.split('.').at(-1)&&old&&old!==latest,'SDK derivation must preserve exact old/new reference identities');
 need(typeof old.record.description==='string'&&new RegExp('对应新参照为[：:][^。\r\n]*[（(]'+rx(m[3])+'[）)]','u').test(old.record.description),'old query description does not establish this new-reference correspondence');return m[0].slice(0,-1);
}
function classify(row,proof,context){
 const quote=row.sourceQuote,primary=proof.current[0].definition,catalog=proof.catalog.definition,same=(code,uri,kind,attr)=>code===primary.code&&uri===primary.entityUri&&kind.toLowerCase()===primary.kind&&(attr===undefined||attr===primary.sourceattr);
 let m;
 if((m=/^entityUri=([A-Za-z0-9_.-]+)$/u.exec(quote)))return m[1]===primary.entityUri?'TECHNICAL_SOURCE_FACT':null;
 if((m=/^(?:结构\s+|ctpltype=)(Tree|Table)$/iu.exec(quote)))return m[1].toLowerCase()===primary.kind?'TECHNICAL_SOURCE_FACT':null;
 if((m=/^sourceattr=([A-Za-z0-9_|]+)$/u.exec(quote)))return m[1]===primary.sourceattr?'TECHNICAL_SOURCE_FACT':null;
 if((m=/^工具事实[：:]当前已核默认 refCode=([A-Za-z0-9_.-]+)$/u.exec(quote)))return catalog.default&&m[1]===primary.code?'TECHNICAL_SOURCE_FACT':null;
 if((m=/^官方(组织|员工|部门)默认推荐和当前精确定义对应\s+([A-Za-z0-9_.-]+)、([A-Za-z0-9_.-]+)、(Tree|Table)、sourceattr=([A-Za-z0-9_|]+)$/iu.exec(quote)))return objectNames[m[1]]===proof.expected.object&&catalog.default&&same(m[2],m[3],m[4],m[5])?'TECHNICAL_SOURCE_FACT':null;
 if((m=/^官方(组织|员工|部门)?默认推荐\s+([A-Za-z0-9_.-]+)\s+在当前环境精确命中\s+([A-Za-z0-9_.-]+)(?:、(Tree|Table)、sourceattr=([A-Za-z0-9_|]+))?$/iu.exec(quote)))return (!m[1]||objectNames[m[1]]===proof.expected.object)&&catalog.default&&same(m[2],m[3],m[4]||primary.kind,m[5])?'TECHNICAL_SOURCE_FACT':null;
 if((m=/^两条当前([^。；;]+)定义共同为\s+([A-Za-z0-9_.-]+)、(Tree|Table)、sourceattr=([A-Za-z0-9_|]+)$/iu.exec(quote)))return m[1]===proof.label&&proof.current.length===2&&proof.current.every(row=>row.definition.entityUri===m[2]&&row.definition.kind===m[3].toLowerCase()&&row.definition.sourceattr===m[4])?'TECHNICAL_SOURCE_FACT':null;
 if(/^技术标识来自(?:工具查询|实际查询结果)$/u.test(quote))return 'SOURCE_PROVENANCE';
 if(quote==='并非向用户索取或用户指定的编码')return 'SOURCE_NONINFERENCE';
 if(context.type==='sdk-derivation'&&context.sdkVerified){
  const clause=context.sdkClause;
  if(row.start===clause.start&&row.end===clause.start+clause.sourceQuote.length&&quote===clause.sourceQuote)return 'TECHNICAL_SOURCE_FACT';
  if(quote==='新条目已在当前环境精确命中且官方推荐目录包含该条目')return 'TECHNICAL_SOURCE_FACT';
  if(quote==='不将它写成用户亲选编码、default=true 或旧项已经停用')return 'SOURCE_NONINFERENCE';
 }
 return null;
}

/** This proof binds frozen technical facts to actual same-field presentation.
 * It never supplies selectable data, remote connectivity, user choice or approval. */
export function verifyReferenceArtifactOwnership({source,inputContext,bindings,occurrences=[],contract,instance}={}){
 if(bindings===undefined)return empty();need(Array.isArray(bindings)&&bindings.length>0,'referenceArtifacts must contain explicit bindings');
 const inputProof=verifiedRequirementInput(inputContext,source);
 need(contract?.terminal==='pc'&&instance?.terminal==='pc'&&Array.isArray(contract.pages)&&contract.pages.length===instance.pages?.length&&instance.pages.every(page=>isDeepStrictEqual(contract.pages.find(row=>row.key===page.key)?.definition,page)),'actual page definitions differ from the contract');
 const result=empty(),seen=new Set();
 for(const binding of bindings){
  shape(binding,['dataset','field','sources','current','catalog','entityXmlSha256'],'reference artifact binding');
  need(typeof binding.dataset==='string'&&typeof binding.field==='string'&&!seen.has(binding.dataset+'.'+binding.field),'reference target is absent or duplicated');seen.add(binding.dataset+'.'+binding.field);
  const entity=instance.businessObjects?.[binding.dataset];need(entity&&typeof entity.name==='string'&&entity.fields?.[binding.field]?.type==='quote','actual business entity/reference-field metadata is missing');
  const rows=actualReferenceFields(instance,binding.dataset,binding.field),label=rows[0].field.label;
  need(Array.isArray(binding.sources)&&binding.sources.length>0,'same-field original source lines are required');
  const spans=binding.sources.map(item=>originalSourceSpan(inputContext,source,item)),contexts=spans.map(span=>fieldSourceContext(span,label,entity.name,instance.pages.filter(page=>page.dataset===binding.dataset).map(page=>page.title)));
  const definitions=contexts.filter(row=>row.type==='field-definition');need(definitions.length>0&&definitions.every(row=>row.kind===definitions[0].kind&&row.object===definitions[0].object),'reference definition is absent or inconsistent');const expected=definitions[0];
  need(Object.keys(instance.businessObjects).length===1,'an unqualified field definition cannot select among multiple business entities');
  need(Array.isArray(binding.current)&&binding.current.length>0&&binding.current.length<=2,'one current definition or an explicit old/new pair is required');
  const current=binding.current.map(locator=>currentReferenceRecord(inputContext,source,locator)),catalog=catalogReferenceRecord(inputContext,source,binding.catalog),primary=current[0].definition;
  need(new Set(current.map(row=>row.definition.code)).size===current.length&&current.every(row=>row.definition.kind===expected.kind&&row.definition.entityUri===primary.entityUri),'current definition identities disagree');
  need(catalog.definition.code===primary.code&&catalog.definition.entityUri===primary.entityUri&&catalog.definition.kind===primary.kind,'catalog record belongs to another current definition');
  need(spans.some(span=>span.sourceQuote.includes(primary.code))&&spans.some(span=>span.sourceQuote.includes(primary.entityUri)),'same-field original lines must explicitly identify the technical code and entity URI');
  const xml=binding.entityXmlSha256?entityXmlColumns(inputContext,source,binding.entityXmlSha256):null;if(xml)need(xml.entityUri===primary.entityUri,'entity XML belongs to another reference object');
  const projection=actualProjection(rows,expected,spans.map(span=>span.sourceQuote),xml);
  if(primary.sourceattr&&projection.columns)need(projection.columns.map(row=>row.key).join('|')===primary.sourceattr,'source attributes differ from actual identity columns');
  contexts.forEach((context,index)=>{if(context.type==='sdk-derivation'){
   const span=spans[index],quote=sdkDerivation(span.sourceQuote,label,current);context.sdkVerified=Boolean(quote);
   if(quote)context.sdkClause={start:span.base+span.start,sourceQuote:quote};
  }});
  const proof={label,expected,current,catalog};
  for(const [index,row] of occurrences.entries()){
   need(Number.isSafeInteger(row.start)&&Number.isSafeInteger(row.end)&&source.slice(row.start,row.end)===row.sourceQuote,'reference fact ownership needs exact source occurrences');
   const at=spans.findIndex(span=>row.start>=span.base+span.start&&row.end<=span.base+span.end);if(at<0)continue;
   const classification=classify(row,proof,contexts[at]);if(!classification)continue;
   result.indices.add(index);result.sourceProvenance.push({...row,classification,rule:'same-field-frozen-reference-fact/v1',sourceSha256:sha(source),manifestSha256:inputProof.manifestSha256,
    documentSha256:spans[at].document.documentSha256,target:{dataset:binding.dataset,field:binding.field,label},current:binding.current,catalog:binding.catalog,
    ...(xml?{entityXml:{sha256:xml.artifact.sha256,xpaths:xml.xpaths}}:{}),projection,scope:'REFERENCE_DEFINITION_PROJECTION_ONLY',remoteQuery:'NOT_RUN',candidateSelection:'NOT_COVERED',userChoice:'NOT_ASSERTED'});
  }
  result.fieldProofs.push({dataset:binding.dataset,field:binding.field,label,projection,current:binding.current,catalog:binding.catalog});
 }
 verifiedRequirementInput(inputContext,source);return result;
}
