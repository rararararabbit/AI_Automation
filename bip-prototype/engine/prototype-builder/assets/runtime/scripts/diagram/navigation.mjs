import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { allFiles, canonical, fileInfo, htmlEscape, readJson, realProjectFile, requireValue, safeRelative, sha256, validId } from './common.mjs';
import { validateBindings, validateNavigation } from './contracts.mjs';
import { assertFlowTargetBinding, createPageGraph, pageGraphDifferences, pageMapSha256, validatePageMap } from '../../../../packages/bip-support/lib/page-graph-contract.mjs';

function targetKey(target) { return `${target.prototypeId}\0${target.terminal}\0${target.pageKey}`; }
function statusForNode(targets, reviewStatus) {
  if (reviewStatus === 'not-applicable') return 'not-applicable';
  if (!targets.length) return reviewStatus === 'unresolved' ? 'unmapped' : 'planned';
  if (targets.some(target => ['missing', 'stale', 'unsupported-manifest'].includes(target.status))) return targets.find(target => ['missing', 'stale', 'unsupported-manifest'].includes(target.status)).status;
  if (targets.some(target => target.status === 'resolved')) return 'resolved';
  return targets[0].status;
}

async function inspectPrototype(project, descriptor) {
  requireValue(validId(descriptor.prototypeId) && ['pc', 'mobile'].includes(descriptor.terminal), 'prototype descriptor invalid');
  const root = await realProjectFile(project, descriptor.sourceDir);
  const manifestFile = path.join(root, 'delivery-manifest.json');
  const raw = await fs.readFile(manifestFile);
  const digest = sha256(raw);
  if (descriptor.expectedManifestSha256) requireValue(descriptor.expectedManifestSha256 === digest, `prototype manifest changed: ${descriptor.prototypeId}`);
  const manifest = JSON.parse(raw);
  requireValue(manifest.platform === descriptor.terminal, `prototype terminal mismatch: ${descriptor.prototypeId}`);
  requireValue(Array.isArray(manifest.files) && manifest.hashes && typeof manifest.hashes === 'object', `prototype manifest file set invalid: ${descriptor.prototypeId}`);
  const actual = (await allFiles(root)).filter(name => name !== 'delivery-manifest.json');
  requireValue(JSON.stringify(actual) === JSON.stringify([...manifest.files].sort()), `prototype file set differs: ${descriptor.prototypeId}`);
  for (const name of manifest.files) {
    requireValue(safeRelative(name) === name, `prototype manifest path invalid: ${name}`);
    requireValue((await fileInfo(path.join(root, name))).sha256 === manifest.hashes[name], `prototype file changed: ${descriptor.prototypeId}/${name}`);
  }
  let pageContext = null;
  if (manifest.pageMap !== undefined) {
    const pageMap = validatePageMap(manifest.pageMap);
    const mapSha256 = pageMapSha256(pageMap);
    requireValue(manifest.pageMapSha256 === mapSha256, `prototype pageMap digest changed: ${descriptor.prototypeId}`);
    const inputs = manifest.businessFlowInputs;
    if (inputs !== undefined) {
      requireValue(inputs?.schemaVersion === 1 && inputs?.kind === 'business-flow-inputs', `prototype businessFlowInputs invalid: ${descriptor.prototypeId}`);
      pageContext = {
        pageMap,
        pageGraph: createPageGraph({
          planSha256: inputs.planSha256,
          pageMapSha256: mapSha256,
          templateBaselineSha256: inputs.templateBaselineSha256,
          deliveryManifestSha256: digest,
          pageMap,
        }),
      };
    } else pageContext = { pageMap, pageGraph: null };
  }
  const specs = Array.isArray(manifest.pageSpecs)
    ? manifest.pageSpecs
    : pageContext?.pageMap.pages.map(page => ({ key: page.pageKey, template: page.template, mode: 'page-map' })) ?? null;
  const shell = manifest.platform === 'pc' ? ['workbench', 'workbench-home'].includes(manifest.frame) : manifest.shell === true;
  if (shell) requireValue(manifest.files?.includes('index.html') && manifest.hashes?.['index.html'], `prototype shell entry missing: ${descriptor.prototypeId}`);
  const pages = new Map();
  if (specs) for (const spec of specs) {
    const key = spec.key;
    if (!validId(key)) continue;
    const mapped = pageContext?.pageMap.pages.find(page => page.pageKey === key) || null;
    const pageFile = mapped?.file || `${key}.html`;
    if (manifest.files?.includes(pageFile) && manifest.hashes?.[pageFile]) {
      const file = shell ? 'index.html' : pageFile;
      pages.set(key, { file, pageFile, sha256: manifest.hashes[file], spec, shell });
    }
  }
  return { descriptor, root, manifestFile, manifest, manifestSha256: digest, pages, pageContext, supported: Boolean(specs) };
}

function pageGraphStaleness(bindings, target, prototype) {
  const recorded = bindings.pageGraph;
  if (!recorded || recorded.platform !== target.terminal) return null;
  if (!prototype.pageContext?.pageGraph) return '当前交付没有记录流程图所需的 plan/template-baseline 页面合同';
  try {
    const differences = pageGraphDifferences(recorded, prototype.pageContext.pageGraph);
    if (differences.length) return '流程图输入已变化：' + differences.map(item => item.field).join('、');
    assertFlowTargetBinding(target, prototype.pageContext.pageMap);
    return null;
  } catch (error) {
    return error?.message ?? String(error);
  }
}

export async function resolveNavigation({ project, diagramId, sourceRevision, sourceManifestSha256, bindings, exportManifestSha256, prototypes }) {
  const validBindings = validateBindings(bindings);
  requireValue(validBindings.diagramId === diagramId, 'bindings diagram mismatch');
  const inspected = await Promise.all(prototypes.map(item => inspectPrototype(project, item)));
  const byId = new Map(inspected.map(item => [item.descriptor.prototypeId, item]));
  const prototypeCatalog = inspected.map(item => ({ prototypeId: item.descriptor.prototypeId, terminal: item.descriptor.terminal, relativeRoot: `prototypes/${item.descriptor.prototypeId}`, manifestPath: `prototypes/${item.descriptor.prototypeId}/delivery-manifest.json`, manifestSha256: item.manifestSha256, pageMapSha256: item.pageContext ? pageMapSha256(item.pageContext.pageMap) : null, sourceDir: item.root, supported: item.supported }));
  const nodes = validBindings.nodes.map(node => {
    const targets = (node.targets || []).map(target => {
      const prototype = byId.get(target.prototypeId);
      if (!prototype || prototype.descriptor.terminal !== target.terminal) return { ...target, status: target.availability === 'planned' ? 'planned' : 'missing', reason: target.availability === 'planned' ? 'prototype is not generated yet' : 'prototype is unavailable or terminal differs' };
      if (!prototype.supported) return { ...target, status: 'unsupported-manifest', reason: 'prototype manifest has no reliable pageSpecs' };
      const page = prototype.pages.get(target.pageKey);
      if (!page) return { ...target, status: target.availability === 'planned' ? 'planned' : 'missing', reason: target.availability === 'planned' ? 'page is not generated yet' : 'page is absent from prototype manifest' };
      const staleReason = pageGraphStaleness(validBindings, target, prototype);
      if (staleReason) return { ...target, status: 'stale', reason: staleReason };
      const href = `prototypes/${target.prototypeId}/${safeRelative(page.file)}${page.shell ? `?deliveryPage=${encodeURIComponent(target.pageKey)}&returnTo=${encodeURIComponent('../../index.html')}` : ''}`;
      return { ...target, status: 'resolved', href, artifactFile: `prototypes/${target.prototypeId}/${safeRelative(page.file)}`, fileSha256: page.sha256, pageSpec: page.spec, shell: page.shell };
    });
    return { pageId: node.pageId, cellId: node.cellId, label: node.label || '', reviewStatus: node.reviewStatus, reason: node.reason || '', status: statusForNode(targets, node.reviewStatus), targets };
  });
  const seed = { diagramId, sourceRevision, sourceManifestSha256, bindingsSha256: sha256(canonical(validBindings)), exportManifestSha256, prototypes: prototypeCatalog.map(({ sourceDir, ...item }) => item), nodes };
  const navigation = validateNavigation({ schemaVersion: 1, kind: 'navigation', navigationId: `nav-${sha256(canonical(seed)).slice(0, 16)}`, ...seed });
  return { navigation, prototypeCatalog };
}

export function sanitizeNavigationSvg(svg, expectedCellIds) {
  requireValue(typeof svg === 'string' && /^\s*<svg\b/i.test(svg), 'SVG document required');
  // Only discard draw.io's exact exporter fallback link; arbitrary links remain refused.
  const warning = '<switch><g requiredFeatures="http://www.w3.org/TR/SVG11/feature#Extensibility"/><a transform="translate(0,-5)" xlink:href="https://www.drawio.com/doc/faq/svg-export-text-problems" target="_blank"><text text-anchor="middle" font-size="10px" x="50%" y="100%">Text is not SVG - cannot display</text></a></switch>';
  let candidate = svg.replaceAll(warning, '');
  requireValue(!/<!DOCTYPE|<!ENTITY/i.test(candidate), 'SVG contains DTD or entity');
  requireValue(!/<\/?(?:[A-Za-z_][\w.-]*:)?(?:script|iframe|object|embed|audio|video|animate|animateMotion|animateTransform|set|discard)\b/i.test(candidate), 'SVG contains active content');
  requireValue(!/\bon\w+\s*=|(?:href|xlink:href)\s*=\s*["']\s*(?:javascript:|https?:|\/\/)/i.test(candidate), 'SVG contains active link or handler');
  // Reject external CSS resources and obfuscated/escaped URL syntax; local fragment paint servers remain valid.
  for (const match of candidate.matchAll(/(?:style\s*=\s*(["'])([\s\S]*?)\1|<style\b[^>]*>([\s\S]*?)<\/style>)/gi)) {
    const css = match[2] ?? match[3] ?? '';
    requireValue(!/[\\&]|@import/i.test(css), 'SVG contains unsafe CSS');
    for (const url of css.matchAll(/url\s*\(([^)]*)\)/gi)) requireValue(/^\s*["']?#[A-Za-z_][\w:.-]*["']?\s*$/.test(url[1]), 'SVG contains external CSS URL');
  }
  for (const link of candidate.matchAll(/(?:href|xlink:href)\s*=\s*(["'])([\s\S]*?)\1/gi)) requireValue(!link[2].trim() || /^#[A-Za-z_][\w:.-]*$/.test(link[2].trim()), 'SVG contains external link');
  // Scan tag attributes with quote-aware boundaries. A > inside an attribute
  // must not hide a later presentation attribute from the external URL check.
  for (let start = candidate.indexOf('<'); start >= 0; start = candidate.indexOf('<', start + 1)) {
    let end = start + 1, quote = '';
    for (; end < candidate.length; end++) { const c = candidate[end]; if (quote) { if (c === quote) quote = ''; } else if (c === '"' || c === "'") quote = c; else if (c === '>') break; }
    requireValue(end < candidate.length && !quote, 'SVG contains malformed tag');
    const tag = candidate.slice(start, end + 1);
    for (const attr of tag.matchAll(/\s([A-Za-z_:][\w:.-]*)\s*=\s*(["'])([\s\S]*?)\2/g)) {
      const name = attr[1].toLowerCase(), local = name.split(':').at(-1), value = attr[3];
      // Namespace declarations identify XML vocabularies; inert data/ARIA text is
      // not a resource URL. Do not mistake an ordinary label for a fetch.
      if (name === 'xmlns' || name.startsWith('xmlns:') || name.startsWith('aria-') || (name.startsWith('data-') && name !== 'data-src' && name !== 'data-href')) continue;
      if (local === 'requiredfeatures' && value === 'http://www.w3.org/TR/SVG11/feature#Extensibility') continue;
      requireValue(!['base','src'].includes(local), 'SVG contains external base or source');
      requireValue(!/[\\&]/.test(value), 'SVG contains encoded attribute');
      requireValue(!/^\s*(?:https?:|\/\/)/i.test(value), 'SVG contains external attribute');
      if (local === 'color-profile') requireValue(/^(?:auto|sRGB|#[A-Za-z_][\w:.-]*)$/i.test(value.trim()), 'SVG contains external color profile');
      for (const url of value.matchAll(/url\s*\(([^)]*)\)/gi)) requireValue(/^\s*["']?#[A-Za-z_][\w:.-]*["']?\s*$/.test(url[1]), 'SVG contains external attribute URL');
    }
    start = end;
  }
  const text = value => value.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  // Accept only the plain-label shape emitted by the locked editor, and only
  // if its SVG text fallback contains exactly the same text. Rich HTML is not
  // silently flattened; unknown or malformed HTML remains rejected below.
  let backgroundSequence = 0;
  candidate = candidate.replace(/<switch>\s*<foreignObject\b[^>]*>([\s\S]*?)<\/foreignObject>\s*(<text\b[^>]*>([^<>]*)<\/text>)\s*<\/switch>/gi, (whole, html, fallback, plain) => {
    if (/<(?!\/?div(?:\s|>))|<!--|<!\[CDATA\[/i.test(html)) return whole;
    const stripped = html.replace(/<\/?div(?:\s[^>]*)?>/gi, '');
    if (text(stripped) !== text(plain)) return whole;
    // Draw.io's white connector-label backing is otherwise lost with HTML.
    // Recognize only its fixed white/adaptive pair; never copy HTML or CSS.
    const styles = [...html.matchAll(/<div\b[^>]*\sstyle\s*=\s*(["'])([\s\S]*?)\1/gi)].map(m => m[2]);
    const white = styles.some(s => /(?:^|;)\s*background-color\s*:\s*#ffffff\s*(?:;|$)/i.test(s));
    const adaptive = styles.some(s => /(?:^|;)\s*background-color\s*:\s*var\(\s*--ge-adaptive-bg\s*,\s*#ffffff\s*\)\s*(?:;|$)/i.test(s));
    if (!white || !adaptive) return `<switch>${fallback}</switch>`;
    let id;
    do { id = `prototype-label-background-${++backgroundSequence}`; }
    while (new RegExp(`\\bid\\s*=\\s*["']${id}["']`, 'i').test(candidate));
    const painted = fallback.replace(/^<text\b([^>]*)>/i, (tag, attrs) => {
      if (/\sstyle\s*=/i.test(attrs)) return tag.replace(/(\sstyle\s*=\s*)(["'])([\s\S]*?)\2/i, (_, name, quote, style) => `${name}${quote}${style};filter:url(#${id})${quote}`);
      return tag.slice(0, -1) + ` filter="url(#${id})">`;
    });
    const defs = `<defs><filter id="${id}" x="0" y="-0.15" width="1" height="1.3"><feFlood flood-color="#ffffff" style="flood-color:var(--ge-adaptive-bg, #ffffff)"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`;
    return `${defs}<switch>${painted}</switch>`;
  });
  requireValue(!/<\/?(?:[A-Za-z_][\w.-]*:)?(?:script|foreignObject|iframe|object|embed|audio|video)\b/i.test(candidate), 'SVG contains active content');
  let cleaned = candidate.replace(/\s(?:href|xlink:href)\s*=\s*(["'])[^"']*\1/gi, '').replace(/\sdata-meta-[\w:-]+\s*=\s*(["'])[^"']*\1/gi, '');
  const ids = new Set([...cleaned.matchAll(/\sdata-cell-id\s*=\s*["']([^"']+)["']/gi)].map(match => match[1]));
  for (const id of expectedCellIds) requireValue(ids.has(id), `SVG has no data-cell-id for ${id}`);
  requireValue(ids.size >= expectedCellIds.size, 'SVG cell identity set is incomplete');
  return { svg: cleaned, cellIds: [...ids].sort() };
}

function renderTargets(targets) {
  return targets.map(target => target.status === 'resolved'
    ? `<span class="target" data-page-summary="${htmlEscape(target.prototypeId)}:${htmlEscape(target.pageKey)}">${htmlEscape(target.label || target.pageKey)} · ${htmlEscape(target.terminal.toUpperCase())}</span>`
    : `<span class="target disabled">${htmlEscape(target.terminal?.toUpperCase() || '')} · ${htmlEscape(target.pageKey || '')} · ${htmlEscape(target.reason || target.status)}</span>`).join('');
}

function renderPageIndex(nodes) {
  const pages = new Map();
  for (const node of nodes) for (const target of node.targets) if (target.status === 'resolved') {
    const key = `${target.prototypeId}\0${target.pageKey}`;
    if (!pages.has(key)) pages.set(key, { ...target, nodes: [] });
    pages.get(key).nodes.push(`${node.pageId}/${node.cellId}`);
  }
  return [...pages.values()].map(page => `<li><a href="${htmlEscape(page.href)}" data-page-index-target="${htmlEscape(page.prototypeId)}:${htmlEscape(page.pageKey)}">${htmlEscape(page.label || page.pageKey)} · ${htmlEscape(page.terminal.toUpperCase())}</a><small>${htmlEscape(page.description || page.pageKey)} · 关联节点：${htmlEscape(page.nodes.join('、'))}</small></li>`).join('');
}

export function renderNavigationHtml(navigation, pageSvgs) {
  const data = JSON.stringify(navigation).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e').replaceAll('&', '\\u0026');
  const pages = pageSvgs.map((page, index) => `<section class="diagram-page" data-diagram-page="${htmlEscape(page.pageId)}" ${index ? 'hidden' : ''}>${page.svg}</section>`).join('');
  const tabs = pageSvgs.map((page, index) => `<button class="page-tab" data-page-tab="${htmlEscape(page.pageId)}" aria-pressed="${!index}">${htmlEscape(page.name)}</button>`).join('');
  const nodes = navigation.nodes.map(node => `<li><button class="node-entry" data-node-ref="${htmlEscape(node.pageId)}:${htmlEscape(node.cellId)}">${htmlEscape(node.label || node.cellId)}</button><span class="state">${htmlEscape(node.status)}</span><div class="targets">${renderTargets(node.targets)}</div></li>`).join('');
  const pageIndex = renderPageIndex(navigation.nodes);
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>原型构建师 · 交互图导航</title><link rel="stylesheet" href="assets/navigation.css"></head><body><header><h1>交互图与真实页面</h1><p>点击主阶段进入默认页面，点击子节点进入具体任务；业务页面始终在流程图外壳内打开。</p><div class="toolbar"><div class="page-tabs">${tabs}</div><span class="preview-mode">页面在当前流程内预览，可随时返回</span></div></header><main><section class="canvas" tabindex="0">${pages}</section><aside><h2>节点状态</h2><ul>${nodes}</ul><h2>真实页面索引</h2><ul class="page-index">${pageIndex}</ul></aside></main><section class="node-popover" hidden data-node-popover role="dialog" aria-modal="false" aria-labelledby="node-popover-title"><header><strong id="node-popover-title" data-node-popover-title></strong><button type="button" data-node-popover-close aria-label="关闭节点浮层">×</button></header><p data-node-popover-state></p><div class="node-popover-targets" data-node-popover-targets></div></section><section class="preview" hidden data-preview-panel aria-label="业务页面预览"><header><div class="preview-identity"><button type="button" data-preview-close>← 返回流程图</button><strong data-preview-title>页面预览</strong></div><nav class="preview-branches" data-preview-branches aria-label="当前阶段页面"></nav><a class="preview-new-window" data-preview-new-window target="_blank" rel="noopener">新窗口打开 ↗</a></header><div class="preview-stage"><iframe title="真实生成页面预览" data-page-preview></iframe></div></section><div class="notice" role="status" aria-live="polite" data-navigation-status></div><script type="application/json" id="navigation-data">${data}</script><script src="assets/navigation.js"></script></body></html>`;
}

export const navigationCss = `:root{font-family:Inter,"PingFang SC",sans-serif;color:#1f2329;background:#f5f6f7}body{margin:0}body>header{padding:16px 20px;background:#fff;border-bottom:1px solid #ddd}h1{margin:0 0 6px;font-size:20px}header p{margin:0 0 12px;color:#646a73}.toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.preview-mode{color:#646a73;font-size:12px}main{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:12px;padding:12px;height:calc(100vh - 126px);box-sizing:border-box}.canvas,aside,.preview{background:#fff;border:1px solid #ddd;border-radius:8px;overflow:auto}.canvas{padding:18px}.diagram-page svg{width:100%;height:auto;min-height:420px}.diagram-page [data-cell-id]{cursor:pointer}.diagram-page [data-cell-id]:focus,.diagram-page [data-cell-id].selected{outline:3px solid #3370ff;outline-offset:2px}.page-tab,.node-entry,.preview button,.node-popover button{border:0;background:#eef2ff;padding:7px 10px;border-radius:6px;cursor:pointer}.page-tab[aria-pressed=true]{background:#3370ff;color:white}.page-tabs{display:flex;gap:8px}.node-entry{background:transparent;text-align:left;color:#245bdb}.state{font-size:12px;color:#777;margin-left:6px}.targets{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 12px}.target{font-size:11px;color:#646a73;background:#f3f4f6;border-radius:4px;padding:2px 5px}.target.disabled{color:#999}aside{padding:14px}aside ul{padding:0;list-style:none}.page-index li{display:flex;flex-direction:column;margin-bottom:10px}.page-index small{color:#777}.node-popover{position:fixed;z-index:12;width:min(340px,calc(100vw - 24px));padding:0 12px 12px;border:1px solid #cfd6e4;border-radius:10px;background:#fff;box-shadow:0 10px 30px #1f232926}.node-popover[hidden]{display:none}.node-popover header{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 0 8px}.node-popover header strong{font-size:14px}.node-popover header button{padding:2px 8px;background:transparent;font-size:20px;line-height:24px}.node-popover p{margin:0 0 8px;color:#646a73;font-size:12px}.node-popover-targets{display:grid;gap:6px}.node-popover-target{display:grid!important;grid-template-columns:minmax(0,1fr) auto;align-items:center;width:100%;text-align:left;color:#245bdb;background:#f3f6ff!important}.node-popover-target-copy{min-width:0;display:grid;gap:2px}.node-popover-target-copy strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}.node-popover-target-copy em{overflow:hidden;color:#646a73;font-size:11px;font-style:normal;text-overflow:ellipsis;white-space:nowrap}.node-popover-target small{margin-left:8px;color:#7a8190}.node-popover-empty{padding:8px;border-radius:6px;background:#f7f8fa;color:#646a73;font-size:12px}.preview{position:fixed;inset:0;z-index:20;display:grid;grid-template-rows:auto minmax(0,1fr);border:0;border-radius:0;box-shadow:none}.preview[hidden]{display:none}.preview header{min-height:52px;display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:12px;padding:8px 12px;border-bottom:1px solid #ddd;background:#fff}.preview-identity{display:flex;align-items:center;gap:10px}.preview-identity strong{font-size:14px;white-space:nowrap}.preview-branches{min-width:0;display:flex;justify-content:center;gap:6px;overflow:auto}.preview-branch{white-space:nowrap;color:#245bdb}.preview-branch[aria-pressed=true]{color:#fff;background:#3370ff}.preview-new-window{padding:7px 10px;border-radius:6px;color:#245bdb;background:#eef2ff;text-decoration:none;white-space:nowrap}.preview-stage{min-width:0;min-height:0;overflow:auto;background:#fff}.preview iframe{display:block;width:100%;height:100%;border:0;background:#fff}.preview[data-terminal=mobile] .preview-stage{display:flex;justify-content:center;align-items:flex-start;padding:18px;background:#eef1f5}.preview[data-terminal=mobile] iframe{box-sizing:content-box;width:430px;height:min(932px,calc(100vh - 108px));flex:0 0 auto;border:12px solid #111827;border-radius:32px;box-shadow:0 18px 36px #0f172a33}.notice{position:fixed;left:20px;bottom:18px;background:#1f2329;color:white;padding:8px 12px;border-radius:6px;max-width:70%}.notice:empty{display:none}@media(max-width:820px){main{grid-template-columns:1fr;height:auto}.canvas{min-height:55vh}.preview header{grid-template-columns:1fr auto}.preview-branches{grid-column:1/-1;grid-row:2;justify-content:flex-start}.preview-new-window{grid-column:2;grid-row:1}.preview[data-terminal=mobile] .preview-stage{padding:8px}.preview[data-terminal=mobile] iframe{width:min(430px,calc(100vw - 40px));height:calc(100vh - 130px);border-width:8px;border-radius:24px}}`;

export const navigationJs = `(()=>{
  const data=JSON.parse(document.getElementById('navigation-data').textContent);
  const byKey=new Map(data.nodes.map(node=>[node.pageId+':'+node.cellId,node]));
  const status=document.querySelector('[data-navigation-status]');
  const frame=document.querySelector('[data-page-preview]');
  const panel=document.querySelector('[data-preview-panel]');
  const previewBranches=document.querySelector('[data-preview-branches]');
  const previewNewWindow=document.querySelector('[data-preview-new-window]');
  const popover=document.querySelector('[data-node-popover]');
  const popoverTitle=document.querySelector('[data-node-popover-title]');
  const popoverState=document.querySelector('[data-node-popover-state]');
  const popoverTargets=document.querySelector('[data-node-popover-targets]');
  let current=null,currentBranches=[],editReady=false,pendingLeave=null,activeAnchor=null,lastFlowFocus=null,shellBridge=false;
  const say=text=>{status.textContent=text;setTimeout(()=>{if(status.textContent===text)status.textContent=''},4000)};
  const closePopover=(restore=false)=>{
    popover.hidden=true;
    if(activeAnchor){activeAnchor.setAttribute('aria-expanded','false');if(restore)activeAnchor.focus({preventScroll:true});}
    activeAnchor=null;
  };
  const positionPopover=()=>{
    if(popover.hidden||!activeAnchor)return;
    const anchor=activeAnchor.getBoundingClientRect(),box=popover.getBoundingClientRect(),gap=10,pad=12;
    let left=anchor.right+gap,top=anchor.top;
    if(left+box.width>window.innerWidth-pad)left=anchor.left-box.width-gap;
    if(top+box.height>window.innerHeight-pad)top=window.innerHeight-box.height-pad;
    popover.style.left=Math.max(pad,left)+'px';
    popover.style.top=Math.max(pad,top)+'px';
  };
  const showPage=pageId=>{
    const diagramPage=document.querySelector('[data-diagram-page="'+CSS.escape(pageId)+'"]');
    if(!diagramPage)return null;
    document.querySelectorAll('[data-diagram-page]').forEach(element=>element.hidden=element!==diagramPage);
    document.querySelectorAll('[data-page-tab]').forEach(element=>element.setAttribute('aria-pressed',String(element.dataset.pageTab===pageId)));
    return diagramPage;
  };
  const select=(pageId,cellId)=>{
    const key=pageId+':'+cellId,node=byKey.get(key);
    if(!node)return null;
    document.querySelectorAll('.selected').forEach(element=>element.classList.remove('selected'));
    const diagramPage=showPage(pageId);
    let shape=null;
    if(diagramPage){
      shape=diagramPage.querySelector('[data-cell-id="'+CSS.escape(cellId)+'"]');
      if(shape){
        shape.classList.add('selected');
        shape.setAttribute('tabindex','0');
        shape.setAttribute('role','button');
        shape.focus({preventScroll:true});
        shape.scrollIntoView({block:'center',inline:'center'});
      }
    }
    document.querySelector('[data-node-ref="'+CSS.escape(key)+'"]')?.scrollIntoView({block:'nearest'});
    return {node,shape};
  };
  const editable=target=>/Edit/i.test(target.pageSpec?.template||'')||target.pageSpec?.mode==='mobile-detail-edit';
  const renderPreviewBranches=()=>{
    previewBranches.replaceChildren();
    for(const branch of currentBranches){
      const button=document.createElement('button');button.type='button';button.className='preview-branch';
      button.textContent=branch.label||branch.pageKey;
      button.title=branch.description||branch.pageKey;
      button.setAttribute('aria-pressed',String(branch.prototypeId===current.prototypeId&&branch.pageKey===current.pageKey));
      button.addEventListener('click',event=>openTarget(branch,event,currentBranches));
      previewBranches.append(button);
    }
  };
  const load=(target,branches=[])=>{
    const sameTarget=current&&current.prototypeId===target.prototypeId&&current.pageKey===target.pageKey;
    current=target;currentBranches=branches.length?branches:[target];if(!sameTarget){editReady=false;shellBridge=false;}panel.dataset.terminal=target.terminal;panel.hidden=false;
    document.querySelector('[data-preview-title]').textContent=target.label||target.pageKey;
    previewNewWindow.href=target.href;
    previewNewWindow.setAttribute('aria-label','在新窗口打开 '+(target.label||target.pageKey));
    renderPreviewBranches();
    if(!sameTarget)frame.src=target.href;
    document.querySelector('[data-preview-close]').focus({preventScroll:true});
  };
  // The node's own metadata cannot say what the shell is showing now, so a shell that announced the bridge is
  // asked directly; prototypes without it keep the previous page-level protocol.
  const openTarget=async(target,event,branches=[])=>{
    event?.preventDefault?.();
    if(!current){load(target,branches);return;}
    if(current.prototypeId===target.prototypeId&&current.pageKey===target.pageKey){load(target,branches);return;}
    const destination=new URL(target.href,location.href).href;
    let decision='none';
    if(shellBridge){
      // The question is answered inside the preview, so the preview has to be visible while it is asked.
      panel.hidden=false;
      decision=await new Promise(resolve=>{
        const requestId='nav-'+Date.now()+'-'+Math.random().toString(36).slice(2,7);
        const timer=setTimeout(()=>resolve('timeout'),1200);
        pendingLeave={requestId,resolve:value=>{clearTimeout(timer);resolve(value)}};
        frame.contentWindow.postMessage({type:'delivery:request-shell-leave',requestId,operation:'replace',url:destination},'*');
      });
      pendingLeave=null;
      if(decision==='cancel'){say('已保留未保存的输入，仍停留在当前页面');return;}
      if(decision==='timeout'){window.open(target.href,'_blank','noopener');say('切换确认超时，已在新窗口打开');return;}
    }else if(editable(current)){
      if(!editReady){window.open(target.href,'_blank','noopener');say('当前预览页无法确认安全切换，已在新窗口打开');return;}
      const requestId='nav-'+Date.now();
      const answer=await new Promise(resolve=>{
        const timer=setTimeout(()=>resolve('timeout'),1200);
        pendingLeave={requestId,resolve:value=>{clearTimeout(timer);resolve(value)}};
        frame.contentWindow.postMessage({type:'delivery:request-leave',requestId,operation:'replace',url:destination},'*');
      });
      pendingLeave=null;
      if(answer==='cancel'||answer==='timeout'){
        window.open(target.href,'_blank','noopener');
        say(answer==='cancel'?'用户保留了未保存输入，已在新窗口打开':'切换确认超时，已在新窗口打开');
        return;
      }
    }
    load(target,branches);
  };
  const showPopover=(node,anchor)=>{
    closePopover();
    activeAnchor=anchor;
    anchor.setAttribute('aria-expanded','true');
    popoverTitle.textContent=node.label||node.cellId;
    const resolved=node.targets.filter(target=>target.status==='resolved');
    popoverState.textContent=resolved.length>1?'选择要打开的页面 · '+resolved.length+' 个目标':'状态 · '+node.status;
    popoverTargets.replaceChildren();
    if(resolved.length){
      for(const target of resolved){
        const button=document.createElement('button');
        button.type='button';button.className='node-popover-target';
        button.title=target.pageKey;
        const copy=document.createElement('span');copy.className='node-popover-target-copy';
        const label=document.createElement('strong');label.textContent=target.label||target.pageKey;
        const description=document.createElement('em');description.textContent=target.description||target.pageKey;
        copy.append(label,description);
        const purposeNames={browse:'浏览',list:'列表',detail:'详情',create:'新建',edit:'编辑',review:'审核',workbench:'工作台'};
        const detail=document.createElement('small');detail.textContent=target.terminal.toUpperCase()+' · '+(purposeNames[target.purpose]||'页面');
        button.append(copy,detail);
        button.addEventListener('click',event=>{closePopover();openTarget(target,event,resolved)});
        popoverTargets.append(button);
      }
    }else{
      const empty=document.createElement('div');empty.className='node-popover-empty';
      empty.textContent=node.reason||node.targets.map(target=>target.reason).filter(Boolean).join('；')||({planned:'该页面尚未生成',unmapped:'尚未关联页面','not-applicable':'该节点不是页面入口'}[node.status]||node.status);
      popoverTargets.append(empty);
    }
    popover.hidden=false;
    requestAnimationFrame(()=>{positionPopover();popoverTargets.querySelector('button')?.focus({preventScroll:true})});
  };
  const activateNode=(selected,event)=>{
    if(!selected?.shape)return;
    lastFlowFocus=selected.shape;
    const resolved=selected.node.targets.filter(target=>target.status==='resolved');
    const primary=resolved.find(target=>target.primary);
    if(resolved.length===1){closePopover();openTarget(resolved[0],event,resolved);}
    else if(primary){closePopover();openTarget(primary,event,resolved);}
    else showPopover(selected.node,selected.shape);
  };
  const closePreview=()=>{
    panel.hidden=true;
    closePopover();
    lastFlowFocus?.focus({preventScroll:true});
  };
  window.addEventListener('message',event=>{
    if(event.source!==frame.contentWindow)return;
    if(event.data?.type==='delivery:return-to-diagram'){closePreview();return;}
    if(event.data?.type==='delivery:shell-ready'){shellBridge=true;return;}
    if(event.data?.type==='delivery:edit-ready')editReady=true;
    if(['delivery:leave-response','delivery:shell-leave-response'].includes(event.data?.type)&&pendingLeave?.requestId===event.data.requestId)pendingLeave.resolve(event.data.decision);
  });
  window.addEventListener('resize',positionPopover);
  document.addEventListener('click',event=>{
    if(event.target.closest('[data-node-popover-close]')){closePopover(true);return;}
    if(event.target.closest('[data-node-popover]'))return;
    const tab=event.target.closest('[data-page-tab]');
    if(tab){closePopover();const first=data.nodes.find(node=>node.pageId===tab.dataset.pageTab);if(first)select(first.pageId,first.cellId);else{document.querySelectorAll('.selected').forEach(element=>element.classList.remove('selected'));showPage(tab.dataset.pageTab);}return;}
    const entry=event.target.closest('[data-node-ref]');
    if(entry){
      const parts=entry.dataset.nodeRef.split(':'),selected=select(parts.shift(),parts.join(':'));
      activateNode(selected,event);
      return;
    }
    const shape=event.target.closest('[data-cell-id]'),diagramPage=event.target.closest('[data-diagram-page]');
    if(shape&&diagramPage){
      const selected=select(diagramPage.dataset.diagramPage,shape.dataset.cellId);
      activateNode(selected,event);
      return;
    }
    const pageIndexTarget=event.target.closest('[data-page-index-target]');
    if(pageIndexTarget){
      const parts=pageIndexTarget.dataset.pageIndexTarget.split(':'),prototypeId=parts.shift(),pageKey=parts.join(':');
      const target=data.nodes.flatMap(node=>node.targets).find(item=>item.status==='resolved'&&item.prototypeId===prototypeId&&item.pageKey===pageKey);
      if(target){lastFlowFocus=pageIndexTarget;openTarget(target,event,[target]);}
      return;
    }
    closePopover();
  });
  document.querySelector('[data-preview-close]').onclick=closePreview;
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!popover.hidden){event.preventDefault();closePopover(true);return;}
    if(event.key==='Escape'&&!panel.hidden){event.preventDefault();closePreview();return;}
    if((event.key==='Enter'||event.key===' ')&&event.target.closest('[data-cell-id]')){event.preventDefault();event.target.closest('[data-cell-id]').click();}
  });
  const first=data.nodes[0];if(first)select(first.pageId,first.cellId);
})();`;
