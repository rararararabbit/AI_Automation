// UI configuration defaults for formal StandardList instances, not source facts.
// Official table feature 5 recommends bill summaries; it does not require every
// numeric field to be added. Explicit field/column choices always take priority.
export const LIST_SUMMARY_SPEC_URL='https://yondesign.yonyoucloud.com/homepage/#/designlang?tab=design&menu=2646b5e9-403d-4c82-a409-83e3ab415bf2';
const numeric=field=>['money','number'].includes(field.type);
const scalar=field=>numeric(field)&&!field.control&&!field.reference&&!field.temporal&&!field.options&&!field.linkTarget;
const nonAdditive=/(?:单价|均价|价格|率|占比|比例|百分比|平均|均值|序号|编号|编码|代码|标识|邮编|电话|号码|(?:年份|月份|年度|年龄)$)|\b(?:price|rate|ratio|percent(?:age)?|average|mean|index|code|identifier|year|month|age)\b/iu;
const additiveNumber=/(?:金额|费用|税额|应收|应付|收入|支出|收款|付款|成本|价款|数量|件数|台数|次数|人数|户数|笔数|个数|总数|计数|总量|用量|重量|工时|时长|体积|面积)|\b(?:quantity|count|qty|weight|volume|hours)\b/iu;
export function standardListColumnSum(field,{identity}={}){
 if(typeof field.sum==='boolean')return field.sum;
 if(!scalar(field)||field.key===identity||field.key==='id'||field.percentage||field.unitSource?.mode==='per-row'||nonAdditive.test(field.label||''))return false;
 return field.type==='money'||additiveNumber.test(field.label||'');
}
export function validateStandardListSummaryColumn(field,{identity,ensure}={}){
 if(field.sum!==true)return;
 const valid=scalar(field)&&field.key!==identity&&field.key!=='id';
 if(ensure)ensure(valid,'List sum:true requires a scalar numeric non-identity column: '+field.key);
 else if(!valid)throw Error('List sum:true requires a scalar numeric non-identity column: '+field.key);
}
export function standardListSummaryColumns(columns,{identity}={}){
 return columns.map(field=>({...field,sum:standardListColumnSum(field,{identity})}));
}
