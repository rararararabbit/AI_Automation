// 将当前源修订从本机编辑器导出，核对图稿身份和节点绑定，再以浏览器门禁验证导航组合包。
// 生成选择来自已解析的 decision；缺少编辑器、锁定运行时或浏览器时如实报告未交付。
import {diagramEnvironmentRecovery} from './diagram-environment-guidance.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { loadRevision } from './diagram-runtime/store.mjs';
import { compareGraphIdentity, GRAPH_IDENTITY_LIMITS } from './diagram-graph-identity.mjs';
import { PRODUCT_STATE_DIR } from '../../core/src/product-identity.mjs';
import { readJson, fileInfo } from '../../../assets/runtime/scripts/diagram/common.mjs';
import { recordExport } from '../../../assets/runtime/scripts/diagram/export-store.mjs';
import { packageDesign } from '../../../assets/runtime/scripts/diagram/package.mjs';
import { verifyHandoff } from '../../../assets/runtime/scripts/diagram/verify.mjs';
import { engineStatus, launchBrowser } from '../browser/engine.mjs';
import {resolveLocalResources,startLocalEditor} from './diagram-local-resources.mjs';

// 技能侧锁定基线所在（assets/runtime/diagram/upstream.lock.json）。
const runtimeRoot = fileURLToPath(new URL('../../../assets/runtime/', import.meta.url));
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

async function reachableEditor(baseUrl) {
  if (!baseUrl || !String(baseUrl).trim()) return { ok: false, reason: '未配置绘图编辑器画布（环境变量 DRAWIO_BASE_URL）：没有本机画布就不能声称导出来自受控编辑器' };
  let parsed;
  try { parsed = new URL(String(baseUrl)); }
  catch { return { ok: false, reason: 'DRAWIO_BASE_URL 不是合法 URL：' + JSON.stringify(String(baseUrl)) }; }
  if (!['http:', 'https:'].includes(parsed.protocol)) return { ok: false, reason: 'DRAWIO_BASE_URL 必须是 http(s) 地址：' + parsed.href };
  if (!LOCAL_HOSTS.has(parsed.hostname)) return { ok: false, reason: '绘图编辑器必须是本机地址（127.0.0.1/localhost），不允许把图稿送往公共站点：' + parsed.hostname };
  const editorBase = parsed.href.endsWith('/') ? parsed.href : parsed.href + '/';
  try {
    const response = await fetch(editorBase, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(4000) });
    if (!response.ok) return { ok: false, reason: '绘图编辑器画布不可达（HTTP ' + response.status + '）：' + editorBase + '（必须指向 drawio 编辑器根目录）' };
    // 必须把完整编辑器根路径交给运行时：宿主页直接用 DRAWIO_BASE_URL 拼 iframe src，
    // 只给 origin 会让 iframe 落到静态目录列表页，编辑器永不 init、barrier 必然超时。
    return { ok: true, editor: editorBase, origin: parsed.origin };
  } catch (error) { return { ok: false, reason: '绘图编辑器画布不可达：' + editorBase + '（' + String(error?.message ?? error).slice(0, 140) + '）' }; }
}

export async function verifyLockedRuntime(runtimeDirectory, { loadSdk = true } = {}) {
  if (!runtimeDirectory || !String(runtimeDirectory).trim()) return { ok: false, reason: '未配置锁定绘图运行时（环境变量 PROTOTYPE_BUILDER_DIAGRAM_RUNTIME；兼容旧名 BIP_PROTOTYPE_BUILDER_DIAGRAM_RUNTIME、YONDESIGN_DIAGRAM_RUNTIME）：没有锁定运行时就不能执行受控导出' };
  const root = path.resolve(String(runtimeDirectory));
  let pkg;
  try { pkg = await readJson(path.join(root, 'package.json')); }
  catch (error) { return { ok: false, reason: '锁定运行时目录缺 package.json：' + root + '（' + String(error?.message ?? error).slice(0, 120) + '）' }; }
  let lock;
  try { lock = await readJson(path.join(runtimeRoot, 'diagram', 'upstream.lock.json')); }
  catch (error) { return { ok: false, reason: '技能侧 upstream.lock.json 读取失败：' + String(error?.message ?? error).slice(0, 120) }; }
  if (pkg.name !== lock.mcpPackage || pkg.version !== lock.mcpVersion) return { ok: false, reason: '运行时与锁定版本不符：盘上 ' + pkg.name + '@' + pkg.version + '，锁定要求 ' + lock.mcpPackage + '@' + lock.mcpVersion };
  const entry = path.join(root, pkg.main || 'dist/index.js');
  try { await fs.access(entry); } catch { return { ok: false, reason: '锁定运行时入口缺失：' + entry }; }
  let identity;
  try { identity = await readJson(path.join(root, 'yondesign-diagram-runtime.json')); }
  catch { return { ok: false, reason: '锁定运行时身份文件缺失（yondesign-diagram-runtime.json）：' + root }; }
  let expectedPatches;
  try {
    expectedPatches = Object.fromEntries(await Promise.all(lock.patches.map(async relative => [path.basename(relative), (await fileInfo(path.join(runtimeRoot, 'diagram', relative))).sha256])));
  } catch (error) { return { ok: false, reason: '技能侧锁定 patch 摘要计算失败：' + String(error?.message ?? error).slice(0, 120) }; }
  if (identity.upstreamCommit !== lock.commit || JSON.stringify(identity.patches) !== JSON.stringify(expectedPatches)) {
    return { ok: false, reason: '运行时身份与 upstream.lock 不符（上游 commit 或 patch 集不一致）：不允许用未锁定的运行时交付导航' };
  }
  let sdk;
  try { const req=createRequire(path.join(root,'package.json')),resolved=req.resolve('@modelcontextprotocol/sdk/client/index.js'),real=await fs.realpath(resolved),realRoot=await fs.realpath(root);if(real!==realRoot&&!real.startsWith(realRoot+path.sep))throw Error('MCP SDK 路径超出运行时目录');if(loadSdk)sdk=req('@modelcontextprotocol/sdk/client/index.js'); }
  catch (error) { return { ok: false, reason: '运行时未自带可用 MCP SDK（@modelcontextprotocol/sdk）：' + String(error?.message ?? error).slice(0, 140) }; }
  return { ok: true, runtime: root, entry, sdk, identity: { upstreamCommit: identity.upstreamCommit, mcpPackage: lock.mcpPackage, mcpVersion: lock.mcpVersion, sourceAuthentication: 'SELF_REPORTED_NOT_AUTHENTICATED' } };
}

export async function installDiagramOriginPolicy(context,origins){
 const allowedOrigins=new Set(origins),networkObservation={scope:'Playwright HTTP/WebSocket 路由；仅允许本次画布与会话 origin，不等于操作系统级断网',blockedCount:0,blocked:[],omitted:0};
 function recordBlocked(kind,raw){networkObservation.blockedCount++;let parsed;try{parsed=new URL(raw);}catch{}const item={kind,protocol:parsed?.protocol||'INVALID',host:parsed?.host||''};if(networkObservation.blocked.length<500)networkObservation.blocked.push(item);else networkObservation.omitted++;}
 await context.route('**/*',async route=>{const request=route.request();let permitted=false;try{permitted=allowedOrigins.has(new URL(request.url()).origin);}catch{}if(!permitted){recordBlocked('HTTP',request.url());return route.abort();}try{const response=await route.fetch({maxRedirects:0});if(response.status()>=300&&response.status()<400){let target=request.url();try{target=new URL(response.headers().location||'',request.url()).href;}catch{}recordBlocked('REDIRECT',target);return route.abort();}return route.fulfill({response});}catch{recordBlocked('FETCH_ERROR',request.url());return route.abort();}});
 if(typeof context.routeWebSocket!=='function')throw Error('浏览器引擎不支持 WebSocket 请求隔离，无法执行本地导出');
 await context.routeWebSocket('**/*',socket=>{let permitted=false;try{const u=new URL(socket.url());u.protocol=u.protocol==='wss:'?'https:':'http:';permitted=allowedOrigins.has(u.origin);}catch{}if(permitted)socket.connectToServer();else{recordBlocked('WEBSOCKET',socket.url());socket.close({code:1008,reason:'Only the editor and session origins are allowed'});}});
 return networkObservation;
}

function notDelivered(requestedBy, missing, extra = {}) {
  return { status: 'NOT_DELIVERED', reason: '导航组合包未交付——' + missing.join('；'), requestedBy, ...extra };
}

function cellIdsOf(xml) {
  return new Set([...String(xml).matchAll(/<mxCell\s[^>]*?\bid="([^"]+)"/g)].map(match => match[1]));
}

function observedEditorIdentity({ editor, runtime, liveExport }) {
  return [String(editor.editor), 'locked-runtime ' + runtime.identity.mcpPackage + '@' + runtime.identity.mcpVersion,
    'upstream ' + String(runtime.identity.upstreamCommit).slice(0, 12), 'session ' + (liveExport?.sessionId ?? 'unknown')].join(' via ').slice(0, 200);
}


// 返回 { exports: [{ pageId, pageName, file }] }；任何一步失败都抛出带明确原因的 Error，
// 由调用方转成 NOT_DELIVERED（本函数不伪造、不降级、不回退到盘上文件）。
async function exportLiveFromSourceRevision({ editor, runtime, source, bindings, stagingRoot }) {
  const { Client } = runtime.sdk;
  const { StdioClientTransport } = createRequire(path.join(runtime.runtime, 'package.json'))('@modelcontextprotocol/sdk/client/stdio.js');
  const client = new Client({ name: 'bip-navigation-delivery', version: '1' });
  let browser = null;
  let context = null;
  let networkObservation = null;
  try {
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: [runtime.entry],
      // YONDESIGN_DIAGRAM_AUTO_OPEN=0 由锁定运行时（补丁 yondesign-mcp-no-auto-open-v1）消费：
      // 系统默认浏览器不归本环节管、也无法拦截与关闭，图稿页只允许在下面的 Playwright 上下文里渲染。
      env: { ...process.env, DRAWIO_BASE_URL: editor.editor, YONDESIGN_DIAGRAM_AUTO_OPEN: '0' },
      stderr: 'pipe',
    }));
    const started = await client.callTool({ name: 'start_session', arguments: {} });
    const text = (started.content ?? []).map(item => item.text || '').join('\n');
    const url = text.match(/Browser URL:\s*(https?:\/\/[^\s]+)/)?.[1];
    if (!url) throw new Error('锁定运行时会话启动失败（未取得编辑器宿主页 URL）：' + text.slice(0, 200));
    const sessionHost = new URL(url).hostname;
    if (!LOCAL_HOSTS.has(sessionHost)) throw new Error('编辑器会话地址不在本机（' + sessionHost + '）：图稿不允许离开本机，拒绝继续');
    const status = engineStatus();
    if (!status.ok) throw new Error('浏览器引擎不可用（' + status.reason + '）：' + String(status.guidance || '').split('\n')[0].slice(0, 160));
    try { ({ browser } = await launchBrowser(status)); }
    catch (error) { throw new Error('浏览器引擎启动失败：' + String(error?.message ?? error).slice(0, 200)); }
    context = await browser.newContext({serviceWorkers:'block'});
    networkObservation=await installDiagramOriginPolicy(context,[new URL(editor.editor).origin,new URL(url).origin]);
    const page = await context.newPage();
    await page.goto(url);
    // 宿主页以 <iframe id="drawio" src="${DRAWIO_BASE_URL}/?embed=1&proto=json…"> 直嵌编辑器；
    // 等它出现、且 src 与受控画布同源（运行时若被改指向其他地址，这里直接拒绝）。
    await page.waitForSelector('#drawio', { timeout: 30000 });
    const iframeSrc = await page.getAttribute('#drawio', 'src');
    const editorPath = new URL(editor.editor).pathname;
    if (!iframeSrc || new URL(iframeSrc).origin !== new URL(editor.editor).origin || !new URL(iframeSrc).pathname.startsWith(editorPath)) {
      throw new Error('宿主页编辑器 iframe 指向不受控地址或不在受控编辑器根（' + String(iframeSrc).slice(0, 120) + '，受控画布 ' + editor.editor + '）：拒绝在非受控画布上导出');
    }
    await page.waitForFunction(() => { const frame = document.querySelector('#drawio'); return !!frame && !!frame.src; }, null, { timeout: 15000 });
    await page.waitForTimeout(15000);
    // 1) 载入当前源修订（字节来自 SHA 校验过的 revision 目录，不是任何用户手填文件）。
    const revisionXml = source.loaded.xml;
    if (typeof revisionXml !== 'string' || !revisionXml.includes('<mxfile')) throw new Error('源修订 diagram.drawio 不是有效 mxfile（拒绝空图或非图文件）');
    const created = await client.callTool({ name: 'create_new_diagram', arguments: { xml: revisionXml } });
    if (created.isError) throw new Error('载入源修订失败：' + (created.content ?? []).map(item => item.text || '').join(' ').slice(0, 220));
    await page.waitForTimeout(4000);
    // 等编辑器把刚载入的源修订 autosave 回推（/api/state.xml 覆盖全部业务 cell）后再发 barrier：
    // 否则 autosave 触发的 SVG export 会与 barrier 的 XML export 抢编辑器响应，导致 barrier 超时。
    const expectedCells = [...cellIdsOf(revisionXml)].filter(cellId => cellId !== '0' && cellId !== '1');
    try {
      await page.waitForFunction(async cells => {
        const state = await fetch('/api/state?sessionId=' + encodeURIComponent(new URL(location.href).searchParams.get('mcp'))).then(response => response.json());
        return !!state.xml && cells.every(cellId => state.xml.includes('id="' + cellId + '"'));
      }, expectedCells, { timeout: 25000, polling: 500 });
    } catch { /* 未落定也继续：下面的 barrier 往返核验会给出明确的失败原因，不会静默放行 */ }
    // 2) 载图往返核验：begin_write 锁定输入并回读编辑器 XML（失败时服务端自动释放 barrier，可有限重试）。
    let begun = null;
    let barrierRequestId = null;
    for (let attempt = 1; attempt <= 3 && !begun; attempt++) {
      const requestId = 'nav-delivery-' + crypto.randomBytes(4).toString('hex');
      const begunPromise = client.callTool({ name: 'yondesign_begin_write', arguments: { request_id: requestId } });
      await page.waitForTimeout(3500);
      const result = await begunPromise;
      if (!result.isError && result.structuredContent?.synced === true) { begun = result; barrierRequestId = requestId; break; }
      await client.callTool({ name: 'yondesign_end_write', arguments: { request_id: requestId } }).catch(() => {});
      if (attempt === 3) throw new Error('编辑器同步（begin_write）连续 3 次未获确认：' + (result.content ?? []).map(item => item.text || '').join(' ').slice(0, 220));
      await page.waitForTimeout(2500);
    }
    const roundTrip = String(begun.structuredContent?.xml ?? '');
    if (!roundTrip) throw new Error('来源身份核验失败：编辑器没有回读任何 XML——没有往返内容，就无从证明画布上是当前修订');
    // 身份核验比的是页集合与每页 cell 的 parent/source/target/edge/vertex/label/style：
    // 只比 cell id 会放过同 id 改文案、改连线端点、改样式的旧图，也看不见多出的节点与丢掉的整页。
    const identity = compareGraphIdentity(revisionXml, roundTrip);
    if (!identity.equal) throw new Error('来源身份核验失败：编辑器载图与源修订不一致（'
      + (identity.reasons ?? []).slice(0, 4).join('；') + '）——拒绝把非当前修订的渲染冒充当前导出'
      + '；本核验不查几何（geometry=' + identity.limits.geometry + '），也不宣称字节等价（' + identity.limits.bytes + '）');
    const identityChecked = identity.checked;
    await client.callTool({ name: 'yondesign_end_write', arguments: { request_id: barrierRequestId } }).catch(() => {});
    // 3) 逐页现场导出（page_id 选择页，保证页归属由图自身决定而非文件名约定）。
    const exports = [];
    for (const page of bindings) {
      const file = path.join(stagingRoot, page.pageId + '.svg');
      const exported = await client.callTool({ name: 'export_diagram', arguments: { path: file, format: 'svg', page_id: page.pageId } });
      if (exported.isError) throw new Error('页面 ' + page.pageId + ' 现场导出失败：' + (exported.content ?? []).map(item => item.text || '').join(' ').slice(0, 220));
      const svg = await fs.readFile(file, 'utf8');
      if (!/<svg[\s>]/i.test(svg)) throw new Error('页面 ' + page.pageId + ' 现场导出结果不是 SVG 文档');
      const missingBindingCells = page.cellIds.filter(cellId => !new RegExp('data-cell-id\\s*=\\s*["\']' + cellId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '["\']').test(svg));
      if (missingBindingCells.length) throw new Error('来源身份核验失败：页面 ' + page.pageId + ' 的导出 SVG 缺少绑定 cell（' + missingBindingCells.join(', ') + '）——导出与源修订绑定不归属，拒绝打包');
      exports.push({ pageId: page.pageId, pageName: page.pageName, file });
    }
    return { exports, sessionId: new URL(url).searchParams.get('mcp') ?? null, identity: identityChecked, networkObservation };
  } catch(error) {
    if(networkObservation && error && typeof error==='object')error.networkObservation=networkObservation;
    throw error;
  } finally {
    await context?.close().catch(() => {});
    await browser?.close().catch(() => {});
    await client.close().catch(() => {});
  }
}

// 触发只看解析后的图选择（decision），不再二次读 plan.choice：
// CLI --business-flow-diagram generate 与"同修订隐式沿用已记录的 generate"这两条来路，
// 计划里都可能根本没有 businessFlowDiagram 字段——二次读计划会把它们静默判成 NOT_REQUESTED。
async function executeNavigationDeliveryWithResources({ decision, project, diagramId, sourceRevision, destination },resources={}) {
  const decisionChoice = decision?.choice ?? null;
  if (decisionChoice !== 'generate') {
    return { status: 'NOT_REQUESTED', reason: '本次图选择不是 generate（decision.choice=' + JSON.stringify(decisionChoice) + '）：不进入导航交付环节，源图 checkpoint 状态保持原义',
      requestedBy: 'decision.choice=' + JSON.stringify(decisionChoice) + (decision?.source ? ' via ' + decision.source : '') };
  }
  const requestedBy = 'decision.choice=generate via ' + String(decision?.source ?? '?')
    + (decision?.decidedVia ? '／判定 ' + decision.decidedVia : '') + '（导航交付随 generate 自动执行，无需手填导出文件）';
  // 三个前提并行核验：画布、锁定运行时、源修订（含绑定）。
  const [editor, runtime, source] = await Promise.all([
    reachableEditor(resources.editorUrl || process.env.DRAWIO_BASE_URL),
    verifyLockedRuntime(resources.runtimeDirectory || (process.env.PROTOTYPE_BUILDER_DIAGRAM_RUNTIME ?? process.env.BIP_PROTOTYPE_BUILDER_DIAGRAM_RUNTIME) || process.env.YONDESIGN_DIAGRAM_RUNTIME),
    (async () => {
      try { return { ok: true, loaded: await loadRevision(project, diagramId, sourceRevision) }; }
      catch (error) { return { ok: false, reason: '源修订读取失败：' + String(error?.message ?? error).slice(0, 160) }; }
    })(),
  ]);
  const missing = [];
  if (!editor.ok) missing.push('画布（' + editor.reason + '）');
  if (!runtime.ok) missing.push('锁定运行时（' + runtime.reason + '）');
  if (!source.ok) missing.push('源修订（' + source.reason + '）');
  if (missing.length) return notDelivered(requestedBy, missing, { missing: { editor: editor.ok ? editor.editor : null, runtime: runtime.ok ? runtime.runtime : null }, ...(!editor.ok||!runtime.ok?{recovery:diagramEnvironmentRecovery()}:{} ) });
  // Export every source page, including pages whose nodes have no page targets.
  const nodes = source.loaded.bindings?.nodes ?? [];
  if (!nodes.length) return notDelivered(requestedBy, ['源修订绑定（bindings.json 无任何节点，没有可导航的图节点）'], { missing: { editor: editor.editor, runtime: runtime.runtime } });
  const pages = (source.loaded.graph?.pages || []).map(page => ({
    pageId: page.id,
    pageName: page.name || page.id,
    cellIds: nodes.filter(node => node.pageId === page.id).map(node => node.cellId),
  }));
  // 现场导出：从当前不可变 sourceRevision 经锁定编辑器产出（见 exportLiveFromSourceRevision）。
  const stagingRoot = path.join(path.resolve(project), PRODUCT_STATE_DIR, 'navigation-exports', 'live-' + crypto.randomBytes(4).toString('hex'));
  await fs.mkdir(stagingRoot, { recursive: true });
  let liveExport;
  try {
    liveExport = await exportLiveFromSourceRevision({ editor, runtime, source, bindings: pages, stagingRoot });
  } catch (error) {
    await fs.rm(stagingRoot, { recursive: true, force: true }).catch(() => {});
    return notDelivered(requestedBy, ['现场真实导出（' + String(error?.message ?? error).slice(0, 300) + '）'], { missing: { editor: editor.editor, runtime: runtime.runtime }, ...(error?.networkObservation?{networkObservation:error.networkObservation}:{}) });
  }
  // 导出登记：现场产出的字节 SHA 钉进 export-manifest 并绑定 sourceRevision（之后字节一变即核验失败）。
  let exported;
  try {
    exported = await recordExport({
      project, diagramId, sourceRevision,
      pages: liveExport.exports.map(entry => ({ pageId: entry.pageId, pageName: entry.pageName, file: entry.file })),
      // 身份串只允许来自观测：编辑器地址＋锁定运行时包名版本＋上游 commit＋本次会话 id；
      editorIdentity: observedEditorIdentity({ editor, runtime, liveExport }),
    });
  } catch (error) {
    await fs.rm(stagingRoot, { recursive: true, force: true }).catch(() => {});
    return notDelivered(requestedBy, ['导出登记（' + String(error?.message ?? error).slice(0, 200) + '）'], { missing: { editor: editor.editor, runtime: runtime.runtime } });
  }
  await fs.rm(stagingRoot, { recursive: true, force: true }).catch(() => {});
  // 组合包：真实原型 + 现场导出 SVG（保留绑定 cell）+ navigation 壳 + 三层核验报告；浏览器门禁强制开启。
  const out = path.resolve(path.dirname(destination), path.basename(destination) + '-business-flow');
  // packageDesign 的原型核验要求 sourceDir 落在项目目录内（safeRelative 拒绝 ../ 逃逸），
  // 而交付目录允许在项目外；这里先把已发布交付包原样快照进项目状态目录（逐文件 SHA 不变），
  // 组合核验完成后即清理——快照只是组合输入，不是第二份长期交付。
  const stageRoot = path.join(path.resolve(project), PRODUCT_STATE_DIR, 'navigation-staging', 'stage-' + crypto.randomBytes(4).toString('hex'));
  try {
    const entries = await fs.readdir(out);
    if (entries.length) throw new Error('输出目录已存在且非空（拒绝覆盖既有组合包）：' + out);
  } catch (error) { if (error.code !== 'ENOENT') return notDelivered(requestedBy, ['组合包输出（' + String(error?.message ?? error).slice(0, 160) + '）'], { missing: { editor: editor.editor, runtime: runtime.runtime } }); }
  try {
    await fs.cp(path.resolve(destination), stageRoot, { recursive: true });
    const packaged = await packageDesign({
      project, diagramId, sourceRevision, exportRoot: exported.root,
      prototypes: [...new Map(nodes.flatMap(node => node.targets || []).map(target => [target.prototypeId + '\u0000' + target.terminal, { prototypeId: target.prototypeId, terminal: target.terminal }])).values()]
        .map(descriptor => ({ ...descriptor, sourceDir: path.relative(path.resolve(project), stageRoot) })),
      out, browserGate: true,
    });
    const handoff = await verifyHandoff(out);
    if (handoff.status !== 'PASS') throw new Error('组合包完整性核验失败：' + JSON.stringify(handoff.checks).slice(0, 300));
    const report = await readJson(path.join(out, 'navigation-report.json'));
    // Unknown geometry is not a successful layout acceptance. Keep the usable
    // navigation package and its evidence while marking overall flow incomplete.
    const unknownReverseEdges=report.layers?.reverseEdges?.status==='NOT_VERIFIABLE';
    return {
      status: unknownReverseEdges?'INCOMPLETE':'DELIVERED',
      ...(unknownReverseEdges?{reason:'反向连线几何含曲线、复杂变换或其他未覆盖情况；导航包保留，但布局验收待审。'}:{}),
      requestedBy,          // 哪条来路触发的（cli／plan／同修订沿用）必须能在回执里读到
      output: out,
      navigationId: packaged.navigationId,
      exportId: exported.exportId,
      editor: editor.editor,
      runtime: runtime.identity,
      export: { method: 'live-from-source-revision', sessionId: liveExport.sessionId, pages: liveExport.exports.map(entry => entry.pageId) },
    // 载图往返实际比了什么、以及明确没比什么（几何/字节/语义），随回执说出口，别让读者自己猜。
    graphIdentity: { ...liveExport.identity, limits: GRAPH_IDENTITY_LIMITS },
    networkObservation: liveExport.networkObservation,
    editorIdentityObserved: observedEditorIdentity({ editor, runtime, liveExport }),
      browser: { status: report.browser?.status ?? 'UNKNOWN', checks: report.browser?.checks ?? [] },
      layers: report.layers ?? null,
      navigationReportSha256: (await fileInfo(path.join(out, 'navigation-report.json'))).sha256,
      handoffManifestSha256: (await fileInfo(path.join(out, 'handoff-manifest.json'))).sha256,
    };
  } catch (error) {
    await fs.rm(out, { recursive: true, force: true }).catch(() => {});
    return notDelivered(requestedBy, ['组合包交付（' + String(error?.message ?? error).slice(0, 260) + '）'], { missing: { editor: editor.editor, runtime: runtime.runtime }, exportId: exported.exportId, preservedSource: path.relative(path.resolve(project),source.loaded.root), preservedExport: path.relative(path.resolve(project),exported.root), ...(Array.isArray(error.reverseEdgeChecks)?{reverseEdgeChecks:error.reverseEdgeChecks}:{}) });
  } finally {
    await fs.rm(stageRoot, { recursive: true, force: true }).catch(() => {});
  }
}

// Local resources are opt-in and never fetched from the network. Explicit environment settings retain precedence.
export async function executeNavigationDelivery(args){
 if(args.decision?.choice!=='generate')return executeNavigationDeliveryWithResources(args);
 const runtimeEnv=(process.env.PROTOTYPE_BUILDER_DIAGRAM_RUNTIME??process.env.BIP_PROTOTYPE_BUILDER_DIAGRAM_RUNTIME)||process.env.YONDESIGN_DIAGRAM_RUNTIME,editorEnv=process.env.DRAWIO_BASE_URL;let local,server;
 try{
  if(!runtimeEnv||!editorEnv)local=await resolveLocalResources(args.project);
  if(!local)return executeNavigationDeliveryWithResources(args);
  if(!editorEnv)server=await startLocalEditor(local.editor);
  return await executeNavigationDeliveryWithResources(args,{runtimeDirectory:runtimeEnv||local.runtime,editorUrl:editorEnv||server.url});
 }catch(error){return notDelivered('decision.choice=generate',['本机离线依赖不可用（'+String(error?.message??error).slice(0,260)+'）；请检查已登记资源或在全新专用目录准备匹配资源，不会自动联网'],{recovery:diagramEnvironmentRecovery()});}
 finally{await server?.close();}
}
