import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import {createStandardListInstancePlan,validateStandardListInstancePlan} from '../references/adapters/standard-list.mjs';

const fields={rowKey:'id',primaryCode:'billNo',primaryName:'customer',businessDate:'billDate',category:'tradeType',
  primaryStatus:'billStatus',secondaryStatus:'shippingStatus',attachmentMetric:'attachmentCount',imageMetric:'imageCount',
  amount:'amount',secondaryCode:'materialCode',secondaryName:'materialName',detailText:'detailText'};
const types={primaryLink:'link',nameLink:'link',dateText:'text',shortText:'text',statusTag:'status',metricLink:'attachment',
  imageMetric:'image',amountSum:'money',secondaryLink:'link',plainText:'text'};

export async function readFixture(file,base) {
  const text=await fs.readFile(file,'utf8'),fixture=JSON.parse(text);
  const plan=createStandardListInstancePlan(fixture),validation=validateStandardListInstancePlan(plan);
  if (!validation.valid || plan.validation?.errors?.length) throw new Error('Invalid instance fixture: '+JSON.stringify(validation.errors));
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(fixture.pageKey || '')) throw new Error('Invalid fixture page key');
  // Canonical field names keep the current runtime data contract explicit. Unsupported remaps fail.
  for (const [role,key] of Object.entries(fields)) {
    if (plan.fieldMap[role]?.field !== key) throw new Error(`Unsupported runtime field remap: ${role}; expected ${key}`);
  }
  const inputSha256=crypto.createHash('sha256').update(text).digest('hex');
  const model=structuredClone(base);
  Object.assign(model,{key:fixture.pageKey,title:fixture.pageName,dataset:fixture.pageKey,sourceList:true,
    templateKey:'StandardListTinperTemplate',defaults:{},routes:{},groups:[],tabs:[],
    meta:{...base.meta,pageRole:'business-instance',previewAudience:'user-preview'},
    inputTrace:{type:'standard-list-fixture',inputSha256,adapterVersion:plan.adapterVersion}});
  // The original materializer derives checkbox values from the status dictionary,
  // not from the fixture's display options.
  const statuses=Object.entries(plan.statusDictionary).filter(([,item])=>item.queryOption!==false)
    .map(([value,item])=>({value,label:item.label}));
  const statusField=plan.queryFields.find(field=>field.inputType==='checkboxgroup');
  const configured=statusField?.defaultValue??statusField?.defaultStatus;
  const valid=(Array.isArray(configured)?configured:configured?[configured]:[])
    .filter(value=>statuses.some(option=>option.value===value));
  const defaultStatus=valid.length?valid:statuses.find(option=>option.label==='待发货')?.value||statuses[0]?.value;
  model.queryFields=plan.queryFields.map(field => {
    const expected={input:'billNo',rangepicker:'billDate',checkboxgroup:'statusFilter'}[field.inputType];
    if (field.name!==expected) throw new Error('Unsupported query field: '+field.name);
    model.defaults[field.name]=field.inputType==='checkboxgroup'?(defaultStatus?[defaultStatus]:[]):field.inputType==='input'?(field.defaultValue??''):undefined;
    return {key:field.name,label:field.label,placeholder:field.placeholder,
      ...(field.inputType==='input'?{filterKeys:['billNo','customer','materialCode','materialName'],trimQuery:true}:{}),
      ...(field.inputType==='rangepicker'?{type:'dateRange'}:{}),
      ...(field.inputType==='checkboxgroup'?{options:statuses,separator:'、',allLabel:'全部状态',
        statusMatchers:Object.fromEntries(Object.entries(plan.statusDictionary).map(([key,item])=>[key,
          (item.match||[]).map(match=>({field:plan.fieldMap[match.role]?.field||match.field||match.role,equals:match.equals}))]))}:{}),
    };
  });
  model.datePresets=[{label:'今天',key:'today'},{label:'近7天',key:'last7Days'},{label:'近30天',key:'last30Days'},{label:'本月',key:'currentMonth'},{label:'上月',key:'lastMonth'}];
  model.schemes=[{id:'default',name:'默认方案',defaultScheme:true,values:{...model.defaults}},
    ...(statusField?statuses.filter(option=>option.value!==defaultStatus).slice(0,3).map(option=>({
      id:'status-'+option.value,name:option.label,values:{...model.defaults,[statusField.name]:[option.value]}})):[])];
  if (plan.actionMatrix.rowActions.some(action=>!['edit','copy','detail','trace'].includes(action.key))) throw new Error('Unsupported row action in instance fixture');
  model.tables={'main-table':{pageSize:10,scrollWidth:Math.max(1280,plan.columns.reduce((sum,column)=>sum+Number(column.width||120),0)+220),rowActions:plan.actionMatrix.rowActions.map(({key,text})=>({key,text})),selected:plan.mockRecords.slice(0,1).map(record=>record.id),
    columns:plan.columns.filter(column=>column.visibleInTable!==false).map(column=>({key:column.dataIndex,label:column.title,
      width:column.width,type:types[column.preset]||'text',sum:column.sumCol===true,
      ...(column.cardIndex!==undefined?{cardIndex:column.cardIndex}:{}),
      ...(column.cardTitle!==undefined?{cardTitle:column.cardTitle==='same-as-label'?column.title:column.cardTitle}:{}),
      ...(['tinper-tag','amount','metric-link','image-swatch-metric'].includes(column.renderType)?{
        cardRenderer:{'tinper-tag':'status',amount:'money','metric-link':'attachment','image-swatch-metric':'image'}[column.renderType],
        ...(column.renderType==='tinper-tag'?{cardStatusColors:Object.fromEntries(Object.values(plan.statusDictionary).filter(item=>item.label).map(item=>[item.label,item.tagColor]))}:{}),
        ...(['metric-link','image-swatch-metric'].includes(column.renderType)?{cardFeedbackLabel:column.title}:{}),
      }:{}),
    }))}};
  const actions=plan.actionMatrix;
  model.toolbar={createLabel:actions.primaryAction.label,
    actionGroups:(actions.toolbarGroups||[]).map(group=>(group.actions||[]).map(action=>({label:action.label,...(action.menuItems?{items:action.menuItems.map(item=>item.label)}:{})}))),danger:''};
  model.navigation=[{key:model.key,title:model.title,category:model.category,kind:model.kind,layout:model.layout}];
  return {model,dataset:{records:plan.mockRecords,audit:[],schemeEditor:JSON.parse(await fs.readFile(new URL('../src/scheme-editor.json',import.meta.url),'utf8'))},plan,inputSha256};
}
