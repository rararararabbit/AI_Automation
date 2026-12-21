#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {exportStaticHtml} from '../packages/bip-support/lib/static-html-delivery.mjs';
import {readTimeline,timingPhase,timingEvent,registerTimingArtifact,runProgressChild,digest,timingForCommand,timingSummary as qualifiedTimingSummary} from '../packages/bip-support/lib/delivery-timing.mjs';

const args = process.argv.slice(2);
const timingSummary = file => qualifiedTimingSummary(readTimeline(file),file);
if (args.length === 1 && args[0] === '--help') {
  console.log('node scripts/export-static.mjs --delivery <verified native delivery> --out <new prototype.html outside delivery> [--timing-file <existing timeline> --artifact-id <required quality-gate artifact ID>]');
} else {
  let activeTimingFile=null,artifactId=null;
  try {
    const options = {};
    for (let i = 0; i < args.length; i += 2) {
      const key = args[i], value = args[i + 1];
      if (!['--delivery','--out','--timing-file','--artifact-id'].includes(key) || Object.hasOwn(options,key) || !value || value.startsWith('--')) throw Error('仅支持一次 --delivery、--out，以及配对的 --timing-file 和 --artifact-id');
      options[key] = value;
    }
    if (!options['--delivery'] || !options['--out']) throw Error('必须同时指定 --delivery 和 --out');
    if (Boolean(options['--timing-file']) !== Boolean(options['--artifact-id'])) throw Error('--timing-file 和 --artifact-id 必须同时指定；不会猜测单据或看板的产物 ID');
    if (!options['--timing-file']) {
      // Existing callers, including delivery-batch, keep their own timing and registration.
      console.log(JSON.stringify(await exportStaticHtml({deliveryDir:options['--delivery'],outputFile:options['--out']})));
    } else {
      const file=path.resolve(options['--timing-file']),value=readTimeline(file);
      artifactId=options['--artifact-id'];
      const matches=Array.isArray(value.requirements)?value.requirements.filter(row=>row.artifactId===artifactId):[];
      if(matches.length!==1||!Array.isArray(matches[0].checks)||!matches[0].checks.length)throw Error('--artifact-id 必须唯一命中现有时间线的质量门禁；先声明本次请求所需的产物与操作');
      if(value.T2||value.status==='VERIFIED_COMPLETE')throw Error('完整交付时间线不可修改；新的交付请求需要新的时间线');
      activeTimingFile=file;
      if(value.status==='FAILED')timingEvent(file,'retry',{automatic:true,source:'export-static',previousAttempt:value.attempt||1,reason:'A new export invocation started after the previous failure.'});
      const phase='export-'+artifactId;
      timingPhase(file,phase,{source:'export-static',artifactId,delivery:path.resolve(options['--delivery']),output:path.resolve(options['--out'])});
      if(value.input){
        const manifest=JSON.parse(fs.readFileSync(path.join(path.resolve(options['--delivery']),'delivery-manifest.json'),'utf8'));
        const sourceHash=manifest.production?.requirementSha256;
        const matched=[value.input,...(value.derivedInputs||[])].find(input=>input.sha256===sourceHash);
        if(!sourceHash||!matched?.path)throw Error('Delivery requirement does not belong to this timing request; export refused');
        // Recheck current input bytes and, for Office normalization, the original parser provenance.
        timingForCommand({options:{'timing-file':file},inputFile:matched.path});
      }
      // A child keeps the heartbeat live during synchronous packaging/hashing without changing export bytes.
      const child=await runProgressChild(process.execPath,[fileURLToPath(import.meta.url),'--delivery',options['--delivery'],'--out',options['--out']],{file,capture:true});
      if(child.stderr)process.stderr.write(child.stderr);
      let result=null;try{result=JSON.parse(child.stdout.trim());}catch{}
      if(child.error||child.status!==0)throw child.error||Error(result?.error||'静态导出失败（exit '+(child.status??child.signal??'unknown')+'）');
      const output=path.resolve(options['--out']);
      if(result?.status!=='EXPORTED_STATIC_HTML'||result.html!==output)throw Error('导出没有返回可核验的本次 HTML');
      const stat=fs.lstatSync(output);
      if(!stat.isFile()||stat.isSymbolicLink()||digest(fs.readFileSync(output))!==result.sha256)throw Error('导出 HTML 与本次回执摘要不一致');
      const registered=registerTimingArtifact(file,{id:artifactId,artifact:output});
      if(registered.artifacts.find(row=>row.id===artifactId)?.sha256!==result.sha256)throw Error('登记的产物摘要与本次导出不一致');
      timingEvent(file,'generation-finished',{source:'export-static',stage:phase,artifactId,artifactSha256:result.sha256,
        output,exportManifest:result.exportManifest,sourceManifestSha256:result.sourceManifestSha256,browserAcceptance:'NOT_RUN'});
      console.log(JSON.stringify({...result,timing:timingSummary(file)}));
    }
  } catch (error) {
    if(activeTimingFile)timingEvent(activeTimingFile,'failure',{source:'export-static',artifactId,message:error.message});
    console.error(error.message);
    console.log(JSON.stringify({status:'FAIL',error:error.message,browserAcceptance:'NOT_RUN',...(activeTimingFile?{timing:timingSummary(activeTimingFile)}:{})}));
    process.exitCode = 1;
  }
}
