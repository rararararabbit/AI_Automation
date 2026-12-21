import {diagramEnvironmentRecovery} from '../../../../packages/bip-support/lib/diagram-environment-guidance.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fileInfo, readJson } from './common.mjs';

const runtimeRoot = fileURLToPath(new URL('../../', import.meta.url));
export async function doctor({ project, runtime, drawioBaseUrl, checkEditor = false }) {
  const checks = [];
  try { checks.push({ name: 'project', status: (await fs.stat(path.resolve(project))).isDirectory() ? 'PASS' : 'FAIL', path: path.resolve(project) }); }
  catch (error) { checks.push({ name: 'project', status: 'FAIL', message: error.message }); }
  const lock = await readJson(path.join(runtimeRoot, 'diagram', 'upstream.lock.json'));
  checks.push({ name: 'adapter-node', status: Number(process.versions.node.split('.')[0]) >= 22 ? 'PASS' : 'FAIL', observed: process.versions.node, required: lock.node });
  if (runtime) {
    const packageFile = path.join(path.resolve(runtime), 'package.json');
    try {
      const pkg = await readJson(packageFile);
      checks.push({ name: 'mcp-runtime', status: pkg.name === lock.mcpPackage && pkg.version === lock.mcpVersion ? 'PASS' : 'FAIL', observed: `${pkg.name}@${pkg.version}`, required: `${lock.mcpPackage}@${lock.mcpVersion}`, path: packageFile });
      checks.push({ name: 'mcp-entry', status: await fs.access(path.join(path.resolve(runtime), pkg.main || 'dist/index.js')).then(() => 'PASS').catch(() => 'FAIL') });
      const identity = await readJson(path.join(path.resolve(runtime), 'yondesign-diagram-runtime.json'));
      const expectedPatches = Object.fromEntries(await Promise.all(lock.patches.map(async relative => [path.basename(relative), (await fileInfo(path.join(runtimeRoot, 'diagram', relative))).sha256])));
      checks.push({ name: 'runtime-identity', status: identity.upstreamCommit === lock.commit && JSON.stringify(identity.patches) === JSON.stringify(expectedPatches) ? 'PASS' : 'FAIL', observed: identity, expected: { upstreamCommit: lock.commit, patches: expectedPatches } });
    } catch (error) { checks.push({ name: 'mcp-runtime', status: 'FAIL', message: error.message }); }
  } else checks.push({ name: 'mcp-runtime', status: 'NOT_CONFIGURED' });
  let editor = 'NOT_CONFIGURED';
  if (drawioBaseUrl) {
    try { const parsed = new URL(drawioBaseUrl); editor = ['http:', 'https:'].includes(parsed.protocol) ? 'CONFIGURED' : 'FAIL'; }
    catch { editor = 'FAIL'; }
  }
  checks.push({ name: 'drawio-editor', status: editor, url: drawioBaseUrl || null, note: drawioBaseUrl?.includes('embed.diagrams.net') ? 'public editor; not offline/private' : undefined });
  if (checkEditor) {
    let parsed; try { parsed = new URL(drawioBaseUrl); } catch {}
    const host = parsed?.hostname?.replace(/^\[|\]$/g, '');
    if (!parsed || !['http:', 'https:'].includes(parsed.protocol) || !['localhost', '127.0.0.1', '::1'].includes(host)) {
      checks.push({ name: 'drawio-editor-reachability', status: 'FAIL', message: '实时检查仅支持显式配置的本机回环地址' });
    } else {
      try {
        const response = await fetch(parsed, { signal: AbortSignal.timeout(2000), redirect: 'manual' });
        checks.push({ name: 'drawio-editor-reachability', status: response.ok ? 'PASS' : 'FAIL', httpStatus: response.status, note: '仅检查 HTTP 可达，不能证明画布身份或导出可用' });
      } catch (error) { checks.push({ name: 'drawio-editor-reachability', status: 'FAIL', message: '本机编辑器不可达：' + (error.cause?.code || error.name), note: '仅检查 HTTP 可达，不能证明画布身份或导出可用' }); }
    }
  } else checks.push({ name: 'drawio-editor-reachability', status: 'NOT_RUN', note: '默认离线配置检查不连接画布；需 --check-editor 验证回环地址是否可达' });
  return { status: checks.some(item => item.status === 'FAIL') ? 'FAIL' : checks.some(item => ['NOT_CONFIGURED'].includes(item.status)) ? 'BLOCKED' : 'PASS', statusScope: '配置与本地运行时检查；画布身份、导出及导航仍需实际验证', generator: 'yondesign/diagram-doctor@1', checks, upstream: lock, ...(checks.some(item=>['FAIL','NOT_CONFIGURED'].includes(item.status))?{recovery:diagramEnvironmentRecovery()}:{} ) };
}
