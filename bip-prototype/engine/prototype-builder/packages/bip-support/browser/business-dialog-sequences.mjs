import {isDeepStrictEqual as same} from 'node:util';
import {result,STATUS} from './judgements.mjs';
import {INTERACTION_PROBE as P} from './contract.mjs';
import {inlineAlertSequences} from './inline-alert-sequences.mjs';
import {measureBusinessDialogGeometry,businessDialogGeometryValid,businessDialogRegionsStable} from './business-dialog-geometry.mjs';

const checkboxFields=spec=>spec.fields.filter(field=>field.type==='checkbox');
const geometry=(page,spec)=>page.evaluate(measureBusinessDialogGeometry,{root:P.businessDialog(spec.key),body:P.businessDialogBody,header:P.businessDialogHeader,footer:P.businessDialogFooter,controls:P.businessDialogControlBoxes,cancel:P.businessDialogCancel,confirm:P.businessDialogSave,checkboxTemplate:P.businessDialogCheckboxTemplate,checkboxInput:P.businessDialogCheckboxInput,checkboxes:checkboxFields(spec).map(field=>({key:field.key,row:P.businessDialogFieldRow(field.key),input:P.businessDialogField(field.key)}))});
const layout=spec=>({...spec.layout,appearance:spec.appearance?.mode||'linear',controlCount:spec.fields.filter(field=>!field.readonly&&field.type!=='checkbox').length,checkboxFields:checkboxFields(spec).map(field=>({key:field.key,label:field.label,disabled:!writable(field),required:field.required===true}))});
const uncovered=reason=>{throw Object.assign(Error(reason),{code:'BUSINESS_DIALOG_NO_VALID_WITNESS'});};
const writable=field=>!field.readonly&&!field.disabled&&field.editable!==false;
const present=value=>Array.isArray(value)?value.length>0:value!==undefined&&value!==null&&value!=='';
const state=page=>page.evaluate(()=>{
 const ui=window.DeliveryUI,key=ui?.namespace&&ui.model?.dataset?ui.namespace+':records:'+ui.model.dataset:null;
 return {key,raw:key?localStorage.getItem(key):null,records:structuredClone(ui?.records),
  parent:{current:structuredClone(ui?.current),original:structuredClone(ui?.original),editing:ui?.editing,dirty:ui?.dirty,creating:ui?.businessCreating},
  identity:ui?.model?.identity,lockedKey:ui?.model?.businessKeyPolicy?.field};
});
const readForm=(page,key)=>page.evaluate(key=>{
 const dialog=document.querySelector('dialog[open][data-business-dialog="'+key+'"]'),body=dialog?.querySelector('[data-dialog-form]'),form=window.DeliveryUI?.dialogForms?.get(body);
 if(!dialog||!form)return null;
 return {key:dialog.dataset.businessDialog,title:dialog.querySelector('h2')?.textContent,
  preset:dialog.dataset.dialogPreset,columns:Number(dialog.dataset.dialogColumns),appearance:dialog.dataset.dialogFieldAppearance,
  fields:form.fields.map(({key,label,type})=>({key,label,type})),values:form.collect()};
},key);
const afterFrame=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const unchanged=(before,after)=>before.key===after.key&&before.raw===after.raw&&same(before.records,after.records)&&same(before.parent,after.parent);
const booleanSnapshot=(record,key)=>Object.hasOwn(record||{},key)?{present:true,value:record[key]}:{present:false};

async function setField({page,dialog,field,value,temporalWitness,fillTemporal,spec,checkboxEvidence,phase}){
 const row=dialog.locator(P.businessDialogFieldRow(field.key)),inputs=dialog.locator(P.businessDialogField(field.key)),input=inputs.first();
 if(!await input.count())throw Error('缺少声明字段控件：'+field.key);
 const inputType=await input.getAttribute('type');
 if(field.type==='checkbox'){
  if(typeof value!=='boolean'||field.options!==undefined||field.control!==undefined||await inputs.count()!==1||inputType!=='checkbox'||!await input.evaluate(node=>node.tagName==='INPUT'))throw Error('checkbox 必须是单个真实 boolean 控件：'+field.key);
  const before=await input.isChecked();await input.setChecked(value);await input.press('Tab');
  const checked=await input.isChecked(),collected=(await readForm(page,spec.key)).values[field.key],disabled=await input.isDisabled();
  checkboxEvidence?.find(item=>item.key===field.key)?.operations.push({phase,method:'setChecked',inputType,before,value,checked,collected,disabled});
  if(disabled||checked!==value||typeof collected!=='boolean'||collected!==value)throw Error('checkbox checked 与收集的 boolean 值不符：'+field.key);
  return;
 }
 if(inputType==='checkbox')throw Error('未声明 checkbox 类型却渲染为勾选控件：'+field.key);
 const temporal=row.locator(P.businessDialogTemporal);
 if(await temporal.count()){
  const id=await temporal.locator(P.businessDialogTemporalInput).first().getAttribute('id');
  const definition={id,type:'temporal',temporal:field.temporal,value};
  if(value===''){
   const clear=temporal.locator(P.businessDialogTemporalClear);await temporal.hover();
   if(await clear.isVisible())await clear.click();else{
    for(const control of await temporal.locator(P.businessDialogTemporalInput).all())await control.fill('');
    await temporal.locator(P.businessDialogTemporalInput).last().press('Tab');
   }
  }else await fillTemporal(page,definition,present(value)?value:temporalWitness(definition));
  return;
 }
 const type=await input.getAttribute('type');
 if(type!=='hidden'){const shown=value!==''&&field.percentage?.storage==='ratio'?Number((Number(value)*100).toPrecision(15)):value;await input.fill(String(shown??''));await input.press('Tab');return;}
 const trigger=row.locator(P.businessDialogCombo).first();
 if(!await trigger.count())throw Error('未识别标准隐藏值控件：'+field.key);
 if(value===''){
  const clear=row.locator(P.businessDialogSelectClear);
  if(await clear.isVisible()){await clear.click();return;}
 }
 await trigger.click();
 const listId=await trigger.getAttribute('aria-controls');
 if(listId){
  const panel=page.locator('[id="'+listId+'"]'),multi=Array.isArray(value),wanted=multi?value.map(String):[String(value??'')];
  let current=[];if(multi){try{current=JSON.parse(await input.inputValue()).map(String);}catch{throw Error('多选值不是数组：'+field.key);}}
  const changes=multi?[...new Set([...current,...wanted])].filter(key=>current.includes(key)!==wanted.includes(key)):wanted;
  for(const key of changes){
   let chosen;
   for(const option of await panel.locator(P.businessDialogOption).all())if(await option.getAttribute('data-value')===key){chosen=option;break;}
   if(!chosen)uncovered('没有可由真实下拉选择的值：'+field.key);
   await chosen.click();
  }
  if(await panel.isVisible().catch(()=>false))await trigger.press('Escape');
  return;
 }
 const picker=page.locator(P.businessDialogReference);
 await picker.waitFor({state:'visible',timeout:4000});
 const choices=picker.locator(P.businessDialogReferenceChoice),wanted=Array.isArray(value)?value.map(String):value===''?[]:[String(value)];
 for(const choice of await choices.all()){
  const candidate=await choice.getAttribute('data-reference-value');
  if(await choice.getAttribute('type')==='radio'){
   if(wanted.includes(candidate)){
    if(field.reference?.kind==='tree'){
     const label=choice.locator('xpath=..');
     if(!await label.evaluate(node=>node.tagName==='LABEL'))throw Error('树单选缺少对应的标准可见标签：'+field.key);
     await label.click();
     if(await choice.getAttribute('data-reference-value')!==candidate||!await choice.isChecked())throw Error('树单选未选中声明的稳定ID：'+field.key);
    }else await choice.check();
   }
  }else await choice.setChecked(wanted.includes(candidate));
 }
 await picker.locator(P.businessDialogSave).click();
 await picker.waitFor({state:'detached',timeout:5000});
}

export function businessDialogWitness(field,current,{editing,tag,temporalWitness}){
 if(field.type==='checkbox'){
  if(field.options!==undefined||field.control!==undefined)throw Error('checkbox 不允许被选择枚举或参照配置替代');
  if(current!==undefined&&typeof current!=='boolean')throw Error('checkbox 当前值必须为 boolean，不能用字符串或数值代替');
  return !current;
 }
 if(field.control==='reference'||field.control==='period'||field.options||field.type==='select'){
  if(!editing&&present(current))return undefined;
  const flatten=items=>(items||[]).flatMap(item=>item?.children?.length?flatten(item.children).map(child=>item.disabled?{...child,disabled:true}:child):[item]);
  const options=flatten(field.options),value=option=>String(option&&typeof option==='object'?option.value:option),enabled=options.filter(option=>option?.disabled!==true&&value(option)!=='');
  if(field.reference?.multiple){
   const prior=Array.isArray(current)?current.map(String):[],add=enabled.find(option=>!prior.includes(value(option)));
   if(add!==undefined)return [...prior,value(add)];
   const remove=enabled.find(option=>prior.includes(value(option)));
   if(remove!==undefined&&(!field.required||prior.length>1))return prior.filter(key=>key!==value(remove));
   return undefined;
  }
  if(field.control==='reference'&&options.some(option=>option?.disabled&&value(option)===String(current)))return undefined;
  const option=enabled.find(option=>!editing||value(option)!==String(current));
  return option===undefined?undefined:value(option);
 }
 if(field.control==='temporal'||field.type==='date'){
  if(!editing&&present(current))return undefined;
  return temporalWitness({temporal:field.temporal,value:current},{differentFrom:editing?current:undefined})??undefined;
 }
 if(['number','money'].includes(field.type)){
  if(!editing&&present(current))return undefined;
  const precision=field.precision??2,step=10**-precision,base=present(current)&&Number.isFinite(Number(current))?Number(current):0;
  const value=Number(Math.max(field.min??-Infinity,editing?base+step:Math.max(1,base)).toFixed(precision));
  return Number.isFinite(value)&&(!editing||value!==Number(current))?value:undefined;
 }
 return tag+field.key;
}
async function populate(context,tag,before,editing){
 const {page,spec}=context;
 for(const field of spec.fields.filter(writable)){
  if(editing&&field.key===before.lockedKey)continue;
  const current=(await readForm(page,spec.key)).values[field.key];
  const value=businessDialogWitness(field,current,{editing,tag,temporalWitness:context.temporalWitness});
  if(value===undefined){if(!present(current)&&field.required)uncovered('必填字段没有可操作的合法值：'+field.key);continue;}
  await setField({...context,field,value});
  if(field.type==='checkbox'){
   await setField({...context,field,value:current});
   await setField({...context,field,value});
  }
 }
 return (await readForm(page,spec.key)).values;
}

export async function businessDialogSequence({page,pageSpec,target,spec,temporalWitness,fillTemporal,reopen}){
 const here={...target,action:spec.key,sequence:'business-dialog-'+spec.key},evidence={dialogKey:spec.key,trigger:spec.trigger,requiredFields:[],requiredDeclared:spec.fields.filter(field=>writable(field)&&field.required&&field.type!=='checkbox').map(field=>field.key),checkboxEvidence:[],expected:{key:spec.key,page:pageSpec.key,title:spec.title,fields:spec.fields.map(({key,label,type})=>({key,label,type})),...layout(spec)},observation:'submit and two animation frames'};
 const checks=()=>same(evidence.fields,spec.fields.map(({key,label,type})=>({key,label,type})))&&evidence.title===spec.title&&evidence.preset===spec.layout.preset&&evidence.columns===spec.layout.columns&&evidence.appearance===(spec.appearance?.mode||'linear');
 try{
  const before=await state(page);if(!before.key||!Array.isArray(before.records))throw Error('无法读取声明数据集的真实存储');
  const editing=spec.trigger.action==='edit',origin=page.url();let targetId;
  const open=async()=>{
   if(editing){
    const rows=page.locator(P.rows);if(!await rows.count())throw Error('编辑弹窗缺少可操作的样本');
    const row=targetId?page.locator(P.row(targetId)):rows.first();targetId=await row.getAttribute('data-row');
    await row.hover();
    const button=row.locator(P.businessDialogRowEdit).first();
    if(!await button.isVisible())throw Error('行编辑按钮不可见');
    await button.click();
   }else await page.locator(P.createAction).first().click();
   const dialog=page.locator(P.businessDialog(spec.key));await dialog.waitFor({state:'visible',timeout:5000});
   if(page.url()!==origin)throw Error('声明弹窗动作却发生了页面导航');
   return dialog;
  };
  let dialog=await open();
  if(spec.inlineAlerts?.length){
   evidence.inlineAlerts=await inlineAlertSequences({page,pageSpec,target,alerts:spec.inlineAlerts,dialogKey:spec.key});
   if(evidence.inlineAlerts.some(row=>row.status!==STATUS.PASS))throw Error('业务弹窗平面提示未通过独立验收');
   await dialog.locator(P.businessDialogCancel).click();await afterFrame(page);dialog=await open();
  }
  const observed=await readForm(page,spec.key);Object.assign(evidence,observed);delete evidence.values;
  if(!checks())throw Error('正式弹窗身份、字段、布局或外观与声明不符');
  evidence.checkboxEvidence=checkboxFields(spec).map(field=>({key:field.key,writable:writable(field),required:field.required===true,before:booleanSnapshot(editing?before.records.find(row=>row.id===targetId):{},field.key),formInitial:booleanSnapshot(observed.values,field.key),operations:[]}));
  if(evidence.checkboxEvidence.some(item=>!item.formInitial.present||typeof item.formInitial.value!=='boolean'||item.before.present&&typeof item.before.value!=='boolean'))throw Error('checkbox 原值或表单值不是 boolean');
  evidence.geometry={initial:await geometry(page,spec),invalid:[]};
  if(!businessDialogGeometryValid(evidence.geometry.initial,layout(spec)))throw Error('弹窗实际几何、字段边框或页脚操作不符合标准');
  let context={page,dialog,spec,temporalWitness,fillTemporal,checkboxEvidence:evidence.checkboxEvidence,phase:'cancel'},values=await populate(context,'取消验收'+Date.now(),before,editing);
  if(!same(before.parent,(await state(page)).parent))throw Error('填写弹窗污染了父页面编辑状态');
  await dialog.locator(P.businessDialogCancel).click();await afterFrame(page);
  evidence.cancelClosed=await dialog.count()===0;evidence.cancelUnchanged=unchanged(before,await state(page));
  if(!evidence.cancelClosed||!evidence.cancelUnchanged)throw Error('取消未关闭或更改了记录、存储、父状态');
  const afterCancel=await state(page);for(const item of evidence.checkboxEvidence)item.cancel=booleanSnapshot(editing?afterCancel.records.find(row=>row.id===targetId):{},item.key);
  dialog=await open();context={...context,dialog,phase:'save'};values=await populate(context,'保存验收'+Date.now(),before,editing);
  for(const field of spec.fields.filter(field=>writable(field)&&field.required&&field.type!=='checkbox')){
   const prior=values[field.key];await setField({...context,field,value:''});
   await dialog.locator(P.businessDialogSave).click();await afterFrame(page);
   const error=await dialog.locator(P.businessDialogFieldError(field.key)).textContent().catch(()=>null);
   const blocked=await dialog.count()===1&&Boolean(error?.trim())&&unchanged(before,await state(page));
   evidence.requiredFields.push({key:field.key,blocked,error});
   const invalid=await geometry(page,spec);evidence.geometry.invalid.push(invalid);
   if(!businessDialogGeometryValid(invalid,layout(spec))||!businessDialogRegionsStable(evidence.geometry.initial,invalid))throw Error('校验提示破坏弹窗布局或遮挡操作');
   if(!blocked)throw Error('必填空值保存未被阻止：'+field.key);
   await setField({...context,field,value:prior});
  }
  for(const field of checkboxFields(spec).filter(field=>writable(field)&&field.required)){
   const prior=values[field.key];await setField({...context,field,value:false});
   const validation=await dialog.locator(P.businessDialogBody).evaluate((body,key)=>{const form=window.DeliveryUI.dialogForms.get(body),values=form.validate();return {value:form.collect()[key],valid:values!==null&&values?.[key]===false,error:body.querySelector('[data-error="'+key+'"]')?.textContent||''};},field.key);
   evidence.checkboxEvidence.find(item=>item.key===field.key).falseValidation=validation;
   if(!validation.valid||validation.value!==false||validation.error)throw Error('必填 checkbox 错误地拒绝合法 false：'+field.key);
   await setField({...context,field,value:prior});
  }
  await dialog.locator(P.businessDialogBody).evaluate(node=>{node.scrollTop=node.scrollHeight;});
  evidence.geometry.scrolled=await geometry(page,spec);
  if(!businessDialogGeometryValid(evidence.geometry.scrolled,layout(spec))||!businessDialogRegionsStable(evidence.geometry.initial,evidence.geometry.scrolled))throw Error('滚动内容移动了头尾或遮挡操作');
  values=(await readForm(page,spec.key)).values;
  const editable=spec.fields.filter(writable).map(field=>field.key),previous=before.records.find(row=>row.id===targetId);
  if(editing&&!editable.some(key=>!same(values[key],previous?.[key])))uncovered('声明字段中没有找到可通过真实控件操作的合法替代值；保存尚未验证');
  await dialog.locator(P.businessDialogSave).click();
  await dialog.waitFor({state:'detached',timeout:7000});
  const after=await state(page),changed=editing?after.records.find(row=>row.id===targetId):after.records.find(row=>!before.records.some(old=>old.id===row.id));
  evidence.storeKey=before.key;evidence.savedId=changed?.id;
  evidence.savedFields=Object.keys(values).filter(key=>same(changed?.[key],values[key]));
  evidence.expectedFields=Object.keys(values);
  for(const item of evidence.checkboxEvidence){item.expectedSaved=values[item.key];item.saved=booleanSnapshot(changed,item.key);if(typeof item.expectedSaved!=='boolean'||!item.saved.present||item.saved.value!==item.expectedSaved)throw Error('checkbox 保存后不是相同 boolean：'+item.key);}
  evidence.countCorrect=after.records.length===before.records.length+(editing?0:1);
  evidence.parentUnchanged=same(before.parent,after.parent);
  evidence.otherRowsUnchanged=before.records.filter(row=>row.id!==targetId).every(old=>same(old,after.records.find(row=>row.id===old.id)));
  if(!changed||!evidence.countCorrect||!evidence.parentUnchanged||!evidence.otherRowsUnchanged||!same(evidence.savedFields,evidence.expectedFields))throw Error('保存结果与声明字段或父状态隔离不符');
  let reopened;
  if(reopen){reopened=await reopen();evidence.reloadVia='offline-host-reload';}
  else{if(/^(?:about:|blob:)/.test(page.url()))uncovered('嵌入式导出页面必须从真实外层HTML重开');await page.goto(page.url(),{waitUntil:'load'});reopened=page;evidence.reloadVia='native-document-navigation';}
  await reopened.waitForFunction(()=>Boolean(window.DeliveryUI?.model?.businessProduction));
  evidence.reopenedPageKey=await reopened.evaluate(()=>window.DeliveryUI.model.key);
  if(evidence.reopenedPageKey!==pageSpec.key)throw Error('重开后不是声明的业务页面');
  const reloaded=await state(reopened);evidence.reloadPersisted=same(changed,reloaded.records.find(row=>row.id===changed.id))&&reloaded.raw===after.raw;
  if(!evidence.reloadPersisted)throw Error('重载后保存记录不一致');
  for(const item of evidence.checkboxEvidence){item.reloaded=booleanSnapshot(reloaded.records.find(row=>row.id===changed.id),item.key);if(!same(item.saved,item.reloaded))throw Error('checkbox 重开后值或存在状态不同：'+item.key);}
  return result('sequence-business-dialog',here,STATUS.PASS,evidence);
 }catch(error){return result('sequence-business-dialog',here,error.code==='BUSINESS_DIALOG_NO_VALID_WITNESS'?STATUS.NOT_COVERED:STATUS.FAIL,{...evidence,reason:String(error.message||error).split('\n')[0]},error.code||'BUSINESS_DIALOG_SEQUENCE_FAILED');}
}

// Shared observation and standard-control operations; existing sequence behavior is unchanged.
export {readForm,setField,geometry};
