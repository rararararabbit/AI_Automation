import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { acquireWriterLock, allFiles, atomicWrite, canonical, fileInfo, readJson, realProjectFile, requireValue, sha256, validId } from './common.mjs';
import { publicBindings, validateBindings } from './contracts.mjs';
import { parseDrawio, rejectActiveContent, validateGraph } from './xml.mjs';
import { LEGACY_STATE_DIRS, PRODUCT_STATE_DIR } from '../../../core/src/product-identity.mjs';

const nowRevision = () => `rev-${new Date().toISOString().replace(/[-:.TZ]/g, '')}-${crypto.randomBytes(3).toString('hex')}`;
// New checkpoints live only under the BIP product state root. Older roots are
// read-only candidates so existing diagrams remain navigable after migration.
export function diagramRoot(project, diagramId) { requireValue(validId(diagramId), 'invalid diagramId'); return path.join(path.resolve(project), PRODUCT_STATE_DIR, 'diagrams', diagramId); }
export function legacyDiagramRoots(project, diagramId) { requireValue(validId(diagramId), 'invalid diagramId'); return LEGACY_STATE_DIRS.map(state => path.join(path.resolve(project), state, 'diagrams', diagramId)); }
export function diagramRootCandidates(project, diagramId) { return [diagramRoot(project, diagramId), ...legacyDiagramRoots(project, diagramId)]; }
export function revisionRoot(project, diagramId, revision) { requireValue(validId(revision), 'invalid revision'); return path.join(diagramRoot(project, diagramId), 'revisions', revision); }

// 复用/续写必须接在盘上当头修订之后：把 current.json 的读取开放给门，避免外面自己拼目录。
export async function currentRevision(project, diagramId) { return current(project, diagramId); }

async function current(project, diagramId) {
  for (const root of diagramRootCandidates(project, diagramId)) {
    try { return await readJson(path.join(root, 'current.json')); } catch { /* try historic state root */ }
  }
  return null;
}

// 图稿来源依据（bindings.sourceInputs）的核验。
// 过去 `!locator || kind==='authored'` 一律跳过，于是修订记录里"登记了来源＋摘要"看着像核过，
// 实际一个字节都没比对：伪造摘要、指向不存在的文件、越出根的路径都能随包出图。
// 现在：
//  · 写了 locator → 必须在允许根里真读到该文件且字节与登记摘要相符；读不到／越界／不符一律具名拒。
//    authored 的允许根＝计划目录（作者写相对路径的基准，图稿与绑定通常同目录）＋项目根，任一命中即合法，
//    避免把作者的合法相对路径误判成越界；非 authored 仍只按项目根解析，既有语义一字不动。
//  · 没写 locator 的 authored → 唯一能客观比对的字节就是本次提交的图稿本身：摘要等于图稿字节记 VERIFIED，
//    否则记 NOT_VERIFIABLE；保持兼容，但不称来源已核。
// 本判据只覆盖"字节与登记摘要是否相符"这一机械事实；图稿内容的业务语义仍归人工审查，不在其声称范围内。
async function auditSourceInputs({ projectRoot, authoredSourceRoot, bindings, xml }) {
  const entries = [];
  for (const source of bindings.sourceInputs) {
    const authored = source.kind === 'authored';
    if (!source.locator) {
      if (authored && source.sha256 === sha256(xml) && (!source.sourceQuote || xml.includes(source.sourceQuote))) {
        entries.push({ id: source.id, kind: source.kind, status: 'VERIFIED', basis: 'authored-xml-bytes', sha256: source.sha256, quoteAudit: source.sourceQuote ? 'VERIFIED' : 'NOT_APPLICABLE' });
        continue;
      }
      entries.push({ id: source.id, kind: source.kind, status: 'NOT_VERIFIABLE', sha256: source.sha256,
        reason: '未写 locator，无法同时核对声明的摘要与引文：这条来源不能称已核' });
      continue;
    }
    const bases = authored ? [authoredSourceRoot, projectRoot].filter(Boolean) : [projectRoot];
    let hit = null;
    let lastError = null;
    for (const base of bases) {
      try {
        const file = await realProjectFile(base, source.locator);
        const info = await fileInfo(file);
        hit = { base, file, sha256: info.sha256 };
        break;
      } catch (error) { lastError = error; }
    }
    if (!hit) {
      const reason = String(lastError?.message ?? lastError ?? '未知错误').split('\n')[0];
      throw new Error(`source input ${source.id} 的 locator「${source.locator}」在各允许根（${bases.map(base => base === projectRoot ? 'project-root' : 'plan-directory').join('／')}）里都读不到：${reason} —— 来源核不到就不能登记成核过了`);
    }
    if (hit.sha256 !== source.sha256) {
      requireValue(false, authored
        ? `authored source ${source.id} 的字节与登记摘要不符（登记 ${String(source.sha256).slice(0, 12)}…，本次 ${hit.sha256.slice(0, 12)}…）：伪造的图稿依据不能随包`
        : `source changed: ${source.id}`);
    }
    if (source.sourceQuote) requireValue((await fs.readFile(hit.file, 'utf8')).includes(source.sourceQuote), `source quote missing: ${source.id}`);
    entries.push({ id: source.id, kind: source.kind, status: 'VERIFIED', basis: hit.base === projectRoot ? 'project-root' : 'plan-directory',
      locator: source.locator, sha256: source.sha256, quoteAudit: source.sourceQuote ? 'VERIFIED' : 'NOT_APPLICABLE' });
  }
  const verified = entries.filter(entry => entry.status === 'VERIFIED').length;
  const status = entries.length === 0 ? 'NONE-DECLARED' : verified === entries.length ? 'VERIFIED' : verified > 0 ? 'PARTIAL' : 'NOT_VERIFIABLE';
  return { version: 1, status, declared: entries.length, verified, mechanicalOnly: true,
    note: '只核字节与登记摘要是否相符；不判定图稿的业务语义（人工审查）', entries };
}

export async function checkpoint({ project, diagramId, baseRevision = null, metadataVersion = 1, xml, metadata, retention = 'private', message = '', authoredSourceRoot = null }) {
  requireValue(['private', 'no-retain'].includes(retention), 'retention must be private or no-retain');
  const root = await fs.realpath(path.resolve(project));
  const lock = await acquireWriterLock(root, diagramId);
  try {
    const before = await current(root, diagramId);
    requireValue((before?.sourceRevision || null) === baseRevision, `parent revision changed: expected ${baseRevision || 'none'}, got ${before?.sourceRevision || 'none'}`);
    const bindings = validateBindings({ ...metadata, schemaVersion: 1, kind: 'bindings', diagramId, baseRevision: baseRevision || 'initial', metadataVersion });
    const document = parseDrawio(xml);
    const failures = [...validateGraph(document), ...rejectActiveContent(document)];
    const pageCells = new Map(document.pages.map(page => [page.id, new Set(page.cells.map(cell => cell.id))]));
    for (const node of bindings.nodes) if (!pageCells.get(node.pageId)?.has(node.cellId)) failures.push(`binding references missing node ${node.pageId}/${node.cellId}`);
    requireValue(failures.length === 0, failures.join('; '));
    const sourceAudit = await auditSourceInputs({ projectRoot: root, authoredSourceRoot, bindings, xml });
    const revision = nowRevision();
    const parent = path.join(diagramRoot(root, diagramId), 'revisions');
    await fs.mkdir(parent, { recursive: true });
    const temp = path.join(parent, `.${revision}.${crypto.randomUUID()}.tmp`);
    const target = path.join(parent, revision);
    await fs.mkdir(temp);
    try {
      const publicValue = publicBindings(bindings, retention);
      const graph = { schemaVersion: 1, diagramId, sourceRevision: revision, pages: document.pages.map(page => ({ id: page.id, name: page.name, cells: page.cells.map(({ id, parent, source, target, edge, vertex, label }) => ({ id, parent, source, target, edge, vertex, label })) })) };
      await fs.writeFile(path.join(temp, 'diagram.drawio'), document.xml);
      await fs.writeFile(path.join(temp, 'bindings.json'), JSON.stringify(publicValue, null, 2) + '\n');
      if (retention === 'private') await fs.writeFile(path.join(temp, 'evidence.private.json'), JSON.stringify({ schemaVersion: 1, diagramId, sourceRevision: revision, sourceInputs: bindings.sourceInputs }, null, 2) + '\n');
      await fs.writeFile(path.join(temp, 'graph.json'), JSON.stringify(graph, null, 2) + '\n');
      const check = { status: 'PASS', generator: 'yondesign/diagram-source-check@1', target: { diagramId, sourceRevision: revision, drawioSha256: document.sha256 }, checks: [{ name: 'xml-structure', status: 'PASS' }, { name: 'source-bindings', status: sourceAudit.status }], sourceAudit, claimsSourceVerification: sourceAudit.status === 'VERIFIED', retention };
      await fs.writeFile(path.join(temp, 'source-check.json'), JSON.stringify(check, null, 2) + '\n');
      const files = (await allFiles(temp)).filter(name => name !== 'source-manifest.json');
      const hashes = Object.fromEntries(await Promise.all(files.map(async name => [name, (await fileInfo(path.join(temp, name))).sha256])));
      const manifest = { schemaVersion: 1, kind: 'source-manifest', diagramId, sourceRevision: revision, parentRevision: baseRevision, message, metadataVersion, drawioSha256: document.sha256, bindingsSha256: hashes['bindings.json'], files, hashes };
      await fs.writeFile(path.join(temp, 'source-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
      await fs.rename(temp, target);
      await atomicWrite(path.join(diagramRoot(root, diagramId), 'diagram.drawio'), document.xml);
      await atomicWrite(path.join(diagramRoot(root, diagramId), 'bindings.json'), JSON.stringify(publicValue, null, 2) + '\n');
      const workInfo = await fileInfo(path.join(diagramRoot(root, diagramId), 'diagram.drawio'));
      await atomicWrite(path.join(diagramRoot(root, diagramId), 'current.json'), JSON.stringify({ schemaVersion: 1, diagramId, sourceRevision: revision, metadataVersion, workSha256: workInfo.sha256 }, null, 2) + '\n');
      return { diagramId, sourceRevision: revision, sourceManifest: path.join(target, 'source-manifest.json'), drawioSha256: document.sha256, sourceAudit };
    } catch (error) { await fs.rm(temp, { recursive: true, force: true }); throw error; }
  } finally { await lock.release(); }
}

export async function importDiagram({ project, diagramId, file, baseRevision = null, metadata, retention = 'private', message = 'external import' }) {
  const source = await realProjectFile(project, file);
  const xml = await fs.readFile(source, 'utf8');
  return checkpoint({ project, diagramId, baseRevision, metadataVersion: metadata.metadataVersion || 1, xml, metadata, retention, message });
}

export async function loadRevision(project, diagramId, revision) {
  requireValue(validId(revision), 'invalid revision');
  let lastMissing = null;
  for (const diagramDirectory of diagramRootCandidates(project, diagramId)) {
    const root = path.join(diagramDirectory, 'revisions', revision);
    const manifestFile = path.join(root, 'source-manifest.json');
    try {
      const manifest = await readJson(manifestFile);
      requireValue(manifest.sourceRevision === revision && manifest.diagramId === diagramId, 'source manifest identity mismatch');
      for (const name of manifest.files) requireValue((await fileInfo(path.join(root, name))).sha256 === manifest.hashes[name], `source revision drift: ${name}`);
      // 来源核验结论要能随修订一起被读到（复用/审计都读它）；旧根里的历史修订可能根本没有这个文件，
      // 那时如实给 null 让上层落 NOT_MEASURED，而不是拿"读不到"当成"核过了"或"没核过"。
      let sourceCheck = null;
      try { sourceCheck = await readJson(path.join(root, 'source-check.json')); } catch (error) { if (error?.code !== 'ENOENT') throw error; }
      return { root, manifestFile, manifest, sourceCheck, xml: await fs.readFile(path.join(root, 'diagram.drawio'), 'utf8'), bindings: await readJson(path.join(root, 'bindings.json')), graph: await readJson(path.join(root, 'graph.json')), manifestSha256: (await fileInfo(manifestFile)).sha256 };
    } catch (error) {
      if (error?.code === 'ENOENT') { lastMissing = error; continue; }
      throw error;
    }
  }
  throw lastMissing ?? new Error(`source revision not found: ${diagramId}/${revision}`);
}
