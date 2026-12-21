#!/usr/bin/env node
// A new, explicitly synthetic agent-operations example using the native
// dashboard generator and its documented overview structure; not a recovered
// copy of the original seven-page AIG instance.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {collectPreviewSource,previewSourcePaths,comparePreviewPaths} from '../packages/bip-support/lib/template-preview-contract.mjs';
import {validateOriginalPreviewCss,createPreviewCssContract,previewExecutionEnvironment} from '../packages/bip-support/lib/template-preview-precompiled.mjs';
import {sourceInventory} from './refresh-template-lab-previews.mjs';
import {prepareDashboard} from '../packs/bip-web/runtime/bip-tailwind/scripts/dashboard-instance.mjs';

const ROOT=path.resolve(fileURLToPath(new URL('../',import.meta.url)));
const GENERATOR='scripts/refresh-agent-operations-preview.mjs';
const MODEL='scripts/template-lab-agent-operations-model.json';
const MOCK='scripts/template-lab-agent-operations-mock.json';
const OUTPUT='assets/runtime/examples/template-demos/agent-operations';
const CATALOG='assets/runtime/examples/template-demos/dashboard-current';
const BUILDER='packs/bip-web/runtime/bip-tailwind/scripts/build.mjs';
const BASELINE='packages/bip-support/template-baseline.lock.json';
const ENTRY='index.html';
const PAGE_URL='examples/template-demos/agent-operations/'+ENTRY;
const SCHEMA='prototype-builder.agent-operations-preview-source/v1';
const posix=value=>value.split(path.sep).join('/');
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const json=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const write=(file,value)=>fs.writeFileSync(file,JSON.stringify(value,null,2)+'\n');
function filesIn(directory) {
  return fs.readdirSync(directory,{withFileTypes:true}).sort((a,b)=>comparePreviewPaths(a.name,b.name)).flatMap(entry=>{
    const file=path.join(directory,entry.name);
    if(entry.isDirectory())return filesIn(file);
    if(!entry.isFile())throw new Error('Preview member is not a regular file: '+file);
    return [file];
  });
}
function inventory(root) {
  return collectPreviewSource(root,'agent-operations');
}

function routeMap() {
  return {schemaVersion:1,kind:'template-lab-http-aliases',routes:{
    '/examples/template-demos/data-dashboards/catalog.html':'/examples/template-demos/dashboard-current/catalog.html',
    '/examples/template-demos/data-dashboards/index.html':'/examples/template-demos/dashboard-current/catalog.html',
    '/examples/template-demos/data-dashboards/':'/examples/template-demos/dashboard-current/catalog.html',
    '/examples/template-demos/data-dashboards':'/examples/template-demos/dashboard-current/catalog.html'
  }};
}
function catalogHTML() {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>看板模板目录</title>
<style>*{box-sizing:border-box}body{margin:0;background:#f6f7fa;color:#1f2937;font:15px/1.6 system-ui,-apple-system,"PingFang SC",sans-serif}main{max-width:1160px;margin:40px auto;padding:0 24px}h1{font-size:30px;margin:12px 0}header p{color:#64748b}a{color:inherit;text-decoration:none}.back{color:#2563eb}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px;margin:30px 0}.card{border:1px solid #e1e5ed;border-radius:12px;overflow:hidden;background:white;box-shadow:0 4px 20px #1f293708}.card:hover{border-color:#4f7fea}.preview{aspect-ratio:16/9;overflow:hidden;background:white;pointer-events:none}.preview iframe{width:1440px;height:810px;border:0;transform:scale(var(--scale,.36));transform-origin:top left}.copy{padding:20px}.copy h2{font-size:20px;margin:0 0 8px}.copy p{margin:0;color:#64748b}.tag{display:inline-block;font-size:12px;padding:2px 8px;border-radius:20px;background:#eef4ff;color:#2563eb;margin-bottom:10px}@media(max-width:740px){.grid{grid-template-columns:1fr}main{margin:24px auto}}</style></head>
<body><main><a class="back" href="../../../template-lab.html#lab-dashboards">← 返回模板实验室</a><header><h1>看板模板目录</h1><p>选择标准组件或智能体运营分析，查看可操作的完整预览。页面数字均为模拟数据。</p></header><section class="grid">
<a class="card" data-dashboard-template="components" href="../dashboard-components/index.html"><div class="preview"><iframe src="../dashboard-components/index.html" title="标准数据看板缩略预览" loading="lazy" tabindex="-1" aria-hidden="true"></iframe></div><div class="copy"><span class="tag">组件示例</span><h2>标准数据看板</h2><p>指标、9 类图表、表格、热力图与业务组件。</p></div></a>
<a class="card" data-dashboard-template="agent-operations" href="../agent-operations/index.html"><div class="preview"><iframe src="../agent-operations/index.html" title="智能体运营分析缩略预览" loading="lazy" tabindex="-1" aria-hidden="true"></iframe></div><div class="copy"><span class="tag">模拟数据</span><h2>智能体运营分析</h2><p>运营总览、使用与效能、质量与成本，支持部门及智能体筛选。</p></div></a>
</section></main><script>document.querySelectorAll('.preview').forEach(function(box){function fit(){box.style.setProperty('--scale',box.clientWidth/1440)}new ResizeObserver(fit).observe(box);fit()})</script></body></html>\n`;
}
function registerGallery(root) {
  const file=path.join(root,'assets/runtime/template-lab.html');let html=fs.readFileSync(file,'utf8');
  const card='<a class="tpl" data-tpl="agent-operations" href="'+PAGE_URL+'" aria-label="预览智能体运营分析"><div class="tpl-preview real-preview" data-native-width="1440" data-native-height="810"><iframe src="'+PAGE_URL+'" title="智能体运营分析缩略预览" loading="lazy" tabindex="-1" aria-hidden="true"></iframe><span class="hint">点击预览</span></div><div class="tpl-meta"><h3>智能体运营分析</h3><p>用模拟数据查看运营总览、使用效能、质量与成本。</p></div></a>';
  if(!html.includes('id="lab-dashboards"'))html=html.replace('<a class="tpl" data-tpl="dashboard"', '</div>\n    <h3 id="lab-dashboards">数据看板模板</h3>\n    <div class="lab-grid">\n<a class="tpl" data-tpl="dashboard"');
  const pattern=/<a\b[^>]*data-tpl="agent-operations"[^>]*>[\s\S]*?<\/a>/;
  if(pattern.test(html))html=html.replace(pattern,card);
  else html=html.replace(/(<a\b[^>]*data-tpl="dashboard"[^>]*>[\s\S]*?<\/a>)/,'$1\n'+card);
  const registry='  templates["agent-operations"]={title:"智能体运营分析",desc:"用模拟数据查看运营总览、使用效能、质量与成本。",url:"'+PAGE_URL+'"};';
  if(/  templates\["agent-operations"\]=[^\n]+/.test(html))html=html.replace(/  templates\["agent-operations"\]=[^\n]+/,registry);
  else html=html.replace(/(  templates\["dashboard"\]=[^\n]+\n)/,'$1'+registry+'\n');
  html=html.replace(/<a href="examples\/template-demos\/(?:dashboard-components\/index|dashboard-current\/catalog|data-dashboards\/catalog)\.html">[\s\S]*?<\/a>/,'<a href="examples/template-demos/dashboard-current/catalog.html">查看看板模板目录</a>');
  fs.writeFileSync(file,html);
}
export function checkAgentOperations({root=ROOT,output=path.join(root,OUTPUT),gallery=true}={}) {
  const errors=[];let provenance,manifest,preview;
  try{provenance=json(path.join(output,'source-provenance.json'));manifest=json(path.join(output,'delivery-manifest.json'));preview=json(path.join(output,'preview-manifest.json'));}
  catch(error){return {status:'FAIL',errors:['Missing agent operations preview: '+error.message]};}
  const source=inventory(root);
  if(provenance.schemaVersion!==SCHEMA||provenance.source.fingerprint!==source.fingerprint)errors.push('SOURCE_STALE: rebuild agent operations preview');
  if(provenance.origin.originalSevenPageInstanceRecovered!==false||provenance.origin.dataOrigin!=='synthetic')errors.push('Agent example provenance drift');
  if(hash(fs.readFileSync(path.join(output,'delivery-manifest.json')))!==provenance.build.manifestSha256)errors.push('Agent delivery manifest drift');
  if(manifest.inputType!=='template-demo'||manifest.parityStatus!=='NOT_RUN'||JSON.stringify(manifest.templates)!==JSON.stringify(['StandardDashboardTinperTemplate']))errors.push('Unexpected agent preview build contract');
  for(const file of manifest.files||[]) {
    if(path.isAbsolute(file)||file.split(/[\\/]/).includes('..')){errors.push('Unsafe generated member');continue;}
    const full=path.join(output,file);if(!fs.existsSync(full)||hash(fs.readFileSync(full))!==manifest.hashes[file])errors.push('Generated file drift: '+file);
  }
  const declared=new Set();
  if(preview.demo!=='agent-operations'||preview.entry!==OUTPUT+'/'+ENTRY||preview.memberCount!==preview.members.length)errors.push('Agent preview closure contract drift');
  for(const member of preview.members) {
    if(!member.path.startsWith(OUTPUT+'/')||member.path.split(/[\\/]/).includes('..')){errors.push('Unsafe preview member');continue;}
    const relative=member.path.slice(OUTPUT.length+1),full=path.join(output,relative);
    if(declared.has(relative))errors.push('Duplicate preview member');
    declared.add(relative);
    if(!fs.existsSync(full)||fs.statSync(full).size!==member.bytes||hash(fs.readFileSync(full))!==member.sha256)errors.push('Agent closure drift: '+relative);
  }
  for(const file of filesIn(output)){const relative=posix(path.relative(output,file));if(relative!=='preview-manifest.json'&&!declared.has(relative))errors.push('Undeclared preview member: '+relative);}
  if(JSON.stringify(json(path.join(output,'legacy-routes.json')))!==JSON.stringify(routeMap()))errors.push('Agent route map drift');
  if(gallery) {
    const html=fs.readFileSync(path.join(root,'assets/runtime/template-lab.html'),'utf8'),start=html.indexOf('var templates =');
    const registry=vm.runInNewContext(html.slice(start,html.indexOf('var modal =',start))+';templates;',Object.create(null),{timeout:1000});
    const card=html.match(/<a\b[^>]*data-tpl="agent-operations"[^>]*>[\s\S]*?<\/a>/)?.[0]||'';
    if(registry['agent-operations']?.url!==PAGE_URL||!card.includes('href="'+PAGE_URL+'"')||!card.includes('src="'+PAGE_URL+'"'))errors.push('Agent gallery registration drift');
    if(registry.dashboard?.url!=='examples/template-demos/dashboard-components/index.html')errors.push('Standard component preview was replaced');
    for(const file of ['catalog.html','index.html'])if(!fs.existsSync(path.join(root,CATALOG,file))||hash(fs.readFileSync(path.join(root,CATALOG,file)))!==provenance.build.catalogSha256)errors.push('Current dashboard catalog drift: '+file);
  }
  return {status:errors.length?'FAIL':'PASS',sourceFingerprint:source.fingerprint,sourceFiles:source.files.length,generatedFiles:manifest.files.length,errors};
}
function publish(source,destination) {
  if(fs.existsSync(destination)&&json(path.join(destination,'source-provenance.json')).schemaVersion!==SCHEMA)throw new Error('Refusing to replace unowned agent preview');
  fs.mkdirSync(path.dirname(destination),{recursive:true});
  const suffix='.refresh-'+crypto.randomUUID(),stage=destination+suffix,backup=stage+'-previous';fs.cpSync(source,stage,{recursive:true});let moved=false;
  try{if(fs.existsSync(destination)){fs.renameSync(destination,backup);moved=true;}fs.renameSync(stage,destination);}
  catch(error){if(moved&&!fs.existsSync(destination))fs.renameSync(backup,destination);throw error;}
  finally{fs.rmSync(stage,{recursive:true,force:true});}
  if(moved)fs.rmSync(backup,{recursive:true,force:true});
}
export async function refreshAgentOperations({root=ROOT,output}={}) {
  await validateOriginalPreviewCss({root,terminal:'pc'});
  const source=inventory(root),model=json(path.join(root,MODEL)),mock=json(path.join(root,MOCK));
  prepareDashboard(model.dashboard,mock.datasets,model.requiredActions);
  const destination=output?path.resolve(output):path.join(root,OUTPUT);
  if(destination!==path.join(root,OUTPUT)&&(destination===root||destination.startsWith(root+path.sep)))throw new Error('Use agent-operations or an output outside the repository');
  const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'agent-operations-preview-')),stagedRoot=path.join(temporary,'source'),rendered=path.join(temporary,'rendered');
  try {
    for(const relative of previewSourcePaths(source)){const target=path.join(stagedRoot,relative);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(path.join(root,relative),target);}
    if(fs.existsSync(path.join(root,BASELINE)))fs.copyFileSync(path.join(root,BASELINE),path.join(stagedRoot,BASELINE));
    const original='packs/bip-web/runtime/bip-tailwind/templates/StandardDashboardTinperTemplate/model.json',base=json(path.join(root,original));
    write(path.join(stagedRoot,original),{...base,...model,meta:base.meta});
    const cssContract=path.join(temporary,'preview-css-contract.json');write(cssContract,await createPreviewCssContract({root,id:'agent-operations'}));
    const result=spawnSync(process.execPath,[path.join(stagedRoot,BUILDER),'--precompiled-only','true','--preview-css-contract',cssContract,'--template','StandardDashboardTinperTemplate','--frame','workbench','--name','agent-operations','--mock',path.join(stagedRoot,MOCK),'--out',rendered,'--workdir',path.join(temporary,'work')],{cwd:stagedRoot,encoding:'utf8'});
    if(result.status!==0)throw new Error('Official agent preview build failed:\n'+result.stdout+result.stderr);
    if(inventory(root).fingerprint!==source.fingerprint)throw new Error('Agent preview sources changed during build');
    const bytes=fs.readFileSync(path.join(rendered,'delivery-manifest.json')),manifest=JSON.parse(bytes);
    write(path.join(rendered,'legacy-routes.json'),routeMap());
    write(path.join(rendered,'source-provenance.json'),{
      schemaVersion:SCHEMA,kind:'agent-operations-synthetic-example',generatedBy:GENERATOR,
      origin:{nativeTemplate:'StandardDashboardTinperTemplate',upstreamDashboardCommit:'0389f13aae4858024e71c872b654bee62fa88c77',reference:'packs/bip-web/runtime/bip-tailwind/ref/25-data-dashboard.md',basis:'New demo based on the native generator and documented overview structure: 8 KPI, summary, three-series trend, five-stage funnel, departmental heatmap, alerts and Top 5 table.',originalSevenPageInstanceRecovered:false,dataOrigin:'synthetic'},
      source:{...source},input:{model:MODEL,mock:MOCK},
      build:{builder:BUILDER,nodeRuntime:'Node.js >=22',inputType:manifest.inputType,parityStatus:manifest.parityStatus,manifestSha256:hash(bytes),generatedFiles:manifest.files.length,catalogSha256:hash(catalogHTML())}
    });
    const members=filesIn(rendered).map(file=>{const bytes=fs.readFileSync(file),relative=posix(path.relative(rendered,file));return {path:OUTPUT+'/'+relative,bytes:bytes.length,sha256:hash(bytes),role:relative.endsWith('.html')?'page':'demo-owned',refBasis:'official-build'};});
    write(path.join(rendered,'preview-manifest.json'),{schemaVersion:'prototype-builder.skill-preview/v1',kind:'skill-preview',root:'skill',demo:'agent-operations',entry:OUTPUT+'/'+ENTRY,pageCount:1,memberCount:members.length,sourceManifestSha256:hash(bytes),generatedBy:GENERATOR,members});
    const checked=checkAgentOperations({root,output:rendered,gallery:false});if(checked.status!=='PASS')throw new Error(checked.errors.join('\n'));
    publish(rendered,destination);
    if(!output){fs.mkdirSync(path.join(root,CATALOG),{recursive:true});for(const file of ['catalog.html','index.html'])fs.writeFileSync(path.join(root,CATALOG,file),catalogHTML());registerGallery(root);}
    return {...checkAgentOperations({root,output:destination,gallery:!output}),output:destination,execution:previewExecutionEnvironment(root)};
  }finally{fs.rmSync(temporary,{recursive:true,force:true});}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const args=process.argv.slice(2),index=args.indexOf('--out'),output=index<0?undefined:args[index+1];
    if(args.some((arg,i)=>arg!=='--check'&&arg!=='--out'&&args[i-1]!=='--out')||(index>=0&&(!output||output.startsWith('--'))))throw new Error('Usage: node scripts/refresh-agent-operations-preview.mjs [--check] [--out DIRECTORY]');
    const result=args.includes('--check')?checkAgentOperations({output,gallery:!output}):await refreshAgentOperations({output});console.log(JSON.stringify(result,null,2));if(result.status!=='PASS')process.exitCode=1;
  }catch(error){console.error(error.message);process.exitCode=1;}
}
