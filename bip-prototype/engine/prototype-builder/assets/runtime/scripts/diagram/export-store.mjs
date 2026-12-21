import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { allFiles, fileInfo, requireValue, validId } from './common.mjs';
import { loadRevision, diagramRoot } from './store.mjs';
import { sanitizePng } from './png.mjs';

export async function recordExport({ project, diagramId, sourceRevision, pages, editorIdentity, renderConfig = {} }) {
  requireValue(Array.isArray(pages) && pages.length > 0, 'export pages required');
  const source = await loadRevision(project, diagramId, sourceRevision);
  const exportId = `export-${crypto.randomBytes(8).toString('hex')}`;
  const root = path.join(diagramRoot(project, diagramId), 'exports', exportId);
  const temp = `${root}.stage-${crypto.randomBytes(3).toString('hex')}`;
  await fs.mkdir(temp, { recursive: true });
  try {
    const seen = new Set();
    const pageExports = [];
    for (const page of pages) {
      requireValue(validId(page.pageId) && !seen.has(page.pageId), `invalid or duplicate export page ${page.pageId}`);
      seen.add(page.pageId);
      const sourceFile = path.resolve(page.file);
      const extension = path.extname(sourceFile).toLowerCase();
      requireValue(['.svg', '.png'].includes(extension), 'only SVG/PNG export files are accepted');
      const file = `${page.pageId}${extension}`;
      let removedMetadata = [];
      if (extension === '.png') {
        const sanitized = sanitizePng(await fs.readFile(sourceFile));
        await fs.writeFile(path.join(temp, file), sanitized.data);
        removedMetadata = sanitized.removed;
      } else await fs.copyFile(sourceFile, path.join(temp, file));
      pageExports.push({ pageId: page.pageId, pageName: page.pageName || page.pageId, file, ...(await fileInfo(path.join(temp, file))), ...(removedMetadata.length ? { removedMetadata } : {}) });
    }
    const files = pageExports.map(page => page.file).sort();
    const hashes = Object.fromEntries(pageExports.map(page => [page.file, page.sha256]));
    const manifest = { schemaVersion: 1, kind: 'export-manifest', diagramId, sourceRevision, sourceManifestSha256: source.manifestSha256, exportId, editorIdentity, renderConfig, pageExports, files, hashes };
    await fs.writeFile(path.join(temp, 'export-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    await fs.mkdir(path.dirname(root), { recursive: true });
    await fs.rename(temp, root);
    return { exportId, root, manifestFile: path.join(root, 'export-manifest.json') };
  } catch (error) { await fs.rm(temp, { recursive: true, force: true }); throw error; }
}
