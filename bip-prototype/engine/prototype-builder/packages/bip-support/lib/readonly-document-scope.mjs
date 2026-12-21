import {directReadonlyDetail} from './readonly-detail-source.mjs';
import {normalizeBipDetailListCarriers} from './document-list-carrier.mjs';

export class ReadonlyDocumentScopeError extends Error {
  constructor(code,details={}){super(code);this.code=code;this.details=details;}
}
const nc=(code,details)=>{throw new ReadonlyDocumentScopeError(code,details);};
const own=(value,key)=>Object.hasOwn(value||{},key);

// Declaration/source compatibility only. Actual review, manifest and browser
// checks remain the responsibility of the final-artifact verifier.
export function readonlyDocumentPlanScope({plan,requirement}) {
  const entities=Object.keys(plan.entities||{}),pages=plan.pages||[],details=pages.filter(page=>page.kind==='detail');
  if(entities.length!==1||details.length!==1||pages.some(page=>!['list','detail'].includes(page.kind))||
    pages.some(page=>page.entity!==entities[0]))nc('SINGLE_READONLY_ENTITY_REQUIRED');
  const detail=details[0],policy=detail.detailEditPolicy;
  if(policy?.mode!=='readonly'||Object.keys(policy).some(key=>!['mode','sourceQuote'].includes(key))||!directReadonlyDetail(requirement,policy.sourceQuote,detail.title,details.map(page=>page.title)))
    nc('EXPLICIT_SCOPED_READONLY_REQUIRED',{page:detail.key});
  for(const page of pages){
    const allowed=page.kind==='list'?['browse','return','search']:['browse','return'];
    if((page.actions||[]).some(action=>!allowed.includes(action))||
      Object.keys(page.routes||{}).some(route=>!['list','detail'].includes(route))||
      page.businessDialogs?.length||page.inlineAlerts?.length||page.config?.treeRecord)
      nc('READONLY_WRITE_OR_UNSUPPORTED_CONTRACT',{page:page.key});
  }
  const normalized=structuredClone(plan);
  try{normalizeBipDetailListCarriers(normalized,{source:requirement});}
  catch(error){
    if(error.code==='READONLY_SEARCH_QUERY_REQUIRED')nc(error.code,error.details);
    throw error;
  }
  for(const page of normalized.pages){
    if(page.actions?.includes('search')){
      const queries=page.query??page.config?.queryFields,fields=new Set((plan.entities[page.entity].fields||[]).map(field=>field.key));
      if(!Array.isArray(queries)||!queries.length||queries.some(field=>!field||!fields.has(field.key)||
        !['text','dateRange',undefined].includes(field.type)||typeof field.label!=='string'||!field.label.trim()||
        field.filterKeys!==undefined&&((field.type||'text')!=='text'||!Array.isArray(field.filterKeys)||!field.filterKeys.length||field.filterKeys.some(key=>!fields.has(key)))))
        nc('READONLY_SEARCH_QUERY_REQUIRED',{page:page.key});
    }
  }
  const lists=normalized.pages.filter(page=>page.kind==='list'),actualDetail=normalized.pages.find(page=>page.key===detail.key);
  if(lists.length!==1||normalized.entry!==lists[0].key||
    lists[0].routes?.detail!==detail.key||actualDetail.routes?.list!==lists[0].key)nc('READONLY_LIST_DETAIL_ROUTES_REQUIRED');
  const tabs=actualDetail.config?.tabs||[];
  if(tabs.length>1||tabs.some(tab=>!tab.source||tab.relatedRecords))nc('READONLY_OWNED_DETAIL_SCOPE');
  let tableKey=null,table=null;
  if(tabs.length){
    const tab=tabs[0],tables=actualDetail.config?.tables||{};
    const candidates=[...new Set([tab.tableKey,tab.table,tab.key,'detail-'+tab.key,'detail-'+tab.source].filter(key=>own(tables,key)))];
    if(candidates.length!==1)nc('UNAMBIGUOUS_DETAIL_TABLE_REQUIRED');
    tableKey=candidates[0];table=tables[tableKey];
    if((table.columns||[]).some(column=>column.editable===true))nc('READONLY_WRITABLE_COLUMN_DECLARED');
  }
  const entity=normalized.entities[entities[0]];
  if(!Array.isArray(entity.records))nc('EXPLICIT_INITIAL_RECORDS_REQUIRED');
  if(entity.records.length>10||entity.records.some(record=>(record.details?.[tabs[0]?.source]||[]).length>10))nc('READONLY_RECORD_INSPECTION_LIMIT');
  return {normalized,entity,entityKey:entities[0],detail:actualDetail,list:lists[0],tab:tabs[0]||null,tableKey,table};
}
