import crypto from 'node:crypto';
import {documentDefinitionSource,documentFieldDescriptions,documentMainTableTitle,selfReferenceDisplayKey,inferFieldSemantics,suggestedPlanField,explicitDocumentControl,documentOperationIntent} from './document-field-semantics.mjs';
import {applyUsageIntent,validateUsageIntent} from './usage-intent.mjs';
import {assertSupportedLayout,LEFT_TABLE_CARD_RECIPE} from './layout-support-policy.mjs';
import {suggestTitleSourceQuote} from './source-title-ownership.mjs';
import {buildTreeActionInventory} from './tree-action-inventory.mjs';
const digest=value=>crypto.createHash('sha256').update(String(value)).digest('hex');
const copy=value=>structuredClone(value);
const item=(code,message,extra={})=>({code,message,...extra});
const validKey=value=>typeof value==='string'&&/^[A-Za-z][A-Za-z0-9_-]*$/u.test(value);
function proseFields(source,layout,{visibleOnly=false}={}){
  const definitions=documentDefinitionSource(source),pattern=/(?:表单[^。\n]{0,16})?字段(?:分别)?(?:是|为|有|包括)?[：:]\s*([^。\n]+)/gu;
  const rows=[];
  for(const match of definitions.matchAll(pattern)){
    // A log-table or unrelated page declaration cannot become editor fields.
    if(match.index<layout.start)continue;
    const list=match[1].split(/[、，,]/u).map(value=>value.trim()).filter(Boolean);
    if(list.some(value=>value.length>24||/[：:；;]/u.test(value)))continue;
    for(const label of list){const start=match.index+match[0].indexOf(label);rows.push({label,sourceQuote:label,source:{kind:'prose-field-list',start,end:start+label.length,origin:'tree-record-draft'}});}
  }
  return visibleOnly?rows:rows.concat(documentFieldDescriptions(source));
}
function fieldControlClauses(source,label){
  const escaped=label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const pattern=new RegExp('(?:^|[，,。；;\\n])\\s*('+escaped+'(?:字段)?(?:是|为|采用|使用)[^。；;\\n]*)','gu');
  return [...documentDefinitionSource(source).matchAll(pattern)].map(match=>{
    const start=match.index+match[0].indexOf(match[1]),sourceQuote=source.slice(start,start+match[1].length);
    return {sourceQuote,source:{kind:'text',start,end:start+match[1].length,origin:'tree-record-field-control'}};
  });
}
function physicalRow(parsed,field){
 const locator=field.source;if(!locator||locator.kind!=='docx'||!Number.isInteger(locator.table))return null;
 const doc=parsed.documents.find(doc=>doc.inputId===locator.inputId&&doc.documentSha256===locator.documentSha256);
 const table=doc?.tables?.find(table=>table.source?.table===locator.table);
 const row=table?.rows?.find(row=>row.some(cell=>cell.source?.row===locator.row));
 const header=table?.rows?.find(row=>row.some(cell=>/^字段名称|字段名$/u.test(cell.text?.trim())));
 if(!row||!header)return null;
 const cells={};
 for(const cell of row){const heading=header.find(head=>head.logicalColumn===cell.logicalColumn)?.text?.trim();if(heading)cells[heading]=cell;}
 return cells;
}
function sourceField(field,parsed,source,description){
  const label=field.name||field.label,base=inferFieldSemantics(label,{scope:'header',source});
  const out=suggestedPlanField(base);
  out.source=copy(description?.source||field.source||base.source||{});
  out.sourceQuote=description?.sourceQuote||field.sourceQuote||label;
  if(field.id)out.sourceRef='parsed-input#'+field.id;
  for(const key of ['options','optionSource'])if(base[key]!=null)out[key]=copy(base[key]);
  const row=parsed&&physicalRow(parsed,field),rules={},evidence=[],notes=fieldControlClauses(source,label);
  const located=(quote,property)=>{
    const start=description.source.start+description.sourceQuote.indexOf(quote);
    return {sourceQuote:quote,property,source:{kind:'text',start,end:start+quote.length,origin:'tree-record-field-description'}};
  };
  const type=row?.['数据类型']||row?.['类型']||row?.['字段类型'];
  const required=row?.['是否必录']||row?.['是否必填']||row?.['必填'];
  const declared=(type?.text||description?.sqlType||'').trim().toUpperCase();
  const length=/^(?:VAR)?CHAR\((\d+)\)$/u.exec(declared);
  const applyControl=control=>{
    out.type=control.proposedType;
    for(const key of ['control','reference','referenceObject','temporal'])if(control[key]!=null)out[key]=copy(control[key]);
  };
  if(length){if(out.type!=='textarea')out.type='text';rules.maxLength=Number(length[1]);}
  else if(/^(?:INT|INTEGER|SMALLINT|BIGINT)$/u.test(declared)){out.type='number';out.precision=0;rules.integer=true;}
  else if(/^(?:DATETIME|TIMESTAMP)$/u.test(declared)){
    const format=[...documentDefinitionSource(source).matchAll(/[^\r\n]+/gu)].find(match=>match[0].includes(label)&&/时间格式[：:]\s*年-月-日\s+时[:：]分[:：]秒/u.test(match[0]));
    applyControl(explicitDocumentControl(format?'DATETIME 秒':'DATETIME'));
    if(format)evidence.push({property:'temporal',sourceQuote:source.slice(format.index,format.index+format[0].length),source:{kind:'text',start:format.index,end:format.index+format[0].length}});
  }
  const requiredText=(required?.text||description?.required||'').trim();
  if(/^(?:Y|YES|是|必填|必录)$/iu.test(requiredText)){out.required=true;rules.required=true;}
  if(description){
    evidence.push(located(description.sqlType,'type'));
    if(description.required)evidence.push(located(description.required,'required'));
    if(description.description)notes.push(located(description.description,'description'));
  }
  if(row){
    for(const cell of [type,required].filter(Boolean))evidence.push({source:copy(cell.source),evidenceId:cell.evidenceId,sourceQuote:cell.text});
    for(const [heading,cell]of Object.entries(row))if(/说明|备注|控件|参照/u.test(heading)&&cell?.text)notes.push({source:copy(cell.source),evidenceId:cell.evidenceId,sourceQuote:cell.text});
  }
  const enumNote=notes.find(note=>/下拉|枚举/u.test(note.sourceQuote)&&/(?:选择内容|枚举值(?:是|为)?|选项(?:是|为)?)[：:]?\s*[^。；;\n]+/u.test(note.sourceQuote));
  if(enumNote){
    const raw=/(?:选择内容|枚举值(?:是|为)?|选项(?:是|为)?)[：:]?\s*([^。；;\n]+)/u.exec(enumNote.sourceQuote)[1];
    const values=raw.split(/[、，,|]/u).map(value=>value.trim()).filter(Boolean);
    if(values.length>1&&new Set(values).size===values.length&&values.every(value=>value.length<=30&&!/[：:；;]/u.test(value))){
      applyControl(explicitDocumentControl('下拉'));out.options=values.map(value=>({value,label:value}));
      out.optionSource={kind:'provided',label:'原文字段说明中的枚举值',sourceQuote:enumNote.sourceQuote,source:copy(enumNote.source)};
      evidence.push({...copy(enumNote),property:'options'});
    }
  }
  const referenceNote=notes.find(note=>{
    const value=note.sourceQuote.replace(new RegExp('^'+label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?:字段)?'),'').trim();
    return !/树|tree|RefTable|不(?:是|用|采用|允许)|禁止|不要/iu.test(value)&&/^(?:(?:此|该)字段)?(?:是|为|采用|使用)?(?:[\p{L}\d_-]{1,30}的?)?参照(?:[，,。]|$)/u.test(value);
  });
  if(referenceNote){
    applyControl(explicitDocumentControl('参照'));out.options=[];delete out.optionSource;
    evidence.push({...copy(referenceNote),property:'reference'});
  }
  return {field:out,rules,evidence};
}
function cardEditDialog(source,visibleFields){
 const definitions=documentDefinitionSource(source);
 const sections=definitions.split(/(?=^[^\s：:。；;]{1,30}[：:][ \t]*\r?$)/mu)
  .filter(section=>/^编辑[^：:\r\n]{0,24}[：:][ \t]*\r?\n/u.test(section));
 if(sections.length!==1||!documentOperationIntent(source,{declaredFields:visibleFields}).editing)return null;
 const section=sections[0],title=section.slice(0,section.search(/[：:]/u));
 if(!/右(?:侧|边)(?:的)?表单/u.test(section)||!/(?:^|[。；;，,\n])\s*(?:右侧(?:的)?)?表单(?:打开|进入|切换为)编辑态(?:[。；;，,\n]|$)/u.test(section))return null;
 // Only a complete, affirmative enumeration in the edit operation owns writable fields.
 const sentences=section.split(/[。；;\r\n]/u).map(value=>value.trim()).filter(Boolean);
 const declarations=sentences.filter(value=>/(?:可以|可)(?:进行)?(?:手工编写|手工填写|重新选择|编辑)/u.test(value));
 if(declarations.length!==1)return null;
 const sourceQuote=declarations[0],fieldKeys=[];
 for(const clause of sourceQuote.split(/[，,]/u)){
  const match=/^(.+?)(?:可以|可)(?:进行)?(?:手工编写|手工填写|重新选择|编辑)$/u.exec(clause.trim());
  if(!match)return null;
  for(const name of match[1].split('、')){
   const field=visibleFields.find(item=>item.label===name.trim());
   if(!field||field.readonly||field.disabled||fieldKeys.includes(field.key))return null;
   if((field.type==='select'||field.control==='reference'||field.control==='period')&&!field.options?.length)return null;
   fieldKeys.push(field.key);
  }
 }
 return {key:'editRecord',title,sourceQuote:section.trim(),trigger:{scope:'row',action:'edit'},cardPresentation:'inline',fieldKeys,
  layout:{preset:fieldKeys.length<=3?'mdf-400':'mdf-600',columns:1},submit:{action:'update',sourceQuote}};
}
/** Standard tree-detail presentation; explicit reviewed groups always take precedence. */
export function treeRecordDefaultGroups(fields,treeRecord){
 const mapping=treeRecord.fields,audit=new Set(['createdBy','createdAt','modifiedBy','modifiedAt'].map(role=>mapping[role]).filter(Boolean));
 return [
  {key:'base',title:'基本信息',columns:3,fields:fields.filter(field=>field.key!==mapping.remark&&!audit.has(field.key))},
  {key:'remark',title:'备注',columns:1,fields:fields.filter(field=>field.key===mapping.remark)},
  {key:'audit',title:'审计信息',columns:4,fields:fields.filter(field=>audit.has(field.key))}
 ].filter(group=>group.fields.length).map(group=>({...group,expanded:true}));
}
/** Compatibility export: unsupported tree/form requests never create a treeRecord
 * plan. A real target choice produces its supported BIP draft for review. */
export function buildTreeRecordPlanDraft(recommendation,options={}){
 if(recommendation?.terminal&&recommendation.terminal!=='pc')return null;
 const source=options.source??recommendation?.pages?.map(page=>page.sourceQuote||'').join('\n')??'';
 const policy=assertSupportedLayout({source,stage:'draft'});
 if(policy.status!=='LAYOUT_SWITCH_ACCEPTED')return null;
 const layout=policy.evidence,parsed=options.parsedInput,declared=parsed?.fields||[];
 const reject=(code,message)=>({version:1,status:'NEEDS_SOURCE_REVIEW',plan:null,pending:[item(code,message)],layoutSupport:policy});
 if(parsed&&(parsed.normalizedText!==source||parsed.normalizedTextSha256!==digest(source)))return reject('TREE_LIST_SOURCE_MISMATCH','标准左树右表草案必须使用同一次解析的完整原文与真实切换答复。');
 if(parsed?.status==='ERROR')return reject('TREE_LIST_SOURCE_ERROR','原输入解析错误；保留原文处理错误，不能以部分提取结果生成。');
 const pending=[item('SEMANTIC_REVIEW_REQUIRED','用户只确认了切换布局。逐项审查原需求、字段和动作，不能把切换等同于用途、外壳、父字段控件或业务规则确认。')];
 const physical=declared.filter(field=>field.source?.kind==='docx'&&Number.isInteger(field.source.table));
 const definitions=(physical.length?physical:declared).filter(field=>!field.scope?.section||['header','unspecified'].includes(field.scope.section));
 const objects=new Set(definitions.map(field=>field.scope?.object).filter(Boolean));
 if(objects.size>1)return reject('TREE_LIST_OBJECT_REVIEW','存在多个业务对象；明确标准左树右表的对象与字段范围，不自动合并。');
 const candidates=new Map(),prose=proseFields(source,layout),descriptions=new Map(prose.filter(field=>field.sqlType).map(field=>[field.label,field]));
 for(const field of definitions)candidates.set(field.name||field.label,sourceField(field,parsed,source,descriptions.get(field.name||field.label)));
 for(const field of prose)if(!candidates.has(field.label))candidates.set(field.label,sourceField(field,null,source,descriptions.get(field.label)));
 if(!candidates.size)for(const page of recommendation.pages||[])for(const field of page.fieldSuggestions||[])if(field.scope==='header')candidates.set(field.label,sourceField(field,null,source));
 const fields=[...candidates.values()].map(row=>row.field);
 if(!fields.length)pending.push(item('TREE_LIST_FIELDS_REQUIRED','原字段表为空；从完整原需求定位业务字段后审查，不能以空字段表判定整页不可编辑。'));
 const tableTitle=documentMainTableTitle(source);
 const labels=Object.fromEntries(fields.map(field=>[field.key,field.label]));
 for(const {field,evidence} of candidates.values()){
  // A list column does not decide the parent's editing control or candidate data.
  if(/^(?:上级|父级|父节点)/u.test(field.label)){
   if(field.control==='reference'&&field.reference?.kind==='list'){
    const note=evidence.find(row=>row.property==='reference');
    const targetKey=selfReferenceDisplayKey(note?.sourceQuote,tableTitle,labels,field,prose);
    if(targetKey&&fields.some(target=>target.key===targetKey&&target.type==='text')){
     field.reference.selfLabel={targetLabelKey:targetKey,sourceQuote:note.sourceQuote};
     evidence.push({...note,property:'targetLabelKey',value:targetKey});
    }
    pending.push(item('PARENT_REFERENCE_SOURCE_REVIEW','原文字段说明已声明普通参照；展示结构、候选、稳定值和实际数据绑定仍待审。',{key:field.key,sourceQuote:field.sourceQuote}));
   }else{
    field.type='text';
    for(const key of ['control','reference','referenceObject','referenceScenario','options','optionSource','default'])delete field[key];
    pending.push(item('PARENT_CONTROL_UNRESOLVED','上级字段仅保留原文字段；后续编辑方式、值和候选必须有实际依据，未确认任何树参照或选节点。',{key:field.key,sourceQuote:field.sourceQuote}));
   }
  }
  if(/^是否(?:停用|启动)$/u.test(field.label))field.label='是否启用';
  if(/^(?:创建人|创建者|创建时间|修改人|修改者|修改时间|更新人|更新时间)$/u.test(field.label)){
   const local=source.split(/[。；;\n]/u).some(clause=>clause.includes(field.label)&&/只读|不可编辑|不允许编辑|禁止编辑/u.test(clause));
   if(local)field.readonly=true;
  }
 }
 const identity=fields.find(field=>/ID$|标识$/iu.test(field.label))?.key||fields.find(field=>/编码$/u.test(field.label))?.key||'UNRESOLVED_IDENTITY';
 if(!fields.some(field=>field.key===identity))pending.push(item('IDENTITY_REQUIRED','从原字段中确定记录标识；草案不新增业务字段或自动编号。'));
 const card=policy.decision.target===LEFT_TABLE_CARD_RECIPE,label=card?'左表右卡':'标准左树右表';
 const title=options.title||tableTitle||recommendation.pages?.[0]?.title||label;
 const entityKey=validKey(options.entityKey)?options.entityKey:'category',prefix=validKey(options.pagePrefix)?options.pagePrefix:'Category',listKey=prefix+'List',cardKey=prefix+'Card';
 const visible=proseFields(source,layout,{visibleOnly:true}).map(row=>row.label),visibleFields=visible.length?visible.map(label=>fields.find(field=>field.label===label||field.sourceQuote===label)).filter(Boolean):fields;
 const treeActions=buildTreeActionInventory(source,{fields,target:card?'list-card':'tree-list'});
 const page={key:listKey,title,kind:card?'list':'tree-list',entity:entityKey,fieldKeys:visibleFields.map(field=>field.key),actions:[],sourceQuote:policy.decision.sourceQuotes[0],routes:{}};
 const titleSourceQuote=suggestTitleSourceQuote({source,page});if(titleSourceQuote)page.titleSourceQuote=titleSourceQuote;
 const plan={version:1,name:options.name||(card?'left-table-card':'standard-tree-list'),terminal:'pc',title,requirement:options.requirement||'requirements.md',
  theme:options.theme||'red',entities:{[entityKey]:{identity,fields,records:[]}},pages:[page],entry:listKey,
  semanticReview:{status:'pending',method:'agent',reviewer:'',findings:[],rules:[],unresolved:[]},
  requirementAttestation:{delivered:'PARTIAL',reason:'仅为用户真实选择后的'+label+'待审草案；没有生成或验收页面。'}};
 if(card){
  page.actions=['browse'];page.routes={detail:cardKey};
  const detail={...copy(page),key:cardKey,kind:'detail',title:title+'详情',actions:[],routes:{}};
  delete detail.titleSourceQuote;
  const detailQuote=suggestTitleSourceQuote({source,page:detail});if(detailQuote)detail.titleSourceQuote=detailQuote;
  plan.pages.push(detail);
  const edit=cardEditDialog(source,visibleFields);
  if(edit){page.actions.push('edit');page.businessDialogs=[edit];}
  pending.push(item('CARD_DETAIL_PRODUCTION_CONTRACT_PENDING','标准列表的卡片布局已声明；详情页自身的 detailEditPolicy 生产契约仍待审。'));
 }
 if(options.usageIntent!=null)validateUsageIntent(options.usageIntent,{source,required:true});
 applyUsageIntent(plan,options.usageIntent,{source});
 if(!plan.usageIntent)pending.push(item('USAGE_INTENT_REQUIRED','用途、外壳和交付格式尚无真实有效答复；草案不设置 frame，继续等待，不能用布局选择代替外壳选择。'));
 if(!card)pending.push(item('TREE_LIST_BINDING_REQUIRED','按 workflows/tree-list-crud.md 定义实际分类树节点、树与右表的过滤字段和值；原文没有的数据与绑定保持未决，不生成节点或演示记录。'));
 pending.push(item(card?'LEFT_TABLE_CARD_ACTION_REVIEW':'TREE_LIST_ACTION_REVIEW',card?'逐项核对列表已声明的操作、编辑字段范围及审计写入来源；其余维护动作继续待审。':'逐项将原需求的维护动作映射到用户选择的列表和原生详情/编辑页；未确定映射前不授予动作，不生成旧左树右表单。'));
 for(const action of treeActions.actions)pending.push(item('TREE_ACTION_MAPPING_REVIEW',action.label+'（'+action.key+'）：'+action.requiredReview+' '+(card?'逐项匹配列表与右侧详情中的实际入口。':'按设计规范建议在树节点'+(action.proposedPlacement.nodeMenu==='add'?'＋菜单':'更多菜单')+'与右侧操作区分别保留入口，位置与业务行为仍须实际审查。'),{
  action:action.key,sourceQuote:action.sourceQuote,source:copy(action.source),sourceSurfaces:copy(action.sourceSurfaces),
  proposedSurfaces:copy(action.proposedSurfaces),proposedPlacement:copy(action.proposedPlacement),evidence:copy(action.evidence),operationParagraphs:copy(action.operationParagraphs)}));
 for(const conflict of treeActions.conflicts)pending.push(item('TREE_ACTION_SOURCE_CONFLICT','原文对 '+conflict.key+' 同时存在肯定和否定声明；保留两侧依据，不能以布局选择消解冲突。',{action:conflict.key,evidence:copy(conflict)}));
 pending.push(item('SOURCE_VISUAL_REVIEW','有原文图示时逐图核对；真实答复只裁定布局，不裁定字段、数据或业务规则。'));
 if(options.businessFlowDiagram)plan.businessFlowDiagram={choice:options.businessFlowDiagram};
 else pending.push(item('FLOW_DIAGRAM_CHOICE','按完整原文及已确认要求审查 generate/skip，草案不代签选择。'));
 plan.semanticReview.unresolved=pending.map(row=>row.message);
 return {version:1,status:'DRAFT_REQUIRES_REVIEW',plan,pending,layoutSupport:policy,requestedScope:'left-tree-right-form',generatedScope:policy.decision.target,
  requirementSha256:digest(source),fieldMapping:[...candidates.values()].map(row=>({key:row.field.key,label:row.field.label,source:copy(row.field.source),sourceQuote:row.field.sourceQuote,properties:copy(row.evidence),rules:copy(row.rules)})),
  sourceInventory:{normalizedTextSha256:digest(source),treeActions,...(parsed?{documents:parsed.documents.map(({inputId,path,name,kind,documentSha256,bytes})=>({inputId,path,name,kind,documentSha256,bytes}))}:{})},
  defaults:{records:'empty',entry:listKey},note:'保留完整原文与真实目标选择；按选定模式生成待审草案，不含 treeRecord，仅按明确字段说明保留普通参照，不签发生产或验收结论。'};
}
