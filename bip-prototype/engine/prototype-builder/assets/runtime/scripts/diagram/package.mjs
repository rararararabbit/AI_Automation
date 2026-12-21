import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { allFiles, fileInfo, readJson, requireValue, safeRelative } from './common.mjs';
import { navigationCss, navigationJs, renderNavigationHtml, resolveNavigation, sanitizeNavigationSvg } from './navigation.mjs';
import { loadRevision } from './store.mjs';
import { verifyExport, verifySourceRevision } from './verify.mjs';
import { verifyNavigationBrowser } from './navigation-browser.mjs';
import { reverseEdgePairs } from './edge-overlap.mjs';
import { parseDrawio } from './xml.mjs';
import { scan } from '../content-scan.mjs';

async function copyDirectory(source, target) {
  await fs.cp(source, target, { recursive: true, errorOnExist: true, force: false });
}

async function assertNew(directory) {
  try { const entries = await fs.readdir(directory); requireValue(entries.length === 0, `output must be new or empty: ${directory}`); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

export async function packageDesign({ project, diagramId, sourceRevision, exportRoot, prototypes = [], out, includeSource = false, browserGate = false }) {
  const output = path.resolve(out);
  await assertNew(output);
  const source = await loadRevision(project, diagramId, sourceRevision);
  const sourceReport = await verifySourceRevision(source.root);
  requireValue(sourceReport.status === 'PASS', 'source revision verification failed');
  const exportReport = await verifyExport(exportRoot);
  requireValue(exportReport.status === 'PASS', 'export verification failed');
  const exportManifestFile = path.join(exportRoot, 'export-manifest.json');
  const exportManifest = await readJson(exportManifestFile);
  requireValue(exportManifest.sourceManifestSha256 === source.manifestSha256, 'export is not bound to source revision');
  const { navigation, prototypeCatalog } = await resolveNavigation({ project, diagramId, sourceRevision, sourceManifestSha256: source.manifestSha256, bindings: source.bindings, exportManifestSha256: (await fileInfo(exportManifestFile)).sha256, prototypes });
  const temp = `${output}.stage-${crypto.randomBytes(4).toString('hex')}`;
  await fs.mkdir(temp, { recursive: true });
  try {
    const assets = path.join(temp, 'assets');
    const design = path.join(temp, 'design-assets');
    await fs.mkdir(assets, { recursive: true });
    await fs.mkdir(path.join(design, 'diagrams'), { recursive: true });
    const pageSvgs = [];
    for (const page of exportManifest.pageExports) {
      const input = path.join(exportRoot, page.file);
      const extension = path.extname(page.file).toLowerCase();
      if (extension === '.svg') {
        const expected = new Set(navigation.nodes.filter(node => node.pageId === page.pageId).map(node => node.cellId));
        const cleaned = sanitizeNavigationSvg(await fs.readFile(input, 'utf8'), expected);
        const file = `${page.pageId}.svg`;
        await fs.writeFile(path.join(design, 'diagrams', file), cleaned.svg);
        pageSvgs.push({ pageId: page.pageId, name: page.pageName || page.pageId, svg: cleaned.svg, file: `design-assets/diagrams/${file}` });
      } else {
        await fs.copyFile(input, path.join(design, 'diagrams', path.basename(page.file)));
      }
    }
    requireValue(pageSvgs.length > 0, 'at least one SVG with cell ids is required for clickable navigation');
    for (const prototype of prototypeCatalog) await copyDirectory(prototype.sourceDir, path.join(temp, prototype.relativeRoot));
    if (includeSource) {
      await fs.mkdir(path.join(design, 'sources'), { recursive: true });
      await fs.copyFile(path.join(source.root, 'diagram.drawio'), path.join(design, 'sources', `${diagramId}.drawio`));
    }
    const publicNavigation = { ...navigation, prototypes: navigation.prototypes };
    await fs.writeFile(path.join(temp, 'navigation.json'), JSON.stringify(publicNavigation, null, 2) + '\n');
    await fs.writeFile(path.join(temp, 'index.html'), renderNavigationHtml(publicNavigation, pageSvgs));
    await fs.writeFile(path.join(assets, 'navigation.css'), navigationCss);
    await fs.writeFile(path.join(assets, 'navigation.js'), navigationJs);
    await fs.writeFile(path.join(design, 'diagram-notes.md'), `# ${diagramId}\n\n- 源版本：${sourceRevision}\n- 导航：${navigation.navigationId}\n- 页面级定位不会执行业务动作。\n`);
    const report = { status: navigation.nodes.some(node => ['missing', 'stale', 'unsupported-manifest'].includes(node.status)) ? 'FAIL' : 'PASS', generator: 'yondesign/diagram-navigation-verifier@1', target: { navigationId: navigation.navigationId, sourceManifestSha256: source.manifestSha256, exportManifestSha256: navigation.exportManifestSha256, prototypeManifests: navigation.prototypes.map(item => ({ prototypeId: item.prototypeId, sha256: item.manifestSha256 })) }, checks: navigation.nodes.map(node => ({ name: `${node.pageId}/${node.cellId}`, status: ['missing', 'stale', 'unsupported-manifest'].includes(node.status) ? 'FAIL' : 'PASS', state: node.status, targets: node.targets })) };
    requireValue(report.status === 'PASS', 'navigation contains missing, stale, or unsupported targets');
    const content = scan([temp], { scope: 'delivery', maxBytes: Infinity });
    requireValue(content.findings.length === 0, `design delivery content boundary failed: ${content.findings.map(item => `${item.rule}:${item.file}`).join(', ')}`);
    const reverseEdges=browserGate?reverseEdgePairs(parseDrawio(await fs.readFile(path.join(source.root,'diagram.drawio'),'utf8'))):{pairs:[],truncated:false};
    const browserReport = browserGate ? await verifyNavigationBrowser(temp, reverseEdges) : { status: 'NOT_RUN', generator: 'yondesign/diagram-navigation-browser@1', target: { navigationId: navigation.navigationId }, checks: [{ name: 'browser-gate', status: 'NOT_RUN' }] };
    if (browserGate) {
      const failed = (browserReport.checks || []).filter(check => check.status === 'FAIL' || check.status === 'BLOCKED');
      const detail = failed.slice(0, 4).map(check => `${check.name}${check.error ? ': ' + check.error : ''}`).join('; ');
      if(browserReport.status!=='PASS'){
        const error=new Error(`navigation browser verification ${browserReport.status}${detail ? ': ' + detail : ''}`);
        error.reverseEdgeChecks=(browserReport.checks||[]).filter(check=>check.name==='reverse-edge-geometry');
        throw error;
      }
    }
    const combined = {
      ...report,
      layers: {
        structure: { status: sourceReport.status, generator: sourceReport.generator, target: sourceReport.target },
        source: { status: sourceReport.status, generator: sourceReport.generator, target: sourceReport.target },
        semantics: { status: 'NOT_RUN', reason: '业务含义须由人工或Agent针对固定产物单独审查，自动结构检查不推导语义结论' },
        rendering: browserGate ? { status: browserReport.status, generator: browserReport.generator } : { status: 'NOT_RUN', reason: '打包时未启用browserGate' },
        reverseEdges: browserGate ? { status: (browserReport.checks||[]).some(c=>c.name==='reverse-edge-geometry'&&c.status==='NOT_VERIFIABLE')?'NOT_VERIFIABLE':(browserReport.checks||[]).some(c=>c.name==='reverse-edge-geometry'&&c.status==='PASS')?'PASS':'NOT_APPLICABLE', scope:'仅同节点反向边的可解析单段直线，不验证曲线、普通交叉、标签或整体布局' } : {status:'NOT_RUN'},
        offline: { status: 'PASS', remoteIframeCount: 0, navigationMode: 'embedded-data' },
        content: { status: 'PASS', ruleset: content.ruleset, filesScanned: content.filesScanned },
      },
      content: { status: 'PASS', ruleset: content.ruleset, filesScanned: content.filesScanned },
      browser: browserReport,
    };
    await fs.writeFile(path.join(temp, 'navigation-report.json'), JSON.stringify(combined, null, 2) + '\n');
    const files = (await allFiles(temp)).filter(name => name !== 'handoff-manifest.json');
    const hashes = Object.fromEntries(await Promise.all(files.map(async name => [name, (await fileInfo(path.join(temp, name))).sha256])));
    const manifest = { schemaVersion: 1, kind: 'handoff-manifest', diagramId, sourceRevision, navigationId: navigation.navigationId, files, hashes };
    await fs.writeFile(path.join(temp, 'handoff-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    await fs.rename(temp, output);
    return { output, navigationId: navigation.navigationId, files: files.length + 1 };
  } catch (error) { await fs.rm(temp, { recursive: true, force: true }); throw error; }
}
