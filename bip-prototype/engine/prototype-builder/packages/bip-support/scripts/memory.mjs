#!/usr/bin/env node
// RunStore 接入与旧兼容入口分开，旧数据和命令继续保留。
if (['sync', 'status', 'read'].includes(process.argv[2])) {
  try {
    const { runMemoryRuntime } = await import('../lib/memory-runtime.mjs');
    const data = runMemoryRuntime(process.argv[2], process.argv.slice(3));
    console.log(JSON.stringify({ ok: data.complete !== false, data }, null, 2));
    process.exit(data.complete === false ? 1 : 0);
  } catch (error) {
    console.error(JSON.stringify({ ok: false, code: error.code ?? 'MEMORY_RUNTIME_FAILED', message: error.message }));
    process.exit(1);
  }
}
import fs from'node:fs/promises';import path from'node:path';import{register,record,build,query,lint,promote,prune,invalidations}from'./memory/store.mjs';
const [command,...args]=process.argv.slice(2),options={};for(let i=0;i<args.length;i+=2){if(!args[i].startsWith('--')||!args[i+1])throw Error('Use --key value');const key=args[i].slice(2);if(Object.hasOwn(options,key))throw Error('Duplicate option --'+key);options[key]=args[i+1];}const flags={register:['root','source','title','kind','tags','note'],record:['root','run'],build:['root','migrate-views'],query:['root','text','mode','type','hops'],lint:['root'],promote:['root','issue','review'],prune:['root','rule','stale-all']};if(!flags[command]||Object.keys(options).some(key=>!flags[command].includes(key)))throw Error('Unknown command/option');if(!options.root)throw Error('--root <project directory> is required; memory must belong to the project');const root=path.resolve(options.root);let result;
switch(command){case'register':result=await register(root,{file:options.source,title:options.title,kind:options.kind,tags:options.tags?.split(',')||[],note:options.note||''});break;case'record':result=await record(root,JSON.parse(await fs.readFile(options.run,'utf8')));break;case'build':if(options['migrate-views']!==undefined&&!['true','false'].includes(options['migrate-views']))throw Error('--migrate-views must be true or false');result=await build(root,{migrateViews:options['migrate-views']==='true'});break;case'query':result=await query(root,{text:options.text,mode:options.mode,type:options.type,hops:Number(options.hops??1)});break;case'lint':result=await lint(root);break;case'promote':result=await promote(root,options.issue,JSON.parse(await fs.readFile(options.review,'utf8')));break;case'prune':result=await prune(root,{rule:options.rule||null,staleAll:options['stale-all']==='true'});break;
case'invalidate':result=await invalidations(root);break;default:throw Error('Commands: register, record, build, query, lint, invalidate, promote, prune');}console.log(JSON.stringify(result,null,2));if(result.status==='FAIL')process.exitCode=1;
