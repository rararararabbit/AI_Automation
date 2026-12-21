import crypto from 'node:crypto';

const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const bytes=value=>Buffer.from(typeof value==='string'?value:JSON.stringify(value,null,2)+'\n');
const pick=(value,keys)=>Object.fromEntries(keys.filter(key=>value?.[key]!==undefined).map(key=>[key,value[key]]));
const cell=value=>String(value??'').replace(/[|\r\n]/g,' ');
export function deliveryDataPolicy(value='preserve'){
  if(!['preserve','clean'].includes(value))throw Error('delivery-data-policy must be preserve or clean');
  return value;
}
export const cleanPolicy={schemaVersion:'prototype-builder.delivery-data-policy/v1',mode:'clean',
  scope:'PC_TREE_RECORD_SPLIT_FILES',initialBusinessData:'EMPTY',actor:'FICTIONAL_DEMO',
  sourceEvidence:'PRIVATE_OUTSIDE_PUBLIC_DELIVERY',acceptance:'NOT_UPGRADED'};
export function publicAttestation(value){
  if(!value)return null;
  return {delivered:['FULL','PARTIAL'].includes(value.delivered)?value.delivered:'NOT_VERIFIED',reasonOrigin:value.reasonOrigin==='PREBUILD_PLAN_DECLARATION'?value.reasonOrigin:'UNKNOWN',reasonVerification:'NOT_VERIFIED',reasonRetention:'PRIVATE_NOT_INCLUDED'};
}
const privateKey=key=>/^(?:source|sourceQuote|sourceQuotes|sourceRef|sourceRefs|sources|inputProvenance|userConfirmations|confirmedBy|semanticReview|requirementCoverage|originalPath|originalPaths|originalRealPath|snapshotPath|sourcePath|sourcePaths)$/i.test(key)||/SourceQuote(?:s)?$/.test(key);
export function publicRuntimeMetadata(value){
  if(Array.isArray(value))return value.map(publicRuntimeMetadata);
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([key])=>!privateKey(key)).map(([key,item])=>[key,publicRuntimeMetadata(item)]));
  return value;
}
export function cleanSourceReference(sourceManifestSha256){
  return {schemaVersion:'prototype-builder.clean-source-reference/v1',sourceManifestSha256,
    retention:'PRIVATE_OUTSIDE_PUBLIC_DELIVERY',scope:'Digest reference, not the original manifest bytes or an acceptance certificate.'};
}
export function assertCleanSourceReference(manifest,content){
  const name=manifest.sourceManifestFile,raw=content.get(name);
  if(manifest.deliveryDataPolicy?.mode!=='clean'||!raw||manifest.hashes?.[name]!==hash(raw))throw Error('Clean source-reference binding mismatch');
  const ref=JSON.parse(raw);
  if(ref.schemaVersion!=='prototype-builder.clean-source-reference/v1'||ref.sourceManifestSha256!==manifest.sourceManifestSha256||ref.retention!=='PRIVATE_OUTSIDE_PUBLIC_DELIVERY')throw Error('Clean source reference differs from the bound source digest');
}
function clearInitialTreeState(value){
  if(!value||typeof value!=='object')return;
  for(const [key,item]of Object.entries(value)){
    if(['tree','nodes','records','expanded','businessTree','treeExpanded'].includes(key)&&Array.isArray(item))value[key]=[];
    else if(['selectedId','recordId','selected','treeSelected','current','record','recordSnapshot','initialRecord'].includes(key))delete value[key];
    else clearInitialTreeState(item);
  }
}
export function createCleanTreeProjection(snapshot,boots){
  if(snapshot.manifest.inputType!=='reviewed-production'||snapshot.manifest.platform!=='pc'||
    !snapshot.manifest.pageSpecs?.length||snapshot.manifest.pageSpecs.some(page=>!boots.some(boot=>boot.model?.key===page.key&&boot.model?.treeRecord))||
    !boots.length||boots.some(boot=>!boot.model?.treeRecord))throw Error('clean delivery currently requires reviewed PC tree-record split files; unsupported sources are not exported');
  const models=new Map(boots.map(boot=>[boot.model.dataset,boot.model]));
  const actor={id:'demo-user',name:'演示用户'};
  const defaults=model=>({[model.treeRecord.fields.parent]:model.treeRecord.rootValue,[model.treeRecord.fields.status]:model.treeRecord.enabledValue});
  function mock(value){
    const output={version:value.version??1,datasets:{}};
    for(const [key,source]of Object.entries(value.datasets||{})){
      const model=models.get(key);if(!model)throw Error('clean delivery encountered an undeclared dataset');
      const data=publicRuntimeMetadata(pick(source,['identityField','declaredFields','declaredFieldLabels']));
      if(data.identityField)data.identityField=pick(data.identityField,['key','label','type','required','readonly']);
      output.datasets[key]={...data,records:[],recordDefaults:defaults(model)};
    }
    return output;
  }
  function boot(value){
    const output=publicRuntimeMetadata(value),model=output.model,c=model.treeRecord;
    clearInitialTreeState(model);
    c.actor=actor;c.logs=[];model.recordDefaults=defaults(model);
    const audit=[c.fields.createdBy,c.fields.modifiedBy];
    for(const field of (model.groups||[]).flatMap(group=>group.fields||[])){
      for(const key of ['value','default','defaultValue','sample','example'])delete field[key];
      if(audit.includes(field.key))field.options=[{value:actor.id,label:actor.name}];
      if(field.key===c.fields.parent)field.options=[{value:c.rootValue,label:c.rootLabel}];
      else if(field.control==='reference')throw Error('clean tree delivery requires an independently supported reference-data projection');
    }
    output.namespace='delivery:clean:'+snapshot.manifestSha256.slice(0,16);
    output.mock=mock(output.mock);return output;
  }
  function composition(value){
    const output=publicRuntimeMetadata(value);
    if(!output.tree?.records)throw Error('clean delivery requires a record-bound composition tree');
    clearInitialTreeState(output);output.namespace='delivery:clean:'+snapshot.manifestSha256.slice(0,16);return output;
  }
  const projected=[...models.values()].map(model=>boot({model,mock:{datasets:{[model.dataset]:{records:[]}}}}).model);
  const objectFiles=new Map(),objectIssue='公开配置仅含运行字段；平台技术定义须核对私有契约';
  for(const model of projected){
    const columns=(model.groups||[]).flatMap(group=>group.fields||[]);
    const rows=columns.map(f=>'| '+[f.key,f.label,f.type||f.control,!!f.required,!!f.readonly,f.maxLength??''].map(cell).join(' | ')+' |');
    objectFiles.set('business-object-requirements/'+model.dataset+'.md',
      '# '+cell(model.treeRecord.entityLabel||model.title)+'\n\n> 文档状态：NEEDS_REVIEW\n> 待明确：'+objectIssue+'\n\n| 字段 | 名称 | 类型/控件 | 必填 | 只读 | 最大长度 |\n|---|---|---|---|---|---|\n'+rows.join('\n')+'\n');
  }
  const describe='# 交付配置\n\n本交付显式采用 clean 策略。保留交互必需字段、约束和动作，初始记录与日志为空；演示用户为虚构身份。原需求、原图、确认原句、源定位和完整验收证据保留在私有工程，不随包提供。\n\n'+projected.map(m=>'## '+cell(m.title)+'\n\n字段：'+m.groups.flatMap(g=>g.fields||[]).map(f=>cell(f.label)).join('、')+'。\n\n动作：'+Object.values(m.treeRecord.labels||{}).map(cell).join('、')+'。').join('\n\n')+'\n';
  return {mock,boot,composition,objectFiles,describe,
    document(name){
      if(name==='DELIVERY.md')return '# 交付说明\n\n'+describe.replace(/^# 交付配置\n\n/,'')+'\n仅为公开数据投影；原始 PARTIAL/INCOMPLETE 及未验收状态不升级。文件摘要不代替业务或原生宿主验收。\n';
      if(objectFiles.has(name))return objectFiles.get(name);
      throw Error('clean delivery cannot publish an unclassified document: '+name);
    },
    manifest(){
      const m=snapshot.manifest,objects=m.businessObjectRequirements;
      return {...publicRuntimeMetadata(pick(m,['version','platform','parityStatus','inputType','entry','pageSpecs','pageMap','pageMapSha256','inputSha256','frame','theme','availableThemes','templates','lifecycle'])),
        namespace:'clean',deliveryDataPolicy:cleanPolicy,
        production:pick(m.production,['schemaVersion','status','planSha256','requirementSha256','instanceSha256']),
        usageIntent:pick(m.usageIntent,['status','scenario','frame','deliveryFormat','requirementSha256']),
        ...(m.requirementAttestation?{requirementAttestation:publicAttestation(m.requirementAttestation)}:{}),
        ...(objects?{businessObjectRequirements:{version:1,status:'NEEDS_REVIEW',files:[...objectFiles.keys()],objects:projected.map(model=>({dataset:model.dataset,name:model.treeRecord.entityLabel||model.title,file:'business-object-requirements/'+model.dataset+'.md',status:'NEEDS_REVIEW',issues:[objectIssue]}))}}:{})};
    }
  };
}
export function assertCleanPublicFiles(files){
  for(const [name,content]of files){
    if(/(?:^|\/)(?:验收回执|\.prototype-builder)(?:\/|$)|\.(?:docx?|pdf)$/i.test(name))throw Error('clean delivery contains private material: '+name);
    if(!/\.(?:html|json|js|css|md|txt|ts|svg)$/i.test(name))continue;
    const text=content.toString('utf8');
    if(/(?:file:\/\/\/|\/Users\/|\/workspace\/|\/home\/|\/private\/|\/var\/folders\/|[A-Za-z]:\\\\Users\\\\)/.test(text))throw Error('clean delivery contains a host path: '+name);
    if(/"(?:sourceQuote|sourceQuotes|sourceRef|originalPath|originalRealPath|snapshotPath|userConfirmations)"\s*:/.test(text))throw Error('clean delivery contains source evidence: '+name);
  }
}
export function addCleanBundleDocuments(members,{entry,report,receipt,sourceDigests}){
  const put=(name,value)=>{const content=bytes(value);members.set(name,{name,content,sha256:hash(content)});};
  const state={schemaVersion:'prototype-builder.public-delivery-status/v1',deliveryDataPolicy:cleanPolicy,
    productionStatus:receipt.status,requirementAttestation:publicAttestation(receipt.requirementAttestation),
    verification:{exitCode:report.verification.exitCode,exportPermission:report.exportPermission,
      offlineStatus:report.offline?.status??'NOT_RUN',nativeAcceptance:report.nativeAcceptance??'NOT_RUN'},
    sourceDigests,scope:'Public status and digest references only; original evidence remains private. No acceptance upgrade.'};
  put('交付状态.json',state);
  put('AI接手说明.md','# 交付接手说明\n\n打开 '+entry+' 查看原型，保留完整目录。配置说明与业务对象文档仅包含运行必需结构，初始业务数据为空。\n\n原始材料与完整审查证据未随包提供；如需修改业务规则，应在授权的私有工程内使用原件与当前正式流程重新构建。交付状态与源摘要见交付状态.json；没有原证据时不得复核为 PASS 或升级 PARTIAL。\n');
  const esc=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const docs=[...members.values()].filter(row=>row.name.endsWith('.md'));
  put('交付导航.html','<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>交付资料</title><h1>公开交付资料</h1><p>原始需求与验收证据不随包提供；打包不升级验收。</p><a href="'+esc(entry)+'">原型入口</a> · <a href="交付状态.json">交付状态</a>'+docs.map(row=>'<h2>'+esc(row.name)+'</h2><pre style="white-space:pre-wrap">'+esc(row.content.toString('utf8'))+'</pre>').join('')+'</html>\n');
  assertCleanPublicFiles(new Map([...members].map(([name,row])=>[name,row.content])));
  return {schemaVersion:'prototype-builder.portable-documents/v1',navigation:'交付导航.html',scope:'CLEAN_PUBLIC_CONFIGURATION',
    sourceReceiptScope:'PRIVATE_DIGEST_REFERENCES_ONLY',adapted:[],linkTargets:[entry,'交付状态.json',...docs.map(row=>row.name)]};
}
