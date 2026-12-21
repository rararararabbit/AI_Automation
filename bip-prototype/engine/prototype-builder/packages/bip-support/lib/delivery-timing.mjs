import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import {VERIFICATION_SCOPES,verificationScopeFor,reportMatchesScope,assessTiming} from './timing-qualification.mjs';

const SCHEMA='prototype-builder.delivery-timing/v1';
export const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function requirementDigest(file) {
  const bytes=fs.readFileSync(file);
  if (/\.(md|txt)$/iu.test(file) && bytes.includes('SKILL.md')) {
    const lines=bytes.toString('utf8').split(/\r?\n/u).map(line=>line.trim()).filter(Boolean);
    const isSkillPath=line=>path.basename(line)==='SKILL.md';
    const pathOnly=lines.some(isSkillPath) && lines.every(line=>path.isAbsolute(line) &&
      (isSkillPath(line) || (fs.existsSync(line) && fs.statSync(line,{throwIfNoEntry:false})?.isDirectory())));
    if (pathOnly) throw Error('REQUIREMENT_SOURCE_IS_WORKSPACE_POINTER: --requirement contains only a skill path and workspace locations. Save the original user message verbatim as the primary .txt file for begin and prepare. Attach the actual clarification separately with --attachment.');
  }
  return digest(bytes);
}
const stamp=()=>new Date().toISOString();
function validTime(value,label){
  if(value===null||value===undefined)return null;
  const ms=Date.parse(value);
  if(!Number.isFinite(ms)||ms>Date.now()+1000)throw Error(label+' must be an observed ISO timestamp, not in the future');
  return new Date(ms).toISOString();
}
function save(file,value){
  const temp=file+'.tmp-'+process.pid+'-'+crypto.randomBytes(4).toString('hex');
  fs.writeFileSync(temp,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
  fs.renameSync(temp,file);
}
export function readTimeline(file){
  const stat=fs.lstatSync(file);
  if(!stat.isFile()||stat.isSymbolicLink())throw Error('Timing record must be a regular file');
  const value=JSON.parse(fs.readFileSync(file,'utf8'));
  if(value.schemaVersion!==SCHEMA||!Array.isArray(value.events))throw Error('Unsupported timing record');
  return value;
}
function update(file,fn){
  const value=readTimeline(file);
  fn(value);
  value.updatedAt=stamp();
  value.elapsedObservedMs=Math.max(0,Date.now()-Date.parse(value.observedStart));
  value.elapsedEndToEndMs=value.T0===null?null:Math.max(0,Date.now()-Date.parse(value.T0));
  save(file,value);
  return value;
}
function validateRequirements(requirements,{allowEmpty=false}={}){
  if(!Array.isArray(requirements)||(!allowEmpty&&!requirements.length))throw Error('Quality gate must list actual required operations');
  const artifacts=new Set();
  for(const row of requirements){
    if(!row?.artifactId||artifacts.has(row.artifactId))throw Error('Quality gate needs unique artifact IDs');
    artifacts.add(row.artifactId);
    if(row.checkScopes!==undefined){
      const ids=new Set([...(row.checks||[]),...(row.completeChecks||[])]);
      if(!row.checkScopes||typeof row.checkScopes!=='object'||Array.isArray(row.checkScopes)||Object.entries(row.checkScopes).some(([id,scope])=>!ids.has(id)||!VERIFICATION_SCOPES.has(scope)))throw Error('Check scopes must name existing required checks and a supported verification scope');
    }
    for(const checks of [row.checks,...(row.completeChecks?[row.completeChecks]:[])]){
      if(!Array.isArray(checks)||!checks.length||checks.some(x=>typeof x!=='string'||!x)||new Set(checks).size!==checks.length)throw Error('Quality gate needs unique required check IDs');
    }
  }
}
export function createTimeline({project,file,requestId,receivedAt=null,origin='cli',inputFile=null,kind='unknown',difficulty='unclassified',coldStart=null,requirements=[],verificationScope=null}={}){
  validateRequirements(requirements,{allowEmpty:true});
  if(!project&&!file)throw Error('Timing needs a project or an explicit output file');
  const id=requestId||crypto.randomUUID();
  if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/.test(id))throw Error('Invalid timing request ID');
  const target=path.resolve(file||path.join(project,'.prototype-builder','timings',id+'.json'));
  if(inputFile&&path.resolve(inputFile)===target)throw Error('Timing cannot overwrite its input');
  const T0=validTime(receivedAt,'receivedAt');
  const now=stamp();
  const value={
    schemaVersion:SCHEMA,requestId:id,origin,verificationScope:verificationScopeFor({origin,verificationScope}),
    scope:T0===null?'OBSERVED_STAGES_ONLY':'HOST_END_TO_END',
    T0,T1:null,T2:null,observedStart:now,updatedAt:now,
    firstOperableMs:null,completeDeliveryMs:null,
    elapsedEndToEndMs:T0===null?null:Date.now()-Date.parse(T0),elapsedObservedMs:0,
    input:inputFile?{path:path.resolve(inputFile),sha256:requirementDigest(inputFile)}:null,
    kind,difficulty,coldStart,cache:{status:'unknown'},status:'RUNNING',phase:'received',
    requirements,artifacts:[],artifactHistory:[],verifications:[],attempt:1,
    events:[{at:now,type:'phase',phase:'received'}],
    missing:T0===null?['Host original-request receipt time is unknown; only observed stage durations are reported.']:[]
  };
  fs.mkdirSync(path.dirname(target),{recursive:true});
  fs.writeFileSync(target,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
  return {file:target,value};
}
export function timingPhase(file,phase,details={}){
  if(!file)return null;
  return update(file,value=>{
    if(!phase||typeof phase!=='string')throw Error('A phase label is required');
    value.phase=phase;
    value.events.push({at:stamp(),type:'phase',phase,...details});
  });
}
export function timingEvent(file,type,details={}){
  if(!file)return null;
  if(!['retry','waiting-start','waiting-end','cache','failure','generation-finished','note'].includes(type))throw Error('Unknown timing event');
  return update(file,value=>{
    value.events.push({at:stamp(),type,phase:value.phase,...details});
    if(type==='cache')value.cache=details;
    if(type==='waiting-start'){value.waitingPhase=value.phase;value.phase='waiting';}
    if(type==='waiting-end'){value.phase=value.waitingPhase||'planning-review';delete value.waitingPhase;}
    if(type==='failure'){value.status='FAILED';value.phase='failed';}
    if(type==='retry'){value.attempt=(value.attempt||1)+1;value.status='RUNNING';value.phase='retrying';}
    if(type==='generation-finished'&&value.status!=='FAILED'){value.status='AWAITING_OPERATION_VERIFICATION';value.phase='awaiting-operation-verification';}
  });
}
export function beginProductionTiming(file){
  if(!file)return null;
  const value=readTimeline(file);
  if(value.status!=='FAILED')return value;
  return timingEvent(file,'retry',{automatic:true,source:'produce',previousAttempt:value.attempt||1,reason:'A new production invocation started after the previous failure.'});
}
export function setQualityGate(file,requirements){
  validateRequirements(requirements);
  return update(file,value=>{
    if(value.T1||value.verifications.length)throw Error('Quality gate is frozen once verification starts');
    value.requirements=requirements;
  });
}
export function registerTimingArtifact(file,{id,artifact}){
  return update(file,value=>{
    const absolute=path.resolve(artifact),bytes=fs.readFileSync(absolute);
    if(typeof id!=='string'||!id)throw Error('Artifact needs a stable ID');
    const row={id,path:absolute,sha256:digest(bytes),bytes:bytes.length,registeredAt:stamp(),attempt:value.attempt||1};
    const previous=value.artifacts.find(x=>x.id===id);
    if(previous&&previous.sha256!==row.sha256){
      if(value.T2)throw Error('Completed delivery is immutable; create a new request timeline');
      if((value.attempt||1)<=(previous.attempt||1))throw Error('Changed artifact needs an explicit retry in the same request');
      (value.artifactHistory??=[]).push(previous);
      value.artifacts=value.artifacts.filter(x=>x.id!==id);
      value.artifacts.push(row);
      value.events.push({at:stamp(),type:'artifact-revision',artifactId:id,previousSha256:previous.sha256,sha256:row.sha256,attempt:value.attempt});
    }else if(!previous)value.artifacts.push(row);
  });
}
export function recordTimingVerification(file,evidenceFile,{milestone='ready'}={}){
  if(!['ready','complete'].includes(milestone))throw Error('Unknown verification milestone');
  const bytes=fs.readFileSync(evidenceFile),report=JSON.parse(bytes);
  return update(file,value=>{
    if(report.schemaVersion!=='prototype-builder.operation-verification/v1')throw Error('Operation verification report schema is required');
    if(report.requestId!==value.requestId)throw Error('Verification belongs to another request');
    const artifact=value.artifacts.find(x=>x.id===report.artifactId);
    if(!artifact||artifact.sha256!==report.artifactSha256||digest(fs.readFileSync(artifact.path))!==artifact.sha256)throw Error('Verification does not match the current artifact bytes');
    if(!report.runner||!Array.isArray(report.checks)||!report.checks.length)throw Error('Actual runner and check results are required');
    if(report.checks.some(x=>!x.id||!['PASS','FAIL','NOT_COVERED'].includes(x.status)))throw Error('Invalid operation result');
    if(new Set(report.checks.map(x=>x.id)).size!==report.checks.length)throw Error('Operation report contains duplicate check IDs');
    if(milestone==='complete'&&(report.deliveryStatus!=='COMPLETE'||report.checks.some(x=>x.status!=='PASS')))throw Error('Complete delivery requires an explicit complete scope and every recorded operation passing');
    const endedAt=validTime(report.finishedAt,'verification finishedAt');
    if(!endedAt||Date.parse(endedAt)<Date.parse(value.observedStart))throw Error('Verification must finish in this request');
    value.verifications.push({milestone,artifactId:artifact.id,artifactSha256:artifact.sha256,deliveryStatus:report.deliveryStatus||null,path:path.resolve(evidenceFile),sha256:digest(bytes),runner:report.runner,finishedAt:endedAt,checks:report.checks,execution:report.execution||null});
    const evidenceDir=file+'.evidence';
    fs.mkdirSync(evidenceDir,{recursive:true});
    const preserved=path.join(evidenceDir,digest(bytes)+'.json');
    if(!fs.existsSync(preserved))fs.writeFileSync(preserved,bytes,{flag:'wx',mode:0o600});
    value.verifications[value.verifications.length-1].preservedEvidence=preserved;
    const incomingScopeMatches=reportMatchesScope(value,report);
    const assessment=assessTiming(value,{allowFailureRecovery:incomingScopeMatches});
    const allPass=incomingScopeMatches&&assessment[milestone].qualified;
    value.events.push({at:stamp(),type:'verification',milestone,evidenceSha256:digest(bytes),allPass,
      requiredScope:assessment.requiredScope,incomingScope:report.execution?.scope||'unspecified',
      qualifiedT1:assessment.qualifiedT1,qualifiedT2:assessment.qualifiedT2});
    if(allPass){
      const passedAt=assessment[milestone].at,readyAt=assessment.ready.at;
      if(milestone==='complete'&&Date.parse(passedAt)<Date.parse(readyAt))throw Error('Complete evidence cannot predate first operable evidence');
      if(!value.T1){
        value.T1=readyAt;value.firstOperableArtifacts=assessment.ready.artifacts.map(x=>({id:x.artifactId,sha256:x.artifactSha256,evidenceSha256:x.firstEvidenceSha256}));
        value.firstOperableMs=value.T0===null?null:Math.max(0,Date.parse(readyAt)-Date.parse(value.T0));
        value.observedFirstOperableMs=Math.max(0,Date.parse(readyAt)-Date.parse(value.observedStart));
      }
      // Raw milestones remain historical even when later evidence invalidates them.
      if(milestone==='complete'&&!value.T2){
        value.T2=passedAt;
        value.completeDeliveryMs=value.T0===null?null:Math.max(0,Date.parse(passedAt)-Date.parse(value.T0));
        value.observedCompleteMs=Math.max(0,Date.parse(passedAt)-Date.parse(value.observedStart));
      }
    }
    if(value.status!=='FAILED'||allPass){
      value.status=assessment.complete.qualified?'VERIFIED_COMPLETE':assessment.ready.qualified?'OPERABLE':'VERIFICATION_PENDING';
      value.phase=assessment.complete.qualified?'complete':assessment.ready.qualified?'operable':'awaiting-operation-verification';
    }
  });
}
export function timingReport(file){
  const value=readTimeline(file),qualification=assessTiming(value);
  return {...value,qualification,currentStatus:qualification.currentStatus,currentPhase:qualification.currentPhase,
    qualifiedT1:qualification.qualifiedT1,qualifiedT2:qualification.qualifiedT2,
    qualifiedFirstOperableMs:qualification.qualifiedFirstOperableMs,qualifiedCompleteDeliveryMs:qualification.qualifiedCompleteDeliveryMs};
}
export function timingSummary(value,file=null){
  const qualification=assessTiming(value);
  return {file,requestId:value.requestId,scope:value.scope,verificationScope:qualification.requiredScope,
    status:qualification.currentStatus,phase:qualification.currentPhase,T0:value.T0,
    T1:qualification.qualifiedT1,T2:qualification.qualifiedT2,
    elapsedObservedMs:value.elapsedObservedMs,elapsedEndToEndMs:value.elapsedEndToEndMs,
    firstOperableMs:qualification.qualifiedFirstOperableMs,completeDeliveryMs:qualification.qualifiedCompleteDeliveryMs,
    historicalMilestones:{T1:value.T1,T2:value.T2,firstOperableMs:value.firstOperableMs,completeDeliveryMs:value.completeDeliveryMs},
    qualification};
}
export function parseTimingOptions(argv){
  const args=[],options={};
  for(let i=0;i<argv.length;i++){
    if(['--timing-file','--received-at','--request-id'].includes(argv[i])){
      const key=argv[i].slice(2);
      if(options[key]!==undefined||!argv[i+1]||argv[i+1].startsWith('--'))throw Error('Timing options need one value each');
      options[key]=argv[++i];
    }else args.push(argv[i]);
  }
  return {args,options};
}
export function registerDerivedTimingInput(file,{input,manifest}){
  const document=JSON.parse(fs.readFileSync(manifest,'utf8')),bytes=fs.readFileSync(input),inputHash=digest(bytes);
  if(document.schemaVersion!=='prototype-builder.requirement-input/v1'||document.normalized?.sha256!==inputHash)throw Error('Derived requirement lacks matching parser provenance');
  for(const source of document.sources||[]){
    if(digest(fs.readFileSync(source.snapshotPath))!==source.sha256)throw Error('Original input snapshot changed');
  }
  return update(file,value=>{
    if(!value.input||(document.sources||[]).every(source=>source.sha256!==value.input.sha256))throw Error('Derived requirement belongs to another original request');
    const row={path:path.resolve(input),sha256:inputHash,manifest:path.resolve(manifest),manifestSha256:digest(fs.readFileSync(manifest)),sourceHashes:document.sources.map(source=>source.sha256)};
    value.derivedInputs??=[];
    if(!value.derivedInputs.some(x=>x.sha256===row.sha256&&x.manifestSha256===row.manifestSha256))value.derivedInputs.push(row);
    value.events.push({at:stamp(),type:'input-derived',sha256:inputHash,manifestSha256:row.manifestSha256});
  });
}
export function timingForCommand({options={},project,inputFile=null,kind='unknown'}){
  if(options['timing-file']){
    const file=path.resolve(options['timing-file']),value=readTimeline(file);
    if(options['request-id']&&options['request-id']!==value.requestId)throw Error('Timing belongs to another request ID');
    if(inputFile&&value.input){
      const inputHash=requirementDigest(inputFile);
      const derived=(value.derivedInputs||[]).some(row=>{
        if(row.sha256!==inputHash)return false;
        const manifestBytes=fs.readFileSync(row.manifest);
        if(digest(manifestBytes)!==row.manifestSha256)throw Error('Derived input manifest changed');
        const manifest=JSON.parse(manifestBytes);
        for(const source of manifest.sources||[])if(digest(fs.readFileSync(source.snapshotPath))!==source.sha256)throw Error('Original input snapshot changed after parsing');
        if(manifest.parsed?.path&&digest(fs.readFileSync(manifest.parsed.path))!==manifest.parsed.sha256)throw Error('Parsed input evidence changed');
        return true;
      });
      if(value.input.sha256!==inputHash&&!derived)throw Error('Timing input changed; start a new timing request');
    }
    if(options['received-at']&&value.T0!==validTime(options['received-at'],'receivedAt'))throw Error('Cannot replace an existing request start time');
    if(inputFile&&!value.input){
      const updated=update(file,v=>{v.input={path:path.resolve(inputFile),sha256:requirementDigest(inputFile)};v.events.push({at:stamp(),type:'input-bound',sha256:v.input.sha256});});
      Object.assign(value,updated);
    }
    return {file,value};
  }
  return createTimeline({project,receivedAt:options['received-at'],requestId:options['request-id'],inputFile,kind});
}
export function progressText(value){
  const elapsed=Math.max(0,Date.now()-Date.parse(value.T0||value.observedStart));
  const labels={waiting:'等待需求确认',failed:'本次执行未完成',retrying:'正在重试','awaiting-operation-verification':'页面已生成，正在等待操作验证',operable:'首版可操作验证已通过',complete:'完整交付验证已通过',received:'已接收',catalog:'读取模板能力',recommend:'分析需求字段','planning-review':'核对需求与交互','plan-validation':'检查生成计划','register-requirement':'保存需求基线','register-plan':'保存生成计划','register-requirement-snapshot':'保存需求快照','register-plan-snapshot':'保存计划快照','native-build':'生成页面','resource-verification':'检查页面资源','publish-local-artifacts':'保存交付文件','delivery-records':'整理交付说明','generate-document':'生成业务单据','generate-dashboard':'生成分析看板','export-document':'导出离线单据','export-dashboard':'导出离线看板','office-parse':'读取需求文档','business-flow-resume':'继续完成流程图','business-flow-diagram':'处理流程图源稿','business-flow-navigation':'生成流程图导航'};
  const phase=assessTiming(value,{verifyFiles:false}).currentPhase;
  const label=labels[phase]||(phase.startsWith('browser-')?'浏览器验证':phase);
  return '[生成进度] '+label+' · '+(value.T0?'累计用时 ':'已观测用时 ')+(elapsed/1000).toFixed(1)+' 秒'+(value.T0?'':'（宿主接收时间未知）');
}
export async function withTimingProgress(file,task,{heartbeatMs=1000}={}){
  const announce=()=>{if(file)try{process.stderr.write(progressText(readTimeline(file))+'\n');}catch{}};
  const pending=task();announce();
  const timer=setInterval(announce,heartbeatMs);timer.unref();
  try{return await pending;}finally{clearInterval(timer);}
}
export async function runProgressChild(command,args,{cwd,env=process.env,file=null,capture=true,heartbeatMs=1000,maxBuffer=64*1024*1024}={}){
  return new Promise(resolve=>{
    let stdout='',stderr='',bytes=0,settled=false,overflow=null;
    const child=spawn(command,args,{cwd,env,stdio:capture?['inherit','pipe','pipe']:'inherit'});
    const announce=()=>{if(file)try{process.stderr.write(progressText(readTimeline(file))+'\n');}catch{}};
    announce();
    const heartbeat=setInterval(announce,heartbeatMs);heartbeat.unref();
    const collect=kind=>chunk=>{
      bytes+=chunk.length;
      if(bytes>maxBuffer){overflow=new Error('Child output exceeded configured buffer');child.kill('SIGTERM');return;}
      if(kind==='stdout')stdout+=chunk;else stderr+=chunk;
    };
    if(capture){child.stdout.on('data',collect('stdout'));child.stderr.on('data',collect('stderr'));}
    const finish=(status,signal,error)=>{
      if(settled)return;settled=true;clearInterval(heartbeat);
      resolve({status,signal,error:error||overflow,stdout,stderr,pid:child.pid});
    };
    child.on('error',error=>finish(null,null,error));
    child.on('close',(status,signal)=>finish(status,signal));
  });
}
