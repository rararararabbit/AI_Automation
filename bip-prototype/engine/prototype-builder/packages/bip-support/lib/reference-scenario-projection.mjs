import {documentMarkdownFieldTables} from './document-markdown-fields.mjs';
import {assertProtectedSource,maskingClauses} from './protected-display.mjs';
import {documentFieldDescriptions,documentMainTableTitle,selfReferenceDisplayKey} from './document-field-semantics.mjs';
import {documentScenarioDefinitionSource,hasDocumentFieldSourceDeclaration,hasIndependentDocumentQuerySource,analyzeDocumentReferenceScenario,validateDocumentReferenceScenario} from './document-reference-scenarios.mjs';
import {requiresParsedRequirementInput} from './requirement-input.mjs';

const fail=(ok,message)=>{if(!ok)throw new Error(message);};
const documentKinds=new Set(['edit','detail','flow','switch']);
const visible=(page,key)=>!Array.isArray(page.fieldKeys)||page.fieldKeys.includes(key);

function inspect(field,{source,parsedInput,scope,where,ensure,fieldLabels,referenceAliases},out){
 // Structural field errors retain the existing formal/native validators.
 if(!field||typeof field!=='object'||typeof field.label!=='string')return;
 ensure(typeof source==='string','REFERENCE_SCENARIO_NEEDS_REVIEW: original requirement text is required: '+where);
 const binding=field.reference?.selfLabel;
 if(binding!==undefined){
  const target=selfReferenceDisplayKey(binding?.sourceQuote,documentMainTableTitle(source),fieldLabels,field,documentFieldDescriptions(source));
  ensure((scope==='header'||scope==='dialog')&&target&&target===binding?.targetLabelKey,'REFERENCE_LABEL_TARGET_INVALID: '+where);
 }
 const nameBinding=referenceNameSource(field,{source,parsedInput,scope,referenceAliases});
 const result=validateDocumentReferenceScenario(nameBinding?.field||field,{source,parsedInput,scope,ensure:(ok,message)=>ensure(ok,message+' ['+where+']')});
 if(result.status!=='NOT_REFERENCE'||field.referenceScenario!=null)out.push({where,scope,status:result.status,scenario:result.scenario,...(nameBinding?{sourceLabel:nameBinding.field.label,labelBinding:'same-entity-query-name-property',boundRecordKey:field.key}:{})});
}
const stable=value=>value===undefined?'undefined':JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.entries(item).sort(([a],[b])=>a.localeCompare(b))):item);
// A display name may share an explicitly mapped record field with its query.
// Reuse only the source-bound reference for that exact key and unchanged shape;
// a name suffix alone, a query-only declaration or author-supplied shape is insufficient.
function referenceNameSource(field,{source,parsedInput,scope,referenceAliases=[]}){
 if(!['header','dialog'].includes(scope)||field.control!=='reference'||!field.label.endsWith('名称')||
  ['docx','xlsx'].includes(field.source?.kind)||field.reference?.selfLabel||
  ['sourceRef','inputFieldId'].some(key=>Object.hasOwn(field,key))||(field.dataKey??field.key)!==field.key||
  typeof field.sourceQuote!=='string'||!field.sourceQuote.includes(field.label)||!documentScenarioDefinitionSource(source).includes(field.sourceQuote)||
  !hasDocumentFieldSourceDeclaration(field,{source,parsedInput,scope}))return null;
 const current=analyzeDocumentReferenceScenario(field,{source,parsedInput,scope});
 const onlyMissing=current.status==='NEEDS_REVIEW'&&!current.declaredControl&&!current.policyConstraints?.length&&
  !current.scenario.evidence.length&&!current.scenario.requiredFeatures.length&&current.pending.length===1&&
  current.pending[0].message===field.label+'尚缺展示结构依据（明确轻量选择、真实选中层级或识别列）；样例行数不能代替该依据。';
 if(!onlyMissing)return null;
 const keys=['key','control','reference','options','optionSource','sourceRef','inputFieldId'];
 const aliases=referenceAliases.filter(alias=>alias&&alias.label+'名称'===field.label&&
  !['sourceRef','inputFieldId'].some(key=>Object.hasOwn(alias,key))&&(alias.dataKey??alias.key)===field.key&&
  keys.every(key=>stable(alias[key])===stable(field[key]))&&
  (!alias.referenceObject||!field.referenceObject||alias.referenceObject===field.referenceObject));
 const labels=[...new Set(aliases.map(alias=>alias.label))];if(labels.length!==1)return null;
 const candidate={...field,label:labels[0]};
 if(analyzeDocumentReferenceScenario(candidate,{source,parsedInput,scope}).status!=='SUPPORTED')return null;
 return {field:candidate};
}
const planReferenceAliases=(plan,entity)=>(plan.pages||[]).filter(page=>page.entity===entity).flatMap(page=>[...(page.query||[]),...(page.config?.queryFields||[])]);
const instanceReferenceAliases=(instance,dataset)=>(instance.pages||[]).filter(page=>page.dataset===dataset).flatMap(page=>page.config?.queryFields||[]);
const inheritedQueryKeys=['key','dataKey','label','control','reference','referenceObject','referenceScenario','options','optionSource','source','sourceRef','inputFieldId'];
function verifiedMarkdownHeader(field,source){
 if(field?.source?.kind!=='markdown-field-table'||typeof source!=='string')return false;
 const rows=documentMarkdownFieldTables(documentScenarioDefinitionSource(source)).rows.filter(row=>row.scope==='header'&&row.label===field.label&&
  stable(row.source)===stable(field.source)&&field.sourceRef==='markdown:L'+row.source.line&&
  (field.sourceQuote==null||field.sourceQuote===row.sourceQuote));
 return rows.length===1;
}
function inspectQuery(field,context,headers,out){
 if(field?.control==='reference'){
  const result=analyzeDocumentReferenceScenario(field,{...context,scope:'query'});
  // This exact fail-closed diagnostic means there is no independent query shape.
  // Empty evidence alone is insufficient: pending choices and source errors
  // cannot authorize header reuse.
  const missingOnly=result.status==='NEEDS_REVIEW'&&!result.declaredControl&&!result.policyConstraints?.length&&
   !result.scenario.evidence.length&&!result.scenario.requiredFeatures.length&&result.pending.length===1&&
   result.pending[0].message===field.label+'尚缺展示结构依据（明确轻量选择、真实选中层级或识别列）；样例行数不能代替该依据。';
  // Office defaults retain the header's exact locator. An unbound query scan is
  // only a veto for independent query declarations, never positive Office evidence.
  const officeReuse=['docx','xlsx'].includes(field.source?.kind)&&context.parsedInput&&
   !hasIndependentDocumentQuerySource(field,context);
  const header=headers.find(candidate=>inheritedQueryKeys.every(key=>stable(candidate?.[key])===stable(field[key]))&&
   (field.sourceQuote==null||field.sourceQuote===candidate.sourceQuote));
  // Markdown defaults also retain the original table row. Reparse its complete
  // locator from current source; a supplied kind/sourceRef marker is not evidence.
  // Partial prose query evidence cannot erase the verified header's row evidence.
  const markdownReuse=verifiedMarkdownHeader(header,context.source)&&!hasIndependentDocumentQuerySource(field,context);
  if(officeReuse||markdownReuse||missingOnly&&!hasDocumentFieldSourceDeclaration(field,{...context,scope:'query'})){
   if(header){
    const checked=validateDocumentReferenceScenario(header,{...context,scope:'header',ensure:(ok,message)=>context.ensure(ok,message+' ['+context.where+'; header reuse]')});
    if(checked.status==='SUPPORTED'){
     out.push({where:context.where,scope:'query',status:checked.status,scenario:checked.scenario,sourceScope:'header',inheritedFrom:header.key});
     return;
    }
   }
  }
 }
 inspect(field,{...context,scope:'query'},out);
}
function planFieldScopes(plan,entity,key,field){
 const scopes=new Set();
 for(const page of plan.pages||[]){
  if(page.entity!==entity)continue;
  if(documentKinds.has(page.kind)&&visible(page,key))scopes.add('header');
  for(const dialog of page.businessDialogs||[])if(dialog.fieldKeys?.includes(key))scopes.add('dialog');
 }
 if(scopes.size)return [...scopes];
 const interactiveConsumer=(plan.pages||[]).some(page=>(page.entity===entity||page.dataset===entity)&&page.kind!=='dashboard');
 const scalarData=field&&['text','date','number'].includes(field.type)&&
  !['control','reference','referenceObject','referenceScenario','options','optionSource'].some(name=>Object.hasOwn(field,name));
 // Shared scalars without interactive consumers have no header scope; explicit controls retain strict checks.
 return scalarData&&!interactiveConsumer?[]:['header'];
}
function instanceFieldScopes(instance,dataset,key){
 const scopes=new Set();
 for(const page of instance.pages||[]){
  if(page.dataset!==dataset)continue;
  if((page.config?.groups||[]).some(group=>(group.fields||[]).some(field=>field.key===key)))scopes.add('header');
  for(const dialog of page.businessDialogs||[])if(dialog.fields?.some(field=>field.key===key))scopes.add('dialog');
 }
 return scopes.size?[...scopes]:['header'];
}

function identityLinkSourceField(instance,page,table,column){
 if(table!=='main-table'||page.template!=='StandardListTinperTemplate'||column?.type!=='link'||column.key!==page.config?.identity)return column;
 const target=column.linkTarget;
 if(target?.relation!=='same-record'||target.entity!==page.dataset||target.page!==page.routes?.detail)return column;
 const pages=(instance.pages||[]).filter(item=>item.key===target.page&&item.dataset===page.dataset&&item.template==='DetailPageTinperTemplate');
 if(pages.length!==1)return column;
 const headers=(pages[0].config?.groups||[]).flatMap(group=>group.fields||[]).filter(field=>field.key===column.key&&field.label===column.label);
 const semantics=['control','reference','referenceObject','referenceScenario','temporal','options','optionSource'];
 if(headers.length!==1||headers[0].type!=='text'||semantics.some(key=>column[key]!=null||headers[0][key]!=null))return column;
 return {...column,type:'text'};
}

/** Recheck authored fields in their scope against original source; signatures, renderer options and cleaned text cannot replace this gate. */
export function validatePlanReferenceScenarios(plan,{source,parsedInput,ensure=fail}={}){
 ensure(!requiresParsedRequirementInput(plan,source)||parsedInput,'REFERENCE_SOURCE_INPUT_NEEDS_REVIEW: Office projection requires its verified original input materials');
 const out=[];
 for(const [entity,spec] of Object.entries(plan.entities||{})){
  const fieldLabels=Object.fromEntries((spec.fields||[]).map(f=>[f.key,f.label]));
  for(const field of spec.fields||[])for(const scope of planFieldScopes(plan,entity,field.key,field))
   inspect(field,{source,parsedInput,scope,where:'entity:'+entity+'.'+field.key,ensure,fieldLabels,referenceAliases:planReferenceAliases(plan,entity)},out);
 }
 for(const page of plan.pages||[]){
  const fieldLabels=Object.fromEntries((plan.entities?.[page.entity]?.fields||[]).map(f=>[f.key,f.label]));
  const headers=(plan.entities?.[page.entity]?.fields||[]).filter(field=>(plan.pages||[]).some(owner=>owner.entity===page.entity&&documentKinds.has(owner.kind)&&visible(owner,field.key)));
  for(const field of page.query||[])inspectQuery(field,{source,parsedInput,where:'query:'+page.key+'.'+field.key,ensure},headers,out);
  for(const field of page.config?.queryFields||[])inspectQuery(field,{source,parsedInput,where:'config-query:'+page.key+'.'+field.key,ensure},headers,out);
  for(const group of page.config?.groups||[])for(const field of group.fields||[])
   inspect(field,{source,parsedInput,scope:'header',where:'group:'+page.key+'.'+group.key+'.'+field.key,ensure,fieldLabels,referenceAliases:planReferenceAliases(plan,page.entity)},out);
  for(const [table,spec] of Object.entries(page.config?.tables||{}))for(const field of spec.columns||[]){
   const scopes=table==='main-table'?planFieldScopes(plan,page.entity,field.key):['detail'];
   for(const scope of scopes)inspect(field,{source,parsedInput,scope,where:'column:'+page.key+'.'+table+'.'+field.key,ensure,fieldLabels,referenceAliases:planReferenceAliases(plan,page.entity)},out);
  }
 }
 return out;
}

/** Recheck instance/overrides at native seal; read-only query presentation never changes entity contracts or authorizes backfill. */
export function validateInstanceReferenceScenarios(instance,{source,parsedInput,ensure=fail}={}){
 assertProtectedSource(instance,source||'',maskingClauses(documentScenarioDefinitionSource(source||'')));
 ensure(!requiresParsedRequirementInput(instance,source)||parsedInput,'REFERENCE_SOURCE_INPUT_NEEDS_REVIEW: Office native review requires its verified original input materials');
 const out=[];
 for(const page of instance.pages||[]){
  const fieldLabels=instance.datasets?.[page.dataset]?.declaredFieldLabels;
  for(const group of page.config?.groups||[])for(const field of group.fields||[])
   inspect(field,{source,parsedInput,scope:'header',where:'group:'+page.key+'.'+group.key+'.'+field.key,ensure,fieldLabels,referenceAliases:instanceReferenceAliases(instance,page.dataset)},out);
  const headers=(instance.pages||[]).filter(owner=>owner.dataset===page.dataset).flatMap(owner=>(owner.config?.groups||[]).flatMap(group=>group.fields||[]));
  for(const field of page.config?.queryFields||[])
   inspectQuery(field,{source,parsedInput,where:'query:'+page.key+'.'+field.key,ensure},headers,out);
  for(const [table,spec] of Object.entries(page.config?.tables||{}))for(const field of spec.columns||[]){
   const scopes=table==='main-table'?instanceFieldScopes(instance,page.dataset,field.key):['detail'];
   const sourceField=identityLinkSourceField(instance,page,table,field);
   for(const scope of scopes)inspect(sourceField,{source,parsedInput,scope,where:'column:'+page.key+'.'+table+'.'+field.key,ensure,fieldLabels,referenceAliases:instanceReferenceAliases(instance,page.dataset)},out);
  }
  for(const dialog of page.businessDialogs||[])for(const field of dialog.fields||[])
   inspect(field,{source,parsedInput,scope:'dialog',where:'dialog:'+page.key+'.'+dialog.key+'.'+field.key,ensure,fieldLabels,referenceAliases:instanceReferenceAliases(instance,page.dataset)},out);
 }
 return out;
}
