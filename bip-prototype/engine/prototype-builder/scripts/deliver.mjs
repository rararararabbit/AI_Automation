#!/usr/bin/env node
import {parseDeliveryPipelineOptions,runDeliveryPipeline,deliveryPipelineHelp} from '../packages/bip-support/lib/delivery-pipeline.mjs';

if(process.argv.length===3&&process.argv[2]==='--help')console.log(deliveryPipelineHelp);
else{
  try{
    const result=await runDeliveryPipeline(parseDeliveryPipelineOptions(process.argv.slice(2)));
    console.log(JSON.stringify(result));
    process.exitCode=result.exitCode;
  }catch(error){
    console.error(error.message);
    console.log(JSON.stringify({status:'FAIL',code:error.code||'DELIVERY_PIPELINE_REJECTED',error:error.message,
      ...(error.code==='PARTIAL_PREVIEW_NOT_REQUESTED'?{explicitPartialPreviewCommand:[process.execPath,process.argv[1],...process.argv.slice(2),'--partial-preview']}:{}),
      ...(error.recovery?{recovery:error.recovery,nextAction:error.recovery.nextAction}:{}),
      nativeAcceptance:'NOT_RUN',milestonesRegistered:false,exitCode:2}));
    process.exitCode=2;
  }
}
