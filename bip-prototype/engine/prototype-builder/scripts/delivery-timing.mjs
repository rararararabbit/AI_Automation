#!/usr/bin/env node
import fs from 'node:fs';
import {createTimeline,timingPhase,timingEvent,setQualityGate,registerTimingArtifact,recordTimingVerification,readTimeline,timingReport} from '../packages/bip-support/lib/delivery-timing.mjs';
const [command,...argv]=process.argv.slice(2),o={};
if(command==='--help'||argv.includes('--help')){
  console.log(`Usage: node scripts/delivery-timing.mjs begin [--project <project>] [--file <new timeline.json>] [--requirement <original.md|original.txt|original.docx|original.xlsx>] [--received-at <observed ISO time>] [--request-id <id>] [--origin <host>] [--verification-scope <scope>] [--kind <kind>] [--difficulty <difficulty>] [--cold true|false] [--gate <gate.json>]
Begin requires --project or --file. --requirement binds the original file path and SHA-256 without parsing Office; pass that same original path to prepare, which parses supported Office input for PC. Begin can run before parsing or purpose assessment. Missing --received-at leaves T0 unknown; never invent a host receipt time.
Existing timeline: report --file <timeline.json>, then retain its requestId, T0 and --timing-file for prepare; do not repeat begin. Prepare continuation is in its saved receipt: receipt.readCommand and continuation.nextCommand / review.nextCommand, after actual review.
phase --file <timeline.json> --label <phase>
event --file <timeline.json> --type <event type> [--label <label>]
gate --file <timeline.json> --gate <gate.json>
artifact --file <timeline.json> --id <artifact id> --path <artifact>
verify --file <timeline.json> --evidence <operation evidence.json> [--milestone ready|complete]
report --file <timeline.json>
--help prints this usage without reading or writing request files or creating T0. T1/T2 still require hash-bound real operation evidence.`);
}else try{
  for(let i=0;i<argv.length;i+=2){
    if(!argv[i].startsWith('--')||!argv[i+1]||Object.hasOwn(o,argv[i].slice(2)))throw Error('Use unique --key value options');
    o[argv[i].slice(2)]=argv[i+1];
  }
  let result;
  if(command==='begin')result=createTimeline({project:o.project,file:o.file,inputFile:o.requirement,receivedAt:o['received-at'],requestId:o['request-id'],origin:o.origin||'cli',verificationScope:o['verification-scope']||null,kind:o.kind||'unknown',difficulty:o.difficulty||'unclassified',coldStart:o.cold===undefined?null:o.cold==='true',requirements:o.gate?JSON.parse(fs.readFileSync(o.gate,'utf8')):[]});
  else if(command==='phase')result=timingPhase(o.file,o.label);
  else if(command==='event')result=timingEvent(o.file,o.type,{label:o.label||o.type});
  else if(command==='gate')result=setQualityGate(o.file,JSON.parse(fs.readFileSync(o.gate,'utf8')));
  else if(command==='artifact')result=registerTimingArtifact(o.file,{id:o.id,artifact:o.path});
  else if(command==='verify')result=recordTimingVerification(o.file,o.evidence,{milestone:o.milestone||'ready'});
  else if(command==='report')result=timingReport(o.file);
  else throw Error('begin | phase | event | gate | artifact | verify | report; T1/T2 require hash-bound real operation evidence');
  console.log(JSON.stringify(result,null,2));
}catch(error){console.error('delivery-timing: '+error.message);process.exitCode=1;}
