import {isDeepStrictEqual as same} from 'node:util';
import {result,STATUS} from './judgements.mjs';
import {INTERACTION_PROBE as P,TREE_NODE_ACTIONS} from './contract.mjs';
import {readForm,setField,geometry,businessDialogWitness} from './business-dialog-sequences.mjs';
import {businessDialogGeometryValid,businessDialogRegionsStable} from './business-dialog-geometry.mjs';
import {inlineAlertSequences} from './inline-alert-sequences.mjs';

const writable=field=>!field.readonly&&!field.disabled&&field.editable!==false;
const present=value=>Array.isArray(value)?value.length>0:value!==undefined&&value!==null&&value!=='';
const uncovered=message=>{throw Object.assign(Error(message),{code:'TREE_ACTION_NO_VALID_WITNESS'});};
const requireThat=(condition,message)=>{if(!condition)throw Error(message);};
const layout=spec=>({...spec.layout,appearance:spec.appearance?.mode||'linear',controlCount:spec.fields.filter(field=>!field.readonly&&field.type!=='checkbox').length,checkboxFields:spec.fields.filter(field=>field.type==='checkbox').map(field=>({key:field.key,label:field.label,disabled:!writable(field),required:field.required===true}))});
const frame=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const unchanged=(a,b)=>a.key===b.key&&a.raw===b.raw&&same(a.records,b.records)&&same(a.parent,b.parent)&&a.selected===b.selected;
export const treeActionDeclared=(pageSpec,key)=>TREE_NODE_ACTIONS.includes(key)&&Boolean(pageSpec.treeMaintenance?.config)&&(pageSpec.required||[]).includes(key)&&(pageSpec.treeMaintenance.actions||[]).some(action=>action.key===key);
const dialogFor=(pageSpec,action)=>(pageSpec.businessDialogs||[]).find(spec=>spec.trigger.scope==='tree'&&spec.trigger.action===action);
const parseLogs=row=>{if(!row?.prototypeOperationLog)return [];const logs=JSON.parse(row.prototypeOperationLog);requireThat(Array.isArray(logs),'日志元数据不是数组');return logs;};

export async function treeRuntimeState(page){
 return page.evaluate(()=>{
  const ui=window.DeliveryUI,key=ui?.namespace&&ui.model?.dataset?ui.namespace+':records:'+ui.model.dataset:null,root=document.querySelector('[data-ui="source-tree"]');
  return {key,raw:key?localStorage.getItem(key):null,records:structuredClone(ui?.records),identity:ui?.model?.identity,kind:ui?.model?.kind,
   production:ui?.model?.businessProduction,maintenance:structuredClone(ui?.model?.businessTree?.maintenance),actions:structuredClone(ui?.model?.businessTree?.actions),required:structuredClone(ui?.model?.requiredActions),
   parent:{current:structuredClone(ui?.current),original:structuredClone(ui?.original),editing:ui?.editing,dirty:ui?.dirty,creating:ui?.businessCreating},
   selected:root?.treeState?.selected??ui?.model?.treeSelected,expanded:[...(root?.treeState?.expanded||[])],busy:Boolean(ui?.businessBusy),lockedKey:ui?.model?.businessKeyPolicy?.field,
   nodes:[...document.querySelectorAll('[data-ui="source-tree"] [data-action="source-tree-select"]')].map(node=>{
    const parent=node.closest('li')?.parentElement?.closest('li')?.querySelector(':scope > .bip-tree-row > [data-action="source-tree-select"]');
    return {id:node.dataset.key,recordId:node.dataset.recordId,label:node.querySelector('.bip-tree-name')?.textContent,code:node.querySelector('.bip-tree-code')?.textContent,
     tags:[...node.querySelectorAll('.bip-tree-tags .yd-tag')].map(tag=>tag.textContent),parent:parent?.dataset.key??null};
   })};
 });
}
function assertBound(state,pageSpec){
 requireThat(state.production===true&&state.kind==='tree-list'&&state.key&&Array.isArray(state.records),'缺少真实标准维护树及可读取的数据集');
 requireThat(state.identity===pageSpec.treeMaintenance.identity&&same(state.maintenance,pageSpec.treeMaintenance.config)&&same(state.actions,pageSpec.treeMaintenance.actions),'维护树声明与本次页面模型不一致');
}
export function treeProjectionProblems(state,tree){
 const f=tree.config.fields,problems=[];
 if(state.nodes.length!==state.records.length)problems.push('树节点数与持久记录数不一致');
 for(const row of state.records){
  const hits=state.nodes.filter(node=>node.id===row[tree.identity]);
  if(hits.length!==1){problems.push('业务身份没有唯一树节点：'+row.id);continue;}
  const node=hits[0],parent=row[f.parent]===tree.config.rootValue?null:row[f.parent];
  if(node.recordId!==row.id||node.label!==String(row[f.name])||node.parent!==parent)problems.push('节点身份、名称或父子投影不一致：'+row.id);
 }
 return problems;
}
function assertLogWrite(beforeRow,afterRow,{pageSpec,creating,started}){
 if(!treeActionDeclared(pageSpec,'view-log'))return;
 const actor=pageSpec.treeMaintenance.config.actor,prior=creating?[]:parseLogs(beforeRow),logs=parseLogs(afterRow),entry=logs[0];
 requireThat(actor&&entry&&logs.length===prior.length+1&&same(logs.slice(1),prior)&&entry.recordId===afterRow.id&&entry.actorId===actor.id&&entry.actorName===actor.name&&typeof entry.content==='string'&&entry.content.trim()&&Date.parse(entry.time)>=started-1000&&Date.parse(entry.time)<=Date.now()+1000,'操作日志不是本次真实保存追加的同记录、同操作人事件');
}
async function selectNode(page,pageSpec,row){
 const tree=pageSpec.treeMaintenance,c=tree.config,state=await treeRuntimeState(page),key=row[tree.identity],ancestors=[],seen=new Set([key]);let cursor=row;
 while(cursor[c.fields.parent]!==c.rootValue){
  const parent=state.records.find(item=>item[tree.identity]===cursor[c.fields.parent]);requireThat(parent&&!seen.has(parent[tree.identity]),'节点上级缺失或循环');
  seen.add(parent[tree.identity]);ancestors.unshift(parent[tree.identity]);cursor=parent;
 }
 const root=page.locator(P.treeRoot);if(await root.getAttribute('data-collapsed')==='true')await root.locator(P.treeCollapse).first().click();
 for(const ancestor of ancestors){const current=await treeRuntimeState(page);if(!current.expanded.includes(ancestor))await page.locator(P.treeToggle(ancestor)).click();}
 const node=page.locator(P.treeNode(key));requireThat(await node.count()===1&&await node.isVisible(),'目标业务节点不可见');
 requireThat(await node.getAttribute('data-record-id')===row.id,'节点业务身份与内部行标识不一致');await node.click();
 requireThat((await treeRuntimeState(page)).selected===key,'选择节点未绑定目标业务身份');
}
async function invoke(page,pageSpec,action,row,surface='node'){
 requireThat(treeActionDeclared(pageSpec,action),'动作未在页面与维护树中同时声明：'+action);
 if(row)await selectNode(page,pageSpec,row);
 const before=await treeRuntimeState(page);let button;
 if(row&&surface==='node'){
  const node=page.locator(P.treeNode(row[before.identity]));await node.hover();
  button=page.locator(P.treeNodeAction(row[before.identity],action));requireThat(await button.count()===1,'目标节点动作缺失或不唯一：'+action);
  requireThat(await button.getAttribute('data-record-id')===row.id,'节点动作引用了其他记录');
  const trigger=button.locator(P.treeDropdown).locator(P.treeMenuTrigger).first();await trigger.click();
 }else button=page.locator(P.treeToolbarAction(action));
 requireThat(await button.count()===1&&await button.isVisible(),'动作入口缺失或不可见：'+action);
 if(!await button.isEnabled())uncovered('当前真实业务上下文禁止动作：'+action+'；'+(await button.getAttribute('title')||'未给出原因'));
 await button.click();return before;
}
// The [open] selector stops matching before the dynamic dialog finishes closing.
// Wait for the actual owned element to leave the DOM before reusing its action.
async function waitBusinessDialogRemoved(page,key,timeout){
 await page.locator(P.businessDialog(key).replace('[open]','')).waitFor({state:'detached',timeout});
}
async function fillDialog({page,pageSpec,spec,dialog,source,temporalWitness,fillTemporal,editing=false,tag}){
 const tree=pageSpec.treeMaintenance,f=tree.config.fields,initial=(await readForm(page,spec.key))?.values;
 requireThat(initial,'未读取到正式标准弹窗表单');
 const preserve=new Set([f.parent,f.order,f.status,tree.identity,f.code].filter(Boolean));
 for(const field of spec.fields.filter(writable)){
  const current=(await readForm(page,spec.key)).values[field.key];
  if(editing&&(preserve.has(field.key)||field.key===(await treeRuntimeState(page)).lockedKey))continue;
  let value;
  if(spec.trigger.action==='copy'&&present(current))continue;
  if(preserve.has(field.key)&&present(current)&&field.key!==tree.identity&&field.key!==f.code)continue;
  if(!editing&&[tree.identity,f.code].includes(field.key)&&field.type==='text'&&!field.control&&!field.options)value='T'+tag+'0';
  else if(editing||!present(current)||field.key===f.name)value=businessDialogWitness(field,current,{editing,tag:'树验收'+tag,temporalWitness});
  if(value===undefined){if(field.required&&!present(current))uncovered('必填字段没有合法可操作值：'+field.key);continue;}
  await setField({page,dialog,spec,field,value,temporalWitness,fillTemporal,checkboxEvidence:[],phase:'tree-witness'});
 }
 const values=(await readForm(page,spec.key)).values;
 for(const field of spec.fields)if(field.required&&!present(values[field.key])&&field.type!=='checkbox')uncovered('声明必填字段没有合法测试值：'+field.key);
 if(editing&&!spec.fields.some(field=>writable(field)&&!same(values[field.key],source?.[field.key])))uncovered('编辑弹窗没有可合法修改的非身份字段');
 return {initial,values};
}
async function reopen(context,expected){
 let page=context.page,reloadVia='native-document-navigation';
 if(context.reopen){page=await context.reopen();requireThat(page&&typeof page.evaluate==='function'&&typeof page.locator==='function','外层文档重开没有返回真实业务页面');context.page=page;reloadVia='offline-host-reload';}
 else{const url=page.url();if(/^(?:about:|blob:)/.test(url))uncovered('维护树需要可从真实文档入口重开的持久化页面');await page.goto(url,{waitUntil:'load',timeout:12000});}
 await page.waitForFunction(()=>document.body.dataset.ready==='true'&&Boolean(window.DeliveryUI?.model?.businessProduction),null,{timeout:12000});
 const current=await treeRuntimeState(page);requireThat(current.key===expected.key&&current.raw===expected.raw&&same(current.records,expected.records),'重开后数据集或保存记录不一致');return {state:current,reloadVia,reopenedPageKey:await page.evaluate(()=>window.DeliveryUI.model.key)};
}
function verifyMutation({before,after,source,action,values,pageSpec,started}){
 const creating=action!=='edit',changed=creating?after.records.filter(row=>!before.records.some(old=>old.id===row.id)):after.records.filter(row=>row.id===source.id);
 requireThat(changed.length===1&&after.records.length===before.records.length+(creating?1:0),'动作没有产生唯一预期记录或条数变化');
 const record=changed[0],others=before.records.filter(row=>creating||row.id!==source.id);
 requireThat(others.every(row=>same(row,after.records.find(candidate=>candidate.id===row.id))),'动作更改了其他记录');
 requireThat(Object.entries(values).every(([key,value])=>same(record[key],value)),'实际保存值与标准控件收集值不同');
 requireThat(creating||record[before.identity]===source[before.identity],'编辑更改了树业务身份');
 requireThat(after.selected===record[before.identity]&&after.parent.current?.id===record.id&&same(after.parent.current,after.parent.original)&&after.parent.dirty===before.parent.dirty&&after.parent.editing===before.parent.editing,'保存后当前节点、当前记录或父编辑状态不一致');
 requireThat(!treeProjectionProblems(after,pageSpec.treeMaintenance).length,treeProjectionProblems(after,pageSpec.treeMaintenance).join('；'));
 assertLogWrite(source,record,{pageSpec,creating,started});return record;
}
async function bootstrap({page,pageSpec,temporalWitness,fillTemporal}){
 const action=['create-sibling','create-child'].find(key=>treeActionDeclared(pageSpec,key)&&dialogFor(pageSpec,key));if(!action)uncovered('没有初始记录，也没有声明可通过真实弹窗创建测试记录的入口');
 const spec=dialogFor(pageSpec,action),started=Date.now(),before=await invoke(page,pageSpec,action,null,'toolbar'),dialog=page.locator(P.businessDialog(spec.key));
 await dialog.waitFor({state:'visible',timeout:5000});const {values}=await fillDialog({page,pageSpec,spec,dialog,temporalWitness,fillTemporal,tag:String(Date.now())});
 await dialog.locator(P.businessDialogSave).click();await waitBusinessDialogRemoved(page,spec.key,7000);const after=await treeRuntimeState(page);
 return verifyMutation({before,after,source:null,action,values,pageSpec,started});
}
async function runDialog(context,action,source){
 const {page,pageSpec,target,temporalWitness,fillTemporal}=context,spec=dialogFor(pageSpec,action),started=Date.now();
 requireThat(spec,'缺少已声明树动作的专用业务弹窗：'+action);
 const evidence={dialogKey:spec.key,trigger:spec.trigger,sourceRecordId:source?.id??null,witnessOrigin:'REAL_REVIEWED_DIALOG_INTERACTION',expected:{key:spec.key,page:pageSpec.key,title:spec.title,fields:spec.fields.map(({key,label,type})=>({key,label,type})),...layout(spec)},checkboxEvidence:[],requiredFields:[],requiredDeclared:spec.fields.filter(field=>writable(field)&&field.required&&field.type!=='checkbox').map(field=>field.key),geometry:{invalid:[]}};
 const open=async surface=>{const before=await invoke(page,pageSpec,action,source,surface),dialog=page.locator(P.businessDialog(spec.key));await dialog.waitFor({state:'visible',timeout:5000});return {before,dialog};};
 let {before,dialog}=await open('toolbar');
 const observed=await readForm(page,spec.key);Object.assign(evidence,observed);delete evidence.values;
 requireThat(observed?.title===spec.title&&same(observed.fields,spec.fields.map(({key,label,type})=>({key,label,type})))&&observed.preset===spec.layout.preset&&observed.columns===spec.layout.columns&&observed.appearance===(spec.appearance?.mode||'linear'),'弹窗身份、字段、布局或外观与声明不符');
 const c=pageSpec.treeMaintenance.config,f=c.fields,expectedParent=source?(action==='create-child'?source[pageSpec.treeMaintenance.identity]:source[f.parent]):c.rootValue;
 if(action!=='edit')requireThat(observed.values[f.parent]===expectedParent,'新增或复制未绑定真实同级/下级上级值');
 if(action==='copy'){
  requireThat(c.copy,'复制缺少显式规则');
  if(f.code){const match=/^(.*?)(\d+)$/u.exec(String(source[f.code]??''));if(!match)uncovered('现有记录编码没有明确复制规则可递增的数字后缀');requireThat(observed.values[f.code]===match[1]+String(BigInt(match[2])+1n).padStart(match[2].length,'0'),'复制编码没有按显式数字后缀规则计算');}
  requireThat(observed.values[f.name]===source[f.name]+c.copy.nameSuffix&&(!f.order||observed.values[f.order]===source[f.order]+c.copy.orderOffset),'复制名称或顺序没有按声明规则计算');
 }
 evidence.initialParent=observed.values[f.parent];evidence.initialValues=observed.values;
 evidence.geometry.initial=await geometry(page,spec);requireThat(businessDialogGeometryValid(evidence.geometry.initial,layout(spec)),'树业务弹窗实际几何不符合声明标准');
 if(spec.inlineAlerts?.length){evidence.inlineAlerts=await inlineAlertSequences({page,pageSpec,target,alerts:spec.inlineAlerts,dialogKey:spec.key});requireThat(evidence.inlineAlerts.every(row=>row.status===STATUS.PASS),'树弹窗平面提示未通过验收');}
 await fillDialog({...context,spec,dialog,source,editing:action==='edit',tag:String(Date.now())});
 requireThat(unchanged(before,await treeRuntimeState(page)),'填写弹窗更改了持久记录或父页面状态');
 await dialog.locator(P.businessDialogCancel).click();await waitBusinessDialogRemoved(page,spec.key,5000);evidence.cancelClosed=await dialog.count()===0;evidence.cancelUnchanged=unchanged(before,await treeRuntimeState(page));requireThat(evidence.cancelClosed&&evidence.cancelUnchanged,'取消弹窗更改了真实记录或上下文');
 ({before,dialog}=await open(source?'node':'toolbar'));
 let {values}=await fillDialog({...context,spec,dialog,source,editing:action==='edit',tag:String(Date.now())});
 for(const field of spec.fields.filter(field=>writable(field)&&field.required&&field.type!=='checkbox')){
  const previous=values[field.key];await setField({...context,spec,dialog,field,value:'',checkboxEvidence:[],phase:'tree-required'});await dialog.locator(P.businessDialogSave).click();await frame(page);
  const error=await dialog.locator(P.businessDialogFieldError(field.key)).textContent().catch(()=>null),blocked=await dialog.count()===1&&Boolean(error?.trim())&&unchanged(before,await treeRuntimeState(page));
  evidence.requiredFields.push({key:field.key,blocked,error});requireThat(blocked,'必填空值未阻止树弹窗保存：'+field.key);
  const invalid=await geometry(page,spec);evidence.geometry.invalid.push(invalid);requireThat(businessDialogGeometryValid(invalid,layout(spec))&&businessDialogRegionsStable(evidence.geometry.initial,invalid),'必填提示移动或遮挡树弹窗标准区域');
  await setField({...context,spec,dialog,field,value:previous,checkboxEvidence:[],phase:'tree-restore'});
 }
 values=(await readForm(page,spec.key)).values;await dialog.locator(P.businessDialogBody).evaluate(node=>{node.scrollTop=node.scrollHeight;});
 evidence.geometry.scrolled=await geometry(page,spec);requireThat(businessDialogGeometryValid(evidence.geometry.scrolled,layout(spec))&&businessDialogRegionsStable(evidence.geometry.initial,evidence.geometry.scrolled),'滚动树弹窗内容移动了头尾操作区域');
 await dialog.locator(P.businessDialogSave).click();await waitBusinessDialogRemoved(page,spec.key,7000);const after=await treeRuntimeState(page),record=verifyMutation({before,after,source,action,values,pageSpec,started});
 evidence.storeKey=before.key;evidence.savedId=record.id;evidence.savedBusinessIdentity=record[pageSpec.treeMaintenance.identity];evidence.savedFields=Object.keys(values).filter(key=>same(record[key],values[key]));evidence.expectedFields=Object.keys(values);
 evidence.countCorrect=after.records.length===before.records.length+(action==='edit'?0:1);evidence.otherRowsUnchanged=before.records.filter(row=>action!=='edit'||row.id!==source.id).every(row=>same(row,after.records.find(next=>next.id===row.id)));
 evidence.parentTransition={before:before.parent,after:after.parent,selectedBefore:before.selected,selectedAfter:after.selected,identity:after.identity};evidence.parentContextUpdatedToSavedNode=after.selected===record[after.identity]&&after.parent.current?.id===record.id&&same(after.parent.current,after.parent.original)&&after.parent.dirty===before.parent.dirty&&after.parent.editing===before.parent.editing;
 const reloaded=await reopen(context,after);evidence.reloadPersisted=true;evidence.reloadVia=reloaded.reloadVia;evidence.reopenedPageKey=reloaded.reopenedPageKey;return {record,evidence};
}

async function closeTreeDialogs(page,pageSpec){
 for(const spec of pageSpec.businessDialogs||[]){const dialog=page.locator(P.businessDialog(spec.key));if(await dialog.count())await dialog.locator(P.businessDialogCancel).click();await waitBusinessDialogRemoved(page,spec.key,5000);}
 const confirm=page.locator(P.confirmDialogOpen);if(await confirm.count()){await page.locator(P.confirmCancel).click();await confirm.waitFor({state:'detached',timeout:5000});}
 const log=page.locator(P.treeLog);if(await log.count()){await log.locator(P.treeLogClose).last().click();await log.waitFor({state:'detached',timeout:5000});}
}
async function toggleSequence(context,source){
 const {page,pageSpec}=context,c=pageSpec.treeMaintenance.config,f=c.fields.status,evidence={recordId:source.id,transitions:[]};
 requireThat(f&&[c.enabledValue,c.disabledValue].includes(source[f]),'启停字段没有合法声明状态');
 for(let index=0;index<2;index++){
  const started=Date.now(),expected=source[f]===c.disabledValue?c.enabledValue:c.disabledValue,before=await invoke(page,pageSpec,'toggle-status',source,index?'node':'toolbar');
  await page.waitForFunction(({id,field,value})=>!window.DeliveryUI?.businessBusy&&window.DeliveryUI?.records?.find(row=>row.id===id)?.[field]===value,{id:source.id,field:f,value:expected},{timeout:7000});
  const after=await treeRuntimeState(page),changed=after.records.find(row=>row.id===source.id),withoutLog=row=>Object.fromEntries(Object.entries(row).filter(([key])=>key!=='prototypeOperationLog'));
  requireThat(after.records.length===before.records.length&&same(withoutLog(changed),{...withoutLog(source),[f]:expected})&&before.records.filter(row=>row.id!==source.id).every(row=>same(row,after.records.find(next=>next.id===row.id))),'启停更改了其他字段或记录');
  assertLogWrite(source,changed,{pageSpec,creating:false,started});
  const nextLabel=expected===c.disabledValue?(pageSpec.treeMaintenance.actions.find(item=>item.key==='toggle-status').enableLabel||'启用'):(pageSpec.treeMaintenance.actions.find(item=>item.key==='toggle-status').label||'停用');
  requireThat((await page.locator(P.treeToolbarAction('toggle-status')).textContent()).trim()===nextLabel,'启停后动作标签没有更新');
  requireThat(await page.locator(P.treeNode(changed[after.identity])).isEnabled(),'业务停用错误地禁用了节点选择');
  requireThat(!treeProjectionProblems(after,pageSpec.treeMaintenance).length,'启停后的真实树投影不一致');evidence.transitions.push({before:source[f],after:changed[f],nextLabel});source=changed;
 }
 const reloaded=await reopen(context,await treeRuntimeState(page));evidence.reloadPersisted=true;evidence.reloadVia=reloaded.reloadVia;evidence.reopenedPageKey=reloaded.reopenedPageKey;return evidence;
}
async function logSequence({page,pageSpec},source){
 const before=await invoke(page,pageSpec,'view-log',source,'node'),logs=parseLogs(source),dialog=page.locator(P.treeLog);await dialog.waitFor({state:'visible',timeout:5000});
 const c=pageSpec.treeMaintenance.config,identity=pageSpec.treeMaintenance.identity,names=[],seen=new Set();let row=source;
 while(row&&!seen.has(row.id)){seen.add(row.id);names.unshift(row[c.fields.name]);row=before.records.find(item=>item[identity]===row[c.fields.parent]);}
 requireThat((await dialog.locator(P.treeLogPath).textContent())===names.join(' / '),'日志没有绑定当前节点路径');
 requireThat((await dialog.locator(P.treeLogTotal).textContent())==='共 '+logs.length+' 条','日志总数与当前记录元数据不一致');
 const rendered=[],pages=Math.max(1,Math.ceil(logs.length/10));
 for(let index=0;index<pages;index++){
  const cells=await dialog.locator(P.treeLogRows).evaluateAll(nodes=>nodes.map(node=>[...node.children].map(cell=>cell.textContent)));
  rendered.push(...cells);requireThat((await dialog.locator(P.treeLogPage).textContent())===(index+1)+' / '+pages,'日志分页不一致');
  if(index+1<pages)await dialog.locator(P.treeLogNext).click();
 }
 requireThat(same(rendered,logs.map((log,index)=>[String(index+1),log.time,log.actorName,log.content])),'日志包含虚构、缺失或其他记录的事件');
 requireThat((await dialog.locator(P.treeLogEmpty).isVisible())===(logs.length===0),'空日志没有正确显示空态');
 await dialog.locator(P.treeLogClose).last().click();await dialog.waitFor({state:'detached',timeout:5000});requireThat(unchanged(before,await treeRuntimeState(page)),'查看日志更改了业务记录或父状态');
 return {recordId:source.id,rows:logs.length,pages,actualMetadataOnly:true,noBusinessMutation:true};
}
async function deleteSequence(context,source){
 const {page,pageSpec}=context,c=pageSpec.treeMaintenance.config,identity=pageSpec.treeMaintenance.identity,evidence={recordId:source.id};
 let before=await invoke(page,pageSpec,'delete',source,'toolbar'),dialog=page.locator(P.confirmDialogOpen);await dialog.waitFor({state:'visible',timeout:5000});
 await page.locator(P.confirmCancel).click();await dialog.waitFor({state:'detached',timeout:5000});requireThat(unchanged(before,await treeRuntimeState(page)),'取消删除改变了记录');
 evidence.cancelUnchanged=true;
 const current=await treeRuntimeState(page),parent=current.records.find(row=>current.records.some(child=>child[c.fields.parent]===row[identity]));
 if(parent){
  before=await invoke(page,pageSpec,'delete',parent,'node');dialog=page.locator(P.confirmDialogOpen);await dialog.waitFor({state:'visible',timeout:5000});await page.locator(P.confirmAccept).click();await frame(page);await page.waitForFunction(()=>!window.DeliveryUI?.businessBusy,null,{timeout:7000});
  requireThat(await dialog.isVisible()&&unchanged(before,await treeRuntimeState(page)),'有下级节点被删除或产生孤儿记录');
  await page.locator(P.confirmCancel).click();await dialog.waitFor({state:'detached',timeout:5000});evidence.parentDeletionBlocked=true;
 }else evidence.parentDeletionBlocked='NOT_APPLICABLE_NO_PARENT_WITH_CHILDREN';
 before=await invoke(page,pageSpec,'delete',source,'node');dialog=page.locator(P.confirmDialogOpen);await dialog.waitFor({state:'visible',timeout:5000});await page.locator(P.confirmAccept).click();await dialog.waitFor({state:'detached',timeout:7000});
 const after=await treeRuntimeState(page);requireThat(after.records.length===before.records.length-1&&!after.records.some(row=>row.id===source.id)&&before.records.filter(row=>row.id!==source.id).every(row=>same(row,after.records.find(next=>next.id===row.id))),'删除未只移除指定叶节点');
 requireThat(!treeProjectionProblems(after,pageSpec.treeMaintenance).length&&!after.nodes.some(node=>node.recordId===source.id),'删除后树节点投影残留或错误');
 const reloaded=await reopen(context,after);return {...evidence,leafDeleted:true,reloadPersisted:true,reloadVia:reloaded.reloadVia,reopenedPageKey:reloaded.reopenedPageKey};
}
function copyCandidate(rows,pageSpec){
 const f=pageSpec.treeMaintenance.config.fields,identity=pageSpec.treeMaintenance.identity;
 return rows.find(row=>{
  if(!f.code)return true;const match=/^(.*?)(\d+)$/u.exec(String(row[f.code]??''));if(!match)return false;
  const code=match[1]+String(BigInt(match[2])+1n).padStart(match[2].length,'0');return identity!==f.code||!rows.some(item=>item[identity]===code);
 });
}
export async function treeNodeActionSequences(context){
 const {pageSpec,target}=context,results=[];let primaryId,childId;
 try{assertBound(await treeRuntimeState(context.page),pageSpec);}catch(error){return [result('sequence-tree-node-action',{...target,action:'tree-contract'},STATUS.FAIL,{reason:error.message},'TREE_ACTION_CONTRACT_MISMATCH')];}
 for(const action of ['create-sibling','create-child','edit','copy','toggle-status','view-log','delete']){
  if(!treeActionDeclared(pageSpec,action))continue;
  const page=context.page,spec=dialogFor(pageSpec,action);let evidence={action,witnessOrigin:'REAL_REVIEWED_UI_ONLY'},status=STATUS.PASS,code;
  try{
   let state=await treeRuntimeState(page),source=state.records.find(row=>row.id===primaryId)||state.records[0]||null;
   if(!source&&action!=='create-sibling')source=await bootstrap(context);
   if(action==='copy'){
    state=await treeRuntimeState(page);const preferred=state.records.find(row=>row.id===primaryId);
    source=copyCandidate(preferred?[preferred,...state.records.filter(row=>row.id!==preferred.id)]:state.records,pageSpec);
    if(!source)uncovered('没有符合显式复制规则且不会冲突的现有记录');
   }
   if(spec){const outcome=await runDialog(context,action,source);evidence=outcome.evidence;if(action==='create-sibling'||!primaryId)primaryId=outcome.record.id;if(action==='create-child')childId=outcome.record.id;}
   else if(action==='toggle-status')evidence=await toggleSequence(context,source);
   else if(action==='view-log')evidence=await logSequence(context,source);
   else if(action==='delete'){
    state=await treeRuntimeState(page);const f=pageSpec.treeMaintenance.config.fields,identity=pageSpec.treeMaintenance.identity,leaves=state.records.filter(row=>!state.records.some(child=>child[f.parent]===row[identity]));
    source=leaves.find(row=>row.id===childId)||leaves.find(row=>row.id!==primaryId)||leaves[0];if(!source)uncovered('没有可以合法删除的叶节点');evidence=await deleteSequence(context,source);
   }else throw Error('声明的树表单动作没有对应的标准业务弹窗');
  }catch(error){status=error.code==='TREE_ACTION_NO_VALID_WITNESS'||error.code==='BUSINESS_DIALOG_NO_VALID_WITNESS'?STATUS.NOT_COVERED:STATUS.FAIL;code=error.code||'TREE_ACTION_SEQUENCE_FAILED';evidence={...evidence,reason:String(error.message||error).split('\n')[0]};try{await closeTreeDialogs(context.page,pageSpec);}catch(closeError){status=STATUS.FAIL;evidence.cleanupError=String(closeError.message||closeError);}}
  results.push(result('sequence-tree-node-action',{...target,action,sequence:'tree-'+action},status,evidence,code));
  if(spec)results.push(result('sequence-business-dialog',{...target,action:spec.key,sequence:'business-dialog-'+spec.key},status,evidence,code));
  if(evidence.inlineAlerts)results.push(...evidence.inlineAlerts);
 }
 return results;
}

// This prepares only the real entry and valid draft. The independent required-rule
// probe retains its own network policy, storage/CDP monitoring, time window and verdict.
export async function prepareTreeRequiredProbe({page,pageSpec,field,dialogKey,temporalWitness,fillTemporal}){
 const spec=(pageSpec.businessDialogs||[]).find(item=>item.key===dialogKey&&item.trigger.scope==='tree');
 requireThat(spec&&treeActionDeclared(pageSpec,spec.trigger.action)&&spec.fields.some(item=>item.key===field),'字段探针没有对应的已声明树弹窗');
 assertBound(await treeRuntimeState(page),pageSpec);let state=await treeRuntimeState(page),source=state.records[0]||null;
 const context={page,pageSpec,temporalWitness,fillTemporal};
 if(!source&&['edit','copy'].includes(spec.trigger.action))source=await bootstrap(context);
 if(spec.trigger.action==='copy'){
  state=await treeRuntimeState(page);source=copyCandidate(state.records,pageSpec);if(!source)uncovered('独立必填探针没有合法复制来源');
 }
 await invoke(page,pageSpec,spec.trigger.action,source,source?'node':'toolbar');const dialog=page.locator(P.businessDialog(spec.key));await dialog.waitFor({state:'visible',timeout:5000});
 await fillDialog({...context,spec,dialog,source,editing:spec.trigger.action==='edit',tag:String(Date.now())});
 return {dialogKey:spec.key,control:P.businessDialog(spec.key)+' '+P.businessDialogField(field),save:P.businessDialog(spec.key)+' '+P.businessDialogSave,error:P.businessDialog(spec.key)+' '+P.businessDialogFieldError(field),input:P.businessDialog(spec.key)+' '+P.businessDialogField(field)};
}
