import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

const SCHEMA='prototype-builder.prepare-receipt/v1';
const REFRESH_SCHEMA='prototype-builder.refresh-receipt/v1';
const MAX_BYTES=64*1024*1024;
export function prepareReceiptPath({outputFile,draftFile,recommendationFile,project}){
 return path.resolve(outputFile||(draftFile?draftFile+'.prepare-receipt.json':recommendationFile?recommendationFile+'.prepare-receipt.json':path.join(project,'.prototype-builder','prepare-receipts',randomUUID()+'.json')));
}
function saveReceipt({file,value,continuation,node,cli},{schemaVersion,command,meaning,label}){
 const target=path.resolve(file);
 const receipt={schemaVersion,command,path:target,savedAt:new Date().toISOString(),
  readCommand:[node,cli,'read-receipt','--file',target],meaning};
 const text=JSON.stringify({receipt,...(continuation?{continuation}:{}),...value},null,2)+'\n';
 if(Buffer.byteLength(text)>MAX_BYTES)throw Error(label+' receipt exceeds the supported size');
 fs.mkdirSync(path.dirname(target),{recursive:true});
 const fd=fs.openSync(target,'wx',0o600);
 try{fs.writeFileSync(fd,text);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
 return text;
}
export function savePrepareReceipt(options){
 return saveReceipt(options,{schemaVersion:SCHEMA,command:'prepare',label:'Prepare',
  meaning:options.value.status==='OPERATION_SCOPE_CLARIFICATION_REQUIRED'
    ? 'Saved runtime question, not approval. Ask the current user, preserve the real reply as a new input, and resume on the same timing record.'
    : options.value.status==='NEEDS_SCOPE_REVIEW'
    ? 'Historical scope-review output, not approval. Preserve the frozen source binding, resolve the specific pending scope facts, author the unsigned plan, then follow the saved review-guide continuation without rerunning prepare.'
    : options.value.terminal==='mobile'||options.value.recommendation?.terminal==='mobile'
    ? 'Historical mobile prepare output. Review the draft, original requirements and flow bindings before saving a semantically reviewed plan.'
    : 'Historical prepare output, not approval or current artifact verification. Read the complete review entry and author actual answers before apply-review rechecks the bindings.'});
}
export function saveRefreshReceipt(options){
 return saveReceipt({...options,continuation:options.value.continuation},{schemaVersion:REFRESH_SCHEMA,command:'refresh-review',label:'Refresh',
  meaning:'Historical refresh-review output, not approval or current artifact verification. Recover these saved bytes without rerunning refresh-review; preserve blocked status and the original timing. Follow the saved continuation; normal apply-review still rechecks current bindings.'});
}
function readReceipt(file,allowRefresh){
 const label=allowRefresh?'Saved receipt':'Saved prepare receipt';
 const target=path.resolve(file),stat=fs.lstatSync(target);
 if(!stat.isFile()||stat.isSymbolicLink())throw Error(label+' must be a regular file, not a symlink');
 if(stat.size>MAX_BYTES)throw Error(label+' exceeds the supported size');
 const fd=fs.openSync(target,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 let bytes;
 try{
  const before=fs.fstatSync(fd);
  if(!before.isFile()||before.dev!==stat.dev||before.ino!==stat.ino||before.size!==stat.size)throw Error(label+' changed during read');
  bytes=Buffer.alloc(before.size);let offset=0;
  while(offset<bytes.length){const n=fs.readSync(fd,bytes,offset,bytes.length-offset,null);if(!n)break;offset+=n;}
  const after=fs.fstatSync(fd),extra=Buffer.alloc(1);
  if(offset!==bytes.length||fs.readSync(fd,extra,0,1,null)!==0||after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs)throw Error(label+' changed during read');
 }finally{fs.closeSync(fd);}
 const value=JSON.parse(bytes.toString('utf8')),receipt=value?.receipt;
 const prepare=receipt?.schemaVersion===SCHEMA&&receipt.command==='prepare';
 const refresh=allowRefresh&&receipt?.schemaVersion===REFRESH_SCHEMA&&receipt.command==='refresh-review'&&value.schemaVersion==='prototype-builder.review-refresh-result/v1'&&value.command==='refresh-review';
 if((!prepare&&!refresh)||typeof receipt.path!=='string'||!Array.isArray(receipt.readCommand))throw Error(allowRefresh?'Not a saved prepare receipt or refresh receipt':'Not a saved prepare receipt');
 return bytes;
}
export function readPrepareReceipt(file){return readReceipt(file,false);}
export function readSavedReceipt(file){return readReceipt(file,true);}
// A consumer may deliberately truncate stdout after the durable receipt is saved.
// This does not fail planning or create a retry. Other output errors remain errors.
export function outputSavedReceipt(bytes){
 process.stdout.once('error',error=>{
  if(error.code==='EPIPE')return;
  console.error('receipt stdout: '+error.message);process.exitCode=1;
 });
 process.stdout.write(bytes);
}
