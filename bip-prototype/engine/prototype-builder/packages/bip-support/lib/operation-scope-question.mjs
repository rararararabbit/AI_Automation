// Ask only on active, subjectless business operation restrictions. This is a
// planning pause; resolved denials only constrain writes and grant no action.
const operation=String.raw`(?:不(?:允许|支持|进行)?|禁止)(?:新增|新建|创建|编辑|修改|删除|移除)`;
const sequence=operation+String.raw`(?:\s*[、，,及和与且]\s*`+operation+')+';
const missing=new RegExp('^'+sequence+'$','u');
const scoped=new RegExp(String.raw`^(?:本次确认\s*[：:]\s*)?(?:限制范围\s*[：:]\s*)?(?:仅|只在)?(?:列表页(?:面)?(?:和|及|与|、)详情页(?:面)?|详情页(?:面)?(?:和|及|与|、)列表页(?:面)?|详情页(?:面)?|列表页(?:面)?|整个业务对象|所有页面)\s*(?:均|都)?\s*[：:，,]?\s*(`+sequence+')$','u');
const actions=text=>[...new Set((text.match(/新增|新建|创建|编辑|修改|删除|移除/gu)||[]).map(a=>/新增|新建|创建/u.test(a)?'create':/编辑|修改/u.test(a)?'edit':'delete'))].sort().join(',');
function scan(source){
 const open=[],specific=[];let fence=null,inactiveProse=false;const headings=[];
 if(typeof source!=='string')return {open,specific};
 for(const raw of source.split(/\r?\n/u)){
  if(/^【来源：[^\r\n]+】$/u.test(raw.trim())){headings.length=0;inactiveProse=false;continue;}
  const mark=raw.match(/^\s*(\x60{3,}|~{3,})/u);
  if(mark){if(fence&&mark[1][0]===fence[0]&&mark[1].length>=fence.length)fence=null;else if(!fence)fence=mark[1];continue;}
  if(fence||/^\s*>/u.test(raw))continue;
  const h=raw.match(/^\s*(#{1,6})\s+(.+)$/u);
  if(h){while(headings.length&&headings.at(-1).level>=h[1].length)headings.pop();headings.push({level:h[1].length,inactive:/历史|示例|备选|如果|待确认|仅供参考/u.test(h[2])});inactiveProse=false;continue;}
  if(/^\s*(?:本次|当前|现行)(?:的)?(?:需求|规则|方案)(?:如下)?\s*[：:]\s*$/u.test(raw)){inactiveProse=false;continue;}
  if(/^\s*(?:历史|以前|旧版|旧方案|示例|例如|如果|假如|仅当|引文|引用|待确认)[^。；;]*[：:]\s*$/u.test(raw)){inactiveProse=true;continue;}
  if(inactiveProse||headings.some(h=>h.inactive)||/^\s*(?:历史|以前|旧版|示例|例如|如果|假如|仅当|引文|引用|待确认)/u.test(raw))continue;
  for(const fragment of raw.split(/[。；;！？!?]/u)){
   const literal=fragment.trim().replace(/^(?:[-*]\s+|\d+[.)、]\s*)/u,'');
   if(missing.test(literal))open.push(literal);
   const match=scoped.exec(literal);
   if(match)specific.push({literal,key:actions(match[1]),scope:/整个业务对象|所有页面/u.test(literal)?'object':/详情页/u.test(literal)&&/列表页/u.test(literal)?'list-detail':/详情页/u.test(literal)?'detail':'list'});
  }
 }
 return {open,specific};
}
export function operationScopeQuestion(source){
 const {open,specific}=scan(source);
 const quotes=[...new Set(open.filter(q=>new Set(specific.filter(a=>a.key===actions(q)).map(a=>a.scope)).size!==1))];
 if(!quotes.length)return null;
 return {schemaVersion:'prototype-builder.operation-scope-question/v1',status:'OPERATION_SCOPE_CLARIFICATION_REQUIRED',productionApproved:false,sourceQuotes:quotes,selectionMode:'single-or-explain',
  question:'原文写了「'+quotes.join('」「')+'」。这些操作限制适用于哪里？',
  options:[
   ...(quotes.length===1?[['detail','仅详情页'],['list','仅列表页'],['list-detail','列表页和详情页'],['object','整个业务对象']].map(([id,scope])=>({id,label:scope+'：'+quotes[0]})):[]),
   {id:'custom',label:'其他范围，请说明页面和各自限制'}],
  nextAction:'在当前会话原样询问，不从相邻的只读句、页型或默认模板猜。逐字保存本轮真实回答为附件并保留原任务计时；不得将选项、模型作答或旧聊天写为用户确认。未确认前不得继续审查或生成。'};
}

// Check the accepted denial after automatic list-carrier projection, not only
// the authored plan. Do not infer an entity when more than one is present.
export function assertClarifiedOperationScope({plan,source}){
 const {open,specific}=scan(source);
 if(!open.length)return;
 const effective=[...new Set(open.map(actions))].flatMap(key=>{
   const matches=specific.filter(row=>row.key===key),scopes=new Set(matches.map(row=>row.scope));
   return scopes.size===1?[matches[0]]:[];
 });
 if(!effective.length)return;
 const fail=(code,message,details)=>{throw Object.assign(Error(code+': '+message),{code,details});};
 if(Object.keys(plan.entities||{}).length!==1)fail('OPERATION_SCOPE_ENTITY_REQUIRED','请确认这些操作限制适用于哪一个业务对象。',{});
 const list=new Set(['list','tree-list']),detail=new Set(['detail','flow','switch']);
 const aliases={create:['create','copy','add-row','insert-row','copy-row','add-sibling','add-child'],edit:['edit','batch-edit'],delete:['delete','batch-delete','delete-row','remove-row']};
 for(const rule of effective){
  const denied=rule.key.split(','),verbs=new Set(denied.flatMap(key=>aliases[key]));
  if(denied.includes('create')&&denied.includes('edit'))for(const key of ['save','save-next','draft','draft-save','draft-resume'])verbs.add(key);
  for(const page of plan.pages||[]){
   if(!(rule.scope==='object'||(rule.scope==='list'||rule.scope==='list-detail')&&list.has(page.kind)||(rule.scope==='detail'||rule.scope==='list-detail')&&detail.has(page.kind)))continue;
   const action=(page.actions||[]).find(key=>verbs.has(key));
   if(action)fail('OPERATION_SCOPE_WRITE_CONFLICT','已确认的操作限制与计划动作冲突：'+page.key+' / '+action,{page:page.key,action,sourceQuote:rule.literal});
  }
 }
}
