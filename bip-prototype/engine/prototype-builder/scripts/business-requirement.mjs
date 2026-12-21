#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import {compileUnsignedReadonlyList} from '../packages/bip-support/lib/business-requirement-compiler.mjs';
import {auditBusinessRequirementProjection} from '../packages/bip-support/lib/business-requirement-projection.mjs';
import {prepareRequirementInput} from '../packages/bip-support/lib/requirement-input.mjs';
import {sha,makeSource,sourceLineInventory,buildDraft,patchDraft,renderDraft,preflightDraftExtraction} from '../packages/bip-support/lib/business-requirement-draft.mjs';

const json=x=>JSON.stringify(x,null,2)+'\n';
const read=async file=>JSON.parse(await fs.readFile(file,'utf8'));
const need=(truth,why)=>{if(!truth)throw Error(why);};
const inputSchema='prototype-builder.business-requirement-intake/v1';
const safeRead=async file=>{
 const target=await fs.realpath(file),before=await fs.stat(target);
 need(before.isFile()&&before.size<=25*1024*1024,'Source must be a regular file <=25 MiB');
 const bytes=await fs.readFile(target),after=await fs.stat(target);
 need(bytes.length===before.size&&after.ino===before.ino&&after.size===before.size&&after.mtimeMs===before.mtimeMs,'Source changed while reading: '+target);
 return {record:{path:target,sha256:sha(bytes),bytes:bytes.length},bytes};
};
function parseArgs(args,allowed){
 const result={intake:[]};
 for(let i=0;i<args.length;i+=2){
  const key=args[i],value=args[i+1];
  need(key?.startsWith('--')&&allowed.includes(key.slice(2))&&value&&!value.startsWith('--'),'Unknown, repeated or missing option: '+key);
  const name=key.slice(2);
  if(name==='intake')result.intake.push(value);
  else {need(result[name]===undefined,'Option repeated: '+key);result[name]=value;}
 }
 return result;
}
const write=(root,name,value)=>fs.writeFile(path.join(root,name),value,{mode:0o600,flag:'wx'});
const newOutput=async out=>{need(out,'--out <new directory> required');const output=path.resolve(out);await fs.mkdir(output,{mode:0o700});return output;};
async function loadSources(paths){
 need(paths.length>0,'At least one --intake required');
 const sources=[];
 for(const file of paths){
  const item=await read(file);need(item.schemaVersion===inputSchema,'Not a business requirement intake');
  const s=item.source;need(s&&s.frozenCopy,'Missing frozen original');
  const {bytes}=await safeRead(s.frozenCopy);
  need(sha(bytes)===s.original.sha256&&s.original.bytes===bytes.length,'Frozen original bytes do not match');
  const normalized=s.normalized?await safeRead(s.normalized.path):null;
  if(normalized)need(normalized.record.sha256===s.normalized.sha256&&normalized.record.bytes===s.normalized.bytes,'Frozen normalized bytes do not match');
  const evidence=await Promise.all((s.parserEvidence||[]).map(async witness=>{const actual=await safeRead(witness.path);need(actual.record.sha256===witness.sha256&&actual.record.bytes===witness.bytes,'Parser evidence bytes do not match');return actual;}));
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(normalized?.bytes??bytes);
  let parser=null;
  if(normalized){
   need(evidence.length===2,'Normalized source requires frozen manifest and parsed spans');
   const parsed=JSON.parse(evidence[1].bytes.toString('utf8'));
   need(parsed.normalizedText===text&&parsed.documents?.some(doc=>doc.documentSha256===s.original.sha256),'Office parse evidence does not bind to original document');
   parser={sha256:evidence[1].record.sha256,normalizedTextSha256:parsed.normalizedTextSha256,sourceMap:parsed.sourceMap};
  }
  sources.push(makeSource({id:s.id,original:s.original,normalized:s.normalized,text,parser}));
 }
 return sources;
}
async function inspect(o){
 need(o.source&&o.id&&/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/u.test(o.id),'--source and stable lowercase --id required');
 const raw=await safeRead(o.source),ext=path.extname(raw.record.path).toLowerCase();
 need(['.txt','.md','.docx','.xlsx','.html','.htm'].includes(ext),'Unsupported input kind');
 const dir=await newOutput(o.out),frozenOriginal=path.join(dir,'original'+ext);
 await write(dir,'original'+ext,raw.bytes);
 let normalized=null,parserEvidence=[];
 if(!['.txt','.md'].includes(ext)){
  const parser=await prepareRequirementInput({inputs:[frozenOriginal],project:dir});
  need(parser.parsed&&parser.manifestFile&&parser.parsedFile,'Expected official parsed Office/HTML input');
  normalized=await safeRead(parser.requirement);
  parserEvidence=await Promise.all([parser.manifestFile,parser.parsedFile].map(async file=>(await safeRead(file)).record));
 }
 const bytes=normalized?.bytes??raw.bytes,text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
 const s=makeSource({id:o.id,text,original:raw.record,normalized:normalized?.record});
 const {text:privateText,...source}=s;
 const inventory=sourceLineInventory(s);
 await write(dir,'source-lines.json',json(inventory));
 const result={schemaVersion:inputSchema,status:'SOURCE_INDEXED',source:{...source,frozenCopy:frozenOriginal,parserEvidence},
  lineInventory:path.join(dir,'source-lines.json'),lineCount:inventory.length,semanticApproval:'NOT_ASSESSED',productionAuthorized:false};
 await write(dir,'intake.json',json(result));
 return {status:result.status,intake:path.join(dir,'intake.json'),source:raw.record,normalized:s.normalized,lineCount:inventory.length};
}
async function saveDraft(result,out){
 const dir=await newOutput(out),body=json(result.draft);
 await write(dir,'draft.json',body);await write(dir,'draft.md',renderDraft(result.draft));
 const receipt={status:result.status,revision:result.draft.revision,draftFile:path.join(dir,'draft.json'),summaryFile:path.join(dir,'draft.md'),draftSha256:sha(body),
  facts:result.draft.facts.length,pending:result.draft.pending.length,blocking:result.draft.pending.filter(x=>x.blocking).length,semanticApproval:'NOT_ASSESSED',productionAuthorized:false};
 await write(dir,'receipt.json',json(receipt));return receipt;
}
try {
 const [cmd,...args]=process.argv.slice(2);
 if(cmd==='inspect')console.log(JSON.stringify(await inspect(parseArgs(args,['id','source','out']))));
 else if(cmd==='preflight'){
  const o=parseArgs(args,['intake']);console.log(JSON.stringify(preflightDraftExtraction(await loadSources(o.intake))));
 }else if(cmd==='draft'){
  const o=parseArgs(args,['intake','facts','out']);need(o.facts,'--facts required');
  const data=await read(o.facts);need(data&&Object.keys(data).every(key=>['title','facts'].includes(key)),'Facts input only accepts title and facts');
  const result=buildDraft({...data,sources:await loadSources(o.intake)});
  console.log(JSON.stringify(await saveDraft({status:result.status,draft:result},o.out)));
 }else if(cmd==='patch'){
  const o=parseArgs(args,['intake','draft','patch','out']);need(o.draft&&o.patch,'--draft and --patch required');
  const original=await safeRead(o.draft),draft=JSON.parse(original.bytes.toString('utf8')),patch=await read(o.patch);
  const result=patchDraft({draft,draftSha256:sha(original.bytes),patch,sources:await loadSources(o.intake)});
  console.log(JSON.stringify(result.status==='ALREADY_APPLIED'?{status:result.status,draftSha256:sha(original.bytes),revision:draft.revision}:await saveDraft(result,o.out)));
 }else if(cmd==='compile-readonly-list'){
  const o=parseArgs(args,['intake','draft','out']);need(o.draft,'--draft required');
  const raw=await safeRead(o.draft),draft=JSON.parse(raw.bytes.toString('utf8'));
  const sources=await loadSources(o.intake);need(sources.length===1&&draft.sources?.length===1&&sources[0].textSha256===draft.sources[0].textSha256&&sources[0].id===draft.sources[0].id&&sources[0].original.sha256===draft.sources[0].original.sha256,'Draft is not bound to this source');
  const rebuilt=buildDraft({title:draft.title,sources,facts:draft.facts.map(({id,anchors,...fact})=>({...fact,anchors:anchors.map(({startByte,endByte,sourceSha256,origin,...ref})=>ref)}))});
  need(JSON.stringify(rebuilt)===JSON.stringify(draft),'Draft bytes cannot be reproduced from the bound source facts');
  const result=compileUnsignedReadonlyList({draft,requirement:'requirements.md'});
  const dir=await newOutput(o.out);const plan=json(result.plan);
  await write(dir,'requirements.md',sources[0].text);await write(dir,'plan.json',plan);
  const receipt={status:result.status,planFile:path.join(dir,'plan.json'),planSha256:sha(plan),draftSha256:raw.record.sha256,sourceSha256:sources[0].textSha256,provenance:result.provenance,productionAuthorized:false};
  await write(dir,'receipt.json',json(receipt));console.log(JSON.stringify(receipt));
 }else if(cmd==='project'){
  const o=parseArgs(args,['draft','plan','mappings','out']);need(o.draft,'--draft required');
  const raw=await safeRead(o.draft),plan=o.plan?await safeRead(o.plan):null;
  const report=auditBusinessRequirementProjection({draft:JSON.parse(raw.bytes.toString('utf8')),plan:plan?JSON.parse(plan.bytes.toString('utf8')):null,mappings:o.mappings?await read(o.mappings):{}});
  const dir=await newOutput(o.out);const receipt={...report,draftSha256:raw.record.sha256,planSha256:plan?.record.sha256??null};
  await write(dir,'projection.json',json(receipt));console.log(JSON.stringify({status:receipt.status,counts:receipt.counts,receipt:path.join(dir,'projection.json'),productionAuthorized:false}));
  if(receipt.status==='D2_BLOCKED')process.exitCode=2;
 }else throw Error('inspect --id <id> --source <original> --out <new-dir> | preflight --intake <intake.json>... | draft --intake <intake.json>... --facts <facts.json> --out <new-dir> | patch --intake ... --draft <draft.json> --patch <patch.json> --out <new-dir> | project --draft <draft.json> [--plan ... --mappings ...] --out <new-dir> | compile-readonly-list --intake <intake.json> --draft <draft.json> --out <new-dir>');
}catch(error){
 if(error.code==='OPERATION_SCOPE_CLARIFICATION_REQUIRED'&&error.clarification){
  console.log(JSON.stringify({...error.clarification,semanticApproval:'NOT_ASSESSED',productionAuthorized:false}));
  process.exitCode=2;
 }else{
  console.error(JSON.stringify({status:'REJECTED',code:error.code||'DRAFT_CLI_INVALID',message:error.message}));process.exitCode=1;
 }
}
