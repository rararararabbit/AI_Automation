#!/usr/bin/env node
import {pathToFileURL} from 'node:url';
import {exportNativeDocuments} from '../packages/bip-support/lib/native-document-export.mjs';

export const usage = `Usage: node scripts/export-native.mjs --plan FILE --snapshot FILE
  --html FILE --batch-manifest FILE --batch-receipt FILE --backend-manifest FILE
  --entity KEY --page EDIT_PAGE_KEY --record-id ID [--record-id ID ...] --out NEW_DIR
  [--runtime-root CURRENT_RUNTIME] [--python PATH] [--swift PATH] [--browser-channel chrome]

Optional: invoke only when the current customer text explicitly requests Axure/RP.
Default production delivers HTML and never invokes this exporter. Negation,
reference-only mentions or capability-only discussion are not file requests.
Export each PC source document independently as editable native RP 11 design pages
using the current template laboratory. Dashboard/mobile export and native business
CRUD are not supported. The original same-snapshot HTML remains
the interactive artifact. All source records must be named explicitly.
The backend binding must supply the reviewed external codec and owned RP 11 seed;
neither binary RP/seed nor codec is included in the default skill distribution.
Missing or unavailable dependencies fail explicitly. Deliver only receipt-named RP
files and agreed HTML/documents, never the internal backend working directory.
Existing outputs are never overwritten. No legacy component-library fallback.`;
export function parseNativeExportArgs(argv) {
  const result={recordIds:[]};
  const names={'--plan':'plan','--snapshot':'snapshot','--html':'html','--batch-manifest':'batchManifest',
    '--batch-receipt':'batchReceipt','--backend-manifest':'backendManifest','--entity':'entity','--page':'page',
    '--out':'out','--runtime-root':'runtimeRoot','--python':'python','--swift':'swift','--browser-channel':'browserChannel'};
  const required=['plan','snapshot','html','batchManifest','batchReceipt','backendManifest','entity','page','out'];
  for(let index=0;index<argv.length;index++){
    const flag=argv[index];if(flag==='--help')return {help:true};
    if(flag==='--record-id'){
      if(!argv[index+1]||argv[index+1].startsWith('--'))throw Error('Missing value for '+flag);
      result.recordIds.push(argv[++index]);continue;
    }
    if(!names[flag])throw Error('Unknown flag '+flag);
    if(Object.hasOwn(result,names[flag]))throw Error('Duplicate flag '+flag);
    if(!argv[index+1]||argv[index+1].startsWith('--'))throw Error('Missing value for '+flag);
    result[names[flag]]=argv[++index];
  }
  for(const key of required)if(!result[key])throw Error('Required '+Object.keys(names).find(flag=>names[flag]===key));
  if(!result.recordIds.length)throw Error('At least one explicit --record-id is required');
  return result;
}
export async function main(argv=process.argv.slice(2)) {
  try{
    const options=parseNativeExportArgs(argv);
    if(options.help){console.log(usage);return;}
    const receipt=await exportNativeDocuments(options);
    console.log(JSON.stringify({status:receipt.status,format:receipt.format,output:receipt.output,
      consumerOpenVerified:false,nativeBehaviorVerified:false,
      records:receipt.records.map(({sourceRecordId,rp,pages})=>({sourceRecordId,rp,pages:pages.map(p=>p.role)}))},null,2));
  }catch(error){console.error(JSON.stringify({status:'NATIVE_EXPORT_FAILED',message:error.message},null,2));process.exitCode=1;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
