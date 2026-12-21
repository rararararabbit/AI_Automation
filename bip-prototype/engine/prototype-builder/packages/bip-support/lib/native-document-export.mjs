import fs from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {engineStatus} from '../browser/engine.mjs';
import {captureCurrentDocumentPage,fileRef,sha256} from './current-template-dom-capture.mjs';
import {sceneFromCurrentCapture} from './current-template-native-scene.mjs';
import {validateCaptureAgainstSource,validateSceneRecordIsolation} from './current-template-document-contract.mjs';
import {prepareNativeInputs,verifyInputsUnchanged,verifyBoundFile,reference,input,contained,same,NATIVE_SOURCE_ROOT} from './current-native-export-inputs.mjs';

const execute=promisify(execFile);
const need=(ok,message)=>{if(!ok)throw Error('Current native export: '+message);};
const writeJSON=(file,value)=>fs.writeFile(file,JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const IMPLEMENTATION=[
  'scripts/export-native.mjs','scripts/native-document-backend.py','scripts/extract-current-icon-outlines.swift',
  'packages/bip-support/lib/native-document-export.mjs','packages/bip-support/lib/native-document.mjs',
  'packages/bip-support/lib/current-native-export-inputs.mjs','packages/bip-support/lib/current-native-html-binding.mjs',
  'packages/bip-support/lib/current-template-document-contract.mjs','packages/bip-support/lib/current-template-dom-capture.mjs',
  'packages/bip-support/lib/current-template-native-scene.mjs','packages/bip-support/lib/current-template-svg-path.mjs',
  'packages/bip-support/lib/dashboard-metric-planning.mjs','packages/bip-support/browser/engine.mjs'
];
export async function requireFreshOutput(file) {
  const parent=await fs.realpath(path.dirname(path.resolve(file))),out=path.join(parent,path.basename(file));
  try {await fs.lstat(out);throw Error('output already exists; generated or edited files are never overwritten');}
  catch(error){if(error.code!=='ENOENT')throw error;}
  return out;
}
async function command(logRoot,key,executable,argv,cwd,timeout=120000) {
  const started={executable,argv,cwd,startedAt:new Date().toISOString()};
  await writeJSON(path.join(logRoot,key+'.started.json'),started);
  let stdout='',stderr='',exitCode=0;
  try {
    const result=await execute(executable,argv,{cwd,timeout,maxBuffer:64*1024*1024});
    stdout=result.stdout;stderr=result.stderr;
  } catch(error) {
    stdout=error.stdout||'';stderr=error.stderr||String(error);exitCode=error.code??1;
  }
  await fs.writeFile(path.join(logRoot,key+'.stdout.log'),stdout,{flag:'wx'});
  await fs.writeFile(path.join(logRoot,key+'.stderr.log'),stderr,{flag:'wx'});
  const finished={...started,completedAt:new Date().toISOString(),exitCode};
  await writeJSON(path.join(logRoot,key+'.finished.json'),finished);
  need(exitCode===0,'command failed ('+key+'); original logs retained');
  return {stdout,stderr,log:await fileRef(path.join(logRoot,key+'.finished.json'),'command-'+key)};
}
export async function scopeListToSourceRecord(page,contractRecord,mapping) {
  const record=contractRecord.sourceRecord,eligible=mapping.headerFields.filter(f=>{
    const v=record[f.key];return typeof v==='string'&&v!==''&&mapping.records.filter(r=>r.sourceRecord[f.key]===v).length===1;
  });
  need(eligible.length>0,'no provided unique public list-filter value; cannot silently modify the data');
  for(const field of eligible){
    const th=page.locator('th[data-column-key="'+field.key+'"]');
    if(await th.count()!==1)continue;
    const action=page.locator('[data-action="column-filter"][data-key="'+field.key+'"]');
    if(await action.count()!==1)continue;
    const startedAt=new Date().toISOString(),value=record[field.key];
    await th.hover();await action.click();
    const option=page.locator('.bip-filter-option').filter({has:page.locator('input[data-value="'+value.replace(/\\/g,'\\\\').replace(/"/g,'\\"')+'"]')});
    need(await option.count()===1,'actual public filter option must uniquely match provided source value');
    await option.hover();await option.locator('[data-action="filter-only"]').click();
    await page.waitForFunction(id=>{
      const rows=[...document.querySelectorAll('#main-table tbody tr[data-row]')];
      return rows.length===1&&rows[0].dataset.row===id;
    },record.id);
    await page.mouse.move(1000,700);
    return [{action:'public column-filter / only this provided value',field:field.key,value,expectedRecordId:record.id,
      visibleRecordIds:await page.locator('#main-table tbody tr[data-row]').evaluateAll(rows=>rows.map(x=>x.dataset.row)),
      startedAt,completedAt:new Date().toISOString(),sourceMutation:false}];
  }
  throw Error('Current native export: no usable current public column-filter control');
}
export function verifyProducedNativeBindings(scene,manifest) {
  need(manifest.schemaVersion==='prototype-builder.native-scene-export/v1'&&manifest.format==='RP 11'&&manifest.status==='EXPORTED_NATIVE_SCENE_STRUCTURALLY_VALIDATED','current RP 11 structural receipt required');
  need(manifest.consumerOpenVerified===false&&manifest.nativeBusinessBehaviorVerified===false&&manifest.visualStyleVerified===false,'generation may not claim consumer/style/business acceptance');
  need(manifest.structuralValidation?.valid===true&&manifest.structuralValidation.formatVersion===11&&manifest.structuralValidation.embeddedHtml===false&&manifest.structuralValidation.rasterPageWrapper===false,'native primitive structural boundary differs');
  need(manifest.pages.length===scene.pages.length,'native page count differs');
  const rows=[];
  for(let index=0;index<scene.pages.length;index++){
    const page=scene.pages[index],native=manifest.pages[index];
    need(native.id===page.id&&native.title===page.title&&native.sourceRecordId===page.sourceRecordId&&same(native.sourceLineIds,page.sourceLineIds),'native page/record/line registration differs');
    need(native.bindings.length===page.widgets.length&&new Set(native.bindings.map(b=>b.id)).size===page.widgets.length,'native object coverage differs');
    for(let j=0;j<page.widgets.length;j++){
      const source=page.widgets[j],actual=native.bindings[j],{sourceBinding,paths,...style}=source;
      need(actual.id===source.id&&actual.type===source.type&&actual.text===(source.type==='text'?source.text:'')&&same(actual.sourceBinding,sourceBinding),'native text or source identity differs');
      need(same(actual.sceneBounds,[source.x,source.y,source.width,source.height])&&same(actual.nativeBounds,actual.sceneBounds),'native current-template geometry differs');
      need(same(actual.style,style)&&same(actual.expectedPaths,paths??null),'native current-template styles/paths differ');
    }
    rows.push({role:page.role,id:page.id,sourceRecordId:page.sourceRecordId,sourceLineIds:page.sourceLineIds,nativeObjects:page.widgets.length,status:'EXACT_SCENE_AND_RECORD_BINDING'});
  }
  need(manifest.structuralValidation.pageCount===rows.length&&manifest.structuralValidation.nativeVectorShapes===rows.reduce((sum,row)=>sum+row.nativeObjects,0),'structural total differs');
  return rows;
}
/** Current laboratory -> native primitives. Existing HTML remains the interactive artifact. */
export async function exportNativeDocuments(options) {
  const startedAt=new Date().toISOString(),out=await requireFreshOutput(options.out);
  const prepared=await prepareNativeInputs(options);
  const {inputs,plan,mapping,bundle,pages,backendBinding,backend,currentRefs,styleEquality,font}=prepared;
  need(process.platform==='darwin','current icon outlines use the supported read-only macOS CoreText extractor');
  need(!contained(prepared.runtimeRoot,out),'output must be outside the read-only current runtime');
  for(const ref of [...Object.values(inputs),...Object.values(backend),...currentRefs])need(!contained(out,ref.path),'output overlaps source input');
  await fs.mkdir(out);
  const receipt={schemaVersion:'prototype-builder.native-document-export/v2',status:'GENERATING_CURRENT_NATIVE_DESIGN',
    startedAt,completedAt:null,output:out,format:'RP 11',scope:'current-template-editable-native-document-design',
    consumerOpenVerified:false,nativeBehaviorVerified:false,visualFitVerified:false,
    sourceSnapshot:{snapshotId:mapping.snapshotId,specSha256:mapping.specSha256,dataSha256:mapping.dataSha256,entitySha256:mapping.entitySha256},
    sourceSchema:{headerFields:mapping.headerFields,lineColumns:mapping.lineColumns},excludedDerivedDatasets:mapping.excludedDerivedDatasets,
    inputs:Object.fromEntries(Object.entries(inputs).map(([key,ref])=>[key,reference(ref)])),
    html:{...reference(inputs.html),relationship:'existing-same-initial-snapshot',regenerated:false,embeddedInRp:false},
    backend:{format:'RP 11',officialSDK:false,manifest:reference(inputs.backendManifest),
      writer:reference(backend.writer),codec:reference(backend.codec),ownedPrimitiveSeed:reference(backend.seed),review:backendBinding.review},
    currentStyle:{runtimeRoot:prepared.runtimeRoot,sourceRefs:currentRefs,renderAssetEquality:styleEquality},
    records:[],limitations:[
      'Native vector/text objects are individually editable designs. Native business queries, saves, calculations, reference backfill and persistence are not implemented or certified.',
      'Current 1440x900 initial viewport only. Below-viewport assistant content and unmapped visual details are explicitly listed per page.',
      'Department/person/type options from reviewed local demonstration dictionaries never populate missing record values.',
      'The original complete HTML is the existing interactive artifact; synchronization is the initial reviewed snapshot only.',
      'Source missing/null/zero and units/precision remain typed in source-map; displayed money formatting follows the current HTML.',
      'Structural validation and automated geometry checks do not replace actual Axure consumer open/edit/save/reopen acceptance.',
      'Each RP is independently created in a fresh record directory. A failed batch retains partial artifacts and a failure receipt, never a success receipt.'
    ]};
  let browser=null;
  try {
    const snapshots=path.join(out,'input-snapshots'),logs=path.join(out,'logs'),sourceHtml=path.join(out,'source-html'),implementation=path.join(out,'implementation');
    for(const dir of [snapshots,logs,sourceHtml,implementation,path.join(out,'records'),path.join(out,'backend')])await fs.mkdir(dir);
    const sourceRefs=[];
    for(const [key,ref] of Object.entries(inputs)){
      const extension=key==='html'?'.html':key==='requirement'?'.md':'.json',target=path.join(snapshots,key+extension);
      await fs.writeFile(target,ref.raw,{flag:'wx'});receipt.inputs[key].snapshot=target;sourceRefs.push(await fileRef(target,'source-input:'+key));
    }
    const originalImplementation=[];
    for(const relative of IMPLEMENTATION){
      const ref=await input(path.join(NATIVE_SOURCE_ROOT,relative)),target=path.join(implementation,relative);
      await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,ref.raw,{flag:'wx'});
      originalImplementation.push(reference(ref));sourceRefs.push(await fileRef(target,'implementation:'+relative));
    }
    receipt.implementation={originalFiles:originalImplementation,frozenCopies:sourceRefs.filter(x=>x.role.startsWith('implementation:'))};
    const codecCopy=path.join(out,'backend','rp_codec.py'),seedCopy=path.join(out,'backend','owned-rp11-primitive.rp');
    await fs.writeFile(codecCopy,backend.codec.raw,{flag:'wx'});await fs.writeFile(seedCopy,backend.seed.raw,{flag:'wx'});
    sourceRefs.push(await fileRef(codecCopy,'hash-bound-codec-copy'),await fileRef(seedCopy,'owned-primitive-seed-copy'));
    const unpacked=[];
    for(const [relative,bytes] of bundle.files){
      const target=path.join(sourceHtml,relative);need(contained(sourceHtml,target),'bundle file escapes output');
      await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,bytes,{flag:'wx'});
      unpacked.push({relativePath:relative,sha256:sha256(bytes),bytes:bytes.length});
    }
    await writeJSON(path.join(out,'HTML-BYTE-BINDING.json'),{source:reference(inputs.html),sourceManifestSha256:bundle.sourceManifestSha256,entry:bundle.entry,files:unpacked,role:'exact bytes unpacked only for current DOM measurement; never inserted as native HTML/image'});
    sourceRefs.push(await fileRef(path.join(out,'HTML-BYTE-BINDING.json'),'original-html-bundle-byte-binding'));
    await writeJSON(path.join(out,'source-contract.json'),mapping);
    sourceRefs.push(await fileRef(path.join(out,'source-contract.json'),'typed-source-contract'));
    const status=engineStatus();need(status.ok,'browser engine unavailable: '+status.reason);
    receipt.browserMeasurement={driverVersion:status.version,headless:true,offline:true,viewport:{width:1440,height:900},contexts:'fresh per record and role',userBrowserUsed:false};
    browser=await status.playwright.chromium.launch({channel:options.browserChannel||'chrome',headless:true,args:['--allow-file-access-from-files']});
    receipt.browserMeasurement.kernelVersion=browser.version();
    const captures=[],codepoints=new Set();
    for(const [index,record] of mapping.records.entries()){
      const recordRoot=path.join(out,'records',String(index+1).padStart(3,'0'));await fs.mkdir(recordRoot);
      await writeJSON(path.join(recordRoot,'source-map.json'),record);
      for(const pageSpec of pages){
        const directory=path.join(recordRoot,pageSpec.role);await fs.mkdir(directory);
        const context=await browser.newContext({offline:true,viewport:{width:1440,height:900},colorScheme:'light',deviceScaleFactor:1});
        const networkFailures=[],externalRequests=[];context.on('request',req=>{if(/^https?:/i.test(req.url()))externalRequests.push(req.url());});context.on('requestfailed',req=>networkFailures.push({url:req.url(),error:req.failure()?.errorText||null}));
        const page=await context.newPage(),captureStartedAt=new Date().toISOString(),consoleErrors=[];
        page.on('console',message=>{if(message.type()==='error')consoleErrors.push(message.text());});
        try{
          const capture=await captureCurrentDocumentPage(page,{html:path.join(sourceHtml,pageSpec.filename),recordId:record.sourceRecordId,
            headerKeys:mapping.headerFields.map(f=>f.key),lineKeys:mapping.lineColumns.map(f=>f.key),lineIds:record.lines.map(l=>l.sourceLineId),role:pageSpec.role,
            beforeCapture:pageSpec.role==='list'?(p)=>scopeListToSourceRecord(p,record,mapping):null});
          need(!networkFailures.length&&!externalRequests.length,'current page has unavailable or external resources');
          const verification=validateCaptureAgainstSource(capture,record,mapping.headerFields,mapping.lineColumns);
          await writeJSON(path.join(directory,'capture.json'),capture);
          await page.screenshot({path:path.join(directory,'source-current.png')});
          need(!capture.errors.length&&!consoleErrors.length&&!networkFailures.length&&!externalRequests.length,'current page emitted errors during capture/screenshot');
          await writeJSON(path.join(directory,'capture-verification.json'),{startedAt:captureStartedAt,completedAt:new Date().toISOString(),verification,externalRequests,networkFailures,errors:capture.errors,consoleErrors});
          for(const item of capture.items)if(['glyph','pseudo-glyph'].includes(item.kind))for(const char of item.text)codepoints.add(char.codePointAt(0));
          captures.push({record,recordRoot,pageSpec,directory,capture,verification});
        }catch(error){
          await writeJSON(path.join(directory,'capture-failure.json'),{startedAt:captureStartedAt,completedAt:new Date().toISOString(),error:String(error.stack||error),externalRequests,networkFailures,consoleErrors});
          await page.screenshot({path:path.join(directory,'source-failure.png')}).catch(()=>{});throw error;
        }finally{await context.close();}
      }
    }
    await browser.close();browser=null;
    const codes=path.join(out,'icon-codepoints.json'),outlines=path.join(out,'current-icon-outlines.json');
    await writeJSON(codes,[...codepoints].sort((a,b)=>a-b));
    const extraction=await command(logs,'extract-current-icons',options.swift||'swift',[path.join(NATIVE_SOURCE_ROOT,'scripts/extract-current-icon-outlines.swift'),font.path,codes,outlines],NATIVE_SOURCE_ROOT);
    const outline=JSON.parse(await fs.readFile(outlines,'utf8'));
    need(outline.sourcePath===font.path&&outline.registeredOrInstalled===false,'font extraction changed source or installed a font');
    sourceRefs.push(await fileRef(outlines,'current-font-derived-outlines'),extraction.log,...currentRefs);
    for(const [index,record] of mapping.records.entries()){
      const own=captures.filter(c=>c.record.sourceRecordId===record.sourceRecordId),recordRoot=own[0].recordRoot,combined={schemaVersion:'prototype-builder.native-scene/v1',sourceRefs:[],pages:[],metadata:{consumerOpenVerified:false,nativeBusinessBehaviorVerified:false,visualFitVerified:false,sourceRecordId:record.sourceRecordId,sourceLineIds:record.lines.map(l=>l.sourceLineId),scope:'current-template-native-static-design'}};
      const refs=new Map(sourceRefs.map(r=>[r.path,r])),pageReports=[];
      for(const ownPage of own){
        const ownRefs=[...sourceRefs,await fileRef(path.join(ownPage.directory,'capture.json'),'actual-current-DOM:'+ownPage.pageSpec.role),await fileRef(path.join(sourceHtml,ownPage.pageSpec.filename),'same-snapshot-measured-page:'+ownPage.pageSpec.role)];
        const label=mapping.headerFields.map(f=>record.sourceRecord[f.key]).find(x=>typeof x==='string'&&x)||('记录 '+(index+1));
        const result=sceneFromCurrentCapture({capture:ownPage.capture,outline,record:record.sourceRecord,headerFields:mapping.headerFields,lineColumns:mapping.lineColumns,sourceRefs:ownRefs,title:ownPage.pageSpec.title+' · '+label});
        result.report.captureVerification=ownPage.verification;result.report.recordIsolation=validateSceneRecordIsolation(result.scene,record,mapping.headerFields,mapping.lineColumns);
        await writeJSON(path.join(ownPage.directory,'scene.json'),result.scene);await writeJSON(path.join(ownPage.directory,'mapping-report.json'),result.report);
        for(const ref of ownRefs)refs.set(ref.path,ref);combined.pages.push(result.scene.pages[0]);
        pageReports.push({role:ownPage.pageSpec.role,capture:await fileRef(path.join(ownPage.directory,'capture.json'),'capture'),scene:await fileRef(path.join(ownPage.directory,'scene.json'),'scene'),mapping:await fileRef(path.join(ownPage.directory,'mapping-report.json'),'mapping'),nativeObjects:result.scene.pages[0].widgets.length,notMapped:result.report.notMapped,omitted:result.report.omitted});
      }
      combined.sourceRefs=[...refs.values()];const sceneFile=path.join(recordRoot,'native-scene.json');await writeJSON(sceneFile,combined);
      const nativeRoot=path.join(recordRoot,'native'),run=await command(logs,'record-'+String(index+1).padStart(3,'0'),options.python||'python3',
        ['-B',backend.writer.path,'--codec',codecCopy,'--codec-sha256',backend.codec.sha256,'--seed',seedCopy,'--seed-sha256',backend.seed.sha256,'--scene',sceneFile,'--out',nativeRoot],NATIVE_SOURCE_ROOT);
      const manifestPath=path.join(nativeRoot,'native-scene-receipt.json'),manifest=JSON.parse(await fs.readFile(manifestPath,'utf8')),binding=verifyProducedNativeBindings(combined,manifest);
      const rp=await input(path.join(nativeRoot,'current-template.rp'));
      need(manifest.artifact.sha256===rp.sha256&&await fs.realpath(manifest.artifact.path)===rp.path,'actual RP path/hash differs from native writer');
      const stdout=JSON.parse(run.stdout.trim());need(stdout.artifact.sha256===rp.sha256&&stdout.consumerOpenVerified===false,'writer output receipt differs');
      await writeJSON(path.join(recordRoot,'native-source-binding.json'),{sourceRecordId:record.sourceRecordId,sourceLineIds:record.lines.map(l=>l.sourceLineId),pages:binding,sourceMap:await fileRef(path.join(recordRoot,'source-map.json'),'typed-source-map')});
      receipt.records.push({sourceRecordId:record.sourceRecordId,sourceLineIds:record.lines.map(l=>l.sourceLineId),directory:recordRoot,rp:reference(rp),nativeReceipt:await fileRef(manifestPath,'native-structural-receipt'),sourceMap:await fileRef(path.join(recordRoot,'source-map.json'),'typed-source-map'),scene:await fileRef(sceneFile,'native-scene'),binding:await fileRef(path.join(recordRoot,'native-source-binding.json'),'exact-source-binding'),pages:pageReports,structuralValidation:manifest.structuralValidation,consumerOpenVerified:false,nativeBehaviorVerified:false,visualFitVerified:false});
    }
    await verifyInputsUnchanged(prepared);
    for(const ref of receipt.implementation.originalFiles)await verifyBoundFile(ref);
    receipt.status='EXPORTED_CURRENT_NATIVE_DESIGN_STRUCTURALLY_VALIDATED';receipt.completedAt=new Date().toISOString();
    await writeJSON(path.join(out,'native-export-receipt.json'),receipt);return receipt;
  }catch(error){
    if(browser)await browser.close().catch(()=>{});
    receipt.status='NATIVE_EXPORT_FAILED';receipt.completedAt=new Date().toISOString();receipt.error=String(error.stack||error);
    await writeJSON(path.join(out,'native-export-failure.json'),receipt);throw error;
  }
}
