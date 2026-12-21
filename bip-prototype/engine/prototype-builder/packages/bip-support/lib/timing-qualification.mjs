import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

import {isSmartDelivery} from './smart-delivery-presentation.mjs';

export const VERIFICATION_SCOPES=new Set(['operation','independent-browser','native-host']);
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const list=value=>Array.isArray(value)?value:value&&typeof value==='object'?[value]:[];
const time=value=>typeof value==='string'?Date.parse(value):NaN;
const hostName=value=>{
  if(isSmartDelivery(value))return 'smart-delivery';
  const text=String(value||'').toLowerCase().trim();
  for(const host of ['qoder','workbuddy','yoncode'])if(new RegExp('(^|[.\\s:/_-])'+host+'($|[.\\s:/_-])').test(text))return host;
  return text;
};
export function verificationScopeFor(value){
  if(value.verificationScope!==undefined&&value.verificationScope!==null){
    if(!VERIFICATION_SCOPES.has(value.verificationScope))throw Error('Unknown verification scope');
    return value.verificationScope;
  }
  return (isSmartDelivery(value.origin)||['qoder','workbuddy','yoncode'].includes(hostName(value.origin)))?'native-host':'operation';
}
export function reportMatchesScope(value,report){
  const required=verificationScopeFor(value),scope=report.execution?.scope;
  return required==='operation'?!scope||VERIFICATION_SCOPES.has(scope):scope===required;
}
function proofProblems(evidence,{verifyFiles,cache},label){
  const proofs=list(evidence);
  if(!proofs.length)return [label+' needs hash-bound actual-operation evidence'];
  const problems=[];
  for(const proof of proofs){
    if(!proof||!path.isAbsolute(proof.path||'')||!/^[a-f0-9]{64}$/i.test(proof.sha256||'')){
      problems.push(label+' has an invalid evidence reference');continue;
    }
    if(!verifyFiles)continue;
    const key=proof.path+'\0'+proof.sha256;
    if(!cache.has(key)){
      let valid=false;
      try{const stat=fs.lstatSync(proof.path);valid=stat.isFile()&&!stat.isSymbolicLink()&&hash(fs.readFileSync(proof.path))===proof.sha256.toLowerCase();}catch{}
      cache.set(key,valid);
    }
    if(!cache.get(key))problems.push(label+' evidence bytes are missing or changed');
  }
  return problems;
}
function checkProblems(value,report,check,expectedScope,options){
  const reasons=[],execution={...(report.execution||{}),...(check.execution||{})};
  if(expectedScope==='operation')return reasons;
  if(execution.scope!==expectedScope)return ['check '+check.id+' requires '+expectedScope+' evidence'];
  if(execution.status!=='OBSERVED')reasons.push('check '+check.id+' is not an observed execution');
  const observedAt=time(check.observedAt),finishedAt=time(report.finishedAt),startedAt=time(value.observedStart);
  if(!Number.isFinite(observedAt)||observedAt<startedAt||observedAt>finishedAt)reasons.push('check '+check.id+' needs an observed action time within this report');
  if(typeof check.operation!=='string'||!check.operation.trim())reasons.push('check '+check.id+' needs the actual operation performed');
  reasons.push(...proofProblems(check.evidence,options,'check '+check.id));
  if(expectedScope==='native-host'){
    if(!execution.host||execution.surface!=='native-right-pane')reasons.push('native evidence needs the actual host and native-right-pane surface');
    const expectedHost=hostName(value.origin);
    if((isSmartDelivery(expectedHost)||['qoder','workbuddy','yoncode'].includes(expectedHost))&&hostName(execution.host)!==expectedHost)reasons.push('native evidence belongs to another host');
    const presentedAt=time(execution.presentedAt);
    if(!Number.isFinite(presentedAt)||presentedAt<startedAt||presentedAt>finishedAt||observedAt<presentedAt)reasons.push('native operations must follow actual artifact presentation');
    reasons.push(...proofProblems(execution.presentationEvidence,options,'native presentation'));
  }
  return reasons;
}
function assessGate(value,gate,milestone,options){
  const bound=value.artifacts?.find(row=>row.id===gate.artifactId),requiredScope=verificationScopeFor(value);
  const required=milestone==='complete'?[...new Set([...gate.checks,...(gate.completeChecks||[])])]:gate.checks;
  const result={artifactId:gate.artifactId,qualified:false,at:null,requiredChecks:required,reasons:[]};
  if(!bound){result.reasons.push('Required artifact is not registered');return result;}
  if(requiredScope==='native-host'&&!gate.checks.some(id=>(gate.checkScopes?.[id]||requiredScope)==='native-host')){
    result.reasons.push('Native ready gate must contain an actual native operation');return result;
  }
  if(options.verifyFiles){
    try{if(hash(fs.readFileSync(bound.path))!==bound.sha256)result.reasons.push('Registered artifact bytes changed');}
    catch{result.reasons.push('Registered artifact is missing');}
    if(result.reasons.length)return result;
  }
  const candidates=(value.verifications||[]).map((row,index)=>({row,index}))
    .filter(({row})=>row.artifactId===gate.artifactId&&row.artifactSha256===bound.sha256&&reportMatchesScope(value,row))
    .sort((a,b)=>(time(a.row.finishedAt)-time(b.row.finishedAt))||a.index-b.index);
  if(!candidates.length){result.reasons.push('No '+requiredScope+' operation report matches the current artifact');return result;}
  let firstPassingAt=null,firstPassingEvidence=null;
  for(const {row} of candidates){
    const reasons=[];
    const ended=time(row.finishedAt);
    const lastRestart=Math.max(-Infinity,...(value.events||[]).filter(event=>['failure','retry'].includes(event.type)).map(event=>time(event.at)));
    if(milestone==='complete'&&ended<lastRestart)reasons.push('Complete verification predates the latest failure or retry');
    if(!Number.isFinite(ended)||ended<time(value.observedStart)||ended>Date.now()+1000)reasons.push('Verification time is outside the observed request');
    if(milestone==='complete'&&(row.milestone!=='complete'||row.deliveryStatus!=='COMPLETE'))reasons.push('Latest report does not establish complete delivery');
    if(milestone==='complete'&&row.checks.some(check=>check.status!=='PASS'))reasons.push('Complete delivery contains a failed or uncovered recorded operation');
    for(const id of required){
      const check=row.checks.find(check=>check.id===id);
      if(!check||check.status!=='PASS'){reasons.push(id+': '+(check?.status||'NOT_COVERED'));continue;}
      const checkScope=gate.checkScopes?.[id]||requiredScope;
      if(requiredScope==='native-host'&&checkScope==='operation')reasons.push('Native gates cannot waive observed evidence with generic operation scope');
      else reasons.push(...checkProblems(value,row,check,checkScope,options));
    }
    if(!reasons.length){firstPassingAt??=row.finishedAt;firstPassingEvidence??=row.sha256;}else{firstPassingAt=null;firstPassingEvidence=null;}
    Object.assign(result,{qualified:reasons.length===0,at:firstPassingAt,reasons,evidenceSha256:row.sha256,firstEvidenceSha256:firstPassingEvidence,artifactSha256:bound.sha256});
  }
  return result;
}
export function assessTiming(value,{verifyFiles=true,allowFailureRecovery=false}={}){
  const requiredScope=verificationScopeFor(value),options={verifyFiles,cache:new Map()},requirements=value.requirements||[];
  const assess=milestone=>{
    const artifacts=requirements.map(gate=>assessGate(value,gate,milestone,options));
    const qualified=artifacts.length>0&&artifacts.every(row=>row.qualified);
    return {qualified,at:qualified?new Date(Math.max(...artifacts.map(row=>time(row.at)))).toISOString():null,artifacts};
  };
  const ready=assess('ready'),complete=assess('complete');
  if(value.status!=='VERIFIED_COMPLETE'&&!allowFailureRecovery){complete.qualified=false;complete.at=null;complete.reason='The current request state has not established complete delivery';}
  const qualifiedT1=ready.at,qualifiedT2=complete.at;
  const elapsed=at=>at&&value.T0?Math.max(0,time(at)-time(value.T0)):null;
  let currentStatus=value.status,currentPhase=value.phase;
  if(['OPERABLE','VERIFIED_COMPLETE','VERIFICATION_PENDING'].includes(value.status)){
    currentStatus=complete.qualified?'VERIFIED_COMPLETE':ready.qualified?'OPERABLE':'VERIFICATION_PENDING';
    currentPhase=complete.qualified?'complete':ready.qualified?'operable':'awaiting-operation-verification';
  }
  return {requiredScope,ready,complete,currentStatus,currentPhase,qualifiedT1,qualifiedT2,
    qualifiedFirstOperableMs:elapsed(qualifiedT1),qualifiedCompleteDeliveryMs:elapsed(qualifiedT2)};
}
