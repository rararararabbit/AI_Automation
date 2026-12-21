#!/usr/bin/env node
import path from 'node:path';
import {verifyDeliveryDocuments} from '../packages/bip-support/lib/delivery-documents.mjs';

const args=process.argv.slice(2),options={};
for(let i=0;i<args.length;i+=2){
  if(!['--project','--receipt'].includes(args[i])||!args[i+1]||args[i+1].startsWith('--')||options[args[i]]){
    console.error('用法：node scripts/verify-delivery-documents.mjs --project <项目目录> --receipt <本次回执>');process.exit(2);
  }
  options[args[i]]=path.resolve(args[i+1]);
}
if(!options['--project']||!options['--receipt']){console.error('需要项目目录和本次回执');process.exit(2);}
try{
  const report=await verifyDeliveryDocuments({projectDir:options['--project'],receiptPath:options['--receipt']});
  console.log(JSON.stringify(report,null,2));
  if(report.status!=='PASS')process.exitCode=1;
}catch(error){console.error('交付资料核验失败：'+(error.message||String(error)));process.exitCode=1;}
