export function maskingClauses(definitions){
 return definitions.split(/[。；;！？!?\r\n]/u).filter(sentence=>{
  const positive=sentence.replace(/(?:无需|不必|不要|不要求|不进行|不需要|取消|关闭)(?:对[^，,。；;]{0,16})?(?:脱敏|遮盖|掩码|遮蔽)/gu,'');
  return /(?:脱敏|掩码(?:显示|处理)?|(?:遮盖|遮蔽|掩盖|隐藏)(?:中间|前|后)[一二三四五六七八九十0-9]+位)/u.test(positive)&&!/脱敏(?:已完成|后的示例数据|后的模拟数据)/u.test(positive);
 });
}
// Only upstream-masked DTOs cross the generator and its offline export boundary.
// A production host can separately authorize disclosure for one record and field.
const patterns={
 phone:/^(?:\+86[- ]?)?\d{3}[*•]{4}\d{4}$/u,
 landline:/^(?:\d{2,4}[- ]?)?[*•]{3,}\d{0,4}$/u,
 email:/^[\p{L}\d._-]{0,2}[*•]{2,}@[\p{L}\d.-]+$/u,
 bankCard:/^\d{0,6}[*•]{3,}\d{0,4}$/u,
 text:/^[^*•\s]{0,2}[*•]+[^*•\s]{0,2}$/u,
 number:/^[+-]?\d{0,2}[*•]{2,}\d{0,2}$/u
};
export function maskedDto(format,value){
 return value==null||value===''||typeof value==='string'&&(/^\*{3,}$|^•{3,}$/u.test(value)||patterns[format]?.test(value)===true);
}
export function validateProtectedField(field,ensure){
 const p=field.protectedDisplay;if(p===undefined)return;
 ensure(p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).every(key=>['format','sourceQuote','reveal'].includes(key))&&Object.hasOwn(patterns,p.format)&&typeof p.sourceQuote==='string'&&p.sourceQuote.trim(),'PROTECTED_DISPLAY_INVALID: specify a supported mask format and field-bound source quote');
 ensure(p.reveal===undefined||p.reveal==='host','PROTECTED_DISPLAY_INVALID: disclosure requires a trusted host');
 ensure([undefined,'text'].includes(field.type)&&!field.control&&field.options==null&&field.default==null&&!field.linkTarget&&!field.formula&&!field.backfill,'PROTECTED_DISPLAY_INVALID: only readonly masked text DTOs are supported');
}
// Collect only the dataset columns actually modeled by this plan or native instance.
export function assertProtectedSource(plan,source,requirements){
 const fail=message=>{throw Object.assign(Error('MASKING_SOURCE_REVIEW_REQUIRED: '+message),{code:'MASKING_SOURCE_REVIEW_REQUIRED'});};
 const entries=Object.entries(plan?.entities||plan?.datasets||{});
 const covered=new Set(),formats=new Set();
 for(const [entity,data] of entries){
  const pages=(plan.pages||[]).filter(p=>(p.entity||p.dataset)===entity);
  const fields=data.fields||pages.flatMap(page=>[...(page.config?.groups||[]).flatMap(g=>g.fields||[]),...(page.config?.tables?.['main-table']?.columns||[])]);
  const protectedFields=fields.filter(f=>f.protectedDisplay);
  if(!protectedFields.length)continue;
  if(!data.records||!Array.isArray(data.records))fail('需要上游提供已脱敏记录数组');
  const declared=new Set(data.declaredFields||fields.map(f=>f.key));
  for(const field of protectedFields){
   const p=field.protectedDisplay;
   validateProtectedField(field,(ok,msg)=>{if(!ok)fail(msg);});
   if(!source.includes(p.sourceQuote)||!p.sourceQuote.includes(field.label)||!requirements.some(sentence=>sentence.includes(field.label)&&p.sourceQuote.includes(sentence.trim())))fail('缺少与字段绑定的原文依据：'+field.label);
   if(data.fields&&!field.readonly||field.editable===true||pages.some(page=>(page.config?.groups||[]).some(group=>group.fields?.some(f=>f.key===field.key&&!f.readonly)))||pages.some(page=>(page.businessDialogs||[]).some(dialog=>dialog.fieldKeys?.includes(field.key)||dialog.fields?.some(f=>f.key===field.key&&!f.readonly))))fail('受保护字段必须只读且不可写入编辑操作：'+field.label);
   if(data.identity===field.key||pages.some(page=>page.config?.identity===field.key))fail('受保护字段不能作为公开记录标识：'+field.label);
   const knownFormat=/手机号/u.test(field.label)?'phone':/银行卡/u.test(field.label)?'bankCard':/邮箱|电子邮件/u.test(field.label)?'email':/固定电话|座机/u.test(field.label)?'landline':null;
   if(knownFormat&&p.format!==knownFormat)fail('脱敏格式与所声明的字段不一致：'+field.label);
   if(p.reveal==='host'&&(!/授权|权限/u.test(p.sourceQuote)||/(?:不得|禁止|不能|不允许|不提供)[^。，；;]{0,14}(?:查看|显示|读取)[^。，；;]{0,10}(?:原值|完整|明文)/u.test(p.sourceQuote)))fail('读取原值须有逐字的授权查看要求：'+field.label);
   if(!maskedDto(p.format,data.defaults?.[field.key]??data.recordDefaults?.[field.key])||data.records.some(row=>!maskedDto(p.format,row[field.key])))fail('输入 DTO 含未脱敏值：'+field.label);
   if(fields.some(alias=>alias.key===field.key&&(!alias.protectedDisplay||alias.protectedDisplay.format!==p.format||alias.protectedDisplay.reveal!==p.reveal)))fail('同一字段的展示配置不一致：'+field.label);
   covered.add(field.label);formats.add(p.format);
  }
  if(data.records.some(row=>Object.keys(row).some(k=>k!=='id'&&k!=='details'&&!declared.has(k))))fail('脱敏实体记录含未声明的附加字段');
 }
 for(const sentence of requirements){
  const names=new Set(entries.flatMap(([,d])=>(d.fields||[]).map(f=>f.label)).filter(name=>sentence.includes(name)));
  if(![...covered].some(name=>sentence.includes(name))||[...names].some(name=>!covered.has(name)))fail('未给原文点名的字段配置完整的已脱敏 DTO 与可信查看边界');
 }
 // Reject obvious clear sensitive literals even if copied into ancillary source or records.
 if(formats.size){
  const serialized=JSON.stringify({source,plan});
  if(formats.has('phone')&&/(?:^|[^\da-z])1[3-9]\d{9}(?![\da-z])/u.test(serialized)||formats.has('bankCard')&&/(?:^|[^\da-z])\d{13,19}(?![\da-z])/u.test(serialized)||formats.has('email')&&/(?:^|[^\w.*•+-])[\w.+-]+@[\w.-]+\.[a-z]{2,}/iu.test(serialized))fail('原文或记录仍包含可识别的明文。请使用上游脱敏后的输入。');
 }
}

// Offline exports include both page bootstrap JSON and the independent mock data file.
export function assertMaskedExport(boot,schemas){
 if(!boot?.mock?.datasets)return;
 for(const [name,data] of Object.entries(boot.mock.datasets)){
  const fields=[...(data.recordSchema?.fields||[])];
  if(boot.model?.dataset===name)fields.push(...(boot.model.groups||[]).flatMap(group=>group.fields||[]),...(boot.model.tables?.['main-table']?.columns||[]));
  for(const field of fields.filter(f=>f.protectedDisplay)){
   if(!schemas.has(name))schemas.set(name,new Map());
   schemas.get(name).set(field.key,field.protectedDisplay.format);
  }
 }
}
export function checkMaskedExportRows(datasets,schemas){
 for(const [name,fields] of schemas){
  const data=datasets?.[name];if(!data)continue;
  for(const [key,format] of fields){
   if(!Array.isArray(data.records)||!maskedDto(format,data.recordDefaults?.[key])||data.records.some(row=>!maskedDto(format,row[key])))throw Error('MASKING_EXPORT_REJECTED: 离线快照的受保护字段含明文：'+name+'.'+key);
  }
 }
}
