import {spawnSync} from 'node:child_process';
import {verifiedRequirementInput,verifiedSourceArtifacts} from './requirement-input.mjs';
import {parseOriginalJsonProperties} from './json-user-reply-source.mjs';

export const sourceArtifactNeed=(ok,message)=>{if(!ok)throw Error('SOURCE_ARTIFACT_FACT_NEEDS_REVIEW: '+message);};
const need=sourceArtifactNeed;
export const sourceArtifactShape=(value,keys,label)=>need(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(key=>keys.includes(key)),label+' has unsupported properties');
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/u.test(value);
const technicalId=value=>typeof value==='string'&&/^[A-Za-z][A-Za-z0-9_.-]*$/u.test(value);
export function artifactJson(text){try{return parseOriginalJsonProperties(text).value;}catch(error){need(false,'invalid complete original JSON: '+error.message);}}
export function jsonPointer(value,pointer){
 need(typeof pointer==='string'&&(pointer===''||pointer.startsWith('/')),'JSON pointer must be absolute');
 for(const raw of pointer===''?[]:pointer.slice(1).split('/')){
  need(!/~(?![01])/u.test(raw),'JSON pointer escape is invalid');const key=raw.replace(/~1/gu,'/').replace(/~0/gu,'~');
  need(!['__proto__','prototype','constructor'].includes(key),'unsafe JSON pointer');
  need(value!==null&&typeof value==='object'&&Object.hasOwn(value,key)&&(!Array.isArray(value)||/^(?:0|[1-9]\d*)$/u.test(key)),'JSON pointer is absent from original evidence');value=value[key];
 }
 return value;
}
export function frozenArtifact(inputContext,source,sha256){
 need(hex(sha256),'frozen artifact needs its complete SHA256');
 const rows=verifiedSourceArtifacts(inputContext,source).filter(row=>row.sha256===sha256);
 need(rows.length>0&&rows.every(row=>row.text===rows[0].text)&&typeof rows[0].text==='string','artifact must be explicitly registered, frozen and valid UTF-8');return rows[0];
}
export function frozenJsonRecord(inputContext,source,locator){
 sourceArtifactShape(locator,['sha256','pointer','decodedPointer'],'artifact JSON locator');
 const artifact=frozenArtifact(inputContext,source,locator.sha256),document=artifactJson(artifact.text);let record=jsonPointer(document,locator.pointer);
 if(locator.decodedPointer!==undefined){need(typeof record==='string','decoded pointer must select an actual JSON string');record=jsonPointer(artifactJson(record),locator.decodedPointer);}
 return {artifact,document,record,locator:structuredClone(locator)};
}
export function currentReferenceRecord(inputContext,source,locator){
 need(typeof locator?.pointer==='string'&&/^\/stdout\/safe\/value\/\d+\/results\/\d+$/u.test(locator.pointer)&&locator.decodedPointer===undefined,'current reference must name one exact query-result record');
 const result=frozenJsonRecord(inputContext,source,locator),{document,record}=result;
 need(document.exitCode===0&&document.signal===null&&document.spawnError===null&&document.authRelatedFailureDetected===false,'frozen reference query did not finish successfully');
 need(document.businessDataRowsQueried===false&&document.metadataPullExecuted===false,'definition proof cannot stand in for a business-data pull');
 need(record&&typeof record==='object'&&!Array.isArray(record)&&technicalId(record.code)&&technicalId(record.entityUri)&&/^(?:Tree|Table)$/iu.test(record.ctpltype),'query-result reference definition is incomplete');
 return {...result,definition:{code:record.code,entityUri:record.entityUri,kind:record.ctpltype.toLowerCase(),sourceattr:record.sourceattr??null}};
}
export function catalogReferenceRecord(inputContext,source,locator){
 need(typeof locator?.pointer==='string'&&/^\/response\/result\/content\/\d+\/text$/u.test(locator.pointer)&&/^\/results\/\d+$/u.test(locator.decodedPointer),'catalog reference needs exact outer and decoded JSON pointers');
 const result=frozenJsonRecord(inputContext,source,locator),{document,record}=result;
 need(document.error===null&&document.serverExit?.code===0&&document.serverExit.signal===null&&document.response?.result?.isError===false&&document.call?.name==='metadata_lookup'&&document.call.arguments?.query==='reference','catalog response did not successfully query reference metadata');
 need(record&&typeof record==='object'&&technicalId(record.refCode)&&technicalId(record.entityUri)&&/^(?:Tree|Table)$/iu.test(record.display),'catalog reference record is incomplete');
 return {...result,definition:{code:record.refCode,entityUri:record.entityUri,kind:record.display.toLowerCase(),default:record.default===true}};
}
export function entityXmlColumns(inputContext,source,sha256){
 const artifact=frozenArtifact(inputContext,source,sha256);need(!/<!\s*(?:DOCTYPE|ENTITY)/iu.test(artifact.text),'entity XML cannot declare a DTD or entities');
 const program="import sys,json,xml.etree.ElementTree as E\nr=E.fromstring(sys.stdin.read())\nassert r.tag.split('}')[-1]=='entity'\na=[dict(x.attrib) for x in r.iter() if x.tag.split('}')[-1]=='attribute']\nprint(json.dumps({'entity':dict(r.attrib),'attributes':a},ensure_ascii=False))";
 const result=spawnSync(process.env.BIP_OFFICE_PYTHON||'python3',['-c',program],{input:artifact.text,encoding:'utf8',timeout:10000,maxBuffer:1024*1024,windowsHide:true});
 need(!result.error&&result.status===0,'frozen entity XML cannot be parsed');const value=artifactJson(result.stdout),root=value.entity;
 need(typeof root.uri==='string'&&typeof root.codeAttributeName==='string'&&typeof root.nameAttributeName==='string'&&root.codeAttributeName!==root.nameAttributeName,'entity identity attributes are missing');
 const columns=[root.codeAttributeName,root.nameAttributeName].map(key=>{
  const rows=value.attributes.filter(row=>row.name===key);need(rows.length===1&&typeof rows[0].title==='string'&&rows[0].absolutePath===root.uri+'.'+key,'entity column identity/title is absent or ambiguous');return {key,label:rows[0].title};
 });
 verifiedRequirementInput(inputContext,source);return {artifact,entityUri:root.uri,columns,xpaths:columns.map(column=>"/entity//attribute[@name='"+column.key+"']")};
}

export function originalSourceSpan(inputContext,source,locator){
 sourceArtifactShape(locator,['documentSha256','start','end','sourceQuote'],'original source locator');
 need(hex(locator.documentSha256)&&Number.isSafeInteger(locator.start)&&Number.isSafeInteger(locator.end)&&locator.start>=0&&locator.end>locator.start&&source.slice(locator.start,locator.end)===locator.sourceQuote,'source locator must bind exact complete-source UTF-16 coordinates');
 const proof=verifiedRequirementInput(inputContext,source),documents=proof.parsedInput.documents.filter(row=>row.documentSha256===locator.documentSha256);
 need(documents.length===1&&documents[0].kind==='text','source must belong to one complete original text input');const document=documents[0];
 const maps=proof.parsedInput.sourceMap.filter(row=>row.evidenceId!==null&&row.source.inputId===document.inputId),bases=new Set(maps.map(row=>row.start-row.source.start));
 need(maps.length&&bases.size===1,'original source must have contiguous parser coordinates');const base=[...bases][0];
 need(source.slice(base,base+document.normalizedText.length)===document.normalizedText&&locator.start>=base&&locator.end<=base+document.normalizedText.length,'source locator crosses original inputs');
 const start=locator.start-base,end=locator.end-base,text=document.normalizedText;
 need((start===0||text[start-1]==='\n')&&(end===text.length||text[end]==='\n'||text[end]==='\r'&&text[end+1]==='\n'),'field evidence must name a complete original line');
 return {document,start,end,base,text,sourceQuote:locator.sourceQuote,manifestSha256:proof.manifestSha256};
}
