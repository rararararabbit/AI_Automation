import {DOCUMENT_FIELD_PROPS,validateDocumentFieldConfig} from './document-field-semantics.mjs';

const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const identifier=value=>typeof value==='string'&&/^[A-Za-z][A-Za-z0-9_-]*$/.test(value)&&!['__proto__','constructor','prototype'].includes(value);
const ensure=(ok,message)=>{if(!ok)throw new Error('Tree record identity: '+message);};
const visibleFields=page=>[
 ...(page.config?.groups||[]).flatMap(group=>group.fields||[]),
 ...(page.config?.queryFields||[]),
 ...Object.values(page.config?.tables||{}).flatMap(table=>table.columns||[]),
 ...(page.businessDialogs||[]).flatMap(dialog=>dialog.fields||[]),
 ...(page.fields||[]),...(page.listFields||[])
];
function identityDescriptor(dataset){
 const field=dataset.identityField;
 ensure(object(field),'identityField must be a field descriptor');
 const keys=['key','label','type','options','required','requiredOnCreate','requiredOnCreateQuote','readonly','disabled','min','linkTarget',...DOCUMENT_FIELD_PROPS];
 for(const key of Object.keys(field))ensure(keys.includes(key),'unknown field property: '+key);
 validateDocumentFieldConfig(field,ensure);
 ensure(identifier(field.key)&&typeof field.label==='string'&&field.label.trim(),'field key and label required');
 ensure(field.type==='text'&&field.required===true&&field.readonly===true,'identityField must be required readonly text');
 ensure(!['options','control','reference','referenceObject','referenceScenario','temporal','linkTarget','backfill','requiredOnCreate','requiredOnCreateQuote','min'].some(key=>Object.hasOwn(field,key)),'identityField must use generated plain text semantics');
 ensure(field.disabled===undefined||field.disabled===false,'identityField cannot be disabled');
 ensure(Array.isArray(dataset.declaredFields)&&dataset.declaredFields.includes(field.key),'identityField must name a declared dataset field');
 ensure(object(dataset.declaredFieldLabels)&&dataset.declaredFieldLabels[field.key]===field.label,'identityField label must match the declared dataset field');
 ensure(Array.isArray(dataset.records),'dataset records required');
 const values=dataset.records.map(row=>row?.[field.key]);
 ensure(values.every(value=>typeof value==='string'&&value.trim())&&new Set(values).size===values.length,'identityField record values must be unique nonempty strings');
 return field;
}
export function treeRecordIdentityField(page,dataset){
 if(dataset?.identityField===undefined||!page?.config?.treeRecord)return null;
 const field=identityDescriptor(dataset);
 ensure(page.template==='DetailPageTinperTemplateEdit','identityField requires the native tree record editor');
 ensure(page.config.identity===field.key&&page.config.treeRecord.fields?.id===field.key,'identityField must match config.identity and treeRecord.fields.id');
 ensure(!visibleFields(page).some(item=>item.key===field.key),'identityField must remain outside visible fields');
 return field;
}
export function validateTreeRecordIdentityDataset(instance,name){
 const dataset=instance.datasets?.[name];
 if(dataset?.identityField===undefined)return null;
 const pages=(instance.pages||[]).filter(page=>page.dataset===name),trees=pages.filter(page=>page.config?.treeRecord);
 ensure(trees.length>0,'identityField requires a tree record page in its own dataset');
 const field=identityDescriptor(dataset);
 for(const page of trees)treeRecordIdentityField(page,dataset);
 for(const page of pages){
  ensure(!visibleFields(page).some(item=>item.key===field.key),'identityField cannot duplicate a visible field: '+page.key);
  if(page.config?.identity!==undefined)ensure(page.config.identity===field.key,'dataset pages must use the same declared identity: '+page.key);
 }
 return field;
}
