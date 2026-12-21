import fs from 'node:fs';

// Diagnostics only. This module neither installs dependencies nor changes the
// locked-runtime, local-origin, live-export or browser-navigation requirements.
export function diagramEnvironmentRecovery(){
 const lockPath='assets/runtime/diagram/upstream.lock.json';
 let lock;
 try{lock=JSON.parse(fs.readFileSync(new URL('../../../'+lockPath,import.meta.url),'utf8'));}
 catch(error){lock={readError:error.message};}
 return {
  code:'CONTROLLED_DIAGRAM_ENVIRONMENT_REQUIRED',
  summary:'可点击流程图导航尚未交付。请配置本机画布 DRAWIO_BASE_URL 和与包内 upstream.lock 完全匹配的 PROTOTYPE_BUILDER_DIAGRAM_RUNTIME，或使用已登记配置；旧安装不匹配时，在全新专用目录执行 scripts/diagram.mjs prepare-local --online，再运行 doctor --check-editor。',
  requiredEnvironment:[
   {name:'DRAWIO_BASE_URL',meaning:'本机编辑器根 URL，必须可达且使用 localhost / 127.0.0.1 / ::1；公共站点不满足受控导出要求。'},
   {name:'PROTOTYPE_BUILDER_DIAGRAM_RUNTIME',aliases:['BIP_PROTOTYPE_BUILDER_DIAGRAM_RUNTIME','YONDESIGN_DIAGRAM_RUNTIME'],meaning:'锁定绘图运行时目录，包含 package.json、入口、身份文件和自身 MCP SDK。'},
   {name:'PROTOTYPE_BUILDER_DIAGRAM_CONFIG',meaning:'可选：指向由正式本机资源准备流程登记的配置文件。'}
  ],
  lock:{path:lockPath,package:lock.mcpPackage,version:lock.mcpVersion,upstreamCommit:lock.commit,patches:lock.patches,
   match:'包名、版本、上游 commit 和每个 patch 摘要均须匹配；相同版本号本身不充分。',...(lock.readError?{readError:lock.readError}:{})},
  commands:[
   {argv:['node','scripts/diagram.mjs','prepare-local','--online','--project','<全新专用项目目录>'],network:'EXPLICIT_ONLINE_PREPARATION'},
   {argv:['node','scripts/diagram.mjs','doctor','--project','<专用项目目录>','--check-editor'],network:'LOCAL_LOOPBACK_CHECK'}
  ],
  existingInstallation:'保留旧安装。已有配置不能仅通过 --out 覆盖；使用全新专用项目，或按 migrate-local 的显式配置摘要要求迁移。',
  verification:'doctor 只证明其已执行的检查；当前源修订仍须现场导出并通过节点导航浏览器门禁。配好本地资源后成功不等于开箱成功。',
  distribution:'这些资源在本机独立准备，仍需系统 Chrome / Edge；第三方编辑器未经许可审查不能加入发行 ZIP。'
 };
}
