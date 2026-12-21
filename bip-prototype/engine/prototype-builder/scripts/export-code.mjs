#!/usr/bin/env node
import {exportSplitFiles} from '../packages/bip-support/lib/split-files-delivery.mjs';

const args=process.argv.slice(2);
if(args.length===1&&args[0]==='--help'){
  console.log('node scripts/export-code.mjs --delivery <native delivery with confirmed split-files usage> --out <new directory outside delivery> [--delivery-data-policy preserve|clean]');
}else{
  try{
    const options={};
    for(let i=0;i<args.length;i+=2){
      const key=args[i],value=args[i+1];
      if(!['--delivery','--out','--delivery-data-policy'].includes(key)||Object.hasOwn(options,key)||!value||value.startsWith('--'))
        throw Error('仅支持一次 --delivery、--out 和可选 --delivery-data-policy；必须使用新的导出目录');
      options[key]=value;
    }
    if(!options['--delivery']||!options['--out'])throw Error('必须同时指定 --delivery 和 --out');
    console.log(JSON.stringify(await exportSplitFiles({deliveryDir:options['--delivery'],outputDir:options['--out'],dataPolicy:options['--delivery-data-policy']})));
  }catch(error){
    console.error(error.message);
    console.log(JSON.stringify({status:'FAIL',error:error.message,browserAcceptance:'NOT_RUN'}));
    process.exitCode=1;
  }
}
