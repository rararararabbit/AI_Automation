import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import {inspectRequiredRules} from './required-rule-review.mjs';
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
// Read-only consistency hints. A matching file/digest cannot authenticate the writer,
// and a saved report cannot by itself prove a browser actually ran.
export function inspectReceiptConsistency({receipt,receiptFile,deliveryDir}){
 const problems=[],unknown=[];const need=code=>{if(!problems.includes(code))problems.push(code)},unclear=code=>{if(!unknown.includes(code))unknown.push(code)};let calculated=null,requiredStatus=receipt.materialization?.requiredRuleAudit?.status==='NEEDS_REVIEW'?'NEEDS_REVIEW':'NOT_VERIFIABLE';
 const recordedStatus=receipt.materialization?.requiredRuleAudit?.status;if(recordedStatus&&!['NOT_VERIFIABLE','STRUCTURED_SOURCE_UNVERIFIED','NEEDS_REVIEW'].includes(recordedStatus))need('REQUIRED_RULE_CLAIM_INCONSISTENT');
 if(receipt.requirementAttestation?.reasonOrigin==='POST_EXECUTION_VERIFICATION'||receipt.requirementAttestation?.reasonVerification==='VERIFIED')need('COMPLETION_CLAIM_INCONSISTENT');
 if(Array.isArray(receipt.warnings)&&receipt.warnings.some(x=>x?.code==='REQUIRED_FIELD_BROWSER_VERIFIED')&&receipt.browserAcceptance?.status!=='PASS')need('BROWSER_EVIDENCE_NOT_BOUND');
 const run=path.dirname(path.resolve(receiptFile)),input=path.join(run,'input');
 function read(file){try{const x=fs.lstatSync(file);if(!x.isFile()||x.isSymbolicLink()||x.size>16*1024*1024)return null;return fs.readFileSync(file)}catch{return null}}
 function parse(data){try{return data?JSON.parse(data):null}catch{return null}}
 try{
  const dir=fs.lstatSync(input);if(!dir.isDirectory()||dir.isSymbolicLink())throw Error('unavailable');
  const files=['plan.json','input/materialization.json','input/instance.json','input/production-contract.json','input/requirement.md'];const bytes=files.map(f=>read(path.join(run,f)));if(bytes.some(x=>!x))throw Error('unavailable');
  const [planBytes,materialBytes,instanceBytes,contractBytes,sourceBytes]=bytes,[plan,material,instance,contract]=[planBytes,materialBytes,instanceBytes,contractBytes].map(parse);if(![plan,material,instance,contract].every(Boolean))throw Error('unavailable');
  const manifestBytes=read(path.join(deliveryDir,'delivery-manifest.json')),manifest=parse(manifestBytes);if(!manifest)throw Error('unavailable');
  if(receipt.materialization?.planSha256!==hash(planBytes)||material.planSha256!==hash(planBytes))need('PLAN_DIGEST_MISMATCH');
  if(receipt.materialization?.instanceSha256!==hash(instanceBytes)||material.instanceSha256!==hash(instanceBytes)||contract.instanceSha256!==hash(instanceBytes))need('INSTANCE_DIGEST_MISMATCH');
  if(receipt.materialization?.requirementSha256!==hash(sourceBytes)||material.requirementSha256!==hash(sourceBytes)||contract.requirement?.sha256!==hash(sourceBytes))need('REQUIREMENT_DIGEST_MISMATCH');
  if(receipt.manifestSha256!==hash(manifestBytes)||manifest.production?.contractSha256!==hash(contractBytes))need('DELIVERY_BINDING_MISMATCH');
  if(plan.requirementAttestation){const a=receipt.requirementAttestation;if(!a||!['FULL','PARTIAL'].includes(a.delivered)||a.delivered!==plan.requirementAttestation.delivered||a.reasonOrigin==='POST_EXECUTION_VERIFICATION'||a.reasonVerification==='VERIFIED')need('COMPLETION_CLAIM_INCONSISTENT');}
  calculated=inspectRequiredRules(sourceBytes.toString('utf8'),instance,contract.requiredRuleProbes||[]);const stated=receipt.materialization?.requiredRuleAudit;if(calculated.status==='NEEDS_REVIEW'||stated?.status==='NEEDS_REVIEW')requiredStatus='NEEDS_REVIEW';else requiredStatus=calculated.status;
  if(![calculated.status,'NEEDS_REVIEW'].includes(stated?.status)||material.requiredRuleAudit?.status!==calculated.status)need('REQUIRED_RULE_CLAIM_INCONSISTENT');
  if(calculated.problems.some(x=>!Array.isArray(stated?.problems)||!stated.problems.includes(x))||calculated.problems.some(x=>!Array.isArray(material.requiredRuleAudit?.problems)||!material.requiredRuleAudit.problems.includes(x)))need('REQUIRED_PROBLEM_DROPPED');
  const fields=x=>(Array.isArray(x)?x:[]).map(y=>[y.page,y.field,y.sourceQuoteSha256]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
  if(JSON.stringify(fields(stated?.declaredMappings))!==JSON.stringify(fields(calculated.declaredMappings))||JSON.stringify(fields(material.requiredRuleAudit?.declaredMappings))!==JSON.stringify(fields(calculated.declaredMappings)))need('REQUIRED_MAPPING_MISMATCH');
  const planProbes=Array.isArray(plan.requiredRuleProbes)?plan.requiredRuleProbes:[],contractProbes=Array.isArray(contract.requiredRuleProbes)?contract.requiredRuleProbes:[];if(JSON.stringify(planProbes)!==JSON.stringify(contractProbes))need('PLAN_PROBE_MISMATCH');
  if(Array.isArray(manifest.pageSpecs)){const expected=calculated.declaredMappings.map(x=>x.page+'\0'+x.field).sort(),actual=manifest.pageSpecs.flatMap(x=>(Array.isArray(x.requiredFields)?x.requiredFields:[]).map(f=>x.key+'\0'+f)).sort();if(JSON.stringify(expected)!==JSON.stringify(actual))need('DELIVERED_PROBE_MISMATCH');}else if(calculated.declaredMappings.length)unclear('DELIVERED_PROBES_UNAVAILABLE');
  const claimed=receipt.browserAcceptance;if(claimed?.status==='PASS'){
   const reportPath=path.join(run,'browser-acceptance.json'),data=read(reportPath);let evidenceMatches=false;try{evidenceMatches=typeof claimed.evidence==='string'&&fs.realpathSync(path.resolve(path.dirname(path.dirname(run)),claimed.evidence))===fs.realpathSync(reportPath)}catch{}
   const report=parse(data);if(!data||!evidenceMatches||!/^[a-f0-9]{64}$/.test(claimed.sha256||'')||hash(data)!==claimed.sha256||report?.target?.manifestSha256!==hash(manifestBytes)||report.status!=='PASS'||!(calculated.declaredMappings.length?['interaction','full']:['smoke','interaction','full']).includes(report.environment?.profile)||!Array.isArray(report.browser?.results)||calculated.declaredMappings.some(x=>!report.browser.results.some(y=>y.sequence==='required-field'&&y.page===x.page&&y.action===x.field&&y.status==='PASS')))need('BROWSER_EVIDENCE_BINDING_INVALID');
  }else if(Array.isArray(receipt.warnings)&&receipt.warnings.some(x=>x?.code==='REQUIRED_FIELD_BROWSER_VERIFIED'))need('BROWSER_EVIDENCE_NOT_BOUND');
 }catch{unclear('SEALED_INPUTS_UNAVAILABLE');}
 return {status:problems.length?'NEEDS_REVIEW':'NOT_VERIFIABLE',problems,unknown,requiredStatus,note:'仅检查可读文件的结构一致性；哈希不能认证来源，保存的报告也不能证明浏览器实际运行。'};
}
