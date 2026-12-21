import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const id=value=>typeof value==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,127}$/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
const runName=value=>/^run-[0-9TZ-]+-[0-9a-f]{6}$/.test(value);
const key=p=>p.page+'.'+p.field+':'+sha(p.sourceQuote);
const valid=(plan,source)=>Array.isArray(plan.requiredRuleProbes)?plan.requiredRuleProbes.filter(p=>p&&id(p.page)&&id(p.field)&&typeof p.sourceQuote==='string'&&p.sourceQuote.trim()&&p.sourceQuote.length<=1024&&source.includes(p.sourceQuote)):[];
async function readFile(file,max){const s=await fs.lstat(file);if(!s.isFile()||s.isSymbolicLink()||s.size>max)throw Error('unusable history');return fs.readFile(file,'utf8');}
// These local records establish byte consistency, not identity, authorization or resistance to same-user tampering.
export async function registerRequiredRuleIntent(work,planBytes,source,terminal){
 const temp=path.join(work,'required-intent.tmp'),file=path.join(work,'required-intent.json');
 const item={version:1,requirementSha256:sha(source),planSha256:sha(planBytes),terminal};
 await fs.writeFile(temp,JSON.stringify(item),{flag:'wx',mode:0o600});await fs.rename(temp,file);
}
export async function inspectRequiredRuleContinuity({stateDir,work,source,plan,requirementSha256,confirmationEvidence=[]}){
 const ours=new Set(valid(plan,source).map(key)),missing=new Map();let ignored=0;
 const entries=await fs.readdir(stateDir,{withFileTypes:true});
 for(const e of entries){if(!e.isDirectory()||!runName(e.name)||path.join(stateDir,e.name)===work)continue;const dir=path.join(stateDir,e.name);try{
   const bytes=await readFile(path.join(dir,'plan.json'),4*1024*1024),prior=JSON.parse(bytes);let record;
   // A failed run with no completed receipt is not treated as an accepted declaration.
   // An interrupted run without a failure or receipt remains an unverified intent.
   let failed=false,completed=false;try{await fs.lstat(path.join(dir,'failure.json'));failed=true;}catch{}try{await fs.lstat(path.join(dir,'receipt.json'));completed=true;}catch{}if(failed&&!completed)continue;
   try{record=JSON.parse(await readFile(path.join(dir,'required-intent.json'),8192));}
   catch{const receipt=JSON.parse(await readFile(path.join(dir,'receipt.json'),4*1024*1024));record={version:1,requirementSha256:receipt.materialization?.requirementSha256,planSha256:receipt.materialization?.planSha256,terminal:receipt.materialization?.terminal};}
   if(record.version!==1||record.requirementSha256!==requirementSha256||record.terminal!==plan.terminal)continue;
   if(record.planSha256!==sha(bytes)||prior.terminal!==plan.terminal){ignored++;continue;}
   for(const p of valid(prior,source)){const k=key(p);if(!ours.has(k)&&!missing.has(k))missing.set(k,{runId:e.name,page:p.page,field:p.field,sourceQuoteSha256:sha(p.sourceQuote)});}
 }catch{ignored++;}}
 const removed=[...missing.values()].map(item=>{const w=(plan.requiredRuleWithdrawals||[]).find(x=>x.page===item.page&&x.field===item.field&&x.sourceQuoteSha256===item.sourceQuoteSha256),c=w&&(plan.userConfirmations||[]).find(x=>x.id===w.confirmationId&&x.page===w.page&&x.action==='required-rule-withdraw');return c?{...item,correction:{status:'CALLER_PROPOSED_WITHDRAWAL_NOT_VERIFIED',note:'计划自报拟撤销；只校验材料字节与字段名，引文是否表达更正、业务语义和作者均未核验。',confirmationId:c.id,confirmationQuoteSha256:sha(c.quote),confirmationDocumentSha256:confirmationEvidence.find(x=>x.id===c.id)?.fileSha256||null}}:item;});
 return {status:missing.size?'NEEDS_REVIEW':'NO_REMOVED_DECLARATION_OBSERVED',removed,ignoredHistoryCount:ignored,note:'仅比较本项目可读取且字节相符的本地历史与本次原文；原文或项目更换、并发晚登记、历史丢失及同权限篡改不在保证范围，不能认证来源或业务语义。'};
}
