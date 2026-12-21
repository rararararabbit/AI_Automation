// Only affirmative page requirements or declared decision transitions select a support surface.
// A status value, worksheet row, or a request for a business flow diagram is not an approval action.
const approvalAction=/审批办理|办理(?:该笔|本单|单据|该单)?审批|(?:执行|处理|发起|提交|完成)(?:单据)?审批(?!状态|字段|结果|记录|流程图|图)|审批人.{0,16}(?:同意|通过|驳回|拒绝|办理)|(?:同意|通过)(?:或|和|、|\/)(?:退回|驳回|拒绝)|(?:多人|逐级|串行|并行)审批|(?:嵌入|展示|提供|使用|配置)(?:完整)?审批组件/u;
const decisionLabel=/^(?:审批通过|审核通过|同意|驳回|拒绝审批|审批驳回|同意审批)$/u;
const business=/(?:显示|展示|设置|启用|配置|提供|保留|需要|打开|展开|采用|使用|带有|增加|配置了|右侧)(?:标准|记录|专属|的)?业务助手|业务助手(?:区|分栏|面板|显示|展示|关联|用于|默认展开)/u,collab=/协作套件|协作助手|流程协同|流程协作/u;
const flags=['business','approval','collaboration','combined'];
const contents=['facts','approvalHistory','comments','attachments'];
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const own=(v,k)=>Object.hasOwn(v,k);
const combinedSource=q=>/YonBuilder/iu.test(q)&&/审批/u.test(q)&&/协[作同]/u.test(q)&&/同一|同一个|合并|共用/u.test(q)&&/侧滑|侧栏|抽屉/u.test(q);
export function planDocumentSupport(source,{kind,lifecycle,configured}={}){
 const text=String(source??'').split(/【工作表[：:]/u)[0];
 const inferred={},denied=new Set();
 if(lifecycle?.transitions?.some(t=>decisionLabel.test(t.label)))inferred.approval=true;
 for(const sentence of text.split(/[。；;！？!?\n]/u)){
  for(const part of sentence.split(/(?:[，,]|但是|但)/u)){
   if(/(?:旧版|过去|如果|假设|字段包含|字段包括|字段为|表头字段|表体字段|仅展示审批状态|仅显示审批状态)/u.test(part))continue;
   const browse=/详情页|查看页|浏览页/u.test(part),edit=/编辑页|录入页|新增页/u.test(part);
   if((kind==='edit'&&browse&&!edit)||(kind!=='edit'&&edit&&!browse))continue;
   const negative=/(?:不能|不可|不包含|不开启|未启用|无审批|不审批|无审批(?:流程|环节|办理)?|不要|不需(?:要)?|无需|无须|禁止|不(?:使用|启用|显示|展示|提供|支持|办理|参与|涉及|做|走|含|带)|不设|不嵌入|不允许)/u.test(part);
   const keys=[];
   if((negative?/业务助手/u:business).test(part)&&!/(?:字段名|字段为|名为|名叫)业务助手/u.test(part))keys.push('business');
   const narrative=part.replace(/审批办理(?:状态|结果|字段)|审批人(?:是否)?同意(?:状态|字段)|(?:发起|提交|办理)审批流程图/gu,'');
   if((negative?/审批(?!状态|字段|流程图|图)/u:approvalAction).test(narrative))keys.push('approval');
   if((negative?/流程协同|协作(?!状态|字段)/u:collab).test(part))keys.push('collaboration');
   if(combinedSource(part))keys.push('approval','collaboration','combined');
   for(const key of keys)if(negative)denied.add(key);else inferred[key]=true;
  }
 }
 if(inferred.approval&&!denied.has('approval'))inferred.collaboration=true;
 if(configured!==undefined)validateDocumentSupport(configured);
 const result={...inferred,...configured};
 for(const key of denied){
  result[key]=false;
  if(Object.values(result.records||{}).some(row=>row[key]===true))throw Error('documentSupport record conflicts with a prohibited '+key+' surface');
 }
 if(!result.approval||!result.collaboration)delete result.combined;
 if(!Object.keys(result).length)return undefined;
 validateDocumentSupport(result);
 if(result.combined&&!combinedSource(text))throw Error('Combined approval and collaboration require an explicit YonBuilder shared drawer declaration');
 return result;
}
export function validateDocumentSupport(spec){
 const check=(ok,detail)=>{if(!ok)throw Error('Invalid documentSupport: '+detail);};
 check(object(spec),'expected a page configuration');
 for(const [key,val] of Object.entries(spec)){
  if(flags.includes(key)){check(typeof val==='boolean',key);continue;}
  check(key==='records'&&object(val),'unknown page setting '+key);
  for(const [id,row] of Object.entries(val)){
   check(id.trim()&&!['__proto__','constructor','prototype'].includes(id)&&object(row),'invalid record');
   for(const [k,v] of Object.entries(row)){
    if(flags.includes(k)&&k!=='combined'){check(typeof v==='boolean',k);continue;}
    check(contents.includes(k)&&Array.isArray(v),'invalid record setting '+k);
    if(k==='facts'||k==='approvalHistory')check(v.every(x=>object(x)&&Object.keys(x).every(y=>['label','value'].includes(y))&&typeof x.label==='string'&&x.label.trim()&&own(x,'value')&&(x.value==null||['string','number','boolean'].includes(typeof x.value))),k);
    else check(v.every(x=>typeof x==='string'),k);
   }
  }
 }
 if(spec.combined)check(spec.approval&&spec.collaboration,'combined requires both surfaces');
 return spec;
}
