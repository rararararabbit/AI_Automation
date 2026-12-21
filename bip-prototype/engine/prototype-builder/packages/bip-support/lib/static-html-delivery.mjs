import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {staticHtmlRuntime} from './static-html-runtime.mjs';
import {readBusinessObjectRequirementsDelivery} from './mdf-business-object-document.mjs';
import {validateUsageIntentShape} from './usage-intent.mjs';
import {assertSupportedLayoutSnapshot} from './layout-support-policy.mjs';
import dashboardVendorPins from './dashboard-vendor-pins.json' with {type:'json'};

const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const inside = (parent, child) => child === parent || child.startsWith(parent + path.sep);

/** Reject a source alias before mkdir can create missing parents through it. */
export async function assertExportParentOutsideSource({parent, realSourceRoot}) {
  let ancestor = path.resolve(parent);
  for (;;) {
    try { await fs.lstat(ancestor); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const next = path.dirname(ancestor);
      if (next === ancestor) throw error;
      ancestor = next; continue;
    }
    // Resolve existing aliases separately: a dangling link must fail here,
    // rather than being treated as a missing directory that we may create.
    const realAncestor = await fs.realpath(ancestor);
    if (inside(realSourceRoot, realAncestor)) throw Error('导出父目录不能通过目录别名写入原交付目录');
    return;
  }
}
const safePath = name => typeof name === 'string' && name.length > 0 && !name.startsWith('/') && !/[\\:\x00-\x1f\x7f]/.test(name) && name.split('/').every(part => part && part !== '.' && part !== '..');
const mime = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.webp':'image/webp','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2','.ttf':'font/ttf','.md':'text/markdown; charset=utf-8'};
const officialTextMembers = new Set([
  'types/tokens.d.ts',
  'assets/vendor/LICENSE','assets/vendor/NOTICE',
  'assets/vendor/tinper-query/LICENSE-MOMENT','assets/vendor/tinper-query/LICENSE-REACT',
  'assets/vendor/tinper-query/LICENSE-REACT-DOM','assets/vendor/tinper-query/TINPER-NEXT-LICENSE',
  'assets/vendor/tinper-query/tinper-search-form.min.js.LICENSE.txt'
]);
const memberMime = name => mime[path.extname(name).toLowerCase()] || (officialTextMembers.has(name) ? 'text/plain; charset=utf-8' : null);
const scriptJSON = value => JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

async function readSnapshot(directory) {
  const root = path.resolve(directory), stat = await fs.lstat(root);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error('交付路径必须是普通目录');
  const realRoot = await fs.realpath(root), names = [];
  async function visit(dir) {
    for (const entry of await fs.readdir(dir, {withFileTypes:true})) {
      const file = path.join(dir, entry.name), relative = path.relative(root, file).split(path.sep).join('/');
      if (!safePath(relative) || entry.isSymbolicLink()) throw Error('交付包含无效路径或符号链接：' + relative);
      if (entry.isDirectory()) await visit(file);
      else if (entry.isFile()) names.push(relative);
      else throw Error('交付包含非普通文件：' + relative);
    }
  }
  await visit(root);
  const manifestBytes = await fs.readFile(path.join(root, 'delivery-manifest.json'));
  const manifest = JSON.parse(manifestBytes);
  if (manifest.platform !== 'pc') throw Error('单文件导出当前仅支持 PC 静态交付；其他终端保留原目录');
  if (!Array.isArray(manifest.files) || !manifest.hashes || typeof manifest.hashes !== 'object' || Array.isArray(manifest.hashes)) throw Error('交付清单缺少文件和摘要');
  const expected = [...manifest.files].sort();
  if (!expected.length || expected.some(name => !safePath(name) || name === 'delivery-manifest.json') || new Set(expected).size !== expected.length || JSON.stringify(Object.keys(manifest.hashes).sort()) !== JSON.stringify(expected)) throw Error('交付清单文件或摘要路径无效');
  if (JSON.stringify(names.sort()) !== JSON.stringify([...expected, 'delivery-manifest.json'].sort())) throw Error('交付目录与清单文件集合不一致');
  // A matching hash is not permission to embed native work products or arbitrary binaries.
  // Keep the existing web/document transport allowlist; never silently drop manifest members.
  const unsupported = expected.filter(name => {
    const lower = name.toLowerCase(), parts = lower.split('/');
    return !memberMime(name) || parts.includes('backend') ||
      lower.startsWith('assets/native/') || /^owned-rp\d+-primitive(?:\.|$)/.test(parts.at(-1)) ||
      /^rp_codec(?:\.|$)/.test(parts.at(-1));
  });
  if (unsupported.length) throw Error('静态 HTML 不支持原生 RP、seed、codec 或其他非网页交付成员：' + unsupported.join('、'));
  if (expected.some(name => /(?:^|\/)(?:navigation|diagram-navigation)\.html$/i.test(name))) throw Error('独立流程图导航包尚不支持单文件导出；请保留原目录');
  const entry = manifest.frame === 'none' && typeof manifest.entry === 'string' ? manifest.entry + '.html' : 'index.html';
  if (!expected.includes(entry)) throw Error('交付清单缺少入口页面：' + entry);
  if (!manifest.pageMap || !Array.isArray(manifest.pageMap.pages)) throw Error('单文件导出要求原生 pageMap 页面合同');
  const content = new Map(); let totalBytes = 0;
  for (const name of expected) {
    const bytes = await fs.readFile(path.join(root, ...name.split('/')));
    if (!/^[a-f0-9]{64}$/.test(manifest.hashes[name]) || sha(bytes) !== manifest.hashes[name]) throw Error('交付文件摘要不一致：' + name);
    totalBytes += bytes.length;
    if (totalBytes > 100 * 1024 * 1024) throw Error('单文件导出资源超过 100 MiB');
    content.set(name, bytes);
  }
  if (!(await fs.readFile(path.join(root, 'delivery-manifest.json'))).equals(manifestBytes)) throw Error('导出期间交付清单发生变化');
  return {root, realRoot, manifest, manifestBytes, manifestSha256:sha(manifestBytes), content, entry, totalBytes};
}

function validateReferences(snapshot) {
  const base = new URL('https://prototype.invalid/');
  const isDashboard = snapshot.manifest.templates?.includes('StandardDashboardTinperTemplate') ||
    snapshot.manifest.pageMap.pages.some(page => page.template === 'StandardDashboardTinperTemplate');
  function check(value, file, {anchor = false} = {}) {
    value = value.replace(/&amp;/g, '&').trim();
    if (!value || /^(?:data:|#)/i.test(value)) return;
    if (anchor && /^(?:https?:|mailto:|tel:)/i.test(value)) return;
    if (/^(?:[a-z]+:|\/\/)/i.test(value)) throw Error('交付含非本地资源：' + file + ' → ' + value);
    const url = new URL(value, new URL(file, base));
    let key; try { key = decodeURIComponent(url.pathname.slice(1)); } catch { throw Error('交付资源路径编码无效：' + value); }
    if (url.origin !== base.origin || !snapshot.content.has(key)) throw Error('交付资源未包含在清单中：' + file + ' → ' + value);
  }
  for (const [file, bytes] of snapshot.content) {
    if (!/\.(?:html|js|css)$/i.test(file)) continue;
    // Full offline chart/UI bundles contain unused networking and navigation APIs.
    // Only the reviewed, byte-identical distributions get this exception. All
    // application code is still scanned, and the exported CSP blocks connections.
    if (Object.hasOwn(dashboardVendorPins, file)) {
      if (snapshot.manifest.hashes[file] !== dashboardVendorPins[file]) throw Error('看板依赖与内置版本不一致：' + file);
      if (!isDashboard) throw Error('非看板交付引用了专用看板依赖：' + file);
      continue;
    }
    const source = bytes.toString('utf8');
    if (/\.(?:html|js)$/i.test(file) && /\b(?:fetch\s*\(|XMLHttpRequest\b|WebSocket\s*\(|EventSource\s*\(|import\s*\(|importScripts\s*\()/m.test(source)) throw Error('单文件导出不支持请求或动态模块：' + file);
    if (/\.js$/i.test(file) && /\b(?:(?:window|globalThis|self|document)\.location\b|(?:window|globalThis|self)\.open\s*\(|history\.(?:pushState|replaceState|back|forward|go)\s*\()/m.test(source)) throw Error('脚本包含尚不支持的直接导航接口：' + file);
    if (/\.css$/i.test(file)) {
      if (/@import\b/i.test(source)) throw Error('单文件导出暂不支持 CSS @import：' + file);
      for (const match of source.matchAll(/url\(\s*(['"]?)([^)'"\s]+)\1\s*\)/gi)) check(match[2], file);
    }
    if (/\.html$/i.test(file)) {
      if (!/<head\b/i.test(source)) throw Error('页面缺少 head，无法安装静态上下文：' + file);
      if (/<base\b|<meta\b[^>]*http-equiv\s*=\s*["']?refresh\b|<script\b[^>]*type\s*=\s*["']module["']/i.test(source)) throw Error('单文件导出不支持 base、自动跳转或模块脚本：' + file);
      for (const tag of source.matchAll(/<(script|link|img|iframe|source|video|audio|input|image|use)\b[^>]*>/gi)) {
        if (/\bsrcset\s*=/i.test(tag[0])) throw Error('单文件导出暂不支持 srcset：' + file);
        for (const attr of tag[0].matchAll(/\b(?:src|href|xlink:href|poster)\s*=\s*(["'])(.*?)\1/gi)) check(attr[2], file);
      }
      const inlineCSS = [...source.matchAll(/\bstyle\s*=\s*(["'])(.*?)\1/gi)].map(m => m[2]).concat([...source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)].map(m => m[1]));
      for (const css of inlineCSS) {
        if (/@import\b/i.test(css)) throw Error('单文件导出暂不支持 CSS @import：' + file);
        for (const match of css.matchAll(/url\(\s*(['"]?)([^)'"\s]+)\1\s*\)/gi)) check(match[2], file);
      }
    }
  }
}

export async function readStaticHtmlSource(deliveryDir) {
  const snapshot = await readSnapshot(deliveryDir);
  assertSupportedLayoutSnapshot(snapshot);
  validateReferences(snapshot);
  return snapshot;
}

export function renderStaticHtmlSnapshot(snapshot) {
  assertSupportedLayoutSnapshot(snapshot);
  const files = {}, contents = {};
  for (const [name, bytes] of snapshot.content) {
    const id = snapshot.manifest.hashes[name];
    files[name] = {id, mime:memberMime(name)};
    if (!Object.hasOwn(contents, id)) contents[id] = bytes.toString('base64');
  }
  const pages = snapshot.manifest.pageMap.pages;
  const dashboardOnly = pages.length > 0 && pages.every(page => page.template === 'StandardDashboardTinperTemplate');
  const bundle = {schemaVersion:1, entry:snapshot.entry, sourceManifestSha256:snapshot.manifestSha256, files, contents, dashboardOnly};
  const title = snapshot.content.get(snapshot.entry).toString('utf8').match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '业务原型';
  const html = '<!doctype html>\n<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' blob:; style-src \'unsafe-inline\' blob:; img-src data: blob:; font-src data: blob:; frame-src \'self\' about: blob:; connect-src \'none\'; object-src \'none\'">' +
    '<title>' + title.replace(/<[^>]*>/g, '') + '</title><style>html,body{width:100%;height:100%;margin:0;overflow:hidden}#prototype-root{display:block;width:100%;height:100%;border:0}#prototype-root[hidden]{display:none}#prototype-status{font:14px/1.6 system-ui,sans-serif;margin:24px;color:#a02}</style></head><body>' +
    '<iframe id="prototype-root" title="业务原型" hidden></iframe><p id="prototype-status" role="alert">正在打开原型。如果页面未显示，请使用本次交付的独立预览地址，或下载 HTML 文件后在浏览器中打开。</p>' +
    '<script>(' + staticHtmlRuntime.toString() + ')(' + scriptJSON(bundle) + ');<\/script></body></html>\n';
  return Buffer.from(html);
}

/** Export immutable, hash-verified native files to one self-contained HTML.
 * Export is a transport transformation, never a new business acceptance result.
 */
export async function exportStaticHtml({deliveryDir, outputFile}) {
  if (typeof deliveryDir !== 'string' || typeof outputFile !== 'string') throw Error('必须提供 deliveryDir 和 outputFile');
  const snapshot = await readStaticHtmlSource(deliveryDir);
  if (snapshot.manifest.usageIntent !== undefined) {
    const intent = validateUsageIntentShape(snapshot.manifest.usageIntent, {required:true});
    if (!/^[a-f0-9]{64}$/.test(intent.requirementSha256 || '') || intent.requirementSha256 !== snapshot.manifest.production?.requirementSha256)
      throw Error('usageIntent 与原交付的需求来源摘要不一致');
    if (intent.frame !== (snapshot.manifest.frame === 'workbench-home' ? 'workbench' : snapshot.manifest.frame)) throw Error('usageIntent.frame 与原交付 frame 不一致');
    if (intent.scenario === 'code-generation' || intent.deliveryFormat !== 'single-html')
      throw Error('已确认的代码或 split-files 用途不能导出 single HTML；请使用 export-code.mjs');
  }
  const businessObjectRequirements=await readBusinessObjectRequirementsDelivery({deliveryDir:snapshot.root,manifestSha256:snapshot.manifestSha256});
  const output = path.resolve(outputFile), exportManifest = output + '.export.json';
  if (!/\.html$/i.test(output)) throw Error('导出文件必须以 .html 结尾');
  if (inside(snapshot.root, output)) throw Error('导出文件必须位于原交付目录之外');
  const parent = path.dirname(output);
  await assertExportParentOutsideSource({parent, realSourceRoot:snapshot.realRoot});
  await fs.mkdir(parent, {recursive:true});
  const realParent = await fs.realpath(parent);
  if (inside(snapshot.realRoot, realParent)) throw Error('导出文件不能通过目录别名写入原交付目录');
  for (const file of [output, exportManifest]) {
    try { await fs.lstat(file); throw Error('拒绝覆盖已有导出：' + file); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  const htmlBytes = renderStaticHtmlSnapshot(snapshot);
  const pages = snapshot.manifest.pageMap.pages;
  const dashboardOnly = pages.length > 0 && pages.every(page => page.template === 'StandardDashboardTinperTemplate');
  const uniqueResourceContents = new Set([...snapshot.content.keys()].map(name => snapshot.manifest.hashes[name])).size;
  const second = await readSnapshot(deliveryDir);
  if (second.manifestSha256 !== snapshot.manifestSha256) throw Error('导出期间原交付发生变化');
  const report = {
    schemaVersion:'prototype-builder.static-html-export/v1', status:'EXPORTED_STATIC_HTML',
    output:path.basename(output), outputSha256:sha(htmlBytes), outputBytes:htmlBytes.length,
    sourceManifestSha256:snapshot.manifestSha256, sourceEntry:snapshot.entry,
    sourceFiles:snapshot.content.size, sourceBytes:snapshot.totalBytes, uniqueResourceContents,
    sourceFilesSha256:snapshot.manifest.hashes,
    businessObjectRequirements,
    storageNamespace:'prototype-static:' + snapshot.manifestSha256,
    storageScope:'source-manifest-and-opened-document-address',
    offlineResources:'EMBEDDED', persistentServiceRequired:false, browserAcceptance:'NOT_RUN',
    preservedSourceStatuses:{parityStatus:snapshot.manifest.parityStatus ?? null, requirementAttestation:snapshot.manifest.requirementAttestation ?? null},
    scope:'Transport export only; original delivery, manifest and business acceptance statuses are unchanged.',
    limits:['PC native static pages only.',dashboardOnly ? 'Dashboard viewing works without storage; saving threshold preferences requires local storage.' : 'Browser local storage must be available; persistence belongs to this browser, file address and source revision.','Export does not transfer existing HTTP preview data.','Independent diagram navigation bundles and module/network applications are not supported.'],
  };
  let wrote = false;
  try {
    await fs.writeFile(output, htmlBytes, {flag:'wx'}); wrote = true;
    await fs.writeFile(exportManifest, JSON.stringify(report, null, 2) + '\n', {flag:'wx'});
  } catch (error) { if (wrote) await fs.unlink(output).catch(() => {}); throw error; }
  return {status:report.status, html:output, exportManifest, sha256:report.outputSha256, bytes:report.outputBytes, sourceManifestSha256:snapshot.manifestSha256, businessObjectRequirements, browserAcceptance:'NOT_RUN', persistentServiceRequired:false};
}
