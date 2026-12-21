import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const need=(ok,message)=>{if(!ok)throw Error('SOURCE_ARTIFACT_NEEDS_REVIEW: '+message);};
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/u.test(value);
const shape=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(key=>keys.includes(key));
// Supported citation syntax has a source name, a complete local path and an
// adjacent SHA256. A path mentioned inside business prose is never a citation.
const label='(?:[A-Za-z][A-Za-z0-9_-]{0,63}|[\\p{L}\\p{N} _-]{1,60}(?:来源|证据)|[\\p{L}\\p{N} _-]{1,60} (?:MD|JSON|XML))';
const inline=new RegExp('^('+label+')[：:]\\s*(/[^\\r\\n；;]+?)[；;]\\s*SHA256[：:]?\\s*([a-f0-9]{64})\\s*$','u');
const pathLine=/^(?:工具|原始|查询|附件|证据)?来源[：:]\s*(\/[^\r\n]+?)\s*$/u;
const hashLine=/^(?:来源\s*)?SHA256[：:]?\s*([a-f0-9]{64})\s*$/u;

export function sourceArtifactCitations(parsed,source){
 const result=[];
 for(const document of parsed.documents||[]){
  if(document.kind!=='text'||typeof document.normalizedText!=='string')continue;
  const text=document.normalizedText,maps=(parsed.sourceMap||[]).filter(row=>row.evidenceId!==null&&row.source.inputId===document.inputId);
  if(!maps.length||maps.some(row=>!Number.isSafeInteger(row.source.start)||!Number.isSafeInteger(row.source.end)))continue;
  const bases=new Set(maps.map(row=>row.start-row.source.start));if(bases.size!==1)continue;
  const base=[...bases][0];if(source.slice(base,base+text.length)!==text||maps.some(row=>row.end-row.source.end!==base))continue;
  const lines=[];let offset=0;
  for(const line of text.split('\n')){lines.push({text:line,start:offset,end:offset+line.length});offset+=line.length+1;}
  for(let index=0;index<lines.length;index++){
   const line=lines[index],one=inline.exec(line.text),two=pathLine.exec(line.text),next=lines[index+1],digest=two&&next?hashLine.exec(next.text):null;
   if(!one&&!digest)continue;
   const originalPath=(one?one[2]:two[1]).trim(),artifactSha256=one?one[3]:digest[1];
   if(!path.isAbsolute(originalPath)||path.normalize(originalPath)!==originalPath||/[\x00-\x1f]/u.test(originalPath))continue;
   const spans=(one?[line]:[line,next]).map(row=>({start:base+row.start,end:base+row.end,sourceQuote:row.text,originalStart:row.start,originalEnd:row.end}));
   result.push({documentSha256:document.documentSha256,inputId:document.inputId,originalPath,artifactSha256,spans});
  }
 }
 return result;
}

/** Files are read only after an explicit public argument selects a path whose
 * complete original-input citation supplies the same digest. Never follow a
 * path merely because it occurs in a requirement or tool response. */
export function prepareSourceArtifacts({evidenceFiles=[],parsed,source,directory,freeze}={}){
 need(Array.isArray(evidenceFiles)&&evidenceFiles.every(file=>typeof file==='string'&&file.trim()),'evidenceFiles must list explicit local files');
 if(!evidenceFiles.length)return [];
 const citations=sourceArtifactCitations(parsed,source),seen=new Set(),pending=[];
 for(const file of evidenceFiles){
  const originalPath=path.resolve(file);need(!seen.has(originalPath),'duplicate explicit evidence file');seen.add(originalPath);
  const matches=citations.filter(row=>row.originalPath===originalPath);
  need(matches.length>0,'explicit evidence file has no complete original path/SHA256 citation');
  const hashes=new Set(matches.map(row=>row.artifactSha256));need(hashes.size===1,'original citations disagree about evidence digest');
  const stat=fs.lstatSync(originalPath);need(stat.isFile()&&!stat.isSymbolicLink(),'evidence must be a regular non-symlink file');
  const bytes=fs.readFileSync(originalPath),sha256=sha(bytes);need(hashes.has(sha256),'explicit evidence bytes differ from the original cited digest');
  pending.push({originalPath,bytes,sha256,snapshotPath:path.join(directory,'source-artifacts',sha256,path.basename(originalPath))});
 }
 return pending.map(row=>{freeze(row.snapshotPath,row.bytes);return {originalPath:row.originalPath,snapshotPath:row.snapshotPath,sha256:row.sha256,bytes:row.bytes.length};});
}

/** Recompute every citation from freshly parsed originals. The manifest records
 * integrity and storage only; it cannot author source roles or semantic facts. */
export function loadSourceArtifacts({registrations=[],parsed,source,read}={}){
 need(Array.isArray(registrations),'sourceArtifacts must be an array');
 const citations=sourceArtifactCitations(parsed,source),seen=new Set(),result=[];
 for(const row of registrations){
  need(shape(row,['originalPath','snapshotPath','sha256','bytes'])&&typeof row.originalPath==='string'&&path.isAbsolute(row.originalPath)&&typeof row.snapshotPath==='string'&&hex(row.sha256)&&Number.isSafeInteger(row.bytes)&&row.bytes>=0,'invalid frozen evidence registration');
  need(!seen.has(row.originalPath),'duplicate evidence registration');seen.add(row.originalPath);
  const matches=citations.filter(item=>item.originalPath===row.originalPath);
  need(matches.length>0&&matches.every(item=>item.artifactSha256===row.sha256),'registered evidence does not match complete original citations');
  const file=read({path:row.snapshotPath,sha256:row.sha256},'source artifact');
  need(file.bytes.length===row.bytes,'frozen evidence byte length differs');
  let text=null;try{text=new TextDecoder('utf-8',{fatal:true}).decode(file.bytes);}catch{}
  result.push({originalPath:row.originalPath,snapshotPath:file.file,sha256:row.sha256,bytes:row.bytes,text,citations:matches});
 }
 return result;
}

export function sourceArtifactOwnership({artifacts,source,manifestSha256,occurrences=[]}={}){
 const indices=new Set(),sourceProvenance=[];
 for(const [index,row] of occurrences.entries()){
  need(Number.isSafeInteger(row.start)&&Number.isSafeInteger(row.end)&&row.start>=0&&row.end>row.start&&source.slice(row.start,row.end)===row.sourceQuote,'artifact ownership requires exact source occurrences');
  for(const artifact of artifacts||[]){
   const citation=artifact.citations.find(item=>item.spans.some(span=>row.start>=span.start&&row.end<=span.end));
   if(!citation)continue;
   indices.add(index);sourceProvenance.push({...row,classification:'SOURCE_PROVENANCE',rule:'verified-local-artifact-citation/v1',sourceSha256:sha(source),manifestSha256,
    documentSha256:citation.documentSha256,inputId:citation.inputId,artifact:{originalPath:artifact.originalPath,sha256:artifact.sha256,bytes:artifact.bytes},
    scope:'ARTIFACT_INTEGRITY_ONLY',businessProjection:'NOT_ASSESSED',remoteIdentity:'NOT_AUTHENTICATED'});break;
  }
 }
 return {indices,sourceProvenance};
}
