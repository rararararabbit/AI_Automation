import {detailFormulaOperands} from './detail-column-rules.mjs';

// Normalize only already supplied, schema-declared record values. Source text,
// author files, defaults, candidate values and business rules are never rewritten.
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const own=(value,key)=>Object.hasOwn(value,key);
const numeric=field=>field&&['number','money'].includes(field.type)
  &&field.control==null&&field.reference==null&&field.referenceObject==null&&field.temporal==null;
const decimal=/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/u;
function decimalIdentity(text){
  const match=/^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/iu.exec(text);
  if(!match)return null;
  let digits=(match[2]+(match[3]||'')).replace(/^0+/u,''),power=Number(match[4]||0)-(match[3]||'').length;
  if(!digits)return '0';
  const trailing=/0+$/u.exec(digits)?.[0].length||0;
  if(trailing){digits=digits.slice(0,-trailing);power+=trailing;}
  return match[1]+digits+'e'+power;
}

/** Ineligible values stay unchanged so the existing runtime type gate decides.
 * No trim, parseFloat, units, grouped digits, exponent input or empty-to-zero. */
export function normalizeDecimalRecordValue(value){
  if(typeof value!=='string'||!decimal.test(value))return value;
  const converted=Number(value);
  if(!Number.isFinite(converted)||(Number.isInteger(converted)&&!Number.isSafeInteger(converted))
    ||decimalIdentity(value)!==decimalIdentity(String(converted)))return value;
  return converted===0?0:converted;
}

function declare(schema,fields){
  if(!Array.isArray(fields))return;
  for(const field of fields){
    if(!field||typeof field.key!=='string')continue;
    const kind=numeric(field)?'numeric':'other';
    if(!schema.has(field.key))schema.set(field.key,new Set());
    schema.get(field.key).add(kind);
  }
}
// Formula operands and targets already have an exact-decimal value contract.
// Mirror the runtime's keys rather than converting or exempting the whole table.
function declareTable(schema,columns){
  if(!Array.isArray(columns))return;
  declare(schema,columns);
  // Preserve bounded read-only input spelling for the exact precision gate.
  for(const column of columns)if(column?.type==='number'&&column.editable===false&&column.min===0)schema.get(column.key)?.add('exact-decimal');
  for(const column of columns||[])if(column?.formula){
    const operands=detailFormulaOperands(column.formula);
    for(const key of [column.key,...(Array.isArray(operands)?operands:[])]){
      if(typeof key!=='string')continue;
      if(!schema.has(key))schema.set(key,new Set());
      schema.get(key).add('exact-decimal');
    }
  }
}
const keys=schema=>[...schema].filter(([,types])=>types.size===1&&types.has('numeric')).map(([key])=>key);
function normalizeRow(row,fields,identity){
  if(!object(row))return row;
  let next=row;
  for(const key of fields){
    if(key==='id'||key===identity||!own(row,key))continue;
    const value=normalizeDecimalRecordValue(row[key]);
    if(value!==row[key])next={...next,[key]:value};
  }
  return next;
}
function normalizeRecords(records,headers,collections,identity){
  if(!Array.isArray(records))return records;
  let changed=false;
  const result=records.map(record=>{
    let next=normalizeRow(record,headers,identity);
    if(object(record?.details)){
      for(const [collection,fields] of collections){
        if(!own(record.details,collection)||!Array.isArray(record.details[collection]))continue;
        const rows=record.details[collection],normalized=rows.map(row=>normalizeRow(row,fields,'id'));
        if(normalized.some((row,index)=>row!==rows[index]))next={...next,details:{...next.details,[collection]:normalized}};
      }
    }
    if(next!==record)changed=true;
    return next;
  });
  return changed?result:records;
}

/** Called after final page configuration is projected, before the unchanged
 * runtime finite-number validation. Both plans are private in-memory working
 * objects. Updating their record arrays keeps unsigned normalizedPlan and the
 * produced instance consistent, without changing the authored input bytes.
 *
 * Any conflicting current surface declaration blocks conversion for that key.
 * Detail collection names come only from actual declared tabs; no recursive
 * search, missing-record inference or source-block merging is performed. */
export function normalizeProjectedNumericRecords(plan,instance){
  if(!object(plan?.entities)||!object(instance?.datasets))return;
  for(const [entityKey,entity] of Object.entries(plan.entities)){
    if(!object(entity))continue;
    const header=new Map(),detail=new Map();
    declare(header,entity.fields);
    for(const page of instance.pages||[]){
      if(page.dataset!==entityKey)continue;
      declare(header,page.fields);declare(header,page.listFields);
      for(const group of page.config?.groups||[])declare(header,group.fields);
      declareTable(header,page.config?.tables?.['main-table']?.columns);
      for(const tab of page.config?.tabs||[]){
        if(tab.relatedRecords)continue;
        const collection=tab.source||tab.key,columns=page.config?.tables?.['detail-'+tab.key]?.columns;
        if(typeof collection!=='string'||!Array.isArray(columns))continue;
        if(!detail.has(collection))detail.set(collection,new Map());
        declareTable(detail.get(collection),columns);
      }
    }
    const headers=keys(header),collections=[...detail].map(([collection,schema])=>[collection,keys(schema)]);
    if(own(entity,'records'))entity.records=normalizeRecords(entity.records,headers,collections,entity.identity);
    if(!own(instance.datasets,entityKey))continue;
    const dataset=instance.datasets[entityKey];
    if(Array.isArray(dataset))instance.datasets[entityKey]=normalizeRecords(dataset,headers,collections,entity.identity);
    else if(object(dataset)&&own(dataset,'records'))dataset.records=normalizeRecords(dataset.records,headers,collections,entity.identity);
  }
}
