#!/usr/bin/env node
import {createDeliveryBundle} from '../packages/bip-support/lib/delivery-bundle.mjs';

const usage='node scripts/delivery-bundle.mjs --report <pipeline-report.json or mobile verification.json> [--out <zip>] [--receipt <original mobile produce receipt>] [--workspace-root <absolute display root>]';
const args=process.argv.slice(2);
if(args.length===1&&args[0]==='--help')console.log(usage);
else try{
  const options={};const flags={'--report':'reportFile','--out':'output','--workspace-root':'workspaceRoot','--receipt':'receiptFile'};
  for(let i=0;i<args.length;i+=2){
    const key=flags[args[i]],value=args[i+1];
    if(!key||Object.hasOwn(options,key)||!value||value.startsWith('--'))throw Error(usage);
    options[key]=value;
  }
  if(!options.reportFile)throw Error(usage);
  console.log(JSON.stringify(await createDeliveryBundle(options)));
}catch(error){console.error(error.message);process.exitCode=1;}
