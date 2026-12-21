#!/usr/bin/env node
import {stageWorkspaceImage} from '../packages/bip-support/lib/workspace-image-preview.mjs';

const usage='node scripts/stage-image-preview.mjs --source ABSOLUTE_IMAGE --workspace-root CLIENT_DISPLAYED_ROOT [--out ABSOLUTE_WORKSPACE_IMAGE]';
try{
  const args=process.argv.slice(2);
  if(args.length===1&&args[0]==='--help'){console.log(usage+'\nExternal images require --out inside the displayed workspace. Existing identical files are reused; different content is never overwritten. Output includes viewImagePath and markdownImage, not a claim of visible or native acceptance.');process.exit(0);}
  const options=new Map(),keys=['--source','--workspace-root','--out'];
  for(let i=0;i<args.length;i+=2){
    if(!keys.includes(args[i])||!args[i+1]||args[i+1].startsWith('--')||options.has(args[i]))throw Error(usage);
    options.set(args[i],args[i+1]);
  }
  const result=stageWorkspaceImage({source:options.get('--source'),workspaceRoot:options.get('--workspace-root'),out:options.get('--out')});
  console.log(JSON.stringify(result,null,2));
}catch(error){console.error(error.message);process.exitCode=1;}
