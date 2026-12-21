// Reviewed, data-bound capabilities for the standard left-tree/right-table page.
// This does not enable the retired treeRecord layout or accept executable titles.
export const TREE_NODE_ACTIONS = Object.freeze(['create-sibling','create-child','edit','copy','delete','toggle-status','view-log']);
export const TREE_ACTION_LABELS = Object.freeze({'create-sibling':'新增同级','create-child':'新增下级',edit:'编辑',copy:'复制',delete:'删除','toggle-status':'停用','view-log':'查看日志'});
export const TREE_TAG_COLORS = Object.freeze(['default','info','success','warning','danger','blue','green','yellow','red','gray','half-blue','half-green','half-yellow','half-red','half-gray']);
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const text=value=>typeof value==='string'&&Boolean(value.trim());
const key=value=>text(value)&&/^[A-Za-z][A-Za-z0-9_-]*$/u.test(value)&&!['__proto__','constructor','prototype'].includes(value);
const own=(value,name)=>Object.hasOwn(value,name);
const fail=message=>{throw Object.assign(Error('TREE_LIST_CAPABILITY_INVALID: '+message),{code:'TREE_LIST_CAPABILITY_INVALID'});};
const need=(value,message)=>{if(!value)fail(message);};
const only=(value,keys,where)=>{need(object(value),where+' must be an object');for(const name of Object.keys(value))need(keys.includes(name),'unsupported '+where+'.'+name);};
const quote=(value,source,where)=>{need(text(value),where+' requires sourceQuote');if(source!==undefined)need(typeof source==='string'&&source.includes(value),where+' sourceQuote must occur in the original requirement');};
const scalar=value=>value===null||typeof value==='string'||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value);
function validateTag(tag,where){
 only(tag,['label','color'],where);need(text(tag.label),where+' label is required');
 if(tag.color!==undefined)need(TREE_TAG_COLORS.includes(tag.color),where+' color is unsupported');
}
export function treeMaintenanceFields(tree){
 const c=tree?.maintenance;if(!c)return [];
 return [...new Set([...Object.values(c.fields||{}),...(c.tags||[]).map(tag=>tag.field)])];
}
export function validateTreeList(tree,{page,dataset,source}={}){
 only(tree,['field','nodes','selected','expanded','allKey','searchPlaceholder','display','actions','maintenance'],'tree');
 need(key(tree.field),'tree field must be a declared field identifier');
 need(!page||['ApiSupportPublish','tree-list'].includes(page.template||page.kind),'tree capabilities require the standard tree-list page');
 const maintained=Boolean(tree.maintenance),ids=new Set();
 const walk=(nodes,depth=0)=>{
  need(Array.isArray(nodes)&&(maintained||depth>0||nodes.length>0),'Tree nodes must be non-empty unless maintenance is explicitly data-bound');
  need(depth<100,'Tree nesting is too deep');
  for(const node of nodes){
   only(node,['id','label','code','tags','children'],'tree node');
   need(text(node.id)&&text(node.label)&&!ids.has(node.id),'Invalid or duplicate tree node');ids.add(node.id);
   if(node.code!==undefined)need(typeof node.code==='string','tree node code must be text');
   if(node.tags!==undefined){need(Array.isArray(node.tags),'tree node tags must be an array');node.tags.forEach(tag=>validateTag(tag,'tree node tag'));}
   if(own(node,'children'))walk(node.children,depth+1);
  }
 };
 walk(tree.nodes);
 if(tree.display!==undefined){only(tree.display,['showCode','showTags'],'tree.display');for(const value of Object.values(tree.display))need(typeof value==='boolean','tree display flags must be boolean');}
 if(tree.searchPlaceholder!==undefined)need(typeof tree.searchPlaceholder==='string','tree searchPlaceholder must be text');
 const actions=tree.actions||[];
 need(Array.isArray(actions),'tree actions must be an array');
 const actionKeys=new Set();
 for(const action of actions){
  only(action,['key','label','enableLabel','sourceQuote'],'tree action');
  need(TREE_NODE_ACTIONS.includes(action.key)&&!actionKeys.has(action.key),'Unsupported or duplicate tree action');actionKeys.add(action.key);
  need((page?.requiredActions||page?.actions||[]).includes(action.key),'Tree action must be independently declared by the page: '+action.key);
  if(action.label!==undefined)need(text(action.label),'Tree action label must be text');
  if(action.enableLabel!==undefined)need(action.key==='toggle-status'&&text(action.enableLabel),'enableLabel belongs to toggle-status');
  quote(action.sourceQuote,source,'tree action '+action.key);
 }
 if(actions.length)need(maintained,'Tree operations require an explicit maintenance data binding');
 if(!maintained){
  for(const name of ['selected','allKey'])if(tree[name]!=null)need(ids.has(tree[name]),'Tree '+name+' is outside nodes');
  if(tree.expanded!==undefined)need(Array.isArray(tree.expanded)&&tree.expanded.every(id=>ids.has(id)),'Invalid expanded tree nodes');
  for(const row of dataset?.records||[])need(ids.has(({...dataset.recordDefaults,...row})[tree.field]),'Record tree field is outside nodes');
  return tree;
 }
 const c=tree.maintenance;
 only(c,['sourceQuote','fields','rootValue','enabledValue','disabledValue','actor','copy','createOrder','tags'],'tree.maintenance');
 quote(c.sourceQuote,source,'tree maintenance');
 need(page&&!page.config?.treeRecord&&!page.treeRecord,'Standard tree maintenance must not enable a treeRecord layout');
 only(c.fields,['name','parent','code','order','status'],'tree maintenance fields');
 need(key(c.fields.name)&&key(c.fields.parent),'Tree maintenance needs name and parent fields');
 const declared=new Set(dataset?.declaredFields||[]);
 need(!declared.has('prototypeOperationLog'),'Tree operation metadata must not overwrite a declared business field');
 for(const field of Object.values(c.fields))need(key(field)&&declared.has(field),'Tree maintenance must bind declared entity fields: '+field);
 need(new Set(Object.values(c.fields)).size===Object.values(c.fields).length,'Tree maintenance field roles must be distinct');
 const identity=page.config?.identity||dataset?.identity;
 need(key(identity)&&declared.has(identity),'Tree maintenance needs the declared business identity');
 need(own(c,'rootValue')&&(typeof c.rootValue==='string'||c.rootValue===null),'Tree maintenance rootValue must be explicit text or null');
 need(tree.field===identity||tree.field===c.fields.parent,'Maintained tree filter must use its identity or parent field');
 need(tree.nodes.length===0,'Maintained tree nodes come from records; do not duplicate or invent static nodes');
 need(tree.allKey===undefined,'Maintained trees use real record identities, not an implicit all/root record');
 if(c.fields.status){
  for(const name of ['enabledValue','disabledValue'])if(own(c,name))need(scalar(c[name]),'Tree status values must be scalar');
 }else need(!own(c,'enabledValue')&&!own(c,'disabledValue'),'Tree status values require a status field');
 if(actionKeys.has('toggle-status'))need(c.fields.status&&own(c,'enabledValue')&&own(c,'disabledValue')&&c.enabledValue!==c.disabledValue,'Status action requires distinct explicit values and a status field');
 if(actionKeys.has('toggle-status')){
  const fields=[...(page.config?.tables?.['main-table']?.columns||[]),...(page.config?.groups||[]).flatMap(group=>group.fields||[]),...(page.businessDialogs||[]).flatMap(dialog=>dialog.fields||[])].filter(field=>field.key===c.fields.status);
  const values=options=>(options||[]).flatMap(option=>typeof option==='string'?[option]:[option.value,...values(option.children)]);
  for(const field of fields){if(field.options)need([c.enabledValue,c.disabledValue].every(value=>values(field.options).includes(String(value))),'Tree status values must belong to the declared field candidates');if(['number','money'].includes(field.type))need([c.enabledValue,c.disabledValue].every(value=>typeof value==='number'&&Number.isFinite(value)),'Tree numeric status values must be finite numbers');}
 }
 if(c.actor!==undefined){only(c.actor,['id','name'],'tree maintenance actor');need(text(c.actor.id)&&text(c.actor.name),'Tree log actor must be explicitly identified');}
 if(actionKeys.has('view-log')&&[...actionKeys].some(action=>action!=='view-log'))need(c.actor,'Writing operation logs requires an explicit actor');
 if(c.createOrder!==undefined){only(c.createOrder,['mode','sourceQuote'],'tree create order');need(c.fields.order&&c.createOrder.mode==='sibling-max-plus-one','Tree create order requires its order field and supported explicit mode');quote(c.createOrder.sourceQuote,source,'tree create order');}
 if(c.copy!==undefined){
  only(c.copy,['nameSuffix','code','orderOffset','sourceQuote'],'tree copy rule');quote(c.copy.sourceQuote,source,'tree copy rule');
  need(typeof c.copy.nameSuffix==='string'&&c.copy.nameSuffix.length>0,'Tree copy needs its explicit name suffix');
  if(c.copy.code!==undefined)need(c.fields.code&&c.copy.code==='increment-suffix','Tree copy code rule requires its code field');
  if(c.copy.orderOffset!==undefined)need(c.fields.order&&Number.isSafeInteger(c.copy.orderOffset),'Tree copy order rule requires its integer order field');
 }
 if(actionKeys.has('copy'))need(c.copy&&(!c.fields.code||c.copy.code)&&(!c.fields.order||own(c.copy,'orderOffset')),'Copy requires complete explicit copy rules');
 if(c.tags!==undefined){
  need(Array.isArray(c.tags),'Tree maintenance tags must be an array');
  const fields=new Set();
  for(const tag of c.tags){
   only(tag,['field','values'],'tree tag binding');need(key(tag.field)&&declared.has(tag.field)&&!fields.has(tag.field),'Tree tag field must be uniquely declared');fields.add(tag.field);
   need(Array.isArray(tag.values)&&tag.values.length>0,'Tree tag values must be explicitly configured');
   const seen=new Set();
   for(const value of tag.values){only(value,['value','label','color'],'tree tag value');need(scalar(value.value)&&!seen.has(JSON.stringify(value.value)),'Tree tag values must be unique scalars');seen.add(JSON.stringify(value.value));validateTag({label:value.label,...(value.color!==undefined?{color:value.color}:{})},'tree tag value');}
  }
 }
 for(const action of (page.requiredActions||page.actions||[]).filter(action=>TREE_NODE_ACTIONS.includes(action)))need(actionKeys.has(action),'Maintained tree must preserve the independent action: '+action);
 for(const action of ['create-sibling','create-child','edit','copy'].filter(action=>actionKeys.has(action))){
  const matches=(page.businessDialogs||[]).filter(dialog=>dialog.trigger?.scope==='tree'&&dialog.trigger?.action===action);
  need(matches.length===1,'Tree action requires one reviewed business dialog: '+action);
  const fieldNames=matches[0].fields?.map(field=>field.key)||matches[0].fieldKeys||[];
  need(fieldNames.includes(c.fields.name),'Tree action dialog must expose its name field: '+action);
  if(action!=='edit')need(fieldNames.includes(identity)&&fieldNames.includes(c.fields.parent),'Tree creation dialog must expose identity and parent fields: '+action);
 }
 const rows=(dataset.records||[]).map(row=>({...dataset.recordDefaults,...row})),recordIds=new Set(),records=new Map();
 for(const row of rows){need(text(row[identity])&&row[identity]!==c.rootValue&&!recordIds.has(row[identity]),'Tree record identities must be unique nonempty text and distinct from rootValue');recordIds.add(row[identity]);records.set(row[identity],row);need(text(row[c.fields.name]),'Tree record name is required');}
 for(const row of rows){
  const seen=new Set([row[identity]]);let parent=row[c.fields.parent];
  while(parent!==c.rootValue){need(typeof parent==='string'&&records.has(parent)&&!seen.has(parent),'Tree parent is missing or cyclic');seen.add(parent);parent=records.get(parent)[c.fields.parent];}
  if(c.fields.order&&row[c.fields.order]!==undefined)need(Number.isSafeInteger(row[c.fields.order]),'Tree record order must be an integer');
 }
 for(const name of ['selected'])if(tree[name]!=null)need(recordIds.has(tree[name]),'Tree '+name+' is outside record identities');
 if(tree.expanded!==undefined)need(Array.isArray(tree.expanded)&&tree.expanded.every(id=>recordIds.has(id)),'Invalid maintained tree expanded nodes');
 return tree;
}
export function projectTreeList(tree,{records,identity}){
 const out=structuredClone(tree),c=tree.maintenance;if(!c)return out;
 const rows=records||[],nodes=new Map(),roots=[];
 for(const row of rows){
  const tags=(c.tags||[]).flatMap(tag=>{const value=tag.values.find(value=>value.value===row[tag.field]);return value?[{label:value.label,...(value.color!==undefined?{color:value.color}:{})}]:[];});
  nodes.set(row[identity],{id:row[identity],recordId:row.id,label:String(row[c.fields.name]),...(c.fields.code&&row[c.fields.code]!=null?{code:String(row[c.fields.code])}:{}),...(tags.length?{tags}:{}),children:[]});
 }
 for(const row of rows){const node=nodes.get(row[identity]);if(row[c.fields.parent]===c.rootValue)roots.push(node);else nodes.get(row[c.fields.parent]).children.push(node);}
 if(c.fields.order){const rank=new Map(rows.map(row=>[row[identity],row[c.fields.order]??0]));const sort=list=>{list.sort((a,b)=>rank.get(a.id)-rank.get(b.id));list.forEach(node=>sort(node.children));};sort(roots);}
 out.nodes=roots;return out;
}
