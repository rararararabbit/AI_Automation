import {documentDefinitionSource,documentOperationIntent} from './document-field-semantics.mjs';

const copy=value=>structuredClone(value);
const actions=[
 {key:'create-sibling',label:'新增同级',pattern:/^(?:新增|新建|添加)(?:同级|平级)[\p{L}\d_-]{0,16}$/u,nodeMenu:'add',review:'保留独立的同级新增；逐项核对原文明示的父分类、排序、编码、空树一级入口及保存后定位，不能合并成通用新增。'},
 {key:'create-child',label:'新增下级',pattern:/^(?:新增|新建|添加)下级[\p{L}\d_-]{0,16}$/u,nodeMenu:'add',review:'保留独立的下级新增；逐项核对当前节点与父分类的关系、排序、空树一级入口及保存后定位，不能合并成通用新增。'},
 {key:'edit',label:'编辑',pattern:/^(?:编辑|修改)[\p{L}\d_-]{0,16}$/u,nodeMenu:'more',review:'逐项核对原文明示的可编辑字段、只读字段、审计写入及保存和取消；不能以行内入口代替已经要求的工具栏入口。'},
 {key:'copy',label:'复制',pattern:/^复制[\p{L}\d_-]{0,16}$/u,nodeMenu:'more',review:'保留复制动作；逐项核对原文明示的复制字段、标识及编码名称排序规则，不得用空白新增或另造数据替代。'},
 {key:'delete',label:'删除',pattern:/^删除[\p{L}\d_-]{0,16}$/u,nodeMenu:'more',review:'逐项核对删除对象、原文约束、确认和取消及删除后定位；工具栏与节点入口必须对应同一业务动作。'},
 {key:'toggle-status',label:'启用/停用',pattern:/^(?:停用(?:[/／或]启用)?|启用(?:[/／或]停用)?)[\p{L}\d_-]{0,16}$/u,nodeMenu:'more',review:'保留独立启用/停用动作和随当前状态变化的标题；状态字段或标签不代替该动作，业务停用不等于节点不可选择。'},
 {key:'view-log',label:'查看日志',pattern:/^(?:查看|查询)(?:操作)?日志$/u,nodeMenu:'more',review:'保留当前节点日志入口；逐项核对真实日志来源、表格列、分页和关闭，不以无来源示例日志代替。'}
];
const inactive=/历史|旧版|旧方案|以前|原先|示例|例如|比如|引用|假设|假如|未来|后续|待确认|待定/u;
const headingPrefix=/^(?:#{1,6}[ \t]+)?(?:[（(]?(?:\d+|[一二三四五六七八九十]+)[）).、][ \t]*)?/u;
const cleanLabel=value=>value.trim().replace(/^[“"'‘「]|[”"'’」]$/gu,'').replace(/按钮$/u,'').trim();
const actionFor=value=>actions.find(action=>action.pattern.test(cleanLabel(value)));
const evidence=(source,start,end,kind)=>({kind,sourceQuote:source.slice(start,end),source:{kind:'text',start,end,origin:'tree-action-inventory'}});
function sourceRows(source){
 const definitions=documentDefinitionSource(source),rows=[],headings=[];let plainDeferred=false;
 for(const match of definitions.matchAll(/[^\r\n]+/gu)){
  const raw=match[0],value=raw.trim(),start=match.index+raw.indexOf(value);
  if(!value)continue;
  const heading=/^(#{1,6})[ \t]+(.+)$/u.exec(value);
  if(heading){
   while(headings.length&&headings.at(-1).level>=heading[1].length)headings.pop();
   headings.push({level:heading[1].length,inactive:inactive.test(heading[2])||headings.at(-1)?.inactive===true});
   plainDeferred=false;
  }else if(/^(?:历史(?:需求|方案|示例)?|旧版(?:需求|方案)?|示例说明|未来(?:需求|方案)?|后续(?:需求|方案)?)[：:]?$/u.test(value))plainDeferred=true;
  else if(/^(?:当前|本次|本期|现在)(?:需求|方案|要求)[：:]?$/u.test(value))plainDeferred=false;
  rows.push({value,start,end:start+value.length,active:!headings.at(-1)?.inactive&&!plainDeferred&&!/^>/u.test(value)&&!inactive.test(value)});
 }
 return rows;
}
function tokens(value,start){
 const out=[];
 for(const match of value.matchAll(/[^、，,；;]+/gu)){
  const raw=match[0],part=raw.replace(/^(?:以及|和|及|与)[ \t]*/u,'').trim().replace(/(?:等(?:功能|操作|动作|按钮)?|[。！!])$/u,'').trim();
  if(part)out.push({value:part,start:start+match.index+raw.indexOf(part),end:start+match.index+raw.indexOf(part)+part.length});
 }
 return out;
}
function fieldCandidates(fields,source){
 const roles={identity:/ID$|标识$/iu,code:/(?:编码|代码)$/u,name:/名称$/u,parent:/^(?:上级|父级|父节点)/u,order:/(?:排序|序号)$/u,status:/^(?:是否)?(?:启用|停用|启动|状态)$/u},out={};
 for(const [role,pattern] of Object.entries(roles))out[role]=fields.filter(field=>pattern.test(field.label||'')&&typeof field.sourceQuote==='string'&&source.includes(field.sourceQuote)).map(field=>({
  key:field.key,label:field.label,type:field.type,sourceQuote:field.sourceQuote,...(field.source?{source:copy(field.source)}:{}),
  ...(field.options?{options:copy(field.options)}:{}),...(field.optionSource?{optionSource:copy(field.optionSource)}:{})
 }));
 return out;
}

/** Source inventory only. It neither grants page actions nor approves a layout,
 * field mapping, data row, operation surface or business implementation. */
export function buildTreeActionInventory(source,{fields=[],target='tree-list'}={}){
 source=String(source??'');
 const rows=sourceRows(source),positive=new Map(),negative=new Map(),headings=[];
 const add=(action,label,proof,labelProof,surfaces=[])=>{
  if(!action)return;
  const found=positive.get(action.key)||{key:action.key,label:cleanLabel(label),evidence:[],sourceSurfaces:[],operationParagraphs:[]};
  if(!found.evidence.some(item=>item.source.start===proof.source.start&&item.kind===proof.kind))found.evidence.push({...proof,labelSource:labelProof.source});
  for(const surface of surfaces)if(!found.sourceSurfaces.includes(surface))found.sourceSurfaces.push(surface);
  positive.set(action.key,found);
 };
 for(const row of rows){
  if(!row.active)continue;
  const bare=row.value.replace(headingPrefix,'').replace(/[：:]$/u,'').trim(),headingAction=actionFor(bare);
  if(headingAction&&!/[。；;，,]/u.test(bare)&&!fields.some(field=>field.label===bare)&&!/^(?:编辑|修改)(?:人|者|时间|日期|状态|字段|说明|前|后|态)/u.test(bare)){
   const at=row.start+row.value.indexOf(bare),proof=evidence(source,row.start,row.end,'operation-heading');
   add(headingAction,bare,proof,evidence(source,at,at+bare.length,'action-label'));headings.push({row,action:headingAction.key});
  }
  for(const sentence of row.value.matchAll(/[^。；;]+/gu)){
   const body=sentence[0].trim(),at=row.start+sentence.index+sentence[0].indexOf(body);
   const denial=/^(?:(?:本次|本期|本页|本模块|该页面|整个页面|页面|整页)[ \t]*)?(?:不需要|无需|无须|禁止|不要|不得|不支持|不提供|不显示|不展示|不能|不可|不允许)[ \t]*(.+)$/u.exec(body);
   if(denial){
    for(const token of tokens(denial[1],at+body.indexOf(denial[1]))){
     const action=actionFor(token.value);if(action)negative.set(action.key,evidence(source,at,at+body.length,'negative-declaration'));
    }
    continue;
   }
   const declaration=/按钮(?:组)?[^。；;]{0,100}?(?:依次(?:为|是)|分别(?:为|是)|[：:]|包含|包括|为|有)[ \t]*(.+)$/u.exec(body)
    ||/^(?:[^。；;]{0,40}?)支持[ \t]*(.+)$/u.exec(body);
   if(!declaration||inactive.test(body)||/[?？]/u.test(body))continue;
   const content=declaration[1],contentAt=at+body.lastIndexOf(content),kind=body.includes('按钮')?'button-list':'supported-actions';
   const surfaces=kind==='button-list'&&/按钮组|工具栏|(?:右侧|右边|顶部)[^。；;]*按钮/u.test(body)?['toolbar']:[];
   for(const token of tokens(content,contentAt)){
    const blocked=/^(?:不需要|无需|禁止|不要|不支持|不提供|不显示)[ \t]*(.+)$/u.exec(token.value);
    if(blocked){const action=actionFor(blocked[1]);if(action)negative.set(action.key,evidence(source,token.start,token.end,'negative-declaration'));continue;}
    add(actionFor(token.value),token.value,evidence(source,at,at+body.length,kind),evidence(source,token.start,token.end,'action-label'),surfaces);
   }
  }
 }
 for(const {row,action} of headings){
  const index=rows.indexOf(row),paragraphs=[];
  for(const next of rows.slice(index+1)){
   if(!next.active||headings.some(item=>item.row===next)||/^(?:#{1,6}[ \t]+)?(?:字段说明|字段定义|字段名称|数据类型|是否必录|业务流程图|用户答复|用户确认|本次真实上下文)/u.test(next.value)||/^#{1,6}[ \t]+/u.test(next.value))break;
   paragraphs.push(evidence(source,next.start,next.end,'operation-paragraph'));
  }
  positive.get(action).operationParagraphs.push(...paragraphs);
 }
 const readonly=documentOperationIntent(source,{declaredFields:fields}).readonly;
 const entries=[],conflicts=[];
 for(const action of actions){
  const found=positive.get(action.key);if(!found)continue;
  if(negative.has(action.key)){conflicts.push({key:action.key,positive:copy(found.evidence),negative:copy(negative.get(action.key))});continue;}
  const primary=found.evidence.find(item=>item.kind==='button-list')||found.evidence[0];
  entries.push({...found,sourceQuote:primary.sourceQuote,source:copy(primary.source),status:'REQUIRES_MAPPING_REVIEW',
   proposedSurfaces:target==='tree-list'?['tree-node','toolbar']:['row','toolbar'],
   proposedPlacement:{...(target==='tree-list'?{nodeMenu:action.nodeMenu}:{}),rightArea:'toolbar',basis:'design-guidance',sourcePlacementConfirmed:false},
   requiredReview:action.review});
 }
 entries.sort((a,b)=>{
  const place=item=>(item.evidence.find(proof=>proof.kind==='button-list')||item.evidence[0]).labelSource.start;
  return place(a)-place(b);
 });
 const roles=fieldCandidates(fields,source),tagEvidence=rows.filter(row=>row.active&&/(?:树|节点)/u.test(row.value)&&/(?:标签|\bTag\b)/iu.test(row.value)).map(row=>evidence(source,row.start,row.end,'node-tag-declaration'));
 return {version:1,status:readonly?'READONLY_SOURCE':'REQUIRES_MAPPING_REVIEW',target,
  actions:readonly?[]:entries,conflicts:readonly?[]:conflicts,
  ...(readonly?{withheldReason:'页面原文明示只读；库存不提出维护动作。'}:{}),
  fieldCandidates:roles,
  presentation:{codeName:{status:'REQUIRES_MAPPING_REVIEW',codeFields:roles.code.map(field=>field.key),nameFields:roles.name.map(field=>field.key),note:'仅保留有来源字段候选；稳定节点标识与显示编码分开审查。显示编码与名称不自动授权按编码搜索。'},
   tags:{status:tagEvidence.length?'REQUIRES_MAPPING_REVIEW':'NOT_DECLARED',evidence:tagEvidence,statusFields:roles.status.map(field=>field.key),note:'状态字段只是候选；没有原文标签要求不添加标签，标签不替代启用/停用动作。'}},
  note:'逐项原文库存及设计位置建议，不是已经实现或获准生产的页面动作。'};
}
