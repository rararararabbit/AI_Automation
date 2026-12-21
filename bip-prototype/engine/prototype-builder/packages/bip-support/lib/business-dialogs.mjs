import {validateInlineAlerts} from './inline-alerts.mjs';
import {validateDocumentEditAppearance,validateDocumentEditAppearanceShape} from './document-edit-appearance.mjs';
import {DOCUMENT_FIELD_PROPS,validateDocumentFieldConfig,projectDocumentOptions} from './document-field-semantics.mjs';

export const BUSINESS_DIALOG_FIELD_TYPES=Object.freeze(['text','textarea','number','money','date','select','checkbox']);
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const identifier=value=>typeof value==='string'&&/^[A-Za-z][A-Za-z0-9_-]*$/.test(value)&&!['__proto__','constructor','prototype','id','details'].includes(value);
const text=value=>typeof value==='string'&&Boolean(value.trim());
const fail=message=>{throw Object.assign(Error('BUSINESS_DIALOG_INVALID: '+message),{code:'BUSINESS_DIALOG_INVALID'});};
const need=(value,message)=>{if(!value)fail(message);};
const only=(value,keys,where)=>{need(object(value),where+' must be an object');for(const key of Object.keys(value))need(keys.includes(key),'unsupported '+where+'.'+key);};
const quote=(value,source,where)=>{need(text(value),where+' requires a sourceQuote');if(source!==undefined)need(typeof source==='string'&&source.includes(value),where+' sourceQuote must occur verbatim in the current original requirement');};
const hasValue=value=>Array.isArray(value)?value.length>0:value!==undefined&&value!==null&&value!=='';
const fieldProps=['key','label','type','options','required','readonly','disabled','min',...DOCUMENT_FIELD_PROPS];
const topKeys=['key','title','sourceQuote','trigger','cardPresentation','fields','layout','appearance','submit','inlineAlerts'];

export function validateBusinessDialogLayout(layout,where='layout'){
 if(layout===undefined)return;
 only(layout,['preset','columns'],where);
 need(['mdf-400','mdf-600','mdf-800','mdf-1100'].includes(layout.preset),where+'.preset must name a published MDF dialog preset');
 need([1,2].includes(layout.columns),where+'.columns must be 1 or 2');
 need(layout.columns===1||['mdf-800','mdf-1100'].includes(layout.preset),'two-column dialogs require mdf-800 or mdf-1100');
}

/** Closed compiled shape; source provenance is rechecked during production sealing. */
export function validateBusinessDialogSpecs(dialogs,{page,source,validateField}={}){
 if(dialogs===undefined)return [];
 need(Array.isArray(dialogs)&&dialogs.length>0,'businessDialogs must be a nonempty array');
 need(['list','tree-list','StandardListTinperTemplate','ApiSupportPublish'].includes(page?.kind||page?.template),'businessDialogs require an existing standard PC list');
 const actions=page.actions||page.requiredActions||[],keys=new Set(),triggers=new Set();
 for(const item of dialogs){
  only(item,topKeys,'businessDialog');
  need(identifier(item.key)&&!keys.has(item.key),'dialog keys must be unique safe identifiers');keys.add(item.key);
  need(text(item.title),'dialog title is required');quote(item.sourceQuote,source,item.key);
  validateInlineAlerts(item.inlineAlerts,{source,scope:'dialog'});
  only(item.trigger,['scope','action'],item.key+'.trigger');
  const trigger=item.trigger.scope+'/'+item.trigger.action,treeTrigger=item.trigger.scope==='tree';
  if(treeTrigger){
   need(['tree-list','ApiSupportPublish'].includes(page.kind||page.template)&&!page.config?.treeRecord&&!page.treeRecord,'tree dialogs require a standard tree-list without legacy treeRecord configuration');
   need(['create-sibling','create-child','edit','copy'].includes(item.trigger.action),'unsupported tree dialog trigger');
  }
  need((['toolbar/create','row/edit'].includes(trigger)||treeTrigger)&&!triggers.has(trigger),'dialog trigger must be unique toolbar/create, row/edit, or a supported standard tree-list action');triggers.add(trigger);
  need(actions.includes(item.trigger.action),'dialog trigger action must be declared by its page');
  only(item.submit,['action','sourceQuote'],item.key+'.submit');
  need(item.submit.action===(item.trigger.action==='edit'?'update':'create'),'dialog submit must match its trigger');
  quote(item.submit.sourceQuote,source,item.key+'.submit');
  need(Array.isArray(item.fields)&&item.fields.length>0,'dialog fields must be nonempty');
  const fieldKeys=new Set();
  for(const field of item.fields){
   only(field,fieldProps,'businessDialog.fields[]');
   for(const flag of ['required','readonly','disabled'])need(field[flag]===undefined||typeof field[flag]==='boolean','dialog field '+flag+' must be boolean');
   need(identifier(field?.key)&&!fieldKeys.has(field.key),'dialog fields must be unique safe record fields');fieldKeys.add(field.key);
   need(BUSINESS_DIALOG_FIELD_TYPES.includes(field.type),'unsupported formal dialog field type: '+field.type);
   need(text(field.label),'dialog field label is required');validateDocumentFieldConfig(field,need);
   validateField?.(field,'dialog '+item.key+'.'+field.key);
   if(field.options!==undefined||field.type==='select'||['period','reference'].includes(field.control))need(Array.isArray(field.options),'dialog selection requires an explicit candidate array: '+field.key);
  }
  if(item.cardPresentation!==undefined){
   need(item.cardPresentation==='inline'&&trigger==='row/edit'&&['list','StandardListTinperTemplate'].includes(page.kind||page.template)
    &&actions.includes('browse')&&text(page.routes?.detail),'inline card editing requires a standard list with browse, an explicit detail route and a row edit action');
   need(item.fields.some(field=>!field.readonly&&!field.disabled),'inline card editing requires a writable field');
  }
  need(item.layout!==undefined,'formal businessDialog requires an explicit standard layout');
  validateBusinessDialogLayout(item.layout,item.key+'.layout');
  need(item.layout.preset!=='mdf-400'||item.fields.length<=3,'mdf-400 supports at most three input items; select a larger published preset');
  if(source===undefined)validateDocumentEditAppearanceShape(item.appearance,{where:item.key+'.appearance'});
  else validateDocumentEditAppearance(item.appearance,{source,where:item.key+'.appearance'});
 }
 return dialogs;
}

/** Plans reuse entity fields. No separate unvalidated HTML, callbacks or field schema. */
export function compileBusinessDialogs(dialogs,{page,entity,source}={}){
 if(dialogs===undefined)return undefined;
 need(typeof source==='string','compilation requires the current original requirement');
 need(Array.isArray(dialogs)&&dialogs.length>0,'businessDialogs must be a nonempty array');
 need(object(entity)&&Array.isArray(entity.fields),'dialog entity fields are required');
 const defaults={...entity.defaults,...Object.fromEntries(entity.fields.filter(field=>field.default!==undefined).map(field=>[field.key,field.default]))};
 const compiled=dialogs.map(item=>{
  only(item,['key','title','sourceQuote','trigger','cardPresentation','fieldKeys','layout','appearance','submit','inlineAlerts'],'page.businessDialogs[]');
  need(Array.isArray(item.fieldKeys)&&item.fieldKeys.length&&item.fieldKeys.every(identifier)&&new Set(item.fieldKeys).size===item.fieldKeys.length,'dialog fieldKeys must be nonempty unique safe identifiers');
  const creating=item.trigger?.scope==='toolbar'&&item.trigger?.action==='create'||item.trigger?.scope==='tree'&&['create-sibling','create-child','copy'].includes(item.trigger?.action);
  if(creating){
   need(item.fieldKeys.includes(entity.identity),'create dialog must expose its declared record identity');
   for(const field of entity.fields.filter(field=>field.required||field.requiredOnCreate))need(item.fieldKeys.includes(field.key)||hasValue(defaults[field.key]),'create dialog omits required field without a declared default: '+field.key);
  }
  const fields=item.fieldKeys.map(key=>{
   const field=entity.fields.find(candidate=>candidate.key===key);need(field,'unknown entity field: '+key);
   quote(field.sourceQuote,source,item.key+'.field.'+key);
   need(BUSINESS_DIALOG_FIELD_TYPES.includes(field.type),'unsupported formal dialog field type: '+field.type);
   validateDocumentFieldConfig(field,need);
   if(creating&&(field.required||field.requiredOnCreate)&&(field.readonly||field.disabled))need(hasValue(defaults[field.key]),'required fixed create field requires a declared default: '+field.key);
   const projected={key:field.key,label:field.label,type:field.type,...Object.fromEntries(['readonly','disabled','min',...DOCUMENT_FIELD_PROPS].filter(key=>field[key]!==undefined).map(key=>[key,structuredClone(field[key])]))};
   if(field.required||creating&&field.requiredOnCreate)projected.required=true;
   if(field.options!==undefined){need(Array.isArray(field.options),'dialog selection requires an explicit candidate array: '+field.key);projected.options=projectDocumentOptions(field.options);}
   return projected;
  });
  return {...structuredClone(item),fieldKeys:undefined,fields};
 }).map(({fieldKeys,...item})=>item);
 validateBusinessDialogSpecs(compiled,{page,source});
 return compiled;
}

export const hasBusinessDialog=(page,action)=>(page.businessDialogs||[]).some(item=>item.trigger?.action===action);
export const businessDialogControlKeys=page=>(page.businessDialogs||[]).map(item=>'dialog:'+page.key+'.'+item.key);
export const businessDialogQuotes=page=>(page.businessDialogs||[]).flatMap(item=>[item.sourceQuote,item.submit.sourceQuote,item.appearance?.sourceQuote,...(item.inlineAlerts||[]).map(alert=>alert.sourceQuote)].filter(Boolean));
