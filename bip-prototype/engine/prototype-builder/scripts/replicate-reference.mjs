#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {buildPresentationPlan} from '../packages/bip-support/lib/delivery-presentation.mjs';
import {isSmartDelivery,displayWorkspace,isSmartDeliveryEnvironment} from '../packages/bip-support/lib/smart-delivery-presentation.mjs';
import {inspectReplicaSource,buildReferenceReplica} from '../packages/bip-support/lib/reference-replica.mjs';

const usage='node scripts/replicate-reference.mjs inspect|prepare|build --reference FILE [--interactions TEXT] [--viewport WIDTHxHEIGHT] [--review JSON] [--out NEW_DIRECTORY] [build: --host smart-delivery --workspace-root DISPLAY_ROOT]';
try {
  const [command,...args]=process.argv.slice(2);
  if(command==='--help'){console.log(usage);process.exit(0);}
  if(!['inspect','prepare','build'].includes(command))throw Error(usage);
  const keys=['--reference','--interactions',...(command==='build'?['--review','--host','--workspace-root']:['--viewport']),...(command==='inspect'?[]:['--out'])];
  const options=new Map();
  for(let i=0;i<args.length;i+=2){
    if(!keys.includes(args[i]) || !args[i+1] || args[i+1].startsWith('--') || options.has(args[i]))throw Error(usage);
    options.set(args[i],args[i+1]);
  }
  const reference=options.get('--reference'),interactions=options.get('--interactions'),out=options.get('--out'),reviewFile=options.get('--review');
  if(!reference || (command!=='inspect' && !out) || (command==='build' && !reviewFile))throw Error(usage);
  let result;
  if(command==='build'){
    const host=options.get('--host')??(isSmartDeliveryEnvironment()?'smart-delivery':undefined);
    const workspaceRoot=options.get('--workspace-root');
    if(host!==undefined&&!isSmartDelivery(host)||workspaceRoot!==undefined&&!host)throw Error(usage);
    if(workspaceRoot!==undefined)displayWorkspace(workspaceRoot);
    result=await buildReferenceReplica({reference,interactions,reviewFile,out});
    if(host){
      const receipt=path.resolve(out,'receipt.json'),receiptSha256=crypto.createHash('sha256').update(await fs.readFile(receipt)).digest('hex');
      result.presentation=buildPresentationPlan({root:fileURLToPath(new URL('../',import.meta.url)),nativeDelivery:out,host,workspaceRoot:workspaceRoot??path.resolve(out),
        exported:{status:result.status,html:path.resolve(out,'index.html'),sha256:result.htmlSha256,receipt,receiptSha256}});
    }
  }
  else{
    const dims=options.get('--viewport');
    if(dims && !/^\d+x\d+$/.test(dims))throw Error(usage);
    const viewport=dims?.split('x').map(Number);
    if(viewport && viewport.some(v=>v<240 || v>8192))throw Error('Unsupported inspection viewport');
    const info=await inspectReplicaSource(reference,interactions,{viewport});
    result={source:info.binding,observed:info.table};
    if(command==='prepare'){
      const {binding,table}=info;
      const draft={profile:'local-filter-edit-table/v1',reviewer:'',source:binding,viewport:table.layout.viewport,
        fields:{identity:'',text:''},labels:{dialog:'',cancel:'',save:''},
        ...(binding.kind==='screenshot'?{options:[]}:{}),
        evidence:{filter:'',open:'',cancel:'',save:'',required:'',refilter:''},uncovered:[]};
      await fs.mkdir(out);
      await fs.writeFile(path.join(out,'observations.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
      await fs.writeFile(path.join(out,'behavior-review.json'),JSON.stringify(draft,null,2)+'\n',{flag:'wx'});
      result={status:'BEHAVIOR_REVIEW_REQUIRED',source:binding,observations:path.join(out,'observations.json'),review:path.join(out,'behavior-review.json')};
    }
  }
  console.log(JSON.stringify(result,null,2));
}catch(error){console.error(error.message);process.exitCode=1;}
