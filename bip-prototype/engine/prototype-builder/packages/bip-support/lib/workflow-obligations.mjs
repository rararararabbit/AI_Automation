import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {verifiedRequirementInput,loadParsedRequirementInput} from './requirement-input.mjs';
import {sourceParts} from './source-disposition.mjs';
import {readZip} from '../../core/src/zip-archive.mjs';
import {verifyInputSourceOwnership} from './input-source-ownership.mjs';
import {verifiedCompactDigestWorkflowLine} from './submitted-answer-digest.mjs';

const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const need=(ok,message)=>{if(!ok)throw Error('WORKFLOW_OBLIGATION_NEEDS_REVIEW: '+message);};
const contracts=Object.freeze({
  'public-generation-route':{stage:'deliver',evidence:['production receipt','bound builder and instance','export manifest']},
  'source-reading':{stage:'source-review',evidence:['replayed complete original inputs','human text/table/image review']},
  'local-simulation':{stage:'browser-acceptance',evidence:['current instance','scenario-specific local behavior checks']},
  'delivery-artifacts':{stage:'bundle',evidence:['exported entry','verified archive']},
  'diagnostic-records':{stage:'deliver',evidence:['parse and review inputs','production and verification receipts','command logs']},
  'historical-record-preservation':{stage:'ongoing-workflow',evidence:['explicitly scoped historical records and unchanged-byte evidence; current delivery receipts alone cannot prove preservation']},
  'clarification-reuse':{stage:'source-review',evidence:['actual user choices','human ambiguity review']}
});
const proofs=new WeakMap();
export const workflowObligationKinds=Object.freeze(Object.keys(contracts));
const fixed={
  'public-generation-route':[
    /^请使用(?:本会话原生入口已显式选择的 prototype-builder 技能处理下列需求| prototype-builder)$/u,
    /^本次需要验证 prototype-builder 的完整生成链路$/u,
    /^请使用该技能的公开准备、计划、生产和导出入口$/u,
    /^可按技能指引补充受支持的业务计划并继续公开生成$/u,
    /^(?:不得用手写独立 HTML\/CSS\/JS 替代技能生成物|也不得把模板实验室参考页当作业务交付|不把任意手写原型计为技能生成完成)$/u
  ],
  'source-reading':[/^请完整读取正文、字段表和内嵌截图$/u,/^不自行删减已明确的功能$/u],
  'local-simulation':[/^不连接真实后台$/u,/^后端行为在原型内用明确的本地模拟实现$/u],
  'delivery-artifacts':[/^输出到当前工作区的 [A-Za-z0-9_-]+ 目录$/u,/^完成后给出可打开的预览入口和完整 ZIP$/u],
  'diagnostic-records':[/^请保留实际命令、失败记录和缺项$/u,/^明确报告阻塞$/u,/^并保留本次需求解析、草案审查、覆盖检查与交付记录$/u],
  'historical-record-preservation':[/^原观察与失败文件完整保留$/u,/^旧输入、旧审核包和历史 pending 记录保持原样$/u,/^技能默认配置和旧冻结输入不变$/u],
  'clarification-reuse':[/^实质性业务歧义集中列出$/u,/^需要确认时再问$/u,/^已有明确选择直接沿用$/u]
};

// A matching instruction quoted as data, an example, code, or historical prose
// has no execution authority. Guards reset at each actual original document.
function guardedParagraphs(document,verifiedIntroducedParagraphs=new Set()){
  const blocked=new Set();let fence=null,introduced=false;const quotes=[];
  const pairs=new Map([['“','”'],['‘','’'],['「','」'],['『','』']]);
  for(const item of document.extractions||[]){
    if(item.category!=='paragraph')continue;
    const line=String(item.text??item.raw??'').replace(/\r?\n$/u,'');
    const marker=/^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
    let guard=(introduced&&!verifiedIntroducedParagraphs.has(item.evidenceId))||quotes.length>0||/^(?: {4}| {0,3}\t|\s*[><])/u.test(line)||
      /^(?:\s*#{1,6}\s*)?(?:示例|例如|引用|历史|旧版|此前|原方案|显示文案|提示文案|字符串|脚本)[：:\s]/u.test(line);
    if(fence){guard=true;if(marker&&marker[1][0]===fence.char&&marker[1].length>=fence.length&&!marker[2].trim())fence=null;}
    else if(marker){guard=true;fence={char:marker[1][0],length:marker[1].length};}
    else for(let i=0;i<line.length;i++){
      const c=line[i];if(c==='\\'){i++;continue;}
      if(pairs.has(c))quotes.push(pairs.get(c));
      else if(['”','’','」','』'].includes(c)){if(quotes.at(-1)===c)quotes.pop();else guard=true;}
      else if(['"',"'",'`'].includes(c)){if(quotes.at(-1)===c)quotes.pop();else quotes.push(c);}
    }
    if(guard)blocked.add(item.evidenceId);
    if(/[:：=（(]\s*$/u.test(line)||/^(?:\s*#{1,6}\s*)?(?:示例|例如|引用|历史|旧版|此前|原方案)[：:\s]/u.test(line))introduced=true;
  }
  return blocked;
}
function accepts(kind,quote,{line,parsedInput,instance}){
  if(kind==='historical-record-preservation'&&/(?:如果|假如|若|仅当|仅在|除非|只有|已经|已全部|已完成|已验证|已核验|已证明)/u.test(line))return false;
  if(fixed[kind]?.some(pattern=>pattern.test(quote)))return true;
  if(kind!=='public-generation-route')return false;
  if(quote==='自动草案不适用时')return line.includes('自动草案不适用时，可按技能指引补充受支持的业务计划并继续公开生成');
  if(quote==='若公开链路仍被门禁阻断')return line.includes('若公开链路仍被门禁阻断，请保留实际命令、失败记录和缺项，明确报告阻塞');
  const workspace=/^@skill:prototype-builder 本轮独立工作目录：([^\r\n]+)$/u.exec(quote);
  if(workspace)return path.isAbsolute(workspace[1])&&!workspace[1].split(/[\\/]/u).includes('..');
  const request=/^依据当前工作区的《([^《》\r\n]+)》生成文档中详细说明的“([^“”\r\n]+)”可交互 PC 原型$/u.exec(quote);
  if(!request||instance?.terminal!=='pc')return false;
  return parsedInput.documents.filter(doc=>doc.name===request[1]&&doc.kind==='docx').length===1&&
    instance.pages?.some(page=>page.title===request[2]&&
      (instance.businessObjects?.[page.dataset]?.name??page.config?.treeRecord?.entityLabel)===request[2]);
}
function quotedAt(prefix){
  const stack=[],pairs=new Map([['“','”'],['‘','’'],['「','」'],['『','』']]);
  for(let i=0;i<prefix.length;i++){
    const c=prefix[i];if(c==='\\'){i++;continue;}
    if(pairs.has(c))stack.push(pairs.get(c));
    else if(['”','’','」','』'].includes(c)){if(stack.at(-1)!==c)return true;stack.pop();}
    else if(['"',"'",'`'].includes(c)){if(stack.at(-1)===c)stack.pop();else stack.push(c);}
  }
  return stack.length>0;
}

/** Classify exact operational instructions; never certify their future execution. */
export function verifyWorkflowObligations({source,bindings, inputContext,occurrences=[],stage,instance}={}){
  need(bindings==null||Array.isArray(bindings),'workflowObligations must be an array');
  const result={indices:new Set(),obligations:[],sourceProvenance:[]};
  if(!bindings?.length)return result;
  need(typeof source==='string','complete current source text is required');
  const proof=verifiedRequirementInput(inputContext,source),parsedInput=proof.parsedInput;
  const documentMap=new Map(parsedInput.documents.map(doc=>[doc.inputId,doc]));
  const verifiedIntroducedParagraphs=new Set();
  for(const binding of bindings){
    if(binding?.kind!=='historical-record-preservation'||!verifiedCompactDigestWorkflowLine({source,inputContext,instance,documentSha256:binding.documentSha256,start:binding.start,end:binding.end,sourceQuote:binding.sourceQuote}))continue;
    for(const map of parsedInput.sourceMap.filter(row=>row.start<=binding.start&&row.end>=binding.end&&row.evidenceId&&row.source?.documentSha256===binding.documentSha256))verifiedIntroducedParagraphs.add(map.evidenceId);
  }
  const guards=new Map(parsedInput.documents.filter(doc=>doc.kind==='text').map(doc=>[doc.inputId,guardedParagraphs(doc,verifiedIntroducedParagraphs)]));
  const used=new Set();
  for(const binding of bindings){
    need(binding&&typeof binding==='object'&&!Array.isArray(binding)&&
      Object.keys(binding).length===5&&Object.keys(binding).every(key=>['kind','documentSha256','start','end','sourceQuote'].includes(key)),
      'each obligation requires only its fixed kind and exact original-input locator');
    const {kind,documentSha256,start,end,sourceQuote}=binding;
    need(Object.hasOwn(contracts,kind)&&/^[a-f0-9]{64}$/u.test(documentSha256||'')&&Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&
      start>=0&&end>start&&end<=source.length&&source.slice(start,end)===sourceQuote,'invalid kind, SHA or complete-source offsets');
    const matches=occurrences.map((row,index)=>({row,index})).filter(({row})=>row.start===start&&row.end===end&&row.sourceQuote===sourceQuote);
    need(matches.length===1&&!used.has(start+':'+end),'obligation must bind a unique complete required occurrence');
    const maps=parsedInput.sourceMap.filter(row=>row.start<=start&&row.end>=end&&row.evidenceId&&row.source?.documentSha256===documentSha256);
    need(maps.length===1,'obligation must bind one real original-input paragraph');
    const map=maps[0],document=documentMap.get(map.source.inputId);
    const paragraphs=document?.extractions?.filter(row=>row.evidenceId===map.evidenceId&&row.category==='paragraph')||[];
    need(document?.kind==='text'&&document.documentSha256===documentSha256&&map.source.kind==='text'&&paragraphs.length===1,
      'Office business clauses and synthetic metadata cannot be workflow obligations');
    const line=String(paragraphs[0].text??paragraphs[0].raw??'').trimEnd();
    need(!guards.get(document.inputId)?.has(map.evidenceId)&&!quotedAt(source.slice(map.start,start))&&
      !/(?:示例|例如|引用|内容|文案|文字|字符串|历史|旧版)[：:]/u.test(line),
      'quoted, displayed, historical or code instructions retain their original business coverage');
    need(accepts(kind,sourceQuote,{line,parsedInput,instance}),'instruction does not match the fixed workflow contract for '+kind);
    const obligation={...binding,status:'CONTRACTED',verification:'NOT_VERIFIED',expectedStage:contracts[kind].stage,
      ...(kind==='historical-record-preservation'?{completion:'NOT_ASSERTED'}:{}),
      expectedEvidence:[...contracts[kind].evidence],inputId:document.inputId,evidenceId:map.evidenceId,
      sourceSha256:sha(source),manifestSha256:proof.manifestSha256};
    result.indices.add(matches[0].index);result.obligations.push(obligation);used.add(start+':'+end);
    result.sourceProvenance.push({...obligation,classification:'WORKFLOW_OBLIGATION',rule:'verified-fixed-workflow-contract/v1'});
  }
  // The caller's phase label conveys no verification authority.
  proofs.set(result,{source,inputContext,obligations:structuredClone(result.obligations)});
  return result;
}

function bound(reference){
  need(reference&&typeof reference.path==='string'&&/^[a-f0-9]{64}$/u.test(reference.sha256||''),'missing current artifact binding');
  const stat=fs.lstatSync(reference.path);need(stat.isFile()&&!stat.isSymbolicLink(),'artifact must be an ordinary file');
  const bytes=fs.readFileSync(reference.path);need(sha(bytes)===reference.sha256,'current evidence bytes changed: '+path.basename(reference.path));
  return bytes;
}
function jsonBound(reference){return JSON.parse(bound(reference));}
function checkArchive(reference,report,identity){
  const decoded=readZip(bound(reference)),entries=new Map(decoded.entries.map(row=>[row.name,row]));
  need(decoded.entries.length===entries.size,'archive contains duplicate member names');
  const inventory=JSON.parse(entries.get('资料清单.json')?.content.toString('utf8')||'null');
  need(inventory?.schemaVersion==='prototype-builder.delivery-bundle/v1'&&inventory.runId===identity.run.id&&
    Array.isArray(inventory.files)&&entries.size===inventory.files.length+1,'archive is not the complete current delivery bundle');
  const names=new Set();
  for(const item of inventory.files){
    const entry=entries.get(item.name);
    need(entry&&!names.has(item.name)&&entry.sha256===item.sha256&&entry.content.length===item.bytes,'archive inventory differs from its bytes');
    names.add(item.name);
  }
  need(entries.get(inventory.entry)?.sha256===identity.artifact.entry.sha256&&
    entries.get('验收回执/produce.json')?.sha256===identity.run.receipt.sha256&&
    entries.get('验收回执/verification.json')?.sha256===identity.verification.report.sha256,
    'archive entry or receipts belong to another delivery');
  if(report.format==='split-files')for(const item of report.exportSnapshot?.files||[]){
    bound(item);const name=path.relative(report.export.directory,item.path).split(path.sep).join('/');
    need(entries.get(name)?.sha256===item.sha256,'archive omits or changes an exported split file');
  }
}

/** Recompute contracts from the bound plan and replayed complete original input. */
export async function deliveryWorkflowObligations(report,identity,{archive}={}){
  const plan=jsonBound(identity.plan),bindings=plan.requirementCoverage?.sourceBindings?.workflowObligations;
  if(!bindings?.length)return null;
  const source=bound(identity.requirement).toString('utf8'),instance=jsonBound(identity.run.instance);
  need(typeof instance.productionContract==='string'&&!path.isAbsolute(instance.productionContract),'current instance has no sealed production contract');
  const directory=fs.realpathSync(path.dirname(identity.run.instance.path));
  const contractFile=path.resolve(directory,instance.productionContract);
  need(contractFile.startsWith(directory+path.sep)&&fs.realpathSync(contractFile).startsWith(directory+path.sep),'sealed contract must remain in the materialized input directory');
  const contract=JSON.parse(fs.readFileSync(contractFile,'utf8'));
  need(contract.instanceSha256===identity.run.instance.sha256&&contract.requirement?.sha256===identity.requirement.sha256&&
    JSON.stringify(contract.requirementCoverage?.sourceBindings?.workflowObligations)===JSON.stringify(bindings),
    'sealed contract workflow bindings differ from the reviewed plan or current source');
  const context=await loadParsedRequirementInput({requirementFile:identity.requirement.path,source,required:true});
  const occurrences=sourceParts(source,[],{strictStructure:true,includeOccurrences:true}).requiredOccurrences;
  if(contract.requirementCoverage?.sourceBindings?.questionnaires?.some(binding=>binding.digestDocumentSha256))
    verifyInputSourceOwnership({source,inputContext:context,occurrences,contract,instance});
  const verification=verifyWorkflowObligations({source,bindings,inputContext:context,occurrences,instance,stage:'deliver'});
  return workflowFulfillment({verification,report,identity,archive});
}

/** Bind machine evidence without pretending that a human or native host ran it. */
export function workflowFulfillment({verification,report,identity,archive}={}){
  const proof=proofs.get(verification);need(proof,'fulfillment requires fresh verified workflow contracts');
  verifiedRequirementInput(proof.inputContext,proof.source);
  need(identity?.schemaVersion==='prototype-builder.delivery-identity/v1'&&identity.requirement?.sha256===sha(proof.source),
    'fulfillment requires the current bound delivery identity');
  const receipt=jsonBound(identity.run.receipt),build=jsonBound(identity.run.build),current=jsonBound(identity.verification.report);
  bound(identity.plan);bound(identity.run.instance);
  bound(identity.requirement);bound(identity.delivery.manifest);bound(identity.artifact.entry);bound(identity.artifact.manifest);bound(identity.installation.builder);
  need(receipt.runId===identity.run.id&&receipt.materialization?.planSha256===identity.plan.sha256&&
    receipt.materialization?.requirementSha256===identity.requirement.sha256&&receipt.materialization?.instanceSha256===identity.run.instance.sha256&&
    receipt.manifestSha256===identity.delivery.manifest.sha256&&build.status==='PASS'&&build.exitCode===0&&
    current.matchedReceipt?.sha256===identity.run.receipt.sha256&&current.target?.manifest?.sha256===identity.delivery.manifest.sha256,
    'workflow evidence belongs to another production, build or verification');
  need(report.identity===identity||JSON.stringify(report.identity)===JSON.stringify(identity),'workflow identity differs from pipeline');
  const stages=report.stages||[];
  for(const stage of stages){bound(stage.stdout);bound(stage.stderr);}
  const produced=stages.some(stage=>stage.name==='produce'&&stage.script==='produce.mjs'&&stage.exitCode===0);
  const verified=stages.some(stage=>stage.name==='verify'&&stage.script==='verify.mjs'&&stage.exitCode===report.verification.exitCode);
  const exported=stages.some(stage=>stage.name==='export'&&['export-static.mjs','export-code.mjs'].includes(stage.script)&&stage.exitCode===0);
  const files=[identity.plan,identity.requirement,identity.run.receipt,identity.run.instance,identity.verification.report,
    identity.artifact.entry,identity.artifact.manifest].map(({path,sha256})=>({path,sha256}));
  const archiveBinding=archive?{path:archive.path,sha256:archive.sha256}:null;
  if(archiveBinding)checkArchive(archiveBinding,report,identity);
  const full=report.exportPermission==='FULL_VERIFIED_EXPORT'&&receipt.status==='PASS'&&receipt.requirementAttestation?.delivered==='FULL';
  const obligations=proof.obligations.map(item=>{
    let status='NOT_VERIFIED',evidence=[],reason;
    if(item.kind==='public-generation-route'){
      status=produced&&verified&&exported?'EVIDENCE_BOUND':'NOT_VERIFIED';evidence=files;
      reason='Public production, verification and export evidence is bound; native model invocation and human preparation are not inferred.';
    }else if(item.kind==='delivery-artifacts'){
      status=archiveBinding?(full?'ARTIFACTS_VERIFIED':'INCOMPLETE_ARTIFACTS'):'AWAITING_ARCHIVE';
      evidence=[identity.artifact.entry,identity.artifact.manifest,...(archiveBinding?[archiveBinding]:[])];
      const requested=/^输出到当前工作区的 ([A-Za-z0-9_-]+) 目录$/u.exec(item.sourceQuote);
      if(requested){
        const workspace=report.options?.workspaceRoot??report.options?.project;
        const expected=typeof workspace==='string'?path.resolve(workspace,requested[1])+path.sep:null;
        if(!expected||!fs.realpathSync(identity.artifact.entry.path).startsWith(expected))status='NOT_VERIFIED';
      }
      reason='Current artifact bytes and requested directory are checked; a PARTIAL receipt cannot fulfill complete delivery. Native preview opening has separate acceptance.';
    }else if(item.kind==='historical-record-preservation'){
      // A continuing instruction is not a claim that all prior bytes were checked.
      // Current successful commands cannot certify the historical record set.
      reason='Ongoing historical-record preservation is contracted; completion and unchanged historical bytes are NOT_ASSERTED by current delivery evidence.';
    }else if(item.kind==='diagnostic-records'){
      status=produced&&verified&&stages.every(stage=>stage.stdout&&stage.stderr)?'EVIDENCE_BOUND':'NOT_VERIFIED';evidence=files.concat(stages.flatMap(stage=>[stage.stdout,stage.stderr]));
      reason='Current command and receipt records are bound; source review remains separately reported.';
    }else if(item.kind==='source-reading'){
      evidence=[{manifestSha256:item.manifestSha256,sourceSha256:item.sourceSha256}];
      reason='Complete original input was reparsed; human reading of text, tables and embedded images is NOT_VERIFIED.';
    }else if(item.kind==='local-simulation'){
      evidence=[identity.run.instance,identity.verification.report];
      reason='Implementation and browser report are bound; scenario-specific local simulation and network behavior require explicit acceptance.';
    }else reason='Preserved user choices and unresolved business ambiguity require explicit source review.';
    return {...item,status,verification:status,evidence,reason};
  });
  return {schemaVersion:'prototype-builder.workflow-fulfillment/v1',status:'RECORDED',
    sourceSha256:sha(proof.source),runId:identity.run.id,obligations,
    counts:{artifactsVerified:obligations.filter(row=>row.status==='ARTIFACTS_VERIFIED').length,
      evidenceBound:obligations.filter(row=>row.status==='EVIDENCE_BOUND').length,
      incompleteArtifacts:obligations.filter(row=>row.status==='INCOMPLETE_ARTIFACTS').length,
      notVerified:obligations.filter(row=>row.status==='NOT_VERIFIED').length,
      awaitingArchive:obligations.filter(row=>row.status==='AWAITING_ARCHIVE').length},
    nativeAcceptance:'NOT_RUN',milestonesRegistered:false};
}
