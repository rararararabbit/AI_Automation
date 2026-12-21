import crypto from 'node:crypto';
import {documentListReferenceDeclarations,suppliedListDomain} from './document-reference-objects.mjs';
import {documentScenarioDefinitionSource,analyzeDocumentReferenceScenario} from './document-reference-scenarios.mjs';
import { inferFieldSemantics, explicitDocumentControl, isGenericDocumentReferenceDeclaration, DOCUMENT_INPUT_TYPES, resolveDocumentInputType, validateDocumentFieldConfig, documentOperationIntent } from './document-field-semantics.mjs';

const copy = value => structuredClone(value);
const sheetHash=value=>crypto.createHash('sha256').update(value).digest('hex');
const sheetUnique=values=>[...new Set(values)];
export const worksheetSemantic=(key,label)=>key==='amount'||/费用|金额|收入/u.test(label)?'amount':key==='quantity'||/数量|用量/u.test(label)?'quantity':key==='period'||/所属期间|年月/u.test(label)?'period':key==='date'?'date':'text';
export function decimalRoundTrips(text,value){
 const normalized=input=>{
  const m=/^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/iu.exec(input);if(!m)return null;
  let digits=(m[2]+(m[3]||'')).replace(/^0+/u,''),power=Number(m[4]||0)-(m[3]||'').length;
  if(!digits)return '0';while(digits.endsWith('0')){digits=digits.slice(0,-1);power++;}
  return (m[1]==='-'?'-':'')+digits+'e'+power;
 };
 return Number.isFinite(value)&&(!Number.isInteger(value)||Number.isSafeInteger(value))&&normalized(text)===normalized(String(value));
}
export function bindWorksheetFacts(parsed,source,declared=[],{groupRows=false}={}){
 const books=parsed?.documents?.filter(doc=>doc.kind==='xlsx')||[];
 if(!books.length)return null;
 const request=parsed.documents.filter(doc=>doc.kind==='text'||doc.kind==='html').map(doc=>doc.normalizedText).join('\n');
 const names=sheetUnique([...request.matchAll(/工作表\s*[“「"]([^”」"\n]+)[”」"]/gu)].map(match=>match[1]));
 const rows=parsed.facts.filter(row=>row.source?.kind==='xlsx');
 if(!names.length&&!rows.length)return null;
 const reject=message=>({error:message});
 if(parsed.normalizedText!==source||parsed.normalizedTextSha256!==sheetHash(source)||parsed.status==='ERROR'||parsed.conflicts?.some(item=>item.status==='pending'))return reject('工作簿与本次规范化输入不一致或含未裁决冲突。');
 const tables=books.flatMap(book=>book.tables).filter(table=>names.length?names.includes(table.label):rows.some(row=>row.source.documentSha256===table.source.documentSha256&&row.source.sheet===table.label));
 if(names.length>1||tables.length!==1)return reject('需要唯一的工作簿及工作表，不能自动合并或选择同名表。');
 const table=tables[0],header=table.rows.find(row=>row.some(cell=>cell.text?.trim()));
 const facts=rows.filter(row=>row.source.documentSha256===table.source.documentSha256&&row.source.sheet===table.label);
 if(table.state!=='visible'||!header?.length||!facts.length||table.merges?.length||table.hiddenRows?.length||table.columns?.some(column=>column.hidden))return reject('工作表缺少可定位的数据行，或含合并／隐藏单元格，需确认范围。');
 const labels=header.map(cell=>cell.text.trim());
 if(labels.some(label=>!label)||new Set(labels).size!==labels.length||header.some(cell=>cell.formula||cell.valueStatus!=='value'))return reject('工作表表头缺失、重复或不是明确的列名。');
 if(declared.length&&(declared.length!==labels.length||!labels.every(label=>declared.some(field=>field.label===label))))return reject('所声明的数据集字段与工作表表头不一致。');
 const detail=facts.filter(row=>row.rowKind==='detail');
 if(!detail.length||detail.some(row=>row.status!=='extracted'||row.values.length!==labels.length||row.values.some((cell,index)=>cell.name!==labels[index]||!cell.eligible||cell.formula!=null||cell.source?.sheet!==table.label||cell.source.documentSha256!==table.source.documentSha256)))return reject('明细行有未解析、公式或不能绑定到原列的值，未采用部分数据。');
 const fields=[];
 for(const [index,label] of labels.entries()){
  const values=detail.map(row=>row.values[index]).filter(cell=>cell.value!=null&&cell.value!=='');
  const types=sheetUnique(values.map(cell=>typeof cell.value)),spec=declared.find(field=>field.label===label);
  if(types.length!==1||!['string','number'].includes(types[0])||types[0]==='number'&&values.some(cell=>!decimalRoundTrips(String(cell.raw),cell.value)))return reject('列类型缺失、混合或数值精度不受支持：'+label);
  const type=types[0]==='number'?'number':'text',key=spec?.key||'col_'+sheetHash(label).slice(0,16);
  if(spec&&spec.type!==type)return reject('声明类型与单元格类型不一致：'+label);
  const semantic=worksheetSemantic(key,label);
  fields.push({key,label,type,scope:'detail',semantic,source:copy(header[index].source),sourceQuote:label,...(semantic==='amount'&&/以元为单位|单位为元|[（(]元[）)]/u.test(request)?{unit:'元'}:{})});
 }
 const identity=fields.find(field=>request.includes('以'+field.label+'区分'));
 const records=detail.map(row=>Object.fromEntries([['id',row.id],...fields.map((field,index)=>[field.key,row.values[index].value])]));
 if(identity&&(records.some(row=>row[identity.key]==null||row[identity.key]==='')||!groupRows&&new Set(records.map(row=>row[identity.key])).size!==records.length))return reject('声明的单据标识缺失或重复，不能按明细行代替业务笔数。');
 return {fields,request,records,identity:identity?.key,recordSources:detail.map(row=>({...copy(row.source),dataMode:row.dataMode,valueSources:row.values.map(cell=>({source:copy(cell.source),evidenceId:cell.evidenceId}))})),source:copy(table.source),origin:detail.every(row=>row.dataMode==='demo')?'simulated':'provided'};
}
const templates = { edit:'DetailPageTinperTemplateEdit', detail:'DetailPageTinperTemplate', list:'StandardListTinperTemplate' };

export function worksheetOwnership(source,parsed,instance,occurrences){
 if(!parsed?.facts?.some(row=>row.source?.kind==='xlsx')||!occurrences?.length)return null;
 const pages=instance?.pages||[],edit=pages.find(page=>page.template===templates.edit);
 const board=pages.length===1&&pages[0].config?.dashboard;
 if(!board&&(!edit||pages.some(page=>page.dataset!==edit.dataset||!Object.values(templates).includes(page.template))))return null;
 const sheet=bindWorksheetFacts(parsed,source,[],{groupRows:!!edit});
 if(!sheet?.fields)return null;
 const records=instance.datasets?.[(edit||pages[0]).dataset]?.records;
 const mismatch=detail=>{throw Error('WORKSHEET_SOURCE_MISMATCH: '+detail);};
 if(!Array.isArray(records))mismatch('缺少当前实例记录');
 const expected=sheet.records.map(row=>sheet.fields.map(field=>row[field.key]));
 let actual;
 if(board){
  const schema=board.sources?.[pages[0].dataset];
  const columns=(board.views||[]).flatMap(view=>view.blocks.flatMap(block=>block.columns||[]));
  const keys=sheet.fields.map(field=>{
   const labels=sheetUnique(columns.filter(column=>column.label===field.label).map(column=>column.key));
   const key=Object.hasOwn(schema||{},field.key)?field.key:labels.length===1?labels[0]:null;
   if(!key||schema?.[key]!==field.type||columns.some(column=>column.key===key&&column.label!==field.label))mismatch('缺少或更改了来源列：'+field.label);
   return key;
  });
  if(new Set(keys).size!==keys.length)mismatch('多个来源列绑定到同一字段');
  actual=records.map(row=>keys.map(key=>row[key]));
 }else{
  const {groups,tabs,tables,identity}=edit.config;
  if(!sheet.identity||tabs?.length!==1)return null;
  const header=(groups||[]).flatMap(group=>group.fields||[]),columns=tables?.['detail-'+tabs[0].key]?.columns||[];
  const bindings=sheet.fields.map(field=>{
   const owners=[...header,...columns].filter(item=>item.label===field.label);
   if(owners.length!==1)mismatch('字段未唯一绑定：'+field.label);
   const item=owners[0];
   if((field.type==='number')!==['number','money'].includes(item.type))mismatch('字段类型不一致：'+field.label);
   return {key:item.key,header:header.includes(item)};
  });
  if(bindings[sheet.fields.findIndex(field=>field.key===sheet.identity)].key!==identity)mismatch('单据标识与工作表不同');
  if(new Set(records.map(row=>row[identity])).size!==records.length)mismatch('实例中单据标识重复');
  actual=records.flatMap(row=>{
   const lines=row.details?.[tabs[0].source];if(!Array.isArray(lines)||!lines.length)mismatch('缺少单据明细');
   return lines.map(line=>bindings.map(field=>(field.header?row:line)[field.key]));
  });
 }
 const signature=row=>JSON.stringify(row.map(value=>[typeof value,value]));
 const originals=expected.map(signature).sort(),delivered=actual.map(signature).sort();
 if(originals.length!==delivered.length||originals.some((value,index)=>value!==delivered[index]))mismatch('实例行、列值或重复次数与所选工作表不一致');
 const valueIds=new Set(sheet.recordSources.flatMap(row=>row.valueSources.map(cell=>cell.evidenceId)));
 const headers=new Set(sheet.fields.map(field=>field.source.address)),docs=new Map(parsed.documents.map(doc=>[doc.inputId,doc]));
 const spans=[];
 for(const item of parsed.sourceMap){
  const locator=item.source,text=source.slice(item.start,item.end),doc=docs.get(locator.inputId);
  if(!doc||doc.documentSha256!==locator.documentSha256)continue;
  const selected=locator.documentSha256===sheet.source.documentSha256&&locator.sheet===sheet.source.sheet;
  if(selected&&item.evidenceId&&(valueIds.has(item.evidenceId)||headers.has(locator.address)))spans.push(item);
  else if(!item.evidenceId&&(!/[\r\n】]/u.test(doc.name)&&text==='\n【来源：'+doc.name+'】\n'||selected&&!/[\r\n】]/u.test(locator.sheet)&&text==='\n【工作表：'+locator.sheet+'】\n'))spans.push(item);
 }
 let cursor=0;
 const owned=new Set();
 for(const [index,row] of occurrences.entries()){
  while(cursor<spans.length&&spans[cursor].end<=row.start)cursor++;
  const span=spans[cursor];if(span&&row.start>=span.start&&row.end<=span.end)owned.add(index);
 }
 return {owned,summary:{worksheet:sheet.source.sheet,documentSha256:sheet.source.documentSha256,rows:expected.length,columns:sheet.fields.length,ownedOccurrences:owned.size}};
}
const types = DOCUMENT_INPUT_TYPES;

function pending(field, property, reason, evidence) {
  field.review = 'NEEDS_CONFIRMATION';
  field.pendingProperties.push({ property, reason, ...(evidence ? { evidence:copy(evidence) } : {}) });
}
function clearInferred(field, property) {
  for (const key of property === 'selectionMode' ? ['control','reference','referenceObject','temporal','selectionMode'] :
    property === 'type' ? ['control','reference','referenceObject','temporal','proposedType','precision','percentage'] : [property]) delete field[key];
  if (property === 'selectionMode' || property === 'type') field.proposedType = 'unresolved';
}
function fieldSuggestion(item, manifestFile, normalizedText, terminal, parsedInput) {
  const scope = item.scope.section;
  if (!['header','detail'].includes(scope)) return null;
  const prose = item.source?.kind === 'prose-field-list';
  const declaration = prose && typeof item.sourceQuote === 'string' ? item.sourceQuote : item.name;
  const field = inferFieldSemantics(declaration, { scope, source:normalizedText, terminal });
  const sourceObject = field.referenceObject;
  const inferredPending = (field.pendingProperties || []).map(property => ({ property, reason:field.basis }));
  field.key = item.runtimeKey || field.key;
  if (scope === 'detail') field.collection = item.scope.table;
  Object.assign(field, { source:copy(item.source), sourceQuote:item.source?.kind==='markdown-field-table'?item.sourceQuote:declaration, sourceRef:(manifestFile || 'parsed-input') + '#' + item.id,
    inputFieldId:item.id, inputObject:item.scope.object, propertySources:copy(item.properties), pendingProperties:inferredPending });
  // All alternatives stay in propertySources; only explicitly resolved supported values override inference.
  const priority = {type:0, reference:1, temporal:1, selectionMode:2, options:3, precision:4};
  const properties = Object.entries(item.properties).sort(([a],[b]) => (priority[a] ?? 4) - (priority[b] ?? 4) || a.localeCompare(b));
  for (const [property, evidence] of properties) {
    if (property === 'name') continue;
    if (evidence.status === 'pending') {
      clearInferred(field, property);
      if(property==='options'&&evidence.decision?.kind==='invalid-structured-options'){field.options=[];delete field.optionSource;}
      pending(field, property, '输入来源对该属性存在未裁决冲突', evidence);
      continue;
    }
    const value = evidence.value;
    if (property === 'type') {
      const {declared,type}=resolveDocumentInputType(value);
      if(declared){
        if(declared.control==='reference'&&isGenericDocumentReferenceDeclaration(value)&&field.reference){
          const multiple=/单选|多选|multiple/iu.test(value)?declared.reference.multiple:field.reference.multiple;
          declared.reference={...copy(field.reference),...(multiple!=null?{multiple}:{})};
        }
        delete field.control;delete field.reference;delete field.referenceObject;delete field.temporal;delete field.precision;delete field.percentage;
        Object.assign(field,declared);if(declared.control==='reference'&&!declared.referenceObject&&sourceObject)field.referenceObject=sourceObject;continue;
      }
      if (!type) { clearInferred(field, property); pending(field, property, '尚未支持来源声明的字段类型：' + value, evidence); continue; }
      field.proposedType = type;
      if (!['number','money'].includes(type)) { delete field.precision; delete field.percentage; }
      if (['参照','reference'].includes(value)) {field.control = 'reference';delete field.temporal;}
      else if (value === '期间') {if(field.control!=='period'){delete field.control;field.proposedType='text';}delete field.reference;delete field.referenceObject;delete field.temporal;}
      else {delete field.control;delete field.reference;delete field.referenceObject;delete field.temporal;}
    } else if (property === 'selectionMode') {
      field.selectionMode = value;
      if (['single','multiple'].includes(value)) { field.proposedType = 'select'; field.control = 'reference';field.reference={kind:'list',...field.reference,multiple:value==='multiple'}; }
      else { clearInferred(field, property); pending(field, property, '未知选择方式', evidence); }
    } else if (property === 'reference' || property === 'temporal') {
      if(value&&typeof value==='object'&&!Array.isArray(value)){
        field[property]=copy(value);field.control=property;field.proposedType=property==='reference'?'select':'text';
        if(property==='temporal'){delete field.reference;delete field.referenceObject;}else delete field.temporal;
      }else pending(field,property,'控件配置必须为明确的对象',evidence);
    } else if (property === 'required') {
      if (typeof value === 'boolean') field.required = value;
      else pending(field, property, '必填声明不是明确的是或否', evidence);
    } else if (property === 'precision') {
      if (Number.isInteger(value) && value >= 0 && value <= 12 && ['number','money'].includes(field.proposedType)) field.precision = value;
      else { delete field.precision; pending(field, property, '精度与字段类型不匹配或超出支持范围', evidence); }
    } else if (property === 'unit') field.unit = value;
    else if (property === 'options') {
      if (Array.isArray(value)) {
        field.options = value.map(option => typeof option === 'object' ? copy(option) : { value:String(option), label:String(option) });
        const sources=(evidence.sources||[]).map(item=>({source:copy(item.source),evidenceId:item.evidenceId,sourceQuoteSha256:typeof item.quote==='string'?crypto.createHash('sha256').update(item.quote).digest('hex'):undefined}));
        field.optionSource = { kind:'provided', label:'需求原格显式选项', ...(sources.length?{sources,sourceRef:(manifestFile||'parsed-input')+'#'+item.id+'.properties.options'}:{}) };
      } else pending(field, property, '选项格式尚未解析', evidence);
    } else if (property === 'default') field.default = copy(value);
    else pending(field, property, '已提取规则，需要业务映射后才能执行', evidence);
  }
  // Processing order cannot re-introduce a control hidden by a conflict.
  for (const [property, evidence] of Object.entries(item.properties)) {
    if (evidence.status === 'pending') {clearInferred(field, property);if(property==='options'&&evidence.decision?.kind==='invalid-structured-options'){field.options=[];delete field.optionSource;}}
  }
  const explicitType = item.properties.type, explicitSelection = item.properties.selectionMode;
  if (explicitType?.status === 'confirmed' && explicitSelection?.status === 'confirmed' &&
      (Object.hasOwn(types,explicitType.value) && types[explicitType.value] !== 'select'||explicitDocumentControl(explicitType.value)?.control==='temporal')) {
    clearInferred(field,'selectionMode');
    pending(field,'selectionMode','选择方式与来源显式字段类型不兼容',{type:explicitType,selectionMode:explicitSelection});
  }
  // Different source properties can disagree even when each property itself has
  // one confirmed value. A generic tree type has no explicit selection count;
  // an explicit single/multiple declaration must not be overwritten by order.
  const selectionDeclarations=[];
  if(explicitType?.status==='confirmed'&&explicitDocumentControl(explicitType.value)?.control==='reference'&&/多选|单选|multiple|single/iu.test(explicitType.value))selectionDeclarations.push({property:'type',multiple:/多选|multiple/iu.test(explicitType.value),evidence:explicitType});
  const explicitReference=item.properties.reference;
  if(explicitReference?.status==='confirmed'&&typeof explicitReference.value?.multiple==='boolean')selectionDeclarations.push({property:'reference',multiple:explicitReference.value.multiple,evidence:explicitReference});
  if(explicitSelection?.status==='confirmed'&&['single','multiple'].includes(explicitSelection.value))selectionDeclarations.push({property:'selectionMode',multiple:explicitSelection.value==='multiple',evidence:explicitSelection});
  if(new Set(selectionDeclarations.map(item=>item.multiple)).size>1){
    clearInferred(field,'selectionMode');
    pending(field,'selectionMode','来源的显式单选/多选声明互相矛盾，必须裁决后再映射',{declarations:selectionDeclarations});
  }
  const typeObject=explicitType?.status==='confirmed'?explicitDocumentControl(explicitType.value)?.referenceObject:null;
  if(sourceObject&&typeObject&&sourceObject!==typeObject){
    clearInferred(field,'type');
    pending(field,'type','字段原文与类型属性声明了不同参照对象，必须裁决后再映射',{sourceQuote:declaration,type:explicitType});
  }
  if(terminal!=='mobile'){
    const analysis=analyzeDocumentReferenceScenario(field,{source:normalizedText,scope,parsedInput});
    field.pendingProperties=field.pendingProperties.filter(item=>item.property!=='referenceScenario');
    if(analysis.declaredControl){
      for(const key of ['control','reference','referenceObject','referenceScenario','temporal'])delete field[key];
      Object.assign(field,analysis.field);
    }else if(analysis.status!=='NOT_REFERENCE'){
      field.referenceScenario=analysis.scenario;
      const explicitKind=item.properties.reference?.status==='confirmed'&&item.properties.reference.value?.kind;
      if(explicitKind&&analysis.reference?.kind&&explicitKind!==analysis.reference.kind)pending(field,'referenceScenario','原文字段场景与结构化参照类型冲突，保留两份来源待裁决',item.properties.reference);
      else if(analysis.reference&&Object.keys(analysis.reference).length)field.reference=copy(analysis.reference);
      if(analysis.referenceObject)field.referenceObject=analysis.referenceObject;
      if(analysis.status==='NEEDS_REVIEW')for(const issue of analysis.pending)pending(field,'referenceScenario',issue.message);
    }else delete field.referenceScenario;
  }
  if(field.reference||field.temporal||field.options){
    try{validateDocumentFieldConfig({...field,type:field.proposedType,...(field.control==='reference'?{options:field.options||[]}:{} )});}
    catch(error){pending(field,field.control||'options',error.message);}
  }
  if (field.pendingProperties.length) field.review = 'NEEDS_CONFIRMATION';
  return field;
}

function originalIntent(parsed) {
  return parsed.documents.flatMap(doc => ['text','html'].includes(doc.kind) ? [doc.normalizedText] :
    doc.kind === 'docx' ? doc.extractions.filter(e => e.category === 'paragraph').map(e => e.text) : []).join('\n');
}
function pageChoice(page, parsed, fields) {
  const text = originalIntent(parsed);
  // Use the same operation-intent rules as suggestDocumentFields so a merged
  // verification prompt (只读副本 / 旧证据只读保留 / 不要误判只读 / 误判成只读详情页)
  // cannot override an explicit editable form. Genuine read-only pages still
  // resolve as detail.
  const intent = documentOperationIntent(text,{declaredFields:parsed.fields});
  if (intent.readonly) return { kind:'detail', explicit:true };
  if (/查询|台账|列表/u.test(text) && !intent.editing) return { kind:'list', explicit:true };
  if (intent.editing) return { kind:'edit', explicit:true };
  if (['edit','detail','list'].includes(page.kind)) return { kind:page.kind, explicit:true };
  // A field table confirms a draft document's structure; operations remain a visible review item.
  return { kind:fields.some(f => f.scope === 'header') && fields.some(f => f.scope === 'detail') ? 'edit' : 'unresolved', explicit:false };
}
function documentFields(fields, page, choice) {
  const details = [];
  for (const f of fields.filter(f => f.scope === 'detail')) {
    let table = details.find(t => t.key === f.collection);
    if (!table) { table = { key:f.collection, label:f.collection === 'lines' ? '明细' : f.collection, fields:[] }; details.push(table); }
    table.fields.push(f);
  }
  const pendingItems = fields.flatMap(f => f.pendingProperties.map(p => ({ key:f.key, label:f.label, scope:f.scope, ...p })));
  for (const f of fields) if (f.review === 'NEEDS_CONFIRMATION' && !f.pendingProperties.length)
    pendingItems.push({ key:f.key, label:f.label, scope:f.scope, reason:f.basis });
  if (!choice.explicit) pendingItems.push({ property:'page.kind', reason:'字段表确认了结构，页面操作意图尚未明确；当前页型只是候选' });
  return { version:1, title:page.title, kind:choice.kind, basis:'Office 原格字段结构与逐属性证据',
    fields, header:fields.filter(f => f.scope === 'header'), details, pending:pendingItems,
    constraints:{ inferredRequired:false, inferredUnique:false, inferredAutoNumber:false, inferredFormula:false } };
}

// Only parser-owned structural markers may lose title precedence. The exact
// normalized text and all physical-cell evidence remain unchanged.
function attachOfficeTitle(page,parsed,metadata,documentPageCount){
  const source=parsed.normalizedText||'',pageQuote=page.sourceQuote?.trim();
  const start=pageQuote?source.indexOf(pageQuote):-1;
  // A same-text marker elsewhere cannot establish this page title's ownership.
  if(start<0||source.indexOf(pageQuote,start+pageQuote.length)!==-1)return;
  const end=start+pageQuote.length;
  const provenance=(parsed.sourceMap||[]).filter(item=>item.start>=start&&item.end<=end);
  const markers=provenance.filter(item=>item.evidenceId===null&&item.source?.kind==='docx'&&
    Number.isInteger(item.source.table)&&item.source.row==null&&
    source.slice(item.start,item.end).trim()==='【'+page.title+'】');
  if(!markers.length)return;
  const headingTitle=value=>{
    const heading=value.trim().replace(/^#+\s*(?:页面|page)?\s*[:：]?\s*/iu,'').trim();
    return heading.match(/^[【\[]([^】\]\r\n]+)[】\]]$/u)?.[1]?.trim()||heading;
  };
  // Merged input adds 来源 wrappers. Preserve an actual original paragraph or
  // text line before the marker, including an exactly same-named business title.
  const firstMarker=Math.min(...markers.map(item=>item.start));
  const originalLine=item=>item.source?.table==null&&(
    ['docx','html'].includes(item.source?.kind)&&Number.isInteger(item.source.paragraph)||
    item.source?.kind==='text'&&Number.isInteger(item.source.start)&&Number.isInteger(item.source.end)&&item.source.end>item.source.start);
  if(provenance.some(item=>typeof item.evidenceId==='string'&&originalLine(item)&&item.start<firstMarker&&
    headingTitle(source.slice(item.start,item.end))===page.title))return;
  const doc=parsed.documents.length===1&&parsed.documents[0].kind==='docx'?parsed.documents[0]:null;
  const paragraph=doc?.extractions?.find(item=>item.category==='paragraph'&&item.text?.trim());
  const quote=paragraph?.text?.trim();
  const title=quote?headingTitle(quote):null;
  // This is the existing first-line recommendation fallback, but only when its
  // whole line is owned by one actual original paragraph, not a generated wrapper.
  const firstLine=page.sourceQuote?.trim().split(/\r?\n/u)[0]?.trim();
  if(documentPageCount===1&&quote&&firstLine===quote&&title&&title.length<=60&&
    !/[。！？!?；;\r\n]/u.test(title)&&!/^(?:表头|表体|主表|子表|明细)$/u.test(title)){
    if(title!==page.title){
      (metadata.titleCorrections??=[]).push({page:page.suggestedKey||page.key,from:page.title,to:title,
        sourceQuote:quote,evidenceId:paragraph.evidenceId,source:copy(paragraph.source)});
      page.title=title;
    }
    return;
  }
  const marker=page.title;page.title='';
  metadata.pending.push({page:page.suggestedKey||page.key,property:'page.title',
    reason:'推荐标题只来自生成的 Office 表序号；原文标题无法唯一定位，须保留多文档或页面范围歧义',generatedMarker:marker});
  page.ambiguity=[...(page.ambiguity||[]),'Office 生成的表序号不是业务标题，须从原文核对标题'];
}

/** Attach parsed evidence to the normal recommendation without approving semantic review. */
export function attachParsedRequirement(recommendation, parsed, { manifestFile, normalizedFile } = {}) {
  if (parsed?.schemaVersion !== 1 || !Array.isArray(parsed.fields) || !Array.isArray(parsed.documents)) throw new Error('Unsupported parsed requirement schema');
  const out = copy(recommendation);
  if (!Array.isArray(out.pages)) throw new Error('Recommendation pages are missing');
  const metadata = { version:1, parserVersion:parsed.parserVersion, status:parsed.status, manifestFile, normalizedFile,
    normalizedTextSha256:parsed.normalizedTextSha256,
    documents:parsed.documents.map(({inputId,path,name,kind,documentSha256,normalizedTextSha256}) =>
      ({inputId,path,name,kind,documentSha256,normalizedTextSha256})),
    fieldIds:parsed.fields.map(f => f.id), conflicts:copy(parsed.conflicts), issues:copy(parsed.issues),
    metrics:copy(parsed.metrics), facts:copy(parsed.facts), dictionaries:copy(parsed.dictionaries || []),
    pending:[], boundary:copy(parsed.boundary) };
  out.inputPlanning = metadata;
  if (parsed.status === 'ERROR') {
    out.status = 'NEEDS_SEMANTIC_REVIEW';
    metadata.pending.push({ reason:'Office 输入解析失败，不能物化未解析内容', issues:copy(parsed.issues) });
    return out;
  }
  if (!parsed.fields.length) {
    if (parsed.status === 'NEEDS_REVIEW') out.status = 'NEEDS_SEMANTIC_REVIEW';
    return out;
  }
  const fields = parsed.fields.map(item => fieldSuggestion(item, manifestFile, parsed.normalizedText, out.terminal, typeof parsed.normalizedText==='string'&&Array.isArray(parsed.sourceMap)?parsed:undefined)).filter(Boolean);
  const source=parsed.normalizedText||'';
  const declarations=documentListReferenceDeclarations(source,{definitions:documentScenarioDefinitionSource(source)});
  const header=fields.filter(field=>field.scope==='header');
  for(const field of fields){
    if(field.control!=='reference'||!field.reference||field.options)continue;
    const matches=declarations.filter(item=>item.labels.includes(field.label));
    const domain=field.scope==='header'&&field.reference.kind==='list'&&matches.length===1&&suppliedListDomain(field,header,matches[0]);
    if(domain&&!domain.conflict){
      if(!field.pendingProperties.length)field.review='INFERRED';
    }else pending(field,'options','参照字段仍需提供候选来源与稳定ID；展示结构按独立场景依据确定',{kind:'missing-reference-options'});
  }
  const unspecified = parsed.fields.filter(item => !['header','detail'].includes(item.scope.section));
  for (const f of unspecified) metadata.pending.push({ fieldId:f.id, reason:'字段作用域未明确，未自动分配表头或明细', source:f.source });
  const documentPages = out.pages.filter(p => p.kind !== 'dashboard' && p.deliveryKind !== 'dashboard');
  for(const page of documentPages)attachOfficeTitle(page,parsed,metadata,documentPages.length);
  const objects = [...new Set(fields.map(f => f.inputObject))];
  const assignments = new Map();
  for (const page of documentPages) {
    const object = page.inputObject || page.entity;
    const applicable = objects.length === 1 && documentPages.length === 1 ? fields : object ? fields.filter(f => f.inputObject === object) : [];
    if (applicable.length) assignments.set(page, applicable);
    else metadata.pending.push({ page:page.suggestedKey || page.key, reason:'多个业务对象或页面，需要明确 Office 字段与页面的映射' });
  }
  for (const [page, assigned] of assignments) {
    const choice = pageChoice(page, parsed, assigned);
    const df = documentFields(assigned, page, choice);
    page.fieldSuggestions = copy(assigned);
    page.documentFields = copy(df);
    page.fieldInference = { basis:df.basis, pending:copy(df.pending), constraints:copy(df.constraints) };
    page.kind = choice.kind;
    page.template = templates[choice.kind] || null;
    // Existing ambiguities unrelated to missing field extraction remain reviewable.
    page.ambiguity = (page.ambiguity || []).filter(s => !/^无法确定正式页型/u.test(s));
    if (!choice.explicit) page.ambiguity.push('Office 字段表未声明页面操作意图');
    if (assigned.some(f => f.pendingProperties.length)) page.ambiguity.push('Office 字段属性存在待裁决或待映射内容');
    page.inputManifest = manifestFile;
  }
  for (const page of out.pages.filter(p => p.kind === 'dashboard' || p.deliveryKind === 'dashboard')) {
    page.inputFieldDefinitions = copy(fields);
    page.inputMetricDefinitions = copy(parsed.metrics);
    page.inputManifest = manifestFile;
  }
  if (parsed.conflicts.some(c => c.status === 'pending') || metadata.pending.length ||
      out.pages.some(p => p.ambiguity?.length) || fields.some(f => f.pendingProperties.length) ||
      parsed.issues.some(i => i.severity !== 'info')) out.status = 'NEEDS_SEMANTIC_REVIEW';
  else out.status = 'READY_FOR_SEMANTIC_REVIEW';
  return out;
}
