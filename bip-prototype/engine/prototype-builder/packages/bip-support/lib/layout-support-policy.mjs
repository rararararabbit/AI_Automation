import {assertProtectedSource,maskingClauses,assertMaskedExport,checkMaskedExportRows} from './protected-display.mjs';
import {documentDefinitionSource} from './document-field-semantics.mjs';
import {decisionEvidenceQuotes} from './user-choice-evidence.mjs';

// Keep the decision export name; the selected target is a standard-list view, not a composition recipe.
export const LEFT_TABLE_CARD_RECIPE='standard-list-card-view';
export const LAYOUT_SWITCH_QUESTION='是否切换为标准左树右表或左表右卡？';
export const LAYOUT_SWITCH_MESSAGE='当前不支持这个模式。'+LAYOUT_SWITCH_QUESTION+'不同意则无法继续构建。';
const policyCodes=new Set(['TERMINAL_SCOPE_CONFLICT','LAYOUT_SWITCH_REQUIRED','LAYOUT_SWITCH_DECLINED','LAYOUT_SWITCH_NOT_APPLIED']);
export const isLayoutSupportError=error=>policyCodes.has(error?.code);
const negative=/(?:不要|无需|不需要|禁止|不允许|不采用|不是|不做).{0,12}(?:左树|左侧|左边)/u;
const inactive=/历史|旧版|示例|引用|假设|如果|假如/u;

/** Match the requested page layout, including separate Word paragraphs. A tree
 * reference inside one field is not a page layout. Return original source. */
export function unsupportedLayoutEvidence(source=''){
 const original=String(source),definitions=documentDefinitionSource(original);
 const rows=definitions.split(/\r?\n/u),matches=[];
 for(let index=0;index<rows.length;index++){
  const line=rows[index].trim();
  if(!line||negative.test(line)||inactive.test(line))continue;
  const compact=/左树右(?:可编辑(?:表单)?|编辑(?:表单)?|维护(?:表单)?|表单)/u.test(line);
  const left=/左(?:边|侧)?[^。\n]{0,40}(?:分类)?树/u.test(line);
  const tail=left?rows.slice(index,index+4).join('\n'):line;
  const right=/右(?:边|侧)?[^。\n]{0,50}(?:维护表单|编辑表单|可编辑表(?:单)?|表单(?:区|展现区)?)/u.exec(tail);
  if(!compact&&!(left&&right))continue;
  if(/参照|树选择|选节点/u.test(line)&&!compact&&!/页面|界面|布局|展现区|维护表单区/u.test(line))continue;
  const quote=compact?line:tail.slice(0,right.index+right[0].length).trim();
  if(original.includes(quote))matches.push({sourceQuote:quote,start:original.indexOf(quote)});
 }
 return matches[0]||null;
}

/** This checks evidence syntax and source binding, not host speaker identity.
 * Only host-preserved actual answers may be appended as additional input. */
export function layoutSwitchDecision(source=''){
 const decisions=[];
 for(const line of String(source).split(/\r?\n/u))for(const quote of decisionEvidenceQuotes(line,source,{dimension:'layout'})){
  const body=quote.replace(/^(?:答(?:复)?|回答|用户(?:现在|随后|本次|明确|实际|再次|已|真实)*(?:答复|回复|确认|选择))\s*[：:]\s*/u,'').trim();
  if(/若|如果|假如|例如|比如|必须|不得|禁止|要求[：:]|不能把|不要把/u.test(body))continue;
  for(const clause of body.split(/[，,。；;！!]/u).map(value=>value.trim()).filter(Boolean)){
   if(/参照|字段|控件/u.test(clause)&&!/切换|页面|布局|模式/u.test(clause))continue;
   const targets=[...(/标准左树右表(?!单)/u.test(clause)?['tree-list']:[]),...(/左(?:表|列表)右(?:卡(?:片)?|详情)/u.test(clause)?[LEFT_TABLE_CARD_RECIPE]:[])];
   if(/尚未|还未|暂未|未曾|没有|还没|未(?:同意|选择|选定|确认|决定)|没(?:同意|选择|选定|确认|决定)|待(?:确认|选择|决定)|不确定|可能|或许|也许|考虑/u.test(clause)){for(const target of targets)decisions.push({choice:'pending',target,sourceQuote:quote});continue;}
   const refusal=/(?:不同意|不接受|不赞成|拒绝|不要|不切换|不改为|不选|不采用|不使用|不是|不想|不愿意?|不打算|不能|无意)/u.test(clause);
   if(targets.length){
    for(const target of targets)if(refusal)decisions.push({choice:'decline',target,sourceQuote:quote});
    else if(/同意|接受|确认切换|切换为|改为|选择|我选|使用|采用/u.test(clause)||/^(?:标准左树右表|左(?:表|列表)右(?:卡(?:片)?|详情))$/u.test(clause))decisions.push({choice:'accept',target,sourceQuote:quote});
   }else if(/^(?:我)?(?:不同意|不接受|拒绝|不切换|都不选|都不同意|停止(?:本次)?构建)$/u.test(clause))decisions.push({choice:'decline',target:null,sourceQuote:quote});
  }
 }
 const accepted=new Set(decisions.filter(row=>row.choice==='accept').map(row=>row.target));
 const refused=decisions.filter(row=>row.choice==='decline'),pending=decisions.filter(row=>row.choice==='pending');
 const quotes=rows=>[...new Set(rows.map(row=>row.sourceQuote))];
 if(accepted.size>1||accepted.size&&[...refused,...pending].some(row=>row.target===null||accepted.has(row.target)))return {status:'CONFLICT',target:null,sourceQuotes:quotes(decisions)};
 if(accepted.size===1){const target=[...accepted][0];return {status:'ACCEPTED',target,sourceQuotes:quotes(decisions.filter(row=>row.choice==='accept'&&row.target===target))};}
 return {status:refused.some(row=>row.target===null)||refused.length&&!pending.length?'DECLINED':'PENDING',target:null,sourceQuotes:quotes([...refused,...pending])};
}

function hasUnsupportedStructure(value,seen=new Set()){
 if(!value||typeof value!=='object'||seen.has(value))return false;
 seen.add(value);
 if(value.recipe==='tree-edit-workspace.v1'||value.config?.treeRecord&&typeof value.config.treeRecord==='object'||value.model?.treeRecord&&typeof value.model.treeRecord==='object')return true;
 // A business entity may retain its old name after a valid switch. Only the
 // actual runtime model/configuration declares an editable tree/form layout.
 if(value.treeRecord&&typeof value.treeRecord==='object'&&('templateKey' in value||'businessProduction' in value||'groups' in value||'requiredActions' in value))return true;
 return Object.values(value).some(item=>typeof item==='object'&&hasUnsupportedStructure(item,seen));
}
const pageKind=page=>page.kind||({'StandardListTinperTemplate':'list','ApiSupportPublish':'tree-list','DetailPageTinperTemplate':'detail','DetailPageTinperTemplateEdit':'edit','DetailPageFlowTinperTemplate':'flow','DetailPageLayoutSwitchTinperTemplate':'switch'}[page.template]);
const entity=page=>page.entity||page.dataset;
const cardPage=page=>['detail','edit','flow','switch'].includes(pageKind(page));
export function isLeftTableCardComposition(plan){
 const layout=plan?.layout,pages=plan?.pages||[];
 if(layout?.recipe!=='record-workspace-left-list-detail.v1'||pages.some(page=>pageKind(page)==='tree-list')||layout.bindings?.some(binding=>binding.component==='tree'))return false;
 const bindings=new Map((layout.bindings||[]).map(binding=>[binding.slot,binding]));
 return (layout.relationships||[]).some(relation=>{
  const left=pages.find(page=>page.key===bindings.get(relation.from)?.page),right=pages.find(page=>page.key===bindings.get(relation.to)?.page);
  if(relation.type!=='record'||!left||!right||pageKind(left)!=='list'||!cardPage(right)||!entity(left)||entity(left)!==entity(right))return false;
  const hasPair=node=>node?.type==='split'&&node.direction==='horizontal'&&node.children?.[0]?.slot===relation.from&&node.children?.[1]?.slot===relation.to||node?.children?.some(hasPair);
  return Boolean(hasPair(layout.root));
 });
}
export function isLeftTableCardLayout(plan){
 const pages=plan?.pages||[];
 if(plan?.layout||plan?.shellException?.kind==='composition'||pages.some(page=>pageKind(page)==='tree-list'))return false;
 const list=pages.find(page=>page.key===plan?.entry),detail=pages.find(page=>page.key===list?.routes?.detail);
 if(!list||pageKind(list)!=='list'||!detail||pageKind(detail)!=='detail'||!entity(list)||entity(list)!==entity(detail))return false;
 const actions=list.actions||list.requiredActions||[];
 return actions.includes('browse');
}
function selectedLayoutApplied(plan,decision){
 if(decision.target==='tree-list')return !plan.layout&&plan.shellException?.kind!=='composition'&&(plan.pages||[]).some(page=>pageKind(page)==='tree-list');
 return decision.target===LEFT_TABLE_CARD_RECIPE&&isLeftTableCardLayout(plan);
}
// Only explicit delivery restrictions constrain the terminal; references to other devices do not.
function terminalConflict(source,terminal,stage){
 const forbidden=new Map();
 const definitions=documentDefinitionSource(source);
 const name=token=>/^(?:PC|Web|desktop|桌面|电脑)/iu.test(token)?'pc':'mobile';
 let historicalHeading=0;
 for(const inputLine of definitions.split(/\r?\n/u)){
  let line=inputLine.trim();
  const heading=/^(#{1,6})\s+(.+)/u.exec(line);
  if(heading){
   if(heading[1].length<=historicalHeading)historicalHeading=0;
   if(!historicalHeading&&/历史|旧版|示例|假设/u.test(heading[2]))historicalHeading=heading[1].length;
   line=heading[2].trim();
  }
  if(historicalHeading||/^\s*(?:>|助手[：:]|Assistant:)/iu.test(line))continue;
  for(const sentence of line.split(/[。；;！!\n]/u)){
   if(/[?？]|是否/u.test(sentence))continue;
   let conditional=false;
   for(const clause of sentence.split(/[，,]/u)){
    const quote=clause.trim();
    if(/^(?:如果|假如|若|假设|例如|比如|历史|旧版|示例|曾经|原来)/u.test(quote))conditional=true;
    if(conditional||/[“”「」`"]/u.test(quote))continue;
    const match=/^(?:[-*]\s*)?(?:本次|本期|这次|此次)?\s*(只(?:需要|要|需|做|生成|制作|交付|提供|支持)|仅(?:需|做|生成|制作|交付|提供|支持)?|不要|不需要|无需|不生成|不做|不支持|禁止生成)\s*(?:生成|制作|实现|支持)?\s*(PC(?:\s*端)?|Web(?:\s*端)?|电脑端|桌面端|移动端|移动应用|手机端)(?:\s*(?:页面|原型|版本)|的[^。；;，,？?]{1,36}(?:列表|详情|看板|工作台|页面|原型|应用))?\s*$/iu.exec(quote);
    const header=/^(?:交付终端|交付端|生成终端|目标终端)[：:]\s*(PC(?:\s*端)?|Web(?:\s*端)?|桌面端|电脑端|移动端|移动应用|手机端)$/iu.exec(quote);
    const english=/^(?:target\s*[:：]\s*)?(PC|Web|desktop|mobile)[ -]only$/iu.exec(quote);
    if(!match&&(header||english)){const selected=name((header||english)[1]);forbidden.set(selected==='pc'?'mobile':'pc',quote);continue;}
    if(!match)continue;
    const selected=name(match[2]),excluded=/^(?:只|仅)/u.test(match[1])?(selected==='pc'?'mobile':'pc'):selected;
    forbidden.set(excluded,quote);
   }
  }
 }
 if(!forbidden.has(terminal))return null;
 return {schemaVersion:'prototype-builder.terminal-intake/v1',status:'TERMINAL_SCOPE_CONFLICT',terminal,stage,
  sourceQuote:forbidden.get(terminal),canContinuePlanning:false,productionApproved:false,
  message:'需求原文明示的交付端与当前参数不一致。',nextAction:'核对引文与终端参数，修正冲突后重新规划。'};
}
export function assessLayoutSupport({source='',plan=null,terminal=plan?.terminal||'pc',stage='planning'}={}){
 const conflict=terminalConflict(source,terminal,stage);
 if(conflict)return conflict;
 if(terminal!=='pc')return {status:'SUPPORTED',canContinuePlanning:true};
 const evidence=unsupportedLayoutEvidence(source),legacy=hasUnsupportedStructure(plan);
 if(!evidence&&!legacy)return {status:'SUPPORTED',canContinuePlanning:true};
 const decision=layoutSwitchDecision(source);
 if(decision.status==='ACCEPTED'&&!legacy&&(!plan||selectedLayoutApplied(plan,decision)))return {
  status:'LAYOUT_SWITCH_ACCEPTED',canContinuePlanning:true,productionApproved:false,requestedLayout:'left-tree-right-form',supportedLayout:decision.target,
  evidence,decision,stage,workflow:decision.target==='tree-list'?'workflows/tree-list-crud.md':'workflows/simple-list.md'};
 const status=decision.status==='DECLINED'?'LAYOUT_SWITCH_DECLINED':decision.status==='ACCEPTED'?'LAYOUT_SWITCH_NOT_APPLIED':'LAYOUT_SWITCH_REQUIRED';
 return {schemaVersion:'prototype-builder.layout-intake/v1',status,productionApproved:false,
  message:LAYOUT_SWITCH_MESSAGE,question:LAYOUT_SWITCH_QUESTION,selectionMode:'single',
  options:[{id:'switch-to-tree-list',label:'切换为标准左树右表'},{id:'switch-to-left-table-card',label:'切换为左表右卡'},{id:'decline-layout-switch',label:'不同意，停止构建'}],
  requestedLayout:'left-tree-right-form',supportedLayouts:['tree-list',LEFT_TABLE_CARD_RECIPE],evidence,decision,stage,
  ...(legacy?{unsupportedStructure:'tree-edit-workspace.v1 / treeRecord'}:{}),
  nextAction:status==='LAYOUT_SWITCH_DECLINED'?'用户不同意则无法继续构建。停止本次构建。':
   status==='LAYOUT_SWITCH_NOT_APPLIED'?'保留原需求和真实答复，按用户实际选定的布局重新审查计划；不能替换目标或生产旧左树右表单。':
   '在当前会话原样呈现三个选项，等待真实点击或用户原文答复，以 prepare --attachment 保留实际答复后重跑；单独同意不确定目标，选项、推荐、助手复述和默认值不是答复。'};
}
export const maskingRequirement=source=>maskingClauses(documentDefinitionSource(source||''))[0]?.trim();
export function assertSupportedLayout(options={}){
 const result=assessLayoutSupport(options);
 if(result.canContinuePlanning){
  if((options.terminal||options.plan?.terminal||'pc')==='pc'&&['projection','review','review-guide','materialize','produce'].includes(options.stage)){
   assertProtectedSource(options.plan,options.source||'',maskingClauses(documentDefinitionSource(options.source||'')));
  }
  return result;
 }
 const error=Error(result.status+': '+result.message);
 error.code=result.status;error.layoutSupport=result;throw error;
}

/** Export guards inspect actual manifest/model data, never bundled runtime text
 * (the complete template laboratory still carries all of its resources). */
export function assertSupportedLayoutSnapshot(snapshot){
 const schemas=new Map(),snapshots=[];
 assertSupportedLayout({plan:snapshot?.manifest,terminal:'pc',stage:'export'});
 for(const [name,bytes] of snapshot?.content||[]){
  if(!name.endsWith('.html'))continue;
  const html=Buffer.isBuffer(bytes)?bytes.toString('utf8'):String(bytes);
  for(const script of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/giu)){
   if(!/\bid\s*=\s*["']delivery-data["']/iu.test(script[1]))continue;
   let value;try{value=JSON.parse(script[2]);}catch{throw Error('Invalid delivery-data in '+name);}
   assertSupportedLayout({plan:value,terminal:'pc',stage:'export'});
   assertMaskedExport(value,schemas);if(value.mock?.datasets)snapshots.push(value.mock.datasets);
  }
 }
 if(schemas.size){
  for(const [name,bytes] of snapshot.content)if(name==='data/mock.json')snapshots.push(JSON.parse(bytes.toString()).datasets);
  for(const datasets of snapshots)checkMaskedExportRows(datasets,schemas);
 }
 return snapshot;
}
