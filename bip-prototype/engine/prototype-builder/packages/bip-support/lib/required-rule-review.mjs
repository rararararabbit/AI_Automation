import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
// Indicators identify material for review only; they never infer rule semantics.
const indicator=/(?:必填|必输|不能为空|不得为空|不可为空|不为空|非空|必须填写|强制填写|不可缺少|不得缺少)/;
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const identifier=value=>typeof value==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,127}$/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
// JSON.parse silently keeps the last duplicate key. Require a duplicate-aware
// parser before treating structured rules as a complete field list.
const uniqueJSON=text=>{const code=`import json,sys
def unique(pairs):
 d={}
 for key,value in pairs:
  if key in d: raise ValueError('duplicate key')
  d[key]=value
 return d
try:
 json.load(sys.stdin,object_pairs_hook=unique)
except Exception:
 sys.exit(1)
sys.stdout.write('OK')`;const r=spawnSync('python3',['-c',code],{input:text,encoding:'utf8',timeout:5000,maxBuffer:1024});return r.status===0&&r.stdout==='OK';};

export function requiredNarrative(source){try{const value=JSON.parse(String(source));if(value?.schemaVersion==='prototype-builder.structured-requirements/v1'&&uniqueJSON(String(source))&&Object.keys(value).every(key=>['schemaVersion','narrative','requiredRules'].includes(key))&&typeof value.narrative==='string'&&value.narrative.trim()&&Array.isArray(value.requiredRules)&&value.requiredRules.every(item=>item&&typeof item==='object'&&!Array.isArray(item)&&Object.keys(item).every(key=>['page','field','kind'].includes(key))&&identifier(item.page)&&identifier(item.field)&&item.kind==='required'))return value.narrative;}catch{}return String(source);}
// A page/field probe covers every declared write dialog on a maintained tree.
// Missing, ambiguous or readonly targets remain unverified; ordinary edit pages
// retain their original requirements below.
function treeRequiredFields(page,key,source){
  const tree=page?.config?.tree,writeActions=new Set(['create-sibling','create-child','edit','copy']);
  if(page?.template!=='ApiSupportPublish'||!tree?.maintenance||!Array.isArray(tree.actions)||!Array.isArray(page.requiredActions)||!Array.isArray(page.businessDialogs))return [];
  const declared=page.requiredActions.filter(action=>writeActions.has(action)),treeDeclared=tree.actions.filter(action=>writeActions.has(action?.key));
  if(!declared.length||new Set(declared).size!==declared.length||treeDeclared.length!==declared.length||new Set(treeDeclared.map(action=>action.key)).size!==declared.length||treeDeclared.some(action=>!declared.includes(action.key)||typeof action.sourceQuote!=='string'||!action.sourceQuote.trim()||!source.includes(action.sourceQuote)))return [];
  const dialogs=page.businessDialogs.filter(dialog=>dialog?.trigger?.scope==='tree');
  if(dialogs.length!==declared.length)return [];
  const fields=[];
  for(const action of declared){
    const matches=dialogs.filter(dialog=>dialog.trigger.action===action);
    if(matches.length!==1||matches[0].submit?.action!==(action==='edit'?'update':'create'))return [];
    const candidates=Array.isArray(matches[0].fields)?matches[0].fields.filter(field=>field?.key===key):[];
    if(candidates.length!==1||candidates[0].required!==true||candidates[0].readonly||candidates[0].disabled)return [];
    fields.push(candidates[0]);
  }
  return fields;
}
export function inspectRequiredRules(source,instance,probes=[]){
  const text=String(source);let structured=null;try{const obj=JSON.parse(text);if(obj?.schemaVersion==='prototype-builder.structured-requirements/v1')structured=obj;}catch{}
  const lines=text.split(/\r?\n/).map((line,index)=>({lineNumber:index+1,sha256:sha(line),match:indicator.test(line)})).filter(item=>item.match).map(({lineNumber,sha256})=>({lineNumber,sha256}));
  const problems=[],declaredMappings=[],seen=new Set(),inputs=[];
  if(!Array.isArray(probes))problems.push('字段探针不是数组');
  else for(const probe of probes){
    if(!probe||Object.keys(probe).some(key=>!['page','field','sourceQuote'].includes(key))||!identifier(probe.page)||!identifier(probe.field)||typeof probe.sourceQuote!=='string'||!probe.sourceQuote.trim()||probe.sourceQuote.length>1024||!text.includes(probe.sourceQuote)){problems.push('字段探针缺少原文引文或格式无效');continue;}
    inputs.push({page:probe.page,field:probe.field,sourceQuote:probe.sourceQuote});
  }
  if(structured){
    if(requiredNarrative(text)===text)problems.push('结构化原件模式或说明无效');
    if(!Array.isArray(structured.requiredRules))problems.push('结构化原件缺少 requiredRules 数组');
    for(const item of Array.isArray(structured.requiredRules)?structured.requiredRules:[]){
      if(!item||Object.keys(item).some(key=>!['page','field','kind'].includes(key))||!identifier(item.page)||!identifier(item.field)||item.kind!=='required'){problems.push('结构化原件存在未知类型、条件或不完整规则');continue;}
      inputs.push({page:item.page,field:item.field});
    }
    if(lines.length)problems.push('结构化原件仍包含未独立核对的自然语言必填表述');
  }
  for(const item of inputs){
    const id=item.page+'.'+item.field;if(seen.has(id))continue;seen.add(id);declaredMappings.push({page:item.page,field:item.field,...(item.sourceQuote?{sourceQuoteSha256:sha(item.sourceQuote)}:{})});
    const page=instance.pages.find(p=>p.key===item.page),treeFields=treeRequiredFields(page,item.field,text),field=treeFields[0]||page?.config?.groups?.flatMap(g=>g.fields||[]).find(f=>f.key===item.field);
    if(item.sourceQuote&&[field,...treeFields].some(value=>value?.label&&!item.sourceQuote.includes(value.label)))problems.push('字段探针引文未点名字段：'+id);
    if(item.sourceQuote&&/(?:仅|只)?(?:新增|新建|创建)(?:时|阶段|操作时)必填/.test(item.sourceQuote))problems.push('字段必填范围仅提及新增，不能用通用编辑必填探针证明：'+id+'；需分模式实现并验收');
    const ordinaryEdit=page?.template==='DetailPageTinperTemplateEdit'&&page.requiredActions?.includes('save')&&field?.required===true&&!field.readonly&&!field.disabled;
    if(!ordinaryEdit&&!treeFields.length)problems.push('字段探针与可写必填配置不一致，需核对语义或实现：'+id);
  }
  return {status:problems.length?'NEEDS_REVIEW':structured?'STRUCTURED_SOURCE_UNVERIFIED':'NOT_VERIFIABLE',literalIndicator:lines.length>0,pending:lines.slice(0,12),pendingCount:lines.length,pendingOmitted:Math.max(0,lines.length-12),declaredMappings,problems,...(structured?{sourceSha256:sha(text)}:{}),note:'字段探针是原文绑定的待审声明，不认证来源、语义或覆盖完整性；关键词未命中也不能证明不存在规则。声明的字段需真实空值保存验收。'};
}
