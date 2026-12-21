import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import {createDetailEditInstancePlan,validateDetailEditInstancePlan} from '../references/adapters/detail-edit.mjs';

const keyPattern=/^[A-Za-z][A-Za-z0-9_-]*$/;
function key(value,kind){if(!keyPattern.test(value||'')||['__proto__','prototype','constructor'].includes(value))throw new Error('Invalid '+kind+': '+value);return value;}
function options(values){
  if(!Array.isArray(values))throw new Error('Select options must be an array');
  const result=values.map(option=>typeof option==='string'?{value:option,label:option}:option);
  if(result.some(option=>!option||typeof option.value!=='string'||typeof option.label!=='string')||new Set(result.map(option=>option.value)).size!==result.length)throw new Error('Select options require unique string values and labels');
  return result;
}
function scalar(value){return value==null||(typeof value==='number'?Number.isFinite(value):['string','boolean'].includes(typeof value));}
function title(value){if(typeof value==='string')return value;if(value&&Array.isArray(value.parts)&&value.parts.every(part=>typeof part==='string'))return value.parts.join(value.separator??'');throw new Error('Unsupported header title');}

export async function readEditFixture(file,base){
  const bytes=await fs.readFile(file),fixture=JSON.parse(bytes);
  const plan=createDetailEditInstancePlan(fixture),validation=validateDetailEditInstancePlan(plan);
  if(!validation.valid)throw new Error('Invalid detail-edit fixture: '+validation.errors.join('; '));
  if(plan.referencePage!=='DetailPageTinperTemplateEdit'||plan.productLine!=='bip'||plan.terminal!=='pc-web'||plan.pageMode!=='detail-page-edit-template-tinper')throw new Error('Unsupported detail-edit fixture target');
  if(typeof plan.pageName!=='string'||!plan.pageName.trim())throw new Error('Instance page name is required');
  if(!/^[A-Za-z][A-Za-z0-9]*$/.test(plan.pageKey)||plan.pageKey==='DetailPageTinperTemplateEdit')throw new Error('Invalid instance page key');
  const fieldNames=new Set(),groupNames=new Set(),tabNames=new Set();
  const formInitialValues=structuredClone(plan.formInitialValues);
  if(Object.entries(formInitialValues).some(([name,value])=>!scalar(value)||(!keyPattern.test(name)||['constructor','prototype','__proto__'].includes(name))))throw new Error('Unsupported form initial value');
  const groups=plan.formGroups.map(group=>{
    if(typeof group.title!=='string')throw new Error('Group title must be text');key(group.key,'group key');if(groupNames.has(group.key))throw new Error('Duplicate group key');groupNames.add(group.key);
    return {key:group.key,title:group.title,expanded:group.key==='basic',fields:group.fields.map(field=>{
      if(typeof field.label!=='string')throw new Error('Field label must be text');key(field.name,'field name');if(fieldNames.has(field.name))throw new Error('Duplicate form field');fieldNames.add(field.name);
      const inputType=field.inputType||'input';if(!['input','select'].includes(inputType))throw new Error('Unsupported form input type: '+inputType);
      let values=field.options||[];
      // Original materializer provides the current value as the only option when none were declared.
      if(inputType==='select'&&!values.length&&formInitialValues[field.name])values=[{label:String(formInitialValues[field.name]),value:formInitialValues[field.name]}];
      return {key:field.name,label:field.label,type:'text',required:!!field.required,readonly:!!field.readOnly,disabled:!!field.disabled,...(inputType==='select'?{options:options(values)}:{})};
    })};
  });
  const tables={},details={};
  const tabs=plan.detailTabs.map(tab=>{
    if(typeof tab.label!=='string')throw new Error('Tab label must be text');key(tab.key,'tab key');if(tabNames.has(tab.key))throw new Error('Duplicate detail tab');tabNames.add(tab.key);
    if(tab.scrollX!=null&&(!Number.isFinite(tab.scrollX)||tab.scrollX<=0))throw new Error('Invalid detail scroll width');
    const rows=structuredClone(plan.detailInitialRows[tab.key]||[]),rowKeys=new Set(),columnKeys=new Set();
    for(const row of rows){if(typeof row.id!=='string'||!row.id||rowKeys.has(row.id))throw new Error('Detail rows require unique nonempty ids');rowKeys.add(row.id);if(Object.entries(row).some(([name,value])=>!scalar(value)||(!keyPattern.test(name)||['constructor','prototype','__proto__'].includes(name))))throw new Error('Unsupported detail row value');}
    const columns=plan.detailColumns[tab.key].map(column=>{
      if(typeof column.title!=='string')throw new Error('Column title must be text');key(column.key,'column key');if(columnKeys.has(column.key))throw new Error('Duplicate detail column');columnKeys.add(column.key);
      const editor=column.editorType||'input';if(!['input','select'].includes(editor))throw new Error('Unsupported detail editor: '+editor);
      if(!Number.isFinite(column.width)||column.width<=0)throw new Error('Detail column width is required');
      let values=column.options||[];const first=rows.map(row=>row[column.key]).find(Boolean);
      if(editor==='select'&&!values.length&&first)values=[{label:String(first),value:first}];
      return {key:column.key,label:column.title,width:column.width,type:'text',align:column.align,required:!!column.required,editable:!column.readOnly,editorType:editor,...(editor==='select'?{options:options(values)}:{})};
    });
    const first={...(rows[0]||{})};delete first.id;
    const defaultRow=Object.keys(first).length?first:Object.fromEntries(columns.map(column=>[column.key,'']));
    details[tab.key]=rows;
    tables['detail-'+tab.key]={pageSize:10,pagination:false,summary:false,selected:[],scrollWidth:tab.scrollX,columns,defaultRow};
    return {key:tab.key,label:tab.label,source:tab.key,scrollX:tab.scrollX};
  });
  for(const action of plan.footerActions){if(typeof action.label!=='string'||!['primary','secondary','dark',undefined].includes(action.colors))throw new Error('Unsupported footer action');}
  const header={title:'详情编辑',status:'新增',statusTags:[{key:'editState',label:'新增',color:'info'}],...plan.header};header.title=title(header.title);if(header.extra!=null&&typeof header.extra!=='string')throw new Error('Unsupported header extra');
  if(!Array.isArray(header.statusTags)||header.statusTags.some(tag=>typeof tag.label!=='string'||(tag.color&&typeof tag.color!=='string')))throw new Error('Unsupported header status tags');
  const dropdown=plan.headerActions.find(action=>action.kind==='dropdown');
  const headerShortcuts=dropdown?.menuItems?.length?dropdown.menuItems:[{key:'shortcut-help',label:'快捷键帮助'},{key:'field-guide',label:'字段填写说明'}];
  if(headerShortcuts.some(item=>typeof item.label!=='string'))throw new Error('Invalid shortcut label');
  const inputSha256=crypto.createHash('sha256').update(bytes).digest('hex');
  const model={...structuredClone(base),key:plan.pageKey,title:plan.pageName,templateKey:'DetailPageTinperTemplateEdit',dataset:plan.pageKey,
    groups,tabs,tables,detailHeader:header,headerShortcuts,footerActions:plan.footerActions,draftDefaultName:plan.draft.defaultName,
    defaults:{},routes:{},schemes:[],recordDefaults:{},sampleRecord:{id:plan.pageKey,...formInitialValues,details},
    meta:{...base.meta,pageRole:'valuable-example',previewAudience:'template-lab',sourceTemplate:'DetailPageTinperTemplateEdit'},
    inputTrace:{type:'detail-edit-fixture',inputSha256,adapterVersion:plan.adapterVersion},navigation:[]};
  model.navigation=[{key:model.key,title:model.title,kind:model.kind,layout:model.layout,category:model.category}];
  return {model,dataset:{records:[structuredClone(model.sampleRecord)],audit:[]},plan,inputSha256};
}
