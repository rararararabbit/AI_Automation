import fs from 'node:fs/promises';
import path from 'node:path';
import { allFiles, fileInfo, readJson, requireValue, sha256 } from './common.mjs';
import { validateNavigation } from './contracts.mjs';
import { parseDrawio, rejectActiveContent, validateGraph } from './xml.mjs';

export async function verifySourceRevision(root) {
  const manifestFile = path.join(root, 'source-manifest.json');
  const manifest = await readJson(manifestFile);
  const failures = [];
  for (const name of manifest.files || []) {
    try { if ((await fileInfo(path.join(root, name))).sha256 !== manifest.hashes?.[name]) failures.push(`modified: ${name}`); }
    catch { failures.push(`missing: ${name}`); }
  }
  try {
    const document = parseDrawio(await fs.readFile(path.join(root, 'diagram.drawio'), 'utf8'));
    failures.push(...validateGraph(document), ...rejectActiveContent(document));
  } catch (error) { failures.push(error.message); }
  return { status: failures.length ? 'FAIL' : 'PASS', generator: 'yondesign/diagram-source-verifier@1', target: { artifactManifest: 'source-manifest.json', manifestSha256: await fileInfo(manifestFile).then(value => value.sha256), diagramId: manifest.diagramId, sourceRevision: manifest.sourceRevision }, checks: [{ name: 'source-manifest', status: failures.length ? 'FAIL' : 'PASS', failures }] };
}

export async function verifyExport(root) {
  const manifestFile = path.join(root, 'export-manifest.json');
  const manifest = await readJson(manifestFile);
  const failures = [];
  for (const page of manifest.pageExports || []) {
    try { if ((await fileInfo(path.join(root, page.file))).sha256 !== page.sha256) failures.push(`modified export: ${page.file}`); }
    catch { failures.push(`missing export: ${page.file}`); }
  }
  return { status: failures.length ? 'FAIL' : 'PASS', generator: 'yondesign/diagram-export-verifier@1', target: { artifactManifest: 'export-manifest.json', manifestSha256: await fileInfo(manifestFile).then(value => value.sha256), sourceManifestSha256: manifest.sourceManifestSha256, exportId: manifest.exportId }, checks: [{ name: 'export-files', status: failures.length ? 'FAIL' : 'PASS', failures }] };
}

export async function verifyHandoff(root) {
  const manifestFile = path.join(root, 'handoff-manifest.json');
  const manifest = await readJson(manifestFile);
  const failures = [];
  const actual = (await allFiles(root)).filter(name => name !== 'handoff-manifest.json');
  const expected = [...(manifest.files || [])].sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) failures.push('handoff file set differs');
  for (const name of expected) {
    try { if ((await fileInfo(path.join(root, name))).sha256 !== manifest.hashes?.[name]) failures.push(`modified: ${name}`); }
    catch { failures.push(`missing: ${name}`); }
  }
  let navigation;
  try { navigation = validateNavigation(await readJson(path.join(root, 'navigation.json'))); }
  catch (error) { failures.push(error.message); }
  if (navigation) for (const node of navigation.nodes) for (const target of node.targets) {
    if (target.status !== 'resolved') continue;
    const file = path.join(root, target.artifactFile || target.href.split('?')[0]);
    try { if ((await fileInfo(file)).sha256 !== target.fileSha256) failures.push(`navigation target changed: ${target.href}`); }
    catch { failures.push(`navigation target missing: ${target.href}`); }
  }
  return { status: failures.length ? 'FAIL' : 'PASS', generator: 'yondesign/diagram-handoff-verifier@1', target: { artifactManifest: 'handoff-manifest.json', manifestSha256: await fileInfo(manifestFile).then(value => value.sha256), navigationSha256: await fileInfo(path.join(root, 'navigation.json')).then(value => value.sha256).catch(() => null) }, checks: [{ name: 'handoff-integrity', status: failures.length ? 'FAIL' : 'PASS', failures }] };
}
