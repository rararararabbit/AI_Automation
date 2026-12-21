import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { at } from './paths.mjs';
import { loadReview } from './load-review.mjs';
import { validatePageRelations } from './page-relations.mjs';
import { validateCollections, seedValues, renderCollections } from './collections.mjs';
import { renderBrowsePage } from './detail-browse.mjs';
import {renderDashboard} from './mobile-dashboard.mjs';
import '../src/js/core/list-query.js';
import '../src/js/core/records.js';
import {pathToFileURL} from 'node:url';
import {familyFile} from '../../resolve-support.mjs';
const {documentFieldAllowsArray,validateDocumentFieldConfig,validateDocumentControlValue,validateDocumentBackfillScope,flattenDocumentOptions,projectDocumentOptions}=await import(pathToFileURL(familyFile('lib','document-field-semantics.mjs')).href);

const nativeFieldType=field=>field.control==='reference'?'picker':field.control==='temporal'?'datetime':field.type;
function validateWheelPicker(field) {
  if(field.pickerMode==null)return;
  const fail=message=>{throw Error('Mobile Picker '+field.key+': '+message);};
  if(field.pickerMode!=='wheel'||field.type!=='picker'||field.control!=null||field.reference!=null||field.temporal!=null)fail('wheel mode must belong to an ordinary picker, without reference/temporal control');
  if(field.multiple===true||field.valueShape==='array')fail('official single-column Picker does not support multiple selection; clarify the field control');
  if(!Array.isArray(field.options))fail('options must be a declared array');
  const ids=new Set();
  for(const option of field.options){
    if(typeof option?.value!=='string'||!option.value||typeof(option.text??option.label)!=='string'||ids.has(option.value))fail('candidate IDs must be distinct nonempty strings with text labels');
    if(option.disabled===true)fail('official Picker has no disabled candidate contract; clarify the field control');
    if(Array.isArray(option.children)&&option.children.length)fail('official single-column Picker has no nested candidate contract; clarify the field control');
    ids.add(option.value);
  }
}
function normalizeControl(field) {
  validateWheelPicker(field);
  if(field.control==null&&field.reference==null&&field.temporal==null&&field.backfill==null)return field;
  if(field.control==='reference'&&!['text','picker'].includes(field.type)||field.control==='temporal'&&!['text','datetime'].includes(field.type))throw Error('Control storage type conflicts with native field: '+field.key);
  validateDocumentFieldConfig({...field,type:['reference','temporal'].includes(field.control)?'text':field.type});
  if(field.control==='reference'){
    if(field.reference&&field.multiple!=null&&field.multiple!==(field.reference.multiple===true))throw Error('Conflicting reference selection modes: '+field.key);
    field.options=field.reference?projectDocumentOptions(field.options,{mobile:true}):field.options.map(option=>typeof option==='string'?{value:option,text:option}:{...option,text:option.text??option.label});
    if(field.reference)field.multiple=field.reference.multiple===true;
  }
  if(field.control==='temporal'&&field.dateMode!=null)throw Error('Explicit temporal fields must not also set legacy dateMode: '+field.key);
  field.type=nativeFieldType(field);
  return field;
}

export const escape = value => String(value ?? '').replace(/[&<>"']/g,
  char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));
const ownValue = (object, key) => Object.prototype.hasOwnProperty.call(object, key) ? object[key] : undefined;
const fill = (html, values) => html.replace(/\{\{(\w+)\}\}/g, (_, key) => {
  if (!(key in values)) throw new Error(`Missing template slot: ${key}`);
  return values[key];
});

import {renderWorkbenchPage, workbenchMode} from './workbench.mjs';

export async function loadInstance(file, reviewOverride) {
  if (!file) throw new Error('Missing --instance=<instance.json>');
  const location = path.resolve(file);
  const instanceText = await fs.readFile(location, 'utf8');
  const instance = JSON.parse(instanceText);
  if (instance.previewTheme != null && (instance.version !== 1 || !['light','dark'].includes(instance.previewTheme))) throw new Error('previewTheme is only supported for explicit version 1 template previews');
  const inputSha256 = crypto.createHash('sha256').update(instanceText).digest('hex');
  let review;
  if (instance.version === 2) {
    const {loadProductionContract} = await import('../../scripts/production-contract.mjs');
    const capabilities = JSON.parse(await fs.readFile(at('references/runtime-capabilities.json'), 'utf8'));
    if (reviewOverride) throw new Error('Version 2 uses productionContract, not a routing review override');
    if (!instance.productionContract) throw new Error('Missing productionContract for version 2');
    const {contract, receipt} = await loadProductionContract(path.resolve(path.dirname(location), instance.productionContract), instance, inputSha256, capabilities);
    for (const page of instance.pages) {
      const required = [capabilities.modes[page.mode], ...(page.fields || []).map(field => capabilities.fields[nativeFieldType(field)])];
      for (const capability of required) for (const file of capability.evidence || []) await fs.access(at(file));
    }
    instance.productionReceipt = receipt;
    review = {version:2, inputSha256:contract.requirement.sha256, blocked:false,
      pages:contract.pages.map(page => ({input:page.reviewPage, hit:page.mode, blocked:false}))};
  } else {
    review = await loadReview(reviewOverride || path.resolve(path.dirname(location), instance.review || ''));
    instance.productionReceipt = {version:1, mode:'legacy-replay', semanticStatus:'NOT_ESTABLISHED', parityStatus:'NOT_RUN'};
  }
  instance.inputSha256 = inputSha256;
  if (instance.now && Number.isNaN(Date.parse(instance.now))) throw new Error('Invalid instance clock');
  if (![1,2].includes(instance.version) || !/^[a-z0-9][a-z0-9-]*$/.test(instance.name || '') || !instance.pages?.length) {
    throw new Error('Invalid instance version, name or page list');
  }
  const keys = instance.pages.map(page => page.key);
  if (new Set(keys).size !== keys.length || keys.some(key => !/^[a-z0-9][a-z0-9-]*$/.test(key) || ['index','preview','frame'].includes(key))) {
    throw new Error('Page keys must be unique safe names, excluding index/preview/frame');
  }
  if (review.pages.length !== instance.pages.length) throw new Error('Instance pages do not match reviewed scope');
  const claimed = new Set();
  const defaults = JSON.parse(await fs.readFile(at('references/standard-fields.json'), 'utf8'));
  for (const page of instance.pages) {
    if (page.variant && page.variant!=='standard') throw new Error(`Only confirmed standard mobile templates are in production; scenario variant ${page.variant} belongs in the external validation lab`);
    if (![workbenchMode,'mobile-dashboard','mobile-list-card','mobile-detail-edit','mobile-detail-browse','mobile-detail-flow-browse'].includes(page.mode)) throw new Error(`Page mode outside the verified lab catalog: ${page.mode}`);
    const reviewed = review.pages.find(item => item.input === page.reviewPage);
    if (!reviewed || reviewed.hit !== page.mode || claimed.has(page.reviewPage)) throw new Error(`Page not reviewed: ${page.key}`);
    claimed.add(page.reviewPage);
    if (page.mode === workbenchMode) {
      if (instance.version !== 2 || instance.shell || (instance.entry || keys[0]) !== page.key || page.dataset != null || page.fields?.length || page.listFields?.length) throw new Error('Mobile workbench requires a reviewed standalone entry without record bindings');
      continue;
    }
    page.fields ||= structuredClone(defaults);
    page.fields.forEach(normalizeControl);
    page.listFields?.forEach(normalizeControl);
    validateDocumentBackfillScope(page.fields);
    page.listFields ||= defaults.filter(field => ['VenderName','PurchaserGroup','PurchaserName','CreateTime'].includes(field.key));
    const fields = page.fields.map(field => field.key);
    if (page.mode === 'mobile-detail-flow-browse' && page.fields.some(field => field.group != null && typeof field.group !== 'string')) throw new Error('Flow field group must be text');
    if (new Set(fields).size !== fields.length || fields.some(key => !/^[A-Za-z][A-Za-z0-9_]*$/.test(key))) throw new Error(`Invalid fields: ${page.key}`);
    if (page.listFields.some(field => !/^[A-Za-z][A-Za-z0-9_]*$/.test(field.key))) throw new Error('Invalid list field key');
    if (['mobile-detail-edit','mobile-detail-browse','mobile-detail-flow-browse'].includes(page.mode) && !page.fields.length) throw new Error('Detail page requires fields');
    if (['mobile-detail-browse','mobile-detail-flow-browse'].includes(page.mode) && page.requiredActions.some(action => !['browse','return','expand','print'].includes(action))) throw new Error('Browse-only detail does not support write actions');
    for (const field of page.fields) {
      if (field.placeholder!=null && typeof field.placeholder!=='string') throw new Error(`Field placeholder must be text: ${field.key}`);
      if (field.pickerTitle!=null && (field.type!=='datetime' || typeof field.pickerTitle!=='string')) throw new Error(`Date picker title must be text on a datetime field: ${field.key}`);
      if (!['text','number','textarea','picker','datetime','switch','radio','checkbox','selector'].includes(field.type)) throw new Error(`Unsupported field type: ${field.type}`);
      if (['picker','radio','selector'].includes(field.type) && !Array.isArray(field.options)) throw new Error(`Missing picker options: ${field.key}`);
      if (['radio','selector'].includes(field.type) && field.options.some(option=>typeof option.value!=='string' || typeof option.text!=='string')) throw new Error('Choice fields currently require string option values/text');
      if (field.type==='selector' && field.columns!=null && (!Number.isInteger(field.columns) || field.columns<1 || field.columns>6)) throw new Error('Selector columns must be 1 to 6');
      if (field.type==='selector' && field.multiple) throw new Error('Multiple selector fields are outside the registered source scope');
      if (field.valueShape && !(field.type==='radio' && ['scalar','array'].includes(field.valueShape) || field.type==='selector' && field.valueShape==='array')) throw new Error(`Unsupported field value shape: ${field.key}`);
      if (field.dateMode && (field.type!=='datetime' || !['day','datetime'].includes(field.dateMode))) throw new Error(`Invalid dateMode: ${field.key}`);
      if (['switch','checkbox'].includes(field.type) && [field.default,page.initialValues?.[field.key]].some(value => value != null && typeof value !== 'boolean')) throw new Error(`Boolean field value must be boolean: ${field.key}`);
    }
    if(page.mode!=='mobile-dashboard'&&page.dashboard!==undefined)throw Error('Dashboard config requires a mobile-dashboard page');
    const records = instance.datasets?.[page.dataset];
    page.recordKey = instance.datasetOptions?.[page.dataset]?.recordKey || 'OrderNo';
    // Records live in localStorage so a demo survives closing the tab, matching
    // the PC line; 'session' stays available as an explicit opt-out.
    page.recordStorage = instance.datasetOptions?.[page.dataset]?.storage || 'local';
    if (!['session','local'].includes(page.recordStorage)) throw new Error('Unsupported record storage');
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(page.recordKey)) throw new Error('Invalid dataset recordKey');
    if (page.queryMode && !['standard','fields'].includes(page.queryMode)) throw new Error('Unsupported list query mode');
    const roles=['billNo','customer','billDate','tradeType','billStatus','shippingStatus','attachmentCount','materialCode','materialName','amount','shippedRate','outboundRate','invoicedRate','receivedRate'];
    if (page.fieldMap && Object.entries(page.fieldMap).some(([role,key])=>!roles.includes(role)||!/^[A-Za-z][A-Za-z0-9_]*$/.test(key))) throw new Error('Invalid business field mapping');
    if (page.mode === 'mobile-detail-flow-browse' && ['shippedRate','outboundRate','invoicedRate','receivedRate'].some(role => page.fieldMap?.[role] && !fields.includes(page.fieldMap[role]))) throw new Error('Flow progress must map to declared fields');
    for(const field of page.fields.filter(field=>field.pickerMode==='wheel')){
      const values=[field.default,page.initialValues?.[field.key],...(records||[]).map(record=>ownValue(record,field.key))];
      if(values.some(value=>value!=null&&typeof value!=='string'))throw Error('Mobile Picker '+field.key+': ordinary select stores one string, not an array or number');
    }
    for (const field of page.fields.filter(field => ['switch','checkbox'].includes(field.type))) {
      if (records?.some(record => ownValue(record,field.key) != null && typeof ownValue(record,field.key) !== 'boolean')) throw new Error(`Switch record value must be boolean: ${field.key}`);
    }
    for (const field of page.fields.filter(field => field.valueShape === 'array')) {
      const values=[field.default,page.initialValues?.[field.key],...(records || []).map(record=>ownValue(record,field.key))];
      if (values.some(value=>value!=null && (!Array.isArray(value) || value.length>1 || value.some(item=>typeof item!=='string')))) throw new Error(`Radio array must contain at most one string: ${field.key}`);
    }
    for (const field of page.fields.filter(field=>field.type==='selector')) {
      const values=[field.default,page.initialValues?.[field.key],...(records || []).map(record=>ownValue(record,field.key))];
      if (values.some(value=>value!=null && (!Array.isArray(value) || !field.multiple && value.length>1 || new Set(value).size!==value.length || value.some(item=>typeof item!=='string'||!field.options.some(option=>option.value===item))))) throw new Error(`Invalid selector values: ${field.key}`);
    }
    for (const field of page.fields.filter(field=>field.type==='picker' && field.multiple && !field.reference)) {
      const values=[field.default,page.initialValues?.[field.key],...(records || []).map(record=>ownValue(record,field.key))];
      if (values.some(value=>value!=null && (!Array.isArray(value) || value.some(item=>typeof item!=='string' || !field.options.some(option=>option.value===item))))) throw new Error(`Invalid multiple reference values: ${field.key}`);
    }
    for(const field of page.fields.filter(field=>field.reference||field.control==='temporal')){
      for(const value of [field.default,page.initialValues?.[field.key],...(records||[]).map(record=>ownValue(record,field.key))])validateDocumentControlValue(field,value);
    }
    const collectionMap = new Map();
    for (const related of instance.pages.filter(item=>item.dataset===page.dataset)) for (const definition of related.collections || []) {
      if (collectionMap.has(definition.key) && JSON.stringify(collectionMap.get(definition.key))!==JSON.stringify(definition)) throw new Error(`Linked collection definitions differ: ${definition.key}`);
      collectionMap.set(definition.key,definition);
    }
    page.recordCollections=[...collectionMap.values()];
    if (Array.isArray(records)) validateCollections(page.recordCollections,records,page.dataset);
    validateCollections(page.collections || [],[page.initialValues || {}],page.key);
    for(const definition of page.collections || [])for(const item of definition.materials || [])if(item.image)await fs.access(at(item.image.slice(6)));
    if (!Array.isArray(records) || records.some(record => typeof ownValue(record,page.recordKey) !== 'string' || !ownValue(record,page.recordKey)) ||
        new Set(records.map(record => ownValue(record,page.recordKey))).size !== records.length) throw new Error(`Invalid record identities: ${page.dataset}`);
    if(page.visibleFieldsLimit!=null&&(!['mobile-detail-browse','mobile-detail-flow-browse'].includes(page.mode)||page.visibleFieldsLimit!=='all'&&(!Number.isInteger(page.visibleFieldsLimit)||page.visibleFieldsLimit<1)))throw Error('visibleFieldsLimit requires a browse detail and a positive number or all');
    if(page.hierarchy){
      const h=page.hierarchy,keys=new Set([...page.fields,...page.listFields].map(f=>f.key));
      if(page.mode!=='mobile-list-card'||typeof h!=='object'||Object.keys(h).some(k=>!['parentField','labelField'].includes(k))||!keys.has(h.parentField)||!keys.has(h.labelField)||h.parentField===page.recordKey)throw Error('Invalid mobile list hierarchy bindings');
      globalThis.MobileRecords.validateHierarchy(records,page.recordKey,h.parentField);
    }
    if(page.adaptive!=null&&(page.adaptive!=='list-detail'||page.mode!=='mobile-list-card'||!page.detailPage))throw Error('Adaptive list-detail needs a mobile list and an explicit detail page');
    page.production=instance.version===2;
    if(page.production){
      const declared=instance.pages.filter(item=>item.dataset===page.dataset).flatMap(item=>[...(item.fields||[]),...(item.listFields||[])]);
      const byKey=new Map(declared.map(field=>[field.key,field]));
      page.fieldMap={billNo:page.recordKey,...Object.fromEntries(roles.filter(role=>byKey.has(role)).map(role=>[role,role])),...page.fieldMap};
      page.queryLabels=Object.fromEntries(Object.entries(page.fieldMap).map(([role,key])=>[role,byKey.get(key)?.label||key]));
      const statusKey=page.fieldMap.billStatus,statusField=byKey.get(statusKey);
      page.queryStatuses=statusKey?(statusField?.options?.map(option=>({value:String(option.value),label:option.text}))||[...new Set(records.map(row=>row[statusKey]).filter(value=>value!=null&&value!==''))].map(value=>({value:String(value),label:String(value)}))):[];
      page.searchFields ||= [...new Set([page.recordKey,...(page.listFields||[]).map(field=>field.key)])];
    }
    page.searchFields ||= ['OrderNo','Remark','PurchaserPhone'];
    if (!Array.isArray(page.searchFields) || page.searchFields.some(key => !/^[A-Za-z][A-Za-z0-9_]*$/.test(key))) throw new Error('Invalid search field key');
    page.actions ||= page.detailPage ? ['edit','copy','delete'] : [];
    if (page.actions.some(action => !['edit','copy','delete'].includes(action))) throw new Error('Unknown list action');
    if (!page.detailPage && page.actions.some(action => action !== 'delete')) throw new Error('Edit/copy requires a reviewed detail page');
    await fs.access(at(`templates/${page.mode}/index.html`));
  }
  validatePageRelations(instance.pages);
  instance.entry ||= keys[0];
  if (!keys.includes(instance.entry)) throw new Error('Entry is outside reviewed scope');
  instance.shell = instance.shell === true && keys.length > 1;
  return { instance, review };
}

function labelValue(page, key, value) {
  const field = [...page.fields, ...page.listFields].find(item => item.key === key);
  if(Array.isArray(value))return value.map(item=>labelValue(page,key,item)).join(field?.temporal?.range?' – ':'、');
  const option=flattenDocumentOptions(field?.options||[]).find(item=>String(typeof item==='object'?item.value:item)===String(value));
  return (typeof option==='object'?option.text??option.label:option) ?? value ?? '';
}

const button = (action, text, primary = false) => `<div class="mt-toolbar-item"><button type="button" class="mt-button mt-button-middle mt-button-${primary ? 'primary' : 'default'}" data-action="${action}"><span>${escape(text)}</span></button></div>`;
export const footer = page => { const has = action => !page?.production || page.requiredActions.includes(action); return `<div data-edit-footer class="mt-toolbar mt-toolbar-wrapper" placement="bottom" mode="popover" style="text-align:right"><div class="mt-toolbar-item"><div class="mt-space mt-space-horizontal">${has('cancel')?button('record-cancel','取消').replace('mt-toolbar-item','mt-space-item'):''}${has('save-next')?button('record-save-next','保存并新增').replace('mt-toolbar-item','mt-space-item'):''}</div></div>${has('save')?button('record-save','保存',true):''}</div><div data-browse-footer hidden class="mt-toolbar mt-toolbar-wrapper" placement="bottom" mode="popover" style="text-align:right">${has('edit')?button('record-enable-edit','编辑',true):''}</div>`; };

async function renderRecord(page, record) {
  const template = await fs.readFile(at('templates/mobile-list-card/record.html'), 'utf8');
  const view = globalThis.MobileListQuery.normalize(record, page.fields.find(field => field.key === 'VenderName')?.options, page.fieldMap, page.recordKey, page.production);
  const fields = page.listFields.map(field => {
    const isBoolean = page.production && page.fields.some(item => item.key === field.key && item.type === 'switch');
    const definition=[...page.fields,...page.listFields].find(item=>item.key===field.key&&item.control)||field;
    const documentControl=['reference','temporal'].includes(definition.control);
    const displayValue = page.queryMode==='fields' || isBoolean || documentControl ? ownValue(record,field.key) : ownValue(view, field.key) ?? ownValue(record, field.key);
    const shown = isBoolean && typeof displayValue === 'boolean' ? (displayValue ? '是' : '否') : labelValue(page, field.key, displayValue ?? '--');
    const value = escape(shown);
    const content = `<span data-display-field="${escape(field.key)}" data-display-suffix="${escape(field.suffix || '')}"${isBoolean ? ' data-display-boolean' : ''}${documentControl?' data-display-document-control':''}${definition.temporal?.range?' data-display-temporal-range':''}${definition.reference?.multiple?' data-display-reference-multiple':''}>${value}${escape(field.suffix || '')}</span>`;
    return `<div class="standard-list-card__field"><span class="standard-list-card__field-label">${escape(field.label)}<!-- -->:&nbsp;</span><span class="standard-list-card__field-value">${content}</span></div>`;
  }).join('');
  const actions = `<div class="mt-toolbar mt-toolbar-wrapper" placement="bottom" mode="popover" style="text-align:right">${page.actions.map(action => button('record-'+action, {edit:'编辑',copy:'复制',delete:'删除'}[action]).replace('mt-button-middle','mt-button-small')).join('')}</div>`;
  let html = fill(template, {id: escape(record[page.recordKey]), title:escape(page.production&&page.fieldMap?.customer?labelValue(page,page.fieldMap.customer,ownValue(record,page.fieldMap.customer)):page.queryMode==='fields' && !page.fieldMap?.customer ? record[page.recordKey] : view.customer), tone: escape(({开立:'start',审批中:'warning',已驳回:'danger',已审核:'success',已取消:'invalid'})[view.billStatus]), status: escape(view.billStatus), fields, actions});
  if(page.production&&!page.fieldMap.billStatus)html=html.replace(/<span class="mt-tag-out">[\s\S]*?<\/span><\/span><\/span>/,'');
  if (!page.detailPage || page.production && !page.requiredActions.includes('browse')) html = html.replaceAll(' data-action="record-browse"', '');
  return html;
}

async function renderFields(page, values, now) {
  const parts = [];
  for (const field of page.fields) {
    const kind = field.type === 'number' ? 'text' : field.type === 'radio' ? 'picker' : field.type;
    const template = await fs.readFile(at(`templates/mobile-detail-edit/field-${kind}.html`), 'utf8');
    const rawValue = ownValue(values, field.key) ?? field.default ?? (documentFieldAllowsArray(field)?[]:field.control==='temporal'?'':field.type === 'datetime' ? now : ['switch','checkbox'].includes(field.type) ? false : field.type==='selector' || field.type==='picker' && field.multiple ? [] : '');
    const value = field.dateMode==='day' ? String(rawValue).slice(0,10).replaceAll('-','/') : rawValue;
    const mark=template.match(/<template data-(?:checkbox|selector)-mark>([\s\S]*?)<\/template>/)?.[1] || '';
    const options = `<template data-options="${escape(field.key)}">${flattenDocumentOptions(field.options || []).map(option => `<span data-option-value="${escape(option.value)}"${option.code?` data-option-code="${escape(option.code)}"`:''}${option.alias?` data-option-alias="${escape(option.alias)}"`:''}${option.hidden?' hidden':''}>${escape(option.text??option.label??option.value)}</span>`).join('')}</template>`;
    let html = fill(template, {key: escape(field.key), label: escape(field.label), requiredMark: field.required ? '<span class="mt-form-item-required-asterisk">*</span>' : '',
      more: field.more ? 'true' : 'false', required: field.required ? 'true' : 'false', disabled: field.readonly || field.disabled || field.editable===false ? 'disabled data-always-disabled' : '',
      value: escape(documentFieldAllowsArray(field) || field.type==='selector' || field.type==='picker' && field.multiple?JSON.stringify(value):value), displayValue: escape(Array.isArray(value)?value.map(item=>labelValue(page,field.key,item)).join('、'):labelValue(page, field.key, value)), options,
      checked: String(value === true), checkedClass: value === true ? ' mt-switch-checked' : '', checkedAttribute: value === true ? 'checked' : '',
      checkboxCheckedClass:value===true?' mt-checkbox-checked':'', checkedIcon:value===true?mark:'', multiple:field.multiple?'data-multiple':'', columns:field.columns || 2,
      selectorOptions:field.type==='selector'?field.options.map(option=>`<div class="mt-selector-item${value.includes(option.value)?' mt-selector-item-active':''}${option.disabled?' mt-selector-item-disabled':''}" role="option" aria-selected="${value.includes(option.value)}" data-value="${escape(option.value)}"${option.disabled?' data-option-disabled':''}><div class="mt-selector-item-label"> ${escape(option.text)}</div>${value.includes(option.value)?mark:''}</div>`).join(''):''});
    if (field.type === 'number') html = html.replace('type="text"', 'type="number"');
    if (field.previewSequence && !page.production) html=html.replace(`data-field="${escape(field.key)}"`,`data-preview-sequence data-field="${escape(field.key)}"`);
    if (typeof field.placeholder==='string' && ['text','number','textarea','datetime'].includes(field.type)) html=html.replace(/placeholder="[^"]*"/,`placeholder="${escape(field.placeholder)}"`);
    if (field.type==='datetime' && field.pickerTitle) html=html.replace(`data-field="${escape(field.key)}"`,`data-field="${escape(field.key)}" data-picker-title="${escape(field.pickerTitle)}"`);
    if (field.dateMode==='day') html=html.replace(`data-field="${escape(field.key)}"`,`data-field="${escape(field.key)}" data-date-mode="day"`);
    if (field.type === 'radio') {
      html=html.replace('#icon-purchase-canzhao','#icon-arcarrow-ios-right');
      html=html.replace(`data-field="${escape(field.key)}"`, `data-field="${escape(field.key)}" data-radio-control data-radio-clearable="${field.mandatorySelection!==true}"${field.valueShape==='array'?' data-value-shape="array"':''}`);
      html=html.replace('<span class="mt-radio-control-items-selected-value">', `<div class="placeholder" data-radio-placeholder${String(value)!==''?' hidden':''}>${escape(field.placeholder || '请选择')}</div><span class="mt-radio-control-items-selected-value">`);
    }
    if (field.readonly) html = html.replace('placeholder="请输入"', 'placeholder=""');
    if (field.type === 'datetime' && field.control!=='temporal' && ownValue(values, field.key) == null && field.default == null) {
      html = html.replace(`data-field="${escape(field.key)}"`, `data-field="${escape(field.key)}" data-default-current-date`);
    }
    if (field.group === 'hyperlink') html=html.replace('data-field-row=', `data-link-part="${field.linkPart === 'text' ? 'text' : 'address'}" data-field-row=`);
    if(field.type==='picker'&&field.pickerMode==='wheel'){
      html=html.replace('data-field-row=','data-wheel-picker data-field-row=');
      html=html.replace('#icon-purchase-canzhao','#icon-arcarrow-ios-right');
    } else if (field.type === 'picker') {
      html=html.replace('data-field-row=', `data-reference-row data-reference-code-label="${escape(field.codeLabel || '编码')}" data-reference-name-label="${escape(field.nameLabel || '名称')}" data-field-row=`);
      if (field.multiple) html=html.replace(`data-field="${escape(field.key)}"`,`data-choice-reference data-field="${escape(field.key)}"`);
    }
    if (field.type === 'selector') html=html.replace('data-field-row=', 'data-selector-row data-field-row=');
    if(field.control==='reference'||field.control==='temporal'){
      const config=Object.fromEntries(['key','label','control','reference','temporal','options','backfill','optionSource','readonly','disabled','editable'].filter(key=>Object.prototype.hasOwnProperty.call(field,key)).map(key=>[key,field[key]]));
      html=html.replace(/(<div\b[^>]*data-field-row[^>]*>)/,'$1<template data-document-control>'+escape(JSON.stringify(config))+'</template>');
      if(field.control==='temporal'){
        html=html.replace(/<input\b[^>]*data-field="[^"]+"[^>]*>/,input=>{
          const hidden=input.replace('type="text"','type="hidden"').replace('data-field=',(field.temporal.range?'data-temporal-range ':'')+'data-field=');
          const display=Array.isArray(value)?value.join(' – '):value;
          const label=({date:'日期',month:'月份',time:'时间',datetime:'日期时间'})[field.temporal.kind]+(field.temporal.range?'范围':'');
          return hidden+'<input type="text" class="mt-input-box" data-temporal-display id="'+escape(field.key)+'" aria-label="'+escape(field.label)+'" readonly'+(field.readonly||field.disabled||field.editable===false?' disabled':'')+' placeholder="'+escape(field.placeholder||'请选择'+label)+'" value="'+escape(display)+'">';
        });
      }
    }
    parts.push(html);
  }
  return `<div class="mt-list mt-list-default" style="--border-top:unset;--border-bottom:unset"><div class="mt-list-body"><div class="mt-list-body-inner">${parts.join('')}</div></div></div>`;
}

function seedDOM(records, collections, recordKey) {
  return `<template data-initial-records>${records.map(record => `<div data-seed-id="${escape(record[recordKey])}">${seedValues(record,collections,escape)}</div>`).join('')}</template>`;
}

// Remove only the known static template demonstration block, keeping its enclosing layout.
function removeTemplateDiv(html, className) {
  const start=html.indexOf(`<div class="${className}"`);
  if(start<0)return html;
  const tags=/<\/?div\b[^>]*>/g;tags.lastIndex=start;let depth=0,match;
  while((match=tags.exec(html))){depth+=match[0].startsWith('</')?-1:1;if(depth===0)return html.slice(0,start)+html.slice(tags.lastIndex);}
  throw new Error('Unclosed template block: '+className);
}

export async function renderInstancePage(instance, page) {
  if (page.mode === workbenchMode) return renderWorkbenchPage(page);
  let html = await fs.readFile(at(`templates/${page.mode}/index.html`), 'utf8');
  const sprite = (await fs.readFile(at('src/img/icons.svg'),'utf8')).replace('<svg','<svg data-sprite-root');
  html = html.replace(/<svg\b[^>]*data-sprite-root[^>]*>[\s\S]*?<\/svg>/g,'');
  html = html.replace(/(<body[^>]*>)/, '$1'+sprite);
  const records = [...instance.datasets[page.dataset]].sort((a,b) => (Date.parse(b.CreateTime) || 0) - (Date.parse(a.CreateTime) || 0));
  const date = instance.now ? new Date(instance.now) : new Date();
  const pad = n => String(n).padStart(2,'0');
  const now = `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  if(page.mode==='mobile-dashboard'){
    html=fill(html,renderDashboard(page,records,escape));
    const home=instance.pages.find(other=>other.mode===workbenchMode&&other.home.tabs.some(tab=>(tab.analytics||[]).some(group=>group[2]===page.key||group[1].some(metric=>metric[3]?.target===page.key))));
    if(home)html=html.replace('<header>',`<header><a class="mobile-dashboard-return" aria-label="返回工作台" href="${escape(home.key)}.html">返回工作台</a>`);
  }else if (page.mode === 'mobile-list-card') {
    html = fill(html, {title: escape(page.title), searchPlaceholder: escape(page.searchPlaceholder || (page.production?'搜索'+page.searchFields.map(key=>page.listFields.find(field=>field.key===key)?.label||key).join('、'):'搜索编码、客户、交易类型')),
      count: String(records.length), records: (await Promise.all(records.map(record => renderRecord(page, record)))).join('')});
    const home = instance.pages.find(item => item.mode === workbenchMode);
    if (home) html = html.replace('<div class="mt-navbar-back" data-action="record-back">', `<a class="mt-navbar-back" aria-label="返回工作台" href="${home.key}.html">`).replace('</svg></div><div class="mt-navbar-custom-left">', '</svg></a><div class="mt-navbar-custom-left">');
    if (!page.detailPage || page.production && !page.requiredActions.includes('create')) html = html.replace('data-action="record-create"', 'hidden');
    if (page.queryMode==='fields') html=html.replace(' data-native-list-query','').replace('<div class="standard-list-card__query">','<div class="standard-list-card__query" hidden style="display:none">');
    const prototype = await renderRecord(page, records[0] || {[page.recordKey]:'prototype',status:'开立',sceneTags:[]});
    html = html.replace('</body>', `<template data-row-prototype>${prototype}</template><template data-empty-row><div class="mt-list-item"><div class="mt-list-item-content"><div class="mt-list-item-content-main"><div class="standard-list-card__empty"><div class="mt-empty" fieldid="standard-mobile-list-empty"><div class="mt-empty-image-container"><img class="mt-empty-image" src="../../assets/img/empty-no-data.svg" alt="empty" fieldid="standard-mobile-list-empty_image"></div><div class="mt-empty-description" fieldid="standard-mobile-list-empty_description">暂无数据~</div></div></div></div></div></div></template></body>`);
  } else if (['mobile-detail-browse','mobile-detail-flow-browse'].includes(page.mode)) {
    html = renderBrowsePage(html, page, records, escape);
  } else if (page.mode === 'mobile-detail-edit') {
    html = fill(html, {title: escape(page.title), fields: await renderFields(page, page.initialValues || {}, instance.now ? now : ''), footer: footer(page), collections: renderCollections(page.collections || [],page.initialValues || {},escape), attachments: page.production ? '' : await fs.readFile(at('templates/partials/attachments.html'),'utf8')});
    if(page.production){if(page.requiredActions.includes('upload'))html=html.replace('data-ui="image-uploader"','data-ui="image-uploader" data-production-attachments').replace('standard-detail-edit__attachment-title">附件</div>','standard-detail-edit__attachment-title">图片附件（本地保存，单张≤1 MiB，合计≤2 MiB）</div>');else html=removeTemplateDiv(html,'standard-detail-edit__attachment');if(!page.fields.some(field=>field.more))html=removeTemplateDiv(html,'standard-detail-edit__more');}
    else html=removeTemplateDiv(html,'standard-detail-edit__image-attachments');
    if (page.requiredOnly) {
      if (page.requiredOnly.default != null && typeof page.requiredOnly.default !== 'boolean') throw new Error('requiredOnly.default must be boolean');
      const checked = page.requiredOnly.default === true;
      const toggle = `<div data-required-filter class="mobile-required-filter"><span>${escape(page.requiredOnly.label || '只看必填项')}</span><div class="mt-switch${checked ? ' mt-switch-checked' : ''}" data-ui="switch" data-action="record-required-only" role="switch" aria-label="只看必填项" aria-checked="${checked}" aria-disabled="false"><input type="checkbox" data-required-only-input ${checked ? 'checked' : ''}><div class="mt-switch-checkbox"><div class="mt-switch-handle"></div><div class="mt-switch-inner"></div></div></div></div>`;
      html = html.replace('<div class="standard-detail-edit__form-shell">', toggle + '<div class="standard-detail-edit__form-shell">');
    }
  }

  const attrs = {...(instance.previewTheme ? {'data-mobile-preview-theme':instance.previewTheme} : {}), 'data-mobile-page': page.mode, 'data-mobile-key':page.key, 'data-search-fields':page.searchFields.join(','), 'data-mobile-namespace':instance.name+':'+page.dataset+(page.recordKey==='OrderNo'?'':':'+page.recordKey),
    'data-detail-page': page.detailPage ? `${page.detailPage}.html` : '', 'data-list-page':page.listPage ? `${page.listPage}.html` : '',
    'data-title-edit':page.title, 'data-title-browse':page.browseTitle || page.title, 'data-title-copy':page.copyTitle || page.title, 'data-clock':instance.now || ''};
  if (instance.version===2) {
    attrs['data-production-mode']='reviewed-production';
    attrs['data-allowed-actions']=page.requiredActions.join(',');
    if (page.mode==='mobile-detail-edit') {
      const incoming=instance.pages.filter(item=>item.mode==='mobile-list-card' && item.detailPage===page.key && item.dataset===page.dataset);
      attrs['data-allowed-modes']=['create','edit','copy'].filter(action=>page.requiredActions.includes(action)||incoming.some(item=>item.requiredActions.includes(action))).join(',');
    }
    if (instance.pages.some(item => item.dataset === page.dataset && item.requiredActions?.includes('upload'))) attrs['data-attachment-lock']='true';
  }
  if(page.mode==='mobile-list-card'){
    const sources=instance.pages.filter(item=>item.mode==='mobile-dashboard'&&item.dashboard.charts.some(chart=>chart.detailPage===page.key));
    if(sources.length)attrs['data-dashboard-sources']=JSON.stringify(Object.fromEntries(sources.map(source=>[source.key,[...new Set([...source.dashboard.filters.map(f=>f.key),...source.dashboard.charts.filter(c=>c.detailPage===page.key).flatMap(c=>[c.dimension,...(c.filters||[])])])]])));
  }
  const parentFields=[...new Set(instance.pages.filter(item=>item.dataset===page.dataset&&item.hierarchy).map(item=>item.hierarchy.parentField))];
  if(parentFields.length)attrs['data-hierarchy-parents']=parentFields.join(',');
  if(page.hierarchy){attrs['data-parent-field']=page.hierarchy.parentField;attrs['data-hierarchy-label']=page.hierarchy.labelField;}
  if(page.adaptive)attrs['data-adaptive']=page.adaptive;
  if(page.hierarchy||page.adaptive)html=html.replace('</body>','<script src="../../assets/js/components/list-context.js"></script></body>');
  if(page.adaptive||instance.pages.some(item=>item.adaptive==='list-detail'&&item.detailPage===page.key)){
    html=html.replace(/<meta data-native-viewport[^>]*>/,'<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">');
  }
  if (page.recordKey!=='OrderNo') attrs['data-record-key']=page.recordKey;
  if (page.recordStorage!=='local') attrs['data-record-storage']=page.recordStorage;
  if (page.fieldMap?.customer) attrs['data-display-title']=page.fieldMap.customer;
  html = html.replace('<body', '<body ' + Object.entries(attrs).map(([key,value]) => `${key}="${escape(value)}"`).join(' '));
  const dictionaryFields = new Map([...page.listFields, ...page.fields].filter(field => field.options).map(field => [field.key, field]));
  const dictionaries = [...dictionaryFields.values()].map(field => `<template data-label-options="${field.key}">${flattenDocumentOptions(field.options).map(option => `<span data-option-value="${escape(typeof option==='object'?option.value:option)}">${escape(typeof option==='object'?option.text??option.label:option)}</span>`).join('')}</template>`).join('');
  const fieldMap = page.fieldMap ? `<template data-field-map>${Object.entries(page.fieldMap).map(([role,key])=>`<span data-role="${role}" data-key="${escape(key)}"></span>`).join('')}</template>` : '';
  const queryLabels=page.production?`<template data-query-fields>${Object.entries(page.queryLabels).map(([role,label])=>`<span data-role="${escape(role)}">${escape(label)}</span>`).join('')}</template><template data-query-statuses>${page.queryStatuses.map(item=>`<span data-value="${escape(item.value)}">${escape(item.label)}</span>`).join('')}</template>`:'';
  html = html.replace('</body>', queryLabels + dictionaries + fieldMap + seedDOM(records,page.recordCollections,page.recordKey) + `<script src="../../assets/js/core/records.js"></script><script src="../../assets/js/core/datetime.js"></script><script src="../../assets/js/core/list-query.js"></script><script src="../../assets/js/components/list-query.js"></script><script src="../../assets/js/record-actions.js"></script></body>`);
  return html;
}

// The shell and the frame layout carry the same tab-bar block; both must be rebuilt from the
// instance, otherwise their demo data-tab-page values (list-card.html / detail-edit.html)
// survive into the delivery and mobile-frame.js points the iframe at pages that were never built.
const rebuildTabs = (html, instance) => {
  const start = html.indexOf('<div class="mt-tab-bar-wrap">');
  const end = html.indexOf('\n      </div>\n    </div>', start);
  if (start < 0 || end < 0) throw new Error('Shell navigation slot not found');
  return html.slice(0, start) + '<div class="mt-tab-bar-wrap">' + instance.pages.map(page =>
    `<div class="mt-tab-bar-item${page.key === instance.entry ? ' mt-tab-bar-item-active' : ''}" data-tab="${page.key}" data-tab-title="${escape(page.title)}" data-tab-page="${page.key}.html" role="tab" aria-selected="${page.key === instance.entry}"><span class="mt-tab-bar-item-title">${escape(page.title)}</span></div>`).join('') + html.slice(end);
};

export function renderNavigation(html, instance, kind) {
  if (instance.previewTheme) html = html.replace('<body', '<body data-mobile-preview-theme="' + escape(instance.previewTheme) + '"');
  if (kind === 'shell') {
    if (instance.version === 2 && instance.pages.some(page => page.requiredActions?.includes('upload'))) html = html.replace('data-shell-stage src=', 'data-shell-guard="true" data-shell-stage src=');
    html = rebuildTabs(html, instance);
    html = html.replace(/(data-shell-stage src=")[^"]+/, `$1${instance.entry}.html`);
  } else if (kind === 'frame') {
    html = rebuildTabs(html, instance);
  } else {
    html = html.replace(/<div class="mt-preview-tab[^>]*data-preview-page="[^"]+"[^>]*>[^<]*<\/div>/g, '');
    html = html.replace('<div class="mt-preview-bar" data-preview-bar>', '<div class="mt-preview-bar" data-preview-bar>' + instance.pages.map(page => `<button type="button" class="mt-preview-tab${page.key === instance.entry ? ' mt-preview-tab-active' : ''}" data-preview-key="${page.key}" data-preview-page="${page.key}.html" aria-pressed="${page.key === instance.entry}">${escape(page.title)} · ${page.mode === 'mobile-list-card' ? '列表' : '详情'}</button>`).join(''));
    html = html.replace('src="../index.html"', `src="${instance.entry}.html"`);
  }
  return html;
}
