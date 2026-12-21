#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkpoint, importDiagram, loadRevision } from './store.mjs';
import { doctor } from './doctor.mjs';
import { recordExport } from './export-store.mjs';
import { packageDesign } from './package.mjs';
import { resolveNavigation } from './navigation.mjs';
import { fileInfo, readJson, requireValue } from './common.mjs';
import { verifyExport, verifyHandoff, verifySourceRevision } from './verify.mjs';
import { prepareRuntime } from './runtime.mjs';
import {prepareLocal} from './prepare-local.mjs';
import { runBridge } from './bridge-server.mjs';
import {installLocalResources,resolveLocalResources,startLocalEditor,migrateLocalResources} from '../../../../packages/bip-support/lib/diagram-local-resources.mjs';
import {verifyLockedRuntime} from '../../../../packages/bip-support/lib/diagram-navigation-delivery.mjs';

const args = process.argv.slice(2);
const command = args.shift();
const options = {};
const flags = new Set();
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  requireValue(arg.startsWith('--'), `unknown argument ${arg}`);
  if (['--include-source', '--check-editor', '--user', '--online'].includes(arg)) { flags.add(arg); continue; }
  const value = args[++i];
  requireValue(value && !value.startsWith('--'), `missing value for ${arg}`);
  options[arg.slice(2)] = value;
}
const required = (...names) => { for (const name of names) requireValue(options[name], `--${name} is required`); };
const output = value => console.log(JSON.stringify(value, null, 2));
const loadMetadata = async file => file ? readJson(path.resolve(file)) : null;
const loadPrototypes = async file => file ? readJson(path.resolve(file)) : [];

import {diagramEnvironmentRecovery} from '../../../../packages/bip-support/lib/diagram-environment-guidance.mjs';

async function run() {
  if (command === 'prepare-local') {
    output(await prepareLocal({project:options.project,user:flags.has('--user'),destination:options.out,online:flags.has('--online')}));return;
  }
  if (command === 'install-local') {
    required('bundle');const check=await verifyLockedRuntime(path.join(path.resolve(options.bundle),'runtime'),{loadSdk:false});requireValue(check.ok,check.reason||'锁定运行时不可用');output(await installLocalResources({bundle:options.bundle,destination:options.out,project:options.project,user:flags.has('--user')}));return;
  }
  if (command === 'migrate-local') {
    required('bundle','project','out','expected-config-sha256'); output(await migrateLocalResources({bundle:options.bundle,project:options.project,destination:options.out,expectedConfigSha256:options['expected-config-sha256']}));return;
  }
  if (command === 'prepare-runtime') {
    required('source', 'out'); output(await prepareRuntime({ source: options.source, out: options.out })); return;
  }
  if (command === 'serve-mcp') {
    required('project', 'runtime'); await runBridge({ project: options.project, runtime: options.runtime, drawioBaseUrl: options['drawio-base-url'] || process.env.DRAWIO_BASE_URL }); return;
  }
  if (command === 'doctor') {
    required('project');
    const explicitRuntime=options.runtime||process.env.PROTOTYPE_BUILDER_DIAGRAM_RUNTIME||process.env.BIP_PROTOTYPE_BUILDER_DIAGRAM_RUNTIME||process.env.YONDESIGN_DIAGRAM_RUNTIME,explicitEditor=options['drawio-base-url']||process.env.DRAWIO_BASE_URL;let local,server;
    try{if(!explicitRuntime||!explicitEditor)local=await resolveLocalResources(options.project);if(local&&!explicitEditor&&flags.has('--check-editor'))server=await startLocalEditor(local.editor);
      const report=await doctor({project:options.project,runtime:explicitRuntime||local?.runtime,drawioBaseUrl:explicitEditor||server?.url,checkEditor:flags.has('--check-editor')});
      if(local&&!explicitEditor&&!server){const check=report.checks.find(x=>x.name==='drawio-editor');if(check){check.status='CONFIGURED';check.note='已登记本机资源；本次未启动画布，不证明初始化或导出成功';}report.status=report.checks.some(x=>x.status==='FAIL')?'FAIL':report.checks.some(x=>x.status==='NOT_CONFIGURED')?'BLOCKED':'PASS';}
      if(local)report.localResources={configuration:local.configuration,sourceAuthentication:'UNVERIFIED'};if(report.status==='PASS')delete report.recovery;output(report);process.exitCode=report.status==='FAIL'?1:report.status==='BLOCKED'?2:0;
    }catch(error){output({status:'FAIL',statusScope:'本机资源配置解析；未执行导航交付',checks:[{name:'local-resources',status:'FAIL',message:error.message}],recovery:diagramEnvironmentRecovery()});process.exitCode=1;}finally{await server?.close();}return;
  }
  if (command === 'checkpoint') {
    required('project', 'id', 'xml', 'metadata');
    output(await checkpoint({ project: options.project, diagramId: options.id, baseRevision: options.parent || null, metadataVersion: Number(options['metadata-version'] || 1), xml: await fs.readFile(path.resolve(options.xml), 'utf8'), metadata: await loadMetadata(options.metadata), retention: options.retention || 'private', message: options.message || '' })); return;
  }
  if (command === 'import') {
    required('project', 'id', 'file', 'metadata');
    output(await importDiagram({ project: options.project, diagramId: options.id, file: options.file, baseRevision: options.parent || null, metadata: await loadMetadata(options.metadata), retention: options.retention || 'private', message: options.message || 'external import' })); return;
  }
  if (command === 'record-export') {
    required('project', 'id', 'revision', 'pages');
    const pages = await readJson(path.resolve(options.pages));
    output(await recordExport({ project: options.project, diagramId: options.id, sourceRevision: options.revision, pages, editorIdentity: options.editor || 'unknown', renderConfig: options.config ? await readJson(path.resolve(options.config)) : {} })); return;
  }
  if (command === 'resolve') {
    required('project', 'id', 'revision', 'export', 'prototypes');
    const source = await loadRevision(options.project, options.id, options.revision);
    const exportManifestFile = path.resolve(options.export, 'export-manifest.json');
    const result = await resolveNavigation({ project: options.project, diagramId: options.id, sourceRevision: options.revision, sourceManifestSha256: source.manifestSha256, bindings: source.bindings, exportManifestSha256: (await fileInfo(exportManifestFile)).sha256, prototypes: await loadPrototypes(options.prototypes) });
    output(result.navigation); return;
  }
  if (command === 'verify') {
    required('type', 'root');
    const fn = { source: verifySourceRevision, export: verifyExport, handoff: verifyHandoff }[options.type];
    requireValue(fn, '--type must be source, export, or handoff');
    const report = await fn(path.resolve(options.root));
    if (options.out) await fs.writeFile(path.resolve(options.out), JSON.stringify(report, null, 2) + '\n');
    output(report); process.exitCode = report.status === 'PASS' ? 0 : 1; return;
  }
  if (command === 'package') {
    required('project', 'id', 'revision', 'export', 'out');
    output(await packageDesign({ project: options.project, diagramId: options.id, sourceRevision: options.revision, exportRoot: path.resolve(options.export), prototypes: await loadPrototypes(options.prototypes), out: options.out, includeSource: flags.has('--include-source'), browserGate: true })); return;
  }
  if (command === '--help' || command === 'help' || !command) {
    console.log('prepare-local --online (--project <目录>|--user) [--out <新目录>]\ninstall-local --bundle <本地依赖目录> (--project <目录>|--user) [--out <新目录>]\nmigrate-local --bundle <本地依赖目录> --project <项目> --out <新目录> --expected-config-sha256 <原配置摘要>\nprepare-runtime --source <pinned-checkout> --out <new-dir>\ndoctor --project <dir> [--runtime <dir>] [--drawio-base-url <url>] [--check-editor]\nserve-mcp --project <dir> --runtime <dir> [--drawio-base-url <url>]\ncheckpoint --project <dir> --id <id> --xml <file> --metadata <json> [--parent <rev>] [--retention private|no-retain]\nimport --project <dir> --id <id> --file <file> --metadata <json> [--parent <rev>]\nrecord-export --project <dir> --id <id> --revision <rev> --pages <json>\nresolve --project <dir> --id <id> --revision <rev> --export <dir> --prototypes <json>\nverify --type source|export|handoff --root <dir>\npackage --project <dir> --id <id> --revision <rev> --export <dir> [--prototypes <json>] --out <new-dir> [--include-source]'); return;
  }
  throw new Error(`Unknown diagram command: ${command}`);
}

if (process.argv[1] && await fs.realpath(fileURLToPath(import.meta.url)) === await fs.realpath(path.resolve(process.argv[1]))) await run();
