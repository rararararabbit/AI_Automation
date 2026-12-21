// Record edit availability is distinct from an individual field's readonly or
// irreversible value transition. Authored policies never provide their own source.
const fail=(ok,message)=>{if(!ok)throw Error(message);};
const escape=value=>String(value).replace(/[.*+?^$\x7B\x7D()|[\]\\]/g,'\\$&');
const inactive=/历史(?:方案|规则|设计)|旧(?:版|方案|规则)|原(?:方案|规则)|此前|曾经|原先|过去|未来|后续|示例|假设|待确认|未确认|暂定/u;
const plain=value=>String(value).replace(/<[^>]*>/g,'').replace(/[*_]/g,'').trim();
function activeQuote(source,quote){
 if(typeof source!=='string'||typeof quote!=='string'||!quote.trim()||!source.includes(quote)||inactive.test(quote))return false;
 const lines=[];let offset=0,fence=null;const headings=[];
 for(const raw of source.split(/\n/u)){
  const line=raw.replace(/\r$/u,''),trimmed=line.trim(),start=offset;offset+=raw.length+1;
  const marker=/^(\x60{3,}|~{3,})/u.exec(trimmed);
  if(marker){if(fence===marker[1][0])fence=null;else if(!fence)fence=marker[1][0];lines.push({start,end:start+line.length,unsafe:true});continue;}
  const heading=/^(#{1,6})\s+(.+)$/u.exec(trimmed);
  if(!fence&&heading){while(headings.length&&headings.at(-1).level>=heading[1].length)headings.pop();headings.push({level:heading[1].length,unsafe:inactive.test(heading[2])});}
  lines.push({start,end:start+line.length,unsafe:!!fence||!!heading||headings.some(item=>item.unsafe)||/^>/u.test(trimmed)||inactive.test(line)});
 }
 for(let at=source.indexOf(quote);at!==-1;at=source.indexOf(quote,at+1)){
  const end=at+quote.length,relevant=lines.filter(line=>line.end>at&&line.start<end);
  if(!relevant.length||relevant.some(line=>line.unsafe))continue;
  if(/[“‘"'\x60]/u.test(source[at-1]||'')&&/[”’"'\x60]/u.test(source[end]||''))continue;
  const context=source.slice(source.lastIndexOf('\n',at-1)+1,source.indexOf('\n',end)===-1?source.length:source.indexOf('\n',end));
  if(/(?:不再|不要|不得|不应|无需)(?:采用|执行|使用)|规则(?:不生效|已取消|暂不实施)/u.test(context))continue;
  return true;
 }
 return false;
}
const option=value=>typeof value==='object'&&value!==null?{value:String(value.value??value.id??''),label:String(value.label??value.text??value.value??'')}:{value:String(value),label:String(value)};
function mentions(text,value){
 if(!value)return false;
 if(/^[A-Za-z0-9_-]+$/u.test(value))return new RegExp('(?<![A-Za-z0-9_-])'+escape(value)+'(?![A-Za-z0-9_-])','u').test(text);
 if(/^[是否]$/u.test(value))return new RegExp('(?:为|等于|取值为|=)\\s*[“"\\x27]?'+value+'[”"\\x27]?(?=的|时|状态|[、或和/，,。；;\\s]|$)','u').test(text);
 return text.includes(value);
}
/** Accept only an active, exclusive permission to edit records in named states. */
export function hasRecordEditStateEvidence(policy,{source,field,otherFieldLabels=[]}={}){
 if(!policy||!Array.isArray(policy.allowedValues)||!policy.allowedValues.length||!field?.label||!activeQuote(source,policy.sourceQuote))return false;
 const declared=(field.options||[]).map(option),allowed=new Set(policy.allowedValues);
 if(declared.length&&policy.allowedValues.some(value=>!declared.some(item=>item.value===value)))return false;
 const choices=policy.allowedValues.map(value=>declared.find(item=>item.value===value)||{value,label:value});
 for(const sentence of plain(policy.sourceQuote).split(/[。；;\n]/u)){
  const action=/(?<!不)(?:允许|可以|可|能够|能)(?:进行)?(?:编辑|修改)/u.exec(sentence);
  if(!action||/(?:不仅|不只是|不是只有|不只|无需限制)/u.test(sentence))continue;
  const before=sentence.slice(0,action.index),tail=sentence.slice(action.index+action[0].length).split(/[，,]/u)[0];
  if(!/(?:仅|只有|只允许|只在|只能)/u.test(before))continue;
  const condition=/(?:状态|为|等于)/u.test(before)?before:tail;
  if(!condition.includes(field.label)&&!(/状态$/u.test(field.label)&&condition.includes('状态')))continue;
  const whole=/整条记录|整个记录|整张单据|整份单据|整个档案/u.test(sentence);
  if(!whole&&/字段|单元格|勾选项|复选框|开关|选项/u.test(sentence))continue;
  if(otherFieldLabels.some(label=>label&&label!==field.label&&!field.label.includes(label)&&(before+tail).includes(label)))continue;
  if(!choices.every(item=>mentions(condition,item.value)||mentions(condition,item.label)))continue;
  if(declared.some(item=>!allowed.has(item.value)&&(mentions(condition,item.value)||mentions(condition,item.label))))continue;
  return true;
 }
 return false;
}
export function assertRecordEditStatePolicy(policy,context={}){
 if(!policy)return;
 const ensure=context.ensure||fail;
 ensure(hasRecordEditStateEvidence(policy,context),'EDIT_STATE_POLICY_SOURCE_REQUIRED: '+(context.where||'editStatePolicy')+' requires active original evidence for whole-record editing in the declared allowed states. 字段只读、勾选后不可取消或值不可回退不能映射为整条记录编辑锁；字段级能力缺口必须保留待审，删除规则不代表已实现。');
}
export function validatePlanEditStatePolicies(plan,{source,ensure=fail}={}){
 for(const [name,entity] of Object.entries(plan.entities||{}))if(entity.editStatePolicy){
  const fields=entity.fields||[];
  assertRecordEditStatePolicy(entity.editStatePolicy,{source,field:fields.find(field=>field.key===entity.editStatePolicy.field),otherFieldLabels:fields.map(field=>field.label),where:'entity:'+name,ensure});
 }
}
export function validateInstanceEditStatePolicies(instance,{source,ensure=fail}={}){
 for(const [name,data] of Object.entries(instance.datasets||{}))if(data.editStatePolicy){
  const pages=(instance.pages||[]).filter(page=>page.dataset===name);
  const fields=pages.flatMap(page=>[...(page.config?.groups||[]).flatMap(group=>group.fields||[]),...Object.values(page.config?.tables||{}).flatMap(table=>table.columns||[]),...(page.businessDialogs||[]).flatMap(dialog=>dialog.fields||[])]);
  const field=fields.find(field=>field.key===data.editStatePolicy.field)||{label:data.declaredFieldLabels?.[data.editStatePolicy.field]};
  assertRecordEditStatePolicy(data.editStatePolicy,{source,field,otherFieldLabels:fields.map(field=>field.label),where:'dataset:'+name,ensure});
 }
}
