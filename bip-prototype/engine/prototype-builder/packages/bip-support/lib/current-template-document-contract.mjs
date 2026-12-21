import {splitDeliveryPlans} from './dashboard-metric-planning.mjs';
import crypto from 'node:crypto';
const canonical=value=>JSON.stringify(value,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const same=(a,b)=>canonical(a)===canonical(b);
const need=(ok,message)=>{if(!ok)throw Error('Current-template native contract: '+message);};
export const currentValueState=(record,key)=>!Object.hasOwn(record,key)?{state:'missing'}:record[key]===null?{state:'null',value:null}:{state:'value',value:structuredClone(record[key])};
const fieldKey=key=>typeof key==='string'&&/^[A-Za-z][A-Za-z0-9_]*$/.test(key)&&!['id','__proto__','prototype','constructor'].includes(key);
export function validateCurrentDocumentSource({plan,snapshot,entityKey,pageKey,recordIds,source}) {
  need(plan?.version===1&&plan.terminal==='pc','reviewed PC plan required');
  need(plan.semanticReview?.status==='complete'&&plan.semanticReview.method==='agent'&&plan.semanticReview.reviewer?.trim()&&Array.isArray(plan.semanticReview.unresolved)&&!plan.semanticReview.unresolved.length,'complete identified source review required');
  const split=splitDeliveryPlans(plan,{source});
  need(same(snapshot,split.snapshot),'snapshot does not exactly match reviewed source');
  need(snapshot.origin==='provided'&&['pending','conflicts','excluded','duplicates'].every(k=>Array.isArray(snapshot[k])&&!snapshot[k].length),'snapshot has unresolved source facts');
  const matches=plan.pages.filter(p=>p.key===pageKey),page=matches[0];
  need(matches.length===1&&page.kind==='edit'&&page.entity===entityKey,'explicit unique edit page/entity binding required');
  const entity=plan.entities[entityKey];
  need(entity?.identity==='id'&&Array.isArray(entity.fields)&&entity.fields.length>0,'explicit source identity and fields required');
  const fields=entity.fields,tabs=page.config?.tabs;
  need(Array.isArray(tabs)&&tabs.length===1&&tabs[0].source==='lines','one actual lines collection required');
  const columns=page.config.tables?.['detail-'+tabs[0].key]?.columns;
  need(Array.isArray(columns)&&columns.length>0,'actual line columns required');
  for(const [scope,definitions] of [['header',fields],['line',columns]]) {
    need(new Set(definitions.map(f=>f.key)).size===definitions.length,'duplicate '+scope+' field');
    for(const f of definitions){need(fieldKey(f.key)&&typeof f.label==='string'&&f.label.trim(),'invalid field key/name');need(['text','date','textarea','select','number','money'].includes(f.type||'text'),'unmapped source type');need(!Object.hasOwn(f,'default'),'explicit source defaults require a separate contract');}
  }
  const withoutEditable=xs=>xs.map(({editable,...f})=>f);
  for(const detail of plan.pages.filter(p=>p.entity===entityKey&&p.kind==='detail')){
    const tab=detail.config?.tabs?.find(t=>t.source==='lines'),other=tab&&detail.config.tables?.['detail-'+tab.key]?.columns;
    need(Array.isArray(other)&&same(withoutEditable(other),withoutEditable(columns)),'edit/detail field semantics differ');
  }
  const rows=snapshot.records.filter(r=>r.dataset===entityKey),ids=rows.map(r=>r.sourceRecordId);
  need(rows.length>0&&rows.length===entity.records.length&&new Set(ids).size===ids.length,'source document identity count differs');
  need(rows.every((r,i)=>r.sourceRecordId===r.record.id&&same(r.record,entity.records[i])),'document order/value/identity differs');
  need(Array.isArray(recordIds)&&recordIds.length===ids.length&&new Set(recordIds).size===ids.length&&recordIds.every(id=>ids.includes(id)),'explicit record IDs must name all source documents exactly once');
  const allLines=new Set();
  const checkValue=(object,f)=>{
    if(!Object.hasOwn(object,f.key)||object[f.key]===null)return;
    const value=object[f.key];
    need(['string','number'].includes(typeof value),'non-scalar source value');
    if(['number','money'].includes(f.type))need(typeof value==='number'&&Number.isFinite(value),'source numeric type changed');
    else need(typeof value==='string','source string/reference type changed');
    // The current capture may render ratios as percentages; accepting that display needs an explicit typed display contract.
    need(!f.percentage,'nonempty percentage display requires its own explicit conversion contract');
  };
  const records=recordIds.map(id=>{
    const record=rows.find(r=>r.sourceRecordId===id).record;
    need(Object.keys(record).every(k=>k==='id'||k==='details'||fields.some(f=>f.key===k)),'unmapped header property');
    need(record.details&&Object.keys(record.details).length===1&&Array.isArray(record.details.lines),'unexpected line collection');
    fields.forEach(f=>checkValue(record,f));
    const lines=record.details.lines.map((line,index)=>{
      need(typeof line.id==='string'&&line.id&&!allLines.has(line.id),'duplicate/missing line identity');allLines.add(line.id);
      need(Object.keys(line).every(k=>k==='id'||columns.some(f=>f.key===k)),'unmapped line property');columns.forEach(f=>checkValue(line,f));
      return {sourceLineId:line.id,index,record:structuredClone(line),fields:columns.map((f,order)=>({order,key:f.key,label:f.label,definition:structuredClone(f),...currentValueState(line,f.key)}))};
    });
    return {sourceRecordId:id,sourceRecord:structuredClone(record),lines,headers:fields.map((f,order)=>({order,key:f.key,label:f.label,definition:structuredClone(f),...currentValueState(record,f.key)}))};
  });
  return {schemaVersion:'prototype-builder.current-native-source-contract/v1',entity:entityKey,page:pageKey,headerFields:structuredClone(fields),lineColumns:structuredClone(columns),records,
    snapshotId:snapshot.snapshotId,specSha256:snapshot.specSha256,dataSha256:snapshot.dataSha256,entitySha256:split.manifest.entitySha256,
    excludedDerivedDatasets:[...new Set(snapshot.records.map(r=>r.dataset))].filter(k=>k!==entityKey),
    technicalIdentityIsNotBusinessField:true,nativeBusinessInteractionVerified:false,consumerOpenVerified:false};
}
export function validateCaptureAgainstSource(capture,contractRecord,headerFields,lineColumns) {
  const record=contractRecord.sourceRecord;
  need(capture.sourceRecordId===record.id,'capture belongs to another record');
  need(same(capture.sourceLineIds,record.details.lines.map(l=>l.id)),'capture belongs to other/reordered lines');
  const role=capture.role||'edit';
  const display=(field,value,empty)=>{if(value==null||value==='')return empty;if(field.type==='money')return Number(value).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});const option=field.options?.find(o=>String(o.value)===String(value));return option?.label??String(value);};
  if(role==='detail'||role==='list'){
    const headers=role==='detail'?capture.headerDisplays:capture.listHeaders;
    need(same(headers.map(x=>x.key),headerFields.map(x=>x.key))&&headers.every((x,i)=>x.label===headerFields[i].label),'displayed header names/order differ');
    if(role==='detail'){
      for(const field of headerFields)need(headers.find(x=>x.key===field.key)?.text===display(field,record[field.key],'—'),'readonly header display differs: '+field.key);
      need(same(capture.lineHeaders.map(x=>[x.key,x.label]),lineColumns.map(x=>[x.key,x.label])),'detail column names/order differ');
      need(same(capture.lineDisplays.map(x=>x.sourceLineId),record.details.lines.map(x=>x.id)),'detail row order/identity differs');
      for(const line of record.details.lines){const row=capture.lineDisplays.find(x=>x.sourceLineId===line.id);need(same(row.values.map(x=>x.key),lineColumns.map(x=>x.key)),'detail columns incomplete');for(const field of lineColumns)need(row.values.find(x=>x.key===field.key)?.text===display(field,line[field.key],'—'),'readonly line display differs: '+line.id+'/'+field.key);}
    }else{
      need(capture.listRows.length===1&&capture.listRows[0].sourceRecordId===record.id,'scoped list must show exactly its own record');
      const row=capture.listRows[0];need(same(row.values.map(x=>x.key),headerFields.map(x=>x.key)),'list columns incomplete');
      for(const field of headerFields)need(row.values.find(x=>x.key===field.key)?.text===display(field,record[field.key],''),'list display differs: '+field.key);
      need(Array.isArray(capture.viewActions)&&capture.viewActions.length>0,'scoped list requires its actual public query action evidence');
    }
    return {status:'EXACT_SOURCE_DISPLAY_VALUES',role,sourceRecordId:record.id,sourceLineIds:capture.sourceLineIds,sourceRecordCanonicalSha256:crypto.createHash('sha256').update(canonical(record)).digest('hex'),missingNullZeroDistinction:'typed source sidecar preserves missing/null/zero; readonly placeholders are display only'};
  }
  need(capture.headers.length===headerFields.length&&new Set(capture.headers.map(x=>x.key)).size===headerFields.length,'header control count differs');
  for(const field of headerFields) {
    const input=capture.headers.find(x=>x.key===field.key),raw=record[field.key];
    need(input&&input.value===(raw==null?'':String(raw)),'header control changed source value: '+field.key);
  }
  const inputs=capture.lineInputs.filter(x=>x.attrs['data-document-field']||x.attrs['data-key']);
  need(inputs.length===lineColumns.length*record.details.lines.length,'line control count differs; no hidden truncation accepted');
  for(const line of record.details.lines)for(const field of lineColumns) {
    const found=inputs.filter(x=>(x.attrs['data-document-field']||x.attrs['data-key'])===field.key&&(x.attrs['data-document-row']||x.attrs['data-row'])===line.id);
    need(found.length===1&&found[0].value===(line[field.key]==null?'':String(line[field.key])),'line control changed, duplicated or missed: '+line.id+'/'+field.key);
  }
  const hash=crypto.createHash('sha256').update(canonical(record)).digest('hex');
  return {status:'EXACT_SOURCE_CONTROL_VALUES',sourceRecordId:record.id,sourceLineIds:capture.sourceLineIds,sourceRecordCanonicalSha256:hash,
    providedFieldCount:headerFields.length+lineColumns.length*record.details.lines.length,
    missingNullZeroDistinction:'preserved in typed source sidecar; both null and missing render blank without invented values'};
}
export function validateSceneRecordIsolation(scene,contractRecord,headerFields,lineColumns) {
  const record=contractRecord.sourceRecord;
  need(scene.pages.length===1&&scene.pages[0].sourceRecordId===record.id,'one native page for one source record required');
  const page=scene.pages[0],ids=record.details.lines.map(l=>l.id);
  need(same(page.sourceLineIds,ids),'native page line identity mismatch');
  for(const w of page.widgets){const b=w.sourceBinding;need(b?.sourceRecordId===record.id,'native object mixed another source record');need(!b.sourceLineId||ids.includes(b.sourceLineId),'native object mixed another source line');
    if(b.fieldKey){
      const definitions=b.sourceLineId?lineColumns:headerFields,object=b.sourceLineId?record.details.lines.find(l=>l.id===b.sourceLineId):record;
      need(definitions.some(f=>f.key===b.fieldKey),'native object has an unknown or wrongly scoped field');
      need(same(b.sourceValue,currentValueState(object,b.fieldKey)),'native object changed typed missing/null/value source state');
    }
  }
  for(const field of headerFields)need(page.widgets.some(w=>w.sourceBinding.fieldKey===field.key&&!w.sourceBinding.sourceLineId),'missing native header field: '+field.key);
  for(const line of page.role==='list'?[]:record.details.lines)for(const field of lineColumns)need(page.widgets.some(w=>w.sourceBinding.fieldKey===field.key&&w.sourceBinding.sourceLineId===line.id),'not all current source rows/fields are visible natively: '+line.id+'/'+field.key);
  return {status:'EXACT_RECORD_AND_LINE_ISOLATION',sourceRecordId:record.id,sourceLineIds:ids,nativeObjects:page.widgets.length};
}
