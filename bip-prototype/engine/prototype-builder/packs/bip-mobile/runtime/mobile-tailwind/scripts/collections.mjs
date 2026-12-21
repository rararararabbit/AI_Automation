const own = (object,key) => Object.prototype.hasOwnProperty.call(object,key) ? object[key] : undefined;
const safeKey = key => /^[A-Za-z][A-Za-z0-9_]*$/.test(key || '');
const scalar = value => value == null || ['string','boolean'].includes(typeof value) || typeof value==='number' && Number.isFinite(value);

export function validateCollections(definitions, rows, label) {
  if (!Array.isArray(definitions)) throw new Error(`Collections must be an array: ${label}`);
  const keys=new Set();
  for (const definition of definitions) {
    if (!safeKey(definition.key) || keys.has(definition.key)) throw new Error(`Invalid collection key: ${definition.key}`);
    keys.add(definition.key);
    if (definition.editable != null && typeof definition.editable !== 'boolean') throw new Error(`Collection editable must be boolean: ${definition.key}`);
    if (definition.total && (!safeKey(definition.total.key) || typeof definition.total.label!=='string' || !Number.isInteger(definition.total.precision) || definition.total.precision<0 || definition.total.precision>8)) throw new Error(`Invalid collection total: ${definition.key}`);
    if (definition.materials && (!Array.isArray(definition.materials) || definition.materials.some(item=>typeof item.code!=='string' || typeof item.name!=='string' || !item.record || typeof item.record!=='object' || Array.isArray(item.record) || Object.entries(item.record).some(([key,value])=>!safeKey(key) || !scalar(value))))) throw new Error(`Invalid material options: ${definition.key}`);
    if (definition.materials?.some(item=>item.image && (typeof item.image!=='string' || !item.image.startsWith('../../assets/img/') || item.image.slice(6).split('/').includes('..')))) throw new Error(`Material image must be a local asset: ${definition.key}`);
    if (definition.collapsed != null && typeof definition.collapsed !== 'boolean') throw new Error(`Collection collapsed must be boolean: ${definition.key}`);
    if (!safeKey(definition.rowKey) || typeof definition.label!=='string' || !Array.isArray(definition.fields) || !definition.fields.length) throw new Error(`Invalid collection definition: ${definition.key}`);
    const fields=definition.fields.map(field=>field.key);
    if (definition.fields.some(field=>field.precision!=null && (!Number.isInteger(field.precision) || field.precision<0 || field.precision>8))) throw new Error(`Invalid collection precision: ${definition.key}`);
    if (new Set(fields).size!==fields.length || fields.some(key=>!safeKey(key)) || definition.fields.some(field=>typeof field.label!=='string' || !['text','number'].includes(field.type || 'text'))) throw new Error(`Invalid collection fields: ${definition.key}`);
    if (definition.actions?.length) throw new Error('Collection row actions are not implemented');
    for (const record of rows) {
      const values=own(record,definition.key);
      if (values===undefined) continue;
      if (!Array.isArray(values)) throw new Error(`Collection must contain rows: ${definition.key}`);
      const rowIds=new Set();
      for (const row of values) {
        if (!row || typeof row!=='object' || Array.isArray(row)) throw new Error(`Invalid collection row: ${definition.key}`);
        const id=own(row,definition.rowKey);
        if (!['string','number'].includes(typeof id) || String(id)==='' || typeof id==='number'&&!Number.isFinite(id) || rowIds.has(String(id))) throw new Error(`Collection row identity must be unique: ${definition.key}`);
        rowIds.add(String(id));
        if (Object.entries(row).some(([key,value])=>!safeKey(key) || !scalar(value))) throw new Error(`Nested collection row value is unsupported: ${definition.key}`);
      }
    }
  }
  for (const row of rows) for (const [key,value] of Object.entries(row)) {
    if (!keys.has(key) && value!==null && typeof value==='object' && (!Array.isArray(value) || value.some(v=>v!==null&&typeof v==='object'))) throw new Error(`Undeclared record collection: ${key}`);
  }
}

export function seedValues(object, definitions, escape) {
  const collections=new Set(definitions.map(item=>item.key));
  return Object.entries(object).map(([key,value])=>{
    if (collections.has(key) && Array.isArray(value)) return `<div data-seed-collection="${escape(key)}">${value.map(row=>`<div data-seed-row>${seedValues(row,[],escape)}</div>`).join('')}</div>`;
    if (Array.isArray(value) && !value.length) return `<span data-seed-key="${escape(key)}" data-array-empty></span>`;
    return (Array.isArray(value)?value:[value]).map(item=>`<span data-seed-key="${escape(key)}"${Array.isArray(value)?' data-array':''} data-value-type="${item===null?'null':typeof item}" data-value="${escape(item)}"></span>`).join('');
  }).join('');
}

export function renderCollections(definitions, initial, escape) {
  return definitions.map(definition=>{
    const icon=name=>`<svg viewBox="0 0 1024 1024" fill="currentColor" aria-hidden="true"><use href="#icon-${name}"></use></svg>`;
    const rowTemplate=row=>definition.editable ? `<div class="mobile-collection-row mobile-line-record" data-collection-row="${escape(own(row,definition.rowKey) ?? '')}"><div class="mobile-line-summary"><div class="mobile-line-image"><img src="../../assets/img/detail-edit/line-placeholder.svg" alt=""></div><div>${definition.fields.filter(field=>!field.hidden&&!field.stepper).map(field=>`<div class="mobile-collection-field"><span>${escape(field.label)}: </span><span data-collection-field="${escape(field.key)}">${escape(own(row,field.key) ?? '--')}</span></div>`).join('')}</div></div><div class="mobile-line-quantities">${definition.fields.filter(field=>field.stepper).map(field=>`<label>${escape(field.label)}: <span class="mt-stepper" data-ui="stepper" data-min="0"><button type="button" class="mt-button mt-stepper-minus" data-stepper="minus" aria-label="减少${escape(field.label)}">${icon('material-jian')}</button><span class="mt-stepper-middle mt-stepper-input mt-input"><span class="mt-input-content"><input type="number" min="0" class="mt-input-box" data-collection-input="${escape(field.key)}"${Number.isInteger(field.precision)?` data-precision="${field.precision}"`:''} aria-label="${escape(field.label)}" value="${escape(own(row,field.key) ?? 0)}"></span></span><button type="button" class="mt-button mt-stepper-plus" data-stepper="plus" aria-label="增加${escape(field.label)}">${icon('arcplus')}</button></span></label>`).join('')}</div><div class="mt-toolbar mobile-line-toolbar">${[['delete','删除'],['copy','复制'],['price','取价']].map(([key,label])=>`<button type="button" class="mt-button mt-button-small mt-button-default" data-action="record-line-${key}">${label}</button>`).join('')}</div></div>` : `<div class="mobile-collection-row" data-collection-row="${escape(own(row,definition.rowKey) ?? '')}">${definition.fields.map(field=>`<div class="mobile-collection-field"><span>${escape(field.label)}</span><span data-collection-field="${escape(field.key)}">${escape(own(row,field.key) ?? '--')}</span></div>`).join('')}</div>`;
    const rows=initial[definition.key] || [];
    const tools=definition.editable ? `<div class="mobile-collection-tools"><button type="button" class="mt-button mt-button-small" data-action="record-collection-add"><svg viewBox="0 0 1024 1024" fill="currentColor"><use href="#icon-purchase-xuanzeshangpin1"></use></svg><span>添加</span></button><button type="button" class="mt-button mt-button-small" data-action="record-collection-batch"><svg viewBox="0 0 1024 1024" fill="currentColor"><use href="#icon-purchase-pigai"></use></svg><span>批改</span></button><button type="button" class="mt-button mt-button-small" data-action="record-collection-more"><span>更多</span></button></div>` : '';
    const total=definition.total?`<div class="mt-notice mobile-line-total" data-collection-total="${escape(definition.total.key)}" data-total-precision="${definition.total.precision || 0}"${rows.length?'':' hidden'}>${escape(definition.total.label)} : <strong data-total-value>0</strong></div>`:'';
    const options=`<template data-material-options>${(definition.materials || []).map(item=>`<div data-material-code="${escape(item.code)}" data-material-name="${escape(item.name)}" data-material-spec="${escape(item.spec || '')}" data-material-model="${escape(item.model || '')}" data-material-image="${escape(item.image || '')}">${seedValues(item.record,[],escape)}</div>`).join('')}</template>`;
    return `<section class="mobile-collection" data-collection="${escape(definition.key)}" data-row-key="${escape(definition.rowKey)}" data-required="${definition.required===true}"><button type="button" class="mobile-collection-heading" data-action="record-collection-toggle" aria-expanded="${!definition.collapsed}"><h3>${escape(definition.label)} (<span data-collection-count>${rows.length}</span>)</h3><svg viewBox="0 0 1638 1024" fill="currentColor"><use href="#icon-purchase-xialashaixuanjiantou"></use></svg></button><div data-collection-content${definition.collapsed?' hidden':''}>${tools}${total}${definition.editable?'<button type="button" class="mt-button mt-button-text mobile-line-batch" data-action="record-collection-select" data-collection-batch-select hidden>批量选择</button>':''}<div data-collection-rows>${rows.map(rowTemplate).join('')}</div><div data-collection-empty${rows.length || definition.editable?' hidden':''}>${escape(definition.emptyText || '暂无明细')}</div></div><template data-collection-row-template>${rowTemplate({})}</template><template data-collection-fields>${definition.fields.map(field=>`<span data-key="${escape(field.key)}" data-type="${escape(field.type || 'text')}"${field.stepper?' data-stepper-field':''}>${escape(field.label)}</span>`).join('')}</template>${options}<template data-collection-initial>${rows.map(row=>`<div data-seed-row>${seedValues(row,[],escape)}</div>`).join('')}</template></section>`;
  }).join('');
}
