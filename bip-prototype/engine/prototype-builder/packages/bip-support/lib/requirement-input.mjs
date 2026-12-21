import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {parseRequirementInputs} from '../office-input/index.mjs';
import {prepareSourceArtifacts,loadSourceArtifacts,sourceArtifactOwnership} from './source-artifact-input.mjs';
import {timingPhase,registerDerivedTimingInput} from './delivery-timing.mjs';

const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const jsonBytes=value=>Buffer.from(JSON.stringify(value,null,2)+'\n','utf8');
const canonicalJson=value=>JSON.stringify(value&&typeof value==='object'
  ?Array.isArray(value)?value.map(item=>JSON.parse(canonicalJson(item))):Object.fromEntries(Object.keys(value).sort().map(key=>[key,JSON.parse(canonicalJson(value[key]))]))
  :value);
const realPath=file=>{try{return fs.realpathSync(path.resolve(file));}catch{return path.resolve(file);}};
const freeze=(destination,bytes)=>{
  fs.mkdirSync(path.dirname(destination),{recursive:true});
  if(fs.existsSync(destination)){
    if(sha(fs.readFileSync(destination))!==sha(bytes))throw Error('Input snapshot already contains different bytes: '+destination);
  }else fs.writeFileSync(destination,bytes,{flag:'wx'});
};
const hasBinarySignature=file=>{
  let descriptor;
  try{
    descriptor=fs.openSync(file,'r');
    const bytes=Buffer.alloc(8),length=fs.readSync(descriptor,bytes,0,8,0);
    return length>=4&&['504b0304','504b0506','504b0708'].includes(bytes.subarray(0,4).toString('hex'))||
      length===8&&bytes.toString('hex')==='d0cf11e0a1b11ae1';
  }catch(error){
    if(['ENOENT','ENOTDIR','EISDIR'].includes(error.code))return false;
    throw error;
  }finally{if(descriptor!==undefined)fs.closeSync(descriptor);}
};
export function needsRequirementParsing(inputs){
  return inputs.length>1||/\.(?:docx|xlsx|doc|xls|xlsb|xlsm|docm|pdf|zip|html?)$/i.test(inputs[0]||'')||
    typeof inputs[0]==='string'&&hasBinarySignature(inputs[0]);
}
function preparePolicy(policy,sources,directory){
  if(!policy)return null;
  const originalPath=path.resolve(policy),bytes=fs.readFileSync(originalPath),document=JSON.parse(bytes.toString('utf8'));
  if(!document||typeof document!=='object'||Array.isArray(document))throw Error('Input policy must be a JSON object');
  if(document.inputs!=null&&(!document.inputs||typeof document.inputs!=='object'||Array.isArray(document.inputs)))throw Error('policy.inputs must be a selector object');
  const originalFile=path.join(directory,'policy.json'),effectiveFile=path.join(directory,'policy.effective.json');
  freeze(originalFile,bytes);
  const effective=structuredClone(document),mapped=Object.create(null),inputMappings=[],unmatchedSelectors=[];
  for(const [selector,configuration] of Object.entries(document.inputs||{}).sort(([a],[b])=>a.localeCompare(b))){
    const hashSelector=/^[a-f0-9]{64}$/i.test(selector);
    const selectorPaths=hashSelector?[]:[realPath(selector),realPath(path.resolve(path.dirname(originalPath),selector))];
    const matches=sources.filter(source=>hashSelector?source.sha256===selector.toLowerCase():selectorPaths.includes(source.originalRealPath));
    const identities=new Set(matches.map(source=>source.originalRealPath));
    if(!hashSelector&&!path.isAbsolute(selector)&&identities.size>1)throw Error('Relative policy selector matches multiple original inputs: '+selector+'; use an absolute path or SHA');
    const destinations=matches.length?(hashSelector?[selector.toLowerCase()]:[...new Set(matches.map(source=>source.snapshotPath))]):[selector];
    if(!matches.length)unmatchedSelectors.push(selector);
    for(const destination of destinations){
      if(Object.hasOwn(mapped,destination)&&canonicalJson(mapped[destination])!==canonicalJson(configuration))throw Error('Conflicting policy selectors target the same frozen input: '+selector);
      mapped[destination]=structuredClone(configuration);
    }
    for(const source of matches)inputMappings.push({originalSelector:selector,effectiveSelector:hashSelector?selector.toLowerCase():source.snapshotPath,
      originalPath:source.originalPath,snapshotPath:source.snapshotPath,documentSha256:source.sha256});
  }
  if(document.inputs!=null)effective.inputs=mapped;
  const effectiveBytes=jsonBytes(effective);freeze(effectiveFile,effectiveBytes);
  return {originalPath,path:originalFile,sha256:sha(bytes),originalSha256:sha(bytes),
    effectivePath:effectiveFile,effectiveSha256:sha(effectiveBytes),inputMappings,unmatchedSelectors};
}
function bindOriginalProvenance(parsed,sources){
  const bySnapshot=new Map();
  for(const source of sources){
    const key=realPath(source.snapshotPath);
    if(!bySnapshot.has(key))bySnapshot.set(key,[]);
    bySnapshot.get(key).push(source);
  }
  const visit=value=>{
    if(!value||typeof value!=='object')return;
    if(typeof value.path==='string'){
      const candidates=bySnapshot.get(realPath(value.path));
      if(candidates){
        if(value.documentSha256&&candidates.some(source=>source.sha256!==value.documentSha256))throw Error('Parser document SHA differs from frozen original input');
        const ordered=[...candidates].sort((a,b)=>a.originalPath.localeCompare(b.originalPath));
        Object.assign(value,{documentSha256:ordered[0].sha256,originalPath:ordered[0].originalPath,originalRealPath:ordered[0].originalRealPath,
          originalPaths:[...new Set(ordered.map(source=>source.originalPath))],snapshotPath:realPath(value.path)});
      }
    }
    for(const child of Object.values(value))if(child&&typeof child==='object')visit(child);
  };
  visit(parsed);
  return parsed;
}
const locator=source=>Object.fromEntries(['kind','part','paragraph','table','row','cell','sheet','address','start','end']
  .filter(key=>Object.hasOwn(source,key)).map(key=>[key,source[key]]));
function stableInvalidation(previous,current){
  const collect=result=>{
    const entries=new Map();
    for(const document of result.documents||[])for(const item of document.extractions||[]){
      const original=realPath(document.originalRealPath||document.originalPath||document.path);
      entries.set(canonicalJson([original,locator(item.source)]),item);
    }
    return entries;
  };
  const old=collect(previous),fresh=collect(current),changedLocations=[];
  for(const key of [...new Set([...old.keys(),...fresh.keys()])].sort()){
    const before=old.get(key),after=fresh.get(key);
    if(before&&after&&before.source.cellSha256===after.source.cellSha256)continue;
    changedLocations.push({location:JSON.parse(key),beforeEvidenceId:before?.evidenceId??null,
      afterEvidenceId:after?.evidenceId??null,change:!before?'added':!after?'removed':'changed'});
  }
  const invalidIds=new Set(changedLocations.map(item=>item.beforeEvidenceId).filter(Boolean)),affectedProperties=[];
  for(const entity of [...(previous.fields||[]),...(previous.metrics||[])])for(const [property,value] of Object.entries(entity.properties||{})){
    if((value.sources||[]).some(source=>invalidIds.has(source.evidenceId)))affectedProperties.push(entity.id+'.'+property);
  }
  const oldHashes=new Set((previous.documents||[]).map(doc=>doc.documentSha256)),newHashes=new Set((current.documents||[]).map(doc=>doc.documentSha256));
  return {changedLocations,affectedProperties:[...new Set(affectedProperties)].sort(),
    documentVersionChanged:[...new Set([...oldHashes,...newHashes])].filter(hash=>oldHashes.has(hash)!==newHashes.has(hash)).sort(),
    comparison:'original-source-path-and-cell-sha256'};
}
function inputVisuals(parsed,directory){
  const images=(parsed.documents||[]).flatMap(doc=>doc.images||[]);
  if(!images.length)return null;
  return {schemaVersion:'prototype-builder.source-visuals/v1',status:'REQUIRES_VISUAL_REVIEW',recognition:'NOT_PERFORMED',
    pendingCount:images.length,unavailableCount:images.filter(row=>row.availability!=='LOCAL_MEDIA').length,
    instruction:'Open every available original image through scripts/stage-image-preview.mjs using its asset.path and the actual client displayed workspace root; provide --out inside that workspace when needed. Then use the returned viewImagePath. Extraction and staging do not prove viewing, recognition or requirement coverage. Unavailable images remain unresolved.',
    images:images.map(row=>({...structuredClone(row),...(row.availability==='LOCAL_MEDIA'?{
      asset:{path:path.join(directory,'images',row.sha256+'.'+row.extension),sha256:row.sha256,bytes:row.bytes}}:{})}))};
}
export async function prepareRequirementInput({inputs,project,policy,previous,timingFile,evidenceFiles=[]}={}){
  if(!Array.isArray(inputs)||!inputs.length||inputs.some(input=>typeof input!=='string'||!input))throw Error('Original requirement inputs are required');
  if(!needsRequirementParsing(inputs)&&!policy&&!previous&&!evidenceFiles.length)return {requirement:path.resolve(inputs[0]),parsed:null,manifestFile:null};
  timingPhase(timingFile,'office-parse');
  const directory=path.join(path.resolve(project),'.prototype-builder','requirement-inputs','input-'+Date.now()+'-'+crypto.randomBytes(4).toString('hex'));
  fs.mkdirSync(directory,{recursive:true});
  const sources=inputs.map(input=>{
    const originalPath=path.resolve(input),originalRealPath=realPath(originalPath),bytes=fs.readFileSync(originalPath),sha256=sha(bytes);
    const snapshotPath=path.join(directory,'sources',sha256.slice(0,16),path.basename(originalPath));
    freeze(snapshotPath,bytes);
    return {originalPath,originalRealPath,snapshotPath,sha256,bytes:bytes.length};
  });
  const policyRecord=preparePolicy(policy,sources,directory);
  let previousRecord=null,previousParsed=null;
  if(previous){
    const originalPath=path.resolve(previous),bytes=fs.readFileSync(originalPath),snapshotPath=path.join(directory,'previous-input.json');
    previousParsed=JSON.parse(bytes.toString('utf8'));
    if(previousParsed.schemaVersion!==1||!Array.isArray(previousParsed.documents))throw Error('Previous input must be a parsed-input JSON document');
    freeze(snapshotPath,bytes);previousRecord={originalPath,path:snapshotPath,sha256:sha(bytes)};
  }
  const rawParsedFile=path.join(directory,'parsed-input.raw.json');
  const parsed=bindOriginalProvenance(await parseRequirementInputs({inputs:sources.map(row=>row.snapshotPath),
    policy:policyRecord?.effectivePath,out:rawParsedFile,mediaDirectory:path.join(directory,'images')}),sources);
  if(previousParsed)parsed.invalidation=stableInvalidation(previousParsed,parsed);
  const parsedFile=path.join(directory,'parsed-input.json');freeze(parsedFile,jsonBytes(parsed));
  const normalizedFile=path.join(directory,'requirements.md'),normalized=Buffer.from(parsed.normalizedText||'','utf8');
  if(sha(normalized)!==parsed.normalizedTextSha256)throw Error('Parser normalized text hash does not match its output');
  freeze(normalizedFile,normalized);
  for(const source of sources)if(sha(fs.readFileSync(source.snapshotPath))!==source.sha256)throw Error('Frozen input bytes changed while parsing');
  const sourceArtifacts=prepareSourceArtifacts({evidenceFiles,parsed,source:normalized.toString('utf8'),directory,freeze});
  const manifestFile=path.join(directory,'input-manifest.json');
  const manifest={schemaVersion:'prototype-builder.requirement-input/v1',createdAt:new Date().toISOString(),
    sources,policy:policyRecord,previous:previousRecord,...(sourceArtifacts.length?{sourceArtifacts}:{}),
    ...(inputVisuals(parsed,directory)?{visuals:inputVisuals(parsed,directory)}:{}),
    parserVersion:parsed.parserVersion,rawParsed:{path:rawParsedFile,sha256:sha(fs.readFileSync(rawParsedFile))},
    parsed:{path:parsedFile,sha256:sha(fs.readFileSync(parsedFile))},
    normalized:{path:normalizedFile,sha256:sha(normalized)},status:parsed.status,summary:parsed.summary,
    unresolvedConflicts:(parsed.conflicts||[]).filter(row=>row.status==='pending').map(row=>({id:row.id,name:row.name,property:row.property,sources:row.sources})),
    issues:parsed.issues||[],provenance:{sourcePath:'frozen-snapshot',originalPath:'original-input',previousComparison:'original-source-path-and-cell-sha256'}};
  fs.writeFileSync(manifestFile,JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  if(parsed.status==='ERROR')throw Error('Requirement document parsing requires review; see '+manifestFile);
  if(timingFile)registerDerivedTimingInput(timingFile,{input:normalizedFile,manifest:manifestFile});
  return {requirement:normalizedFile,parsed,manifest,manifestFile,parsedFile};
}


const inputNeed=(condition,message)=>{if(!condition)throw Error('REFERENCE_SOURCE_INPUT_NEEDS_REVIEW: '+message);};
const inputHex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const inputObject=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);

// Only a fresh replay of the frozen manifest can classify parser-generated
// source wrappers. Serialized parsed objects and caller-created contexts confer
// no authority; user text with the same spelling retains its evidenceId.
const inputMetadataProofs=new WeakMap();
const freezeInput=value=>{if(value&&typeof value==='object'){Object.values(value).forEach(freezeInput);Object.freeze(value);}return value;};
function rememberInputSourceMetadata(context,actual,materials){
  const documents=new Map(actual.documents.map(doc=>[doc.inputId,doc]));
  const spans=actual.documents.length>1?actual.sourceMap.flatMap(item=>{
    const doc=documents.get(item.source?.inputId);
    if(item.evidenceId!==null||!doc||typeof doc.name!=='string'||/[\r\n】]/u.test(doc.name)||
      doc.documentSha256!==item.source.documentSha256||canonicalJson(doc.source)!==canonicalJson(item.source)||
      context.source.slice(item.start,item.end)!=='\n【来源：'+doc.name+'】\n')return [];
    const start=item.start+1,end=item.end-1,sourceQuote=context.source.slice(start,end);
    return [{start,end,sourceQuote,inputId:doc.inputId,documentSha256:doc.documentSha256}];
  }):[];
  inputMetadataProofs.set(context,{source:context.source,spans,parsedInput:freezeInput(structuredClone(actual)),
    manifestSha256:sha(context.manifestBytes),artifacts:freezeInput(structuredClone(context.artifacts||[])),materials:[...materials].map(([file,bytes])=>[file,Buffer.from(bytes)])});
}

/** Only a fresh original-input replay grants source-classification authority. */
export function verifiedRequirementInput(context,source){
  const proof=context&&inputMetadataProofs.get(context);
  inputNeed(proof&&source===proof.source,'source ownership requires a fresh replay of the same complete original input');
  for(const [file,bytes] of proof.materials)inputNeed(fs.readFileSync(file).equals(bytes),'verified input material changed before source ownership: '+path.basename(file));
  return Object.freeze({parsedInput:proof.parsedInput,manifestSha256:proof.manifestSha256});
}

/** Frozen auxiliary evidence is distinct from requirement bodies and cannot
 * grant semantic approval. Access rechecks the same private fresh-input proof. */
export function verifiedSourceArtifacts(context,source){
  verifiedRequirementInput(context,source);
  return inputMetadataProofs.get(context).artifacts;
}

/** Exact source occurrences only: never a global text or quote exemption. */
export function inputSourceMetadata(context,source,occurrences=[]){
  const proof=context&&inputMetadataProofs.get(context),indices=new Set();
  if(!proof)return {indices,sourceProvenance:[]};
  inputNeed(source===proof.source,'source metadata proof belongs to different complete text');
  for(const [file,bytes] of proof.materials)inputNeed(fs.readFileSync(file).equals(bytes),'verified input material changed before metadata audit: '+path.basename(file));
  for(const [index,row] of occurrences.entries()){
    inputNeed(Number.isInteger(row.start)&&Number.isInteger(row.end)&&row.start>=0&&row.end>row.start&&row.end<=source.length&&source.slice(row.start,row.end)===row.sourceQuote,'metadata audit requires exact current source occurrences');
    if(proof.spans.some(span=>row.start>=span.start&&row.end<=span.end))indices.add(index);
  }
  const sourceProvenance=proof.spans.filter(span=>occurrences.some((row,index)=>indices.has(index)&&row.start>=span.start&&row.end<=span.end)).map(span=>({
    classification:'SOURCE_PROVENANCE',rule:'verified-input-source-wrapper',binding:'reparsed frozen input-manifest.json sources',
    sourceSha256:sha(source),manifestSha256:proof.manifestSha256,lineNumber:source.slice(0,span.start).split('\n').length,
    lineSha256:sha(span.sourceQuote),sourceLine:span.sourceQuote,...span
  }));
  const artifacts=sourceArtifactOwnership({artifacts:proof.artifacts,source,manifestSha256:proof.manifestSha256,occurrences});
  for(const index of artifacts.indices)indices.add(index);
  sourceProvenance.push(...artifacts.sourceProvenance);
  return {indices,sourceProvenance};
}

/** Office source identity cannot disappear with a removed per-field locator. */
export function requiresParsedRequirementInput(value,source=''){
  if(/【(?:第\d+表|工作表：[^】]+)】/u.test(source))return true;
  const visit=item=>{
    if(!item||typeof item!=='object')return false;
    if(['docx','xlsx'].includes(item.source?.kind))return true;
    return Object.values(item).some(child=>child&&typeof child==='object'&&visit(child));
  };
  return visit(value);
}
function inputRegular(file,label){
  const absolute=path.resolve(file),stat=fs.lstatSync(absolute);
  inputNeed(stat.isFile()&&!stat.isSymbolicLink(),label+' must be a regular non-symlink file');
  return {file:fs.realpathSync(absolute),bytes:fs.readFileSync(absolute)};
}
function inputLocatorView(value){
  if(Array.isArray(value))return value.map(inputLocatorView);
  if(!inputObject(value))return value;
  return Object.fromEntries(Object.entries(value).filter(([key])=>!['path','originalPath','originalRealPath','originalPaths','snapshotPath'].includes(key))
    .map(([key,item])=>[key,inputLocatorView(item)]));
}

function relocatedInputEvidence(prior,actual,source){
  inputNeed(Array.isArray(prior.sourceMap)&&Array.isArray(actual.sourceMap)&&prior.sourceMap.length===actual.sourceMap.length,'original input source map coverage differs');
  const ids=new Map(),reverse=new Map();
  const identity=row=>{
    inputNeed(inputObject(row)&&Number.isInteger(row.start)&&Number.isInteger(row.end)&&row.start>=0&&row.end>=row.start&&row.end<=source.length&&inputObject(row.source),'invalid original input source-map span');
    const location=inputLocatorView(row.source);
    inputNeed(inputHex(location.documentSha256),'source-map row lacks its original document SHA');
    return canonicalJson({start:row.start,end:row.end,quote:source.slice(row.start,row.end),source:location});
  };
  prior.sourceMap.forEach((before,index)=>{
    const after=actual.sourceMap[index];
    inputNeed(identity(before)===identity(after),'original input cell identity or exact source slice changed');
    if(before.evidenceId==null){inputNeed(after.evidenceId==null,'non-evidence source span changed');return;}
    inputNeed(typeof before.evidenceId==='string'&&typeof after.evidenceId==='string'&&inputHex(before.source.cellSha256),'original cell evidence identity is missing');
    inputNeed(!ids.has(before.evidenceId)||ids.get(before.evidenceId)===after.evidenceId,'one original cell maps to conflicting relocated evidence');
    inputNeed(!reverse.has(after.evidenceId)||reverse.get(after.evidenceId)===before.evidenceId,'relocation merged different original cell evidence');
    ids.set(before.evidenceId,after.evidenceId);reverse.set(after.evidenceId,before.evidenceId);
  });
  const replaceEvidence=value=>{
    inputNeed(inputObject(value)&&typeof value.evidenceId==='string'&&ids.has(value.evidenceId),'field property refers to evidence outside the complete original source map');
    return {...value,evidenceId:ids.get(value.evidenceId)};
  };
  const replaceSources=value=>{inputNeed(Array.isArray(value),'field property evidence must be an array');return value.map(replaceEvidence);};
  const fields=(prior.fields||[]).map(field=>({...field,
    ...(field.sources?{sources:replaceSources(field.sources)}:{}),
    properties:Object.fromEntries(Object.entries(field.properties||{}).map(([key,property])=>[key,{...property,
      ...(property.sources?{sources:replaceSources(property.sources)}:{}),
      ...(property.alternatives?{alternatives:property.alternatives.map(choice=>({...choice,sources:replaceSources(choice.sources)}))}:{})
    }]))
  }));
  // Entity IDs are sha(scope,name,unit), independent of file paths. Preserve them,
  // values and policy decisions. Remap only parser evidence proved above.
  return {sourceMap:prior.sourceMap.map(row=>row.evidenceId==null?row:replaceEvidence(row)),fields};
}
function inputFieldEvidenceView(value){
  const sourceSet=sources=>{
    inputNeed(Array.isArray(sources),'field property source collection is missing');
    // Parser candidates sort by path-derived evidenceId. Relocation may change
    // that ordering; compare their complete identities as a multiset. Business
    // values, option arrays and policy decisions retain their original order.
    return sources.map(item=>({...item,source:inputLocatorView(item.source)})).sort((a,b)=>canonicalJson(a).localeCompare(canonicalJson(b)));
  };
  return (value.fields||[]).map(({id,name,scope,properties,source})=>{
    const names=properties?.name?.sources;
    if(names?.length){
      const representative=canonicalJson(inputLocatorView(source));
      inputNeed(names.some(item=>canonicalJson(inputLocatorView(item.source))===representative),'field representative does not belong to its own original name evidence');
    }
    return {id,name,scope:inputLocatorView(scope),source:names?.length?null:inputLocatorView(source),
      properties:Object.fromEntries(Object.entries(properties||{}).map(([key,property])=>[key,{...property,
        ...(property.sources?{sources:sourceSet(property.sources)}:{}),
        ...(property.alternatives?{alternatives:property.alternatives.map(choice=>({...choice,sources:sourceSet(choice.sources)}))}:{})
      }]))};
  });
}

/**
 * Resolve only the manifest beside the actual requirement snapshot. Field sourceRef
 * and authored spans never choose a manifest. All semantic spans come from the
 * existing read-only parser over the preserved original input bytes.
 */
export async function loadParsedRequirementInput({requirementFile,source,required=false,preparedInput}={}){
  inputNeed(typeof source==='string','actual original source text is required');
  if(!requirementFile){inputNeed(!required,'Office source requires its actual requirement snapshot and input manifest');return null;}
  const requirement=inputRegular(requirementFile,'requirement');
  inputNeed(requirement.bytes.equals(Buffer.from(source,'utf8')),'requirement bytes differ from the supplied original source');
  const root=path.dirname(requirement.file),manifestFile=path.join(root,'input-manifest.json');
  if(!fs.existsSync(manifestFile)){inputNeed(!required,'Office input manifest is missing beside the actual requirement snapshot');return null;}
  const material=inputRegular(manifestFile,'input manifest'),manifest=JSON.parse(material.bytes),materials=new Map([[material.file,material.bytes],[requirement.file,requirement.bytes]]);
  inputNeed(manifest.schemaVersion==='prototype-builder.requirement-input/v1','unsupported input manifest');
  const read=(reference,label)=>{
    inputNeed(inputObject(reference)&&typeof reference.path==='string'&&inputHex(reference.sha256),label+' needs its existing path and SHA');
    const candidate=path.resolve(root,reference.path);
    // System aliases (for example /var and /private/var) may name the same
    // snapshot. Prove physical ownership before reading any referenced bytes.
    const physical=fs.realpathSync(candidate);
    inputNeed(physical.startsWith(root+path.sep),label+' must remain inside this input snapshot');
    const value=inputRegular(candidate,label);
    inputNeed(value.file.startsWith(root+path.sep),label+' cannot escape through an ancestor symlink');
    inputNeed(sha(value.bytes)===reference.sha256,label+' bytes changed');
    materials.set(value.file,value.bytes);return value;
  };
  const normalized=read(manifest.normalized,'normalized input');
  inputNeed(normalized.file===requirement.file&&normalized.bytes.equals(requirement.bytes),'manifest belongs to a different requirement snapshot');
  inputNeed(Array.isArray(manifest.sources)&&manifest.sources.length,'original input snapshots are missing');
  const sources=manifest.sources.map((row,index)=>{
    inputNeed(inputObject(row)&&typeof row.snapshotPath==='string'&&inputHex(row.sha256),'invalid original input identity');
    const value=read({path:row.snapshotPath,sha256:row.sha256},'original input '+index);
    inputNeed(row.bytes===value.bytes.length,'original input length differs');
    return {...row,snapshotPath:value.file};
  });
  const parsedFile=read(manifest.parsed,'parsed input'),parsed=JSON.parse(parsedFile.bytes);
  const rawFile=read(manifest.rawParsed,'raw parsed input'),raw=JSON.parse(rawFile.bytes);
  for(const value of [parsed,raw]){
    inputNeed(value.schemaVersion===1&&value.parserVersion===manifest.parserVersion,'parser identity differs');
    inputNeed(value.normalizedText===source&&value.normalizedTextSha256===sha(requirement.bytes),'parsed input belongs to different original text');
  }
  let policy;
  if(manifest.policy){
    const original=read({path:manifest.policy.path,sha256:manifest.policy.sha256},'input policy');
    inputNeed(!manifest.policy.originalSha256||manifest.policy.originalSha256===sha(original.bytes),'original policy identity differs');
    policy=read({path:manifest.policy.effectivePath,sha256:manifest.policy.effectiveSha256},'effective input policy').file;
  }
  if(manifest.previous)read(manifest.previous,'previous input');
  // preparedInput is only the current in-process return from prepareRequirementInput;
  // final projection and native review always take the parser branch.
  const actual=preparedInput??bindOriginalProvenance(await parseRequirementInputs({inputs:sources.map(row=>row.snapshotPath),...(policy?{policy}:{})}),sources);
  inputNeed(actual.schemaVersion===1&&actual.parserVersion===manifest.parserVersion&&actual.status!=='ERROR','original inputs cannot be parsed with the current parser');
  inputNeed(actual.normalizedText===source&&actual.normalizedTextSha256===sha(requirement.bytes),'reparsed original input differs from the complete current requirement');
  const expectedVisuals=inputVisuals(actual,root);
  inputNeed(canonicalJson(inputLocatorView(manifest.visuals??null))===canonicalJson(inputLocatorView(expectedVisuals)),'original image occurrence or media identity differs');
  for(const image of manifest.visuals?.images||[])if(image.asset){
    const value=read(image.asset,'original image '+image.id);
    inputNeed(value.bytes.length===image.bytes,'original image length differs');
  }
  const artifacts=loadSourceArtifacts({registrations:manifest.sourceArtifacts,parsed:actual,source,read});
  const relocated=relocatedInputEvidence(parsed,actual,source);
  inputNeed(canonicalJson(inputLocatorView(actual.sourceMap))===canonicalJson(inputLocatorView(relocated.sourceMap)),'original input source map differs from its preserved parser evidence');
  inputNeed(canonicalJson(inputFieldEvidenceView(actual))===canonicalJson(inputFieldEvidenceView(relocated)),'original input field evidence differs from the preserved parser evidence');
  for(const [file,bytes] of materials)inputNeed(fs.readFileSync(file).equals(bytes),'input material changed while parsing: '+path.basename(file));
  const context={parsedInput:actual,manifest,manifestFile:material.file,manifestBytes:material.bytes,requirementFile:requirement.file,source,materials,artifacts};
  if(preparedInput==null)rememberInputSourceMetadata(context,actual,materials);
  return context;
}

/** Carry the existing v1 intake materials with a new owned requirement snapshot.
 * Original source/policy/parsed bytes are preserved. Effective policy selectors
 * only follow their same hash-verified input to its new snapshot location.
 */
export function stageParsedRequirementInput(context,requirementFile){
  if(!context)return null;
  const requirement=inputRegular(requirementFile,'staged requirement'),root=path.dirname(requirement.file);
  inputNeed(requirement.bytes.equals(Buffer.from(context.source,'utf8')),'staged requirement differs from the verified complete source');
  for(const [file,bytes] of context.materials)inputNeed(fs.readFileSync(file).equals(bytes),'verified input material changed before staging');
  const manifest=structuredClone(context.manifest),relocated=new Map();
  const bytesFor=file=>{
    const value=context.materials.get(fs.realpathSync(file));
    inputNeed(value,'unverified input material cannot be staged');return value;
  };
  const preserve=(relative,bytes)=>{
    inputNeed(!path.isAbsolute(relative)&&!relative.split('/').some(part=>!part||part==='.'||part==='..'),'invalid staged input path');
    let directory=root;
    for(const part of path.posix.dirname(relative).split('/').filter(part=>part!=='.')){
      directory=path.join(directory,part);
      if(!fs.existsSync(directory))fs.mkdirSync(directory);
      const stat=fs.lstatSync(directory);inputNeed(stat.isDirectory()&&!stat.isSymbolicLink(),'staged input directory cannot be a symlink');
    }
    const target=path.join(root,relative);
    if(fs.existsSync(target)){const current=inputRegular(target,'existing staged input');inputNeed(current.bytes.equals(bytes),'existing staged input contains different bytes');}
    else fs.writeFileSync(target,bytes,{flag:'wx'});
    inputNeed(fs.readFileSync(target).equals(bytes),'staged input copy differs');return target;
  };
  for(const row of manifest.sources){
    const old=row.snapshotPath,bytes=bytesFor(old);
    row.snapshotPath=preserve('sources/'+row.sha256+'/'+path.basename(old),bytes);
    relocated.set(path.resolve(old),row.snapshotPath);
  }
  for(const row of manifest.sourceArtifacts||[]){
    row.snapshotPath=preserve('source-artifacts/'+row.sha256+'/'+path.basename(row.snapshotPath),bytesFor(row.snapshotPath));
  }
  for(const [key,name] of [['parsed','parsed-input.json'],['rawParsed','parsed-input.raw.json'],['previous','previous-input.json']]){
    if(!manifest[key])continue;
    manifest[key].path=preserve(name,bytesFor(manifest[key].path));
  }
  if(manifest.policy){
    const record=manifest.policy,original=bytesFor(record.path),effectiveBytes=bytesFor(record.effectivePath),effective=JSON.parse(effectiveBytes);
    record.path=preserve('policy.json',original);
    if(effective.inputs){
      const mapped=Object.create(null);
      for(const [selector,configuration] of Object.entries(effective.inputs)){
        const next=path.isAbsolute(selector)?relocated.get(path.resolve(selector))||selector:selector;
        inputNeed(!Object.hasOwn(mapped,next)||canonicalJson(mapped[next])===canonicalJson(configuration),'effective policy relocation collides');
        mapped[next]=configuration;
      }
      effective.inputs=mapped;
    }
    const nextBytes=jsonBytes(effective);
    record.effectivePath=preserve('policy.effective.json',nextBytes);record.effectiveSha256=sha(nextBytes);
    for(const mapping of record.inputMappings||[]){
      if(mapping.snapshotPath)mapping.snapshotPath=relocated.get(path.resolve(mapping.snapshotPath))||mapping.snapshotPath;
      if(mapping.effectiveSelector&&path.isAbsolute(mapping.effectiveSelector))mapping.effectiveSelector=relocated.get(path.resolve(mapping.effectiveSelector))||mapping.effectiveSelector;
    }
  }
  for(const image of manifest.visuals?.images||[])if(image.asset){
    image.asset.path=preserve('images/'+image.sha256+'.'+image.extension,bytesFor(image.asset.path));
  }
  manifest.normalized={...manifest.normalized,path:requirement.file,sha256:sha(requirement.bytes)};
  const target=preserve('input-manifest.json',jsonBytes(manifest));
  return {manifestFile:target,sha256:sha(fs.readFileSync(target))};
}
