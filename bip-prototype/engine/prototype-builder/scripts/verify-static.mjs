#!/usr/bin/env node
import {verifyStaticHtml} from '../packages/bip-support/lib/static-html-acceptance.mjs';

const usage='node scripts/verify-static.mjs --html <exported HTML> --delivery <original delivery> --plan <exact reviewed plan> --out <new evidence directory>';
const args=process.argv.slice(2);
if(args.length===1&&args[0]==='--help'){
 console.log(usage);
 console.log('PC workbench document UI verification only. Source completion and MD status are preserved; no timeline or original artifact is changed.');
}else{
 try{
  const options={};
  const names={'--html':'htmlFile','--delivery':'deliveryDir','--plan':'planFile','--out':'outputDir'};
  for(let i=0;i<args.length;i+=2){
   const flag=args[i],value=args[i+1];
   if(!Object.hasOwn(names,flag)||!value||value.startsWith('--')||Object.hasOwn(options,names[flag]))throw Object.assign(Error(usage),{code:'INVALID_ARGUMENT'});
   options[names[flag]]=value;
  }
  if(Object.keys(options).length!==4)throw Object.assign(Error(usage),{code:'INVALID_ARGUMENT'});
  const report=await verifyStaticHtml(options);
  console.log(JSON.stringify({
   status:report.status,reportFile:report.reportFile,counts:report.counts,
   artifactSha256:report.bindings?.html?.sha256,coverage:report.coverage,
   sourceStatuses:report.sourceStatuses,businessObjectRequirements:report.businessObjectRequirements,
   elapsedMs:report.timing?.elapsedMs,limits:report.limits
  }));
  process.exitCode=report.status==='PASS'?0:1;
 }catch(error){
  console.error(error.message);
  console.log(JSON.stringify({status:'FAIL',code:error.code||'STATIC_ACCEPTANCE_FAILED',error:error.message}));
  process.exitCode=error.code==='INVALID_ARGUMENT'?2:1;
 }
}
