import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { checkpoint, loadRevision } from './store.mjs';
import { recordExport } from './export-store.mjs';
import { requireValue, validId } from './common.mjs';
import { diagramRoot } from './store.mjs';
import { verifyExport, verifySourceRevision } from './verify.mjs';
import { PRODUCT_STATE_DIR } from '../../../../packages/core/src/product-identity.mjs';

function textResult(text, structuredContent) { return { content: [{ type: 'text', text }], ...(structuredContent ? { structuredContent } : {}) }; }
function errorResult(error) { return { content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : String(error)}` }], isError: true }; }

export async function runBridge({ project, runtime, drawioBaseUrl }) {
  const runtimeRoot = await fs.realpath(path.resolve(runtime));
  const runtimeRequire = createRequire(path.join(runtimeRoot, 'package.json'));
  const { McpServer } = runtimeRequire('@modelcontextprotocol/sdk/server/mcp.js');
  const { StdioServerTransport } = runtimeRequire('@modelcontextprotocol/sdk/server/stdio.js');
  const { Client } = runtimeRequire('@modelcontextprotocol/sdk/client/index.js');
  const { StdioClientTransport } = runtimeRequire('@modelcontextprotocol/sdk/client/stdio.js');
  const { z } = runtimeRequire('zod');
  const pkg = runtimeRequire(path.join(runtimeRoot, 'package.json'));
  const upstreamEntry = path.join(runtimeRoot, pkg.main || 'dist/index.js');
  await fs.access(upstreamEntry);
  const root = await fs.realpath(path.resolve(project));
  const clients = new Set();
  let active = null;

  async function makeClient() {
    const client = new Client({ name: 'prototype-builder-diagram-bridge', version: '1.0.0' });
    const transport = new StdioClientTransport({ command: process.execPath, args: [upstreamEntry], env: { ...process.env, ...(drawioBaseUrl ? { DRAWIO_BASE_URL: drawioBaseUrl } : {}) }, stderr: 'inherit' });
    await client.connect(transport); clients.add(client); return client;
  }
  const call = (client, name, args = {}) => client.callTool({ name, arguments: args });
  const structured = (result, name) => {
    if (result.isError) throw new Error(result.content?.map(item => item.text || '').join('\n') || `${name} failed`);
    requireValue(result.structuredContent, `${name} returned no structuredContent; runtime patch is missing`);
    return result.structuredContent;
  };
  async function barrier(client, expected, task) {
    const requestId = `sb-${crypto.randomBytes(8).toString('hex')}`;
    const begin = structured(await call(client, 'yondesign_begin_write', { request_id: requestId }), 'yondesign_begin_write');
    try {
      if (expected !== undefined && expected !== null) requireValue(begin.revision === expected, `editor revision changed: expected ${expected}, got ${begin.revision}`);
      await task(begin, requestId);
      return structured(await call(client, 'yondesign_snapshot', { request_id: requestId }), 'yondesign_snapshot');
    } finally { await call(client, 'yondesign_end_write', { request_id: requestId }).catch(() => {}); }
  }
  async function ensureActive(diagramId) { requireValue(active?.diagramId === diagramId, `diagram ${diagramId} is not the active session`); return active; }

  const server = new McpServer({ name: 'yondesign-diagram', version: '1.0.0' });
  server.registerTool('sb_diagram_open', { description: 'Open a project-bound diagram session. Restores a saved source revision when supplied.', inputSchema: { diagram_id: z.string(), source_revision: z.string().optional() } }, async ({ diagram_id, source_revision }) => {
    try {
      requireValue(validId(diagram_id), 'invalid diagram_id');
      if (active) { await active.client.close(); clients.delete(active.client); active = null; }
      const client = await makeClient(); const started = await call(client, 'start_session');
      const startedText = started.content?.map(item => item.text || '').join('\n') || '';
      const browserUrl = startedText.match(/Browser URL:\s*(http:\/\/localhost:\d+\?mcp=[^\s]+)/)?.[1] || null;
      if (source_revision) {
        const saved = await loadRevision(root, diagram_id, source_revision);
        await call(client, 'load_diagram', { path: path.join(saved.root, 'diagram.drawio') });
      }
      active = { diagramId: diagram_id, client, sourceRevision: source_revision || null };
      return textResult('Diagram session opened', { diagramId: diagram_id, sourceRevision: source_revision || null, browserUrl });
    } catch (error) { return errorResult(error); }
  });
  server.registerTool('sb_diagram_read', { description: 'Lock editor input briefly and return a fresh structured diagram snapshot.', inputSchema: { diagram_id: z.string() } }, async ({ diagram_id }) => {
    try { const state = await ensureActive(diagram_id); return textResult('Fresh diagram snapshot', await barrier(state.client, null, async () => {})); }
    catch (error) { return errorResult(error); }
  });
  server.registerTool('sb_diagram_create', { description: 'Create or explicitly reset the active diagram.', inputSchema: { diagram_id: z.string(), xml: z.string(), editor_revision: z.number().int().optional(), reset: z.boolean().default(false) } }, async ({ diagram_id, xml, editor_revision, reset }) => {
    try {
      const state = await ensureActive(diagram_id); requireValue(!state.sourceRevision || reset, 'existing saved diagram requires reset=true');
      const snapshot = await barrier(state.client, editor_revision, async () => { const result = await call(state.client, 'create_new_diagram', { xml }); if (result.isError) throw new Error(result.content?.[0]?.text || 'create failed'); });
      return textResult('Diagram created', snapshot);
    } catch (error) { return errorResult(error); }
  });
  server.registerTool('sb_diagram_edit', { description: 'Apply cell operations while manual editor input is locked.', inputSchema: { diagram_id: z.string(), editor_revision: z.number().int(), page_id: z.string().optional(), page_name: z.string().optional(), page_index: z.number().int().optional(), operations: z.array(z.object({ operation: z.enum(['add', 'update', 'delete']), cell_id: z.string(), new_xml: z.string().optional() })) } }, async ({ diagram_id, editor_revision, ...edit }) => {
    try { const state = await ensureActive(diagram_id); const snapshot = await barrier(state.client, editor_revision, async () => { const result = await call(state.client, 'edit_diagram', edit); if (result.isError) throw new Error(result.content?.[0]?.text || 'edit failed'); }); return textResult('Diagram edited', snapshot); }
    catch (error) { return errorResult(error); }
  });
  server.registerTool('sb_diagram_pages', { description: 'List or mutate pages while preserving the rest of the document.', inputSchema: { diagram_id: z.string(), operation: z.enum(['list', 'add', 'rename', 'delete']), editor_revision: z.number().int().optional(), page_id: z.string().optional(), page_name: z.string().optional(), new_name: z.string().optional() } }, async ({ diagram_id, operation, editor_revision, page_id, page_name, new_name }) => {
    try {
      const state = await ensureActive(diagram_id);
      if (operation === 'list') { const result = await call(state.client, 'list_pages'); if (result.isError) throw new Error(result.content?.[0]?.text || 'list pages failed'); return result; }
      const tool = { add: 'add_page', rename: 'rename_page', delete: 'delete_page' }[operation];
      const input = operation === 'add' ? { name: new_name || page_name } : { page_id, page_name, ...(operation === 'rename' ? { new_name } : {}) };
      const snapshot = await barrier(state.client, editor_revision, async () => { const result = await call(state.client, tool, input); if (result.isError) throw new Error(result.content?.[0]?.text || `${tool} failed`); });
      return textResult(`Page ${operation} complete`, snapshot);
    } catch (error) { return errorResult(error); }
  });
  server.registerTool('sb_diagram_checkpoint', { description: 'Persist a fresh editor snapshot and structured metadata as an immutable project source revision.', inputSchema: { diagram_id: z.string(), editor_revision: z.number().int(), parent_revision: z.string().optional(), metadata_version: z.number().int().default(1), metadata: z.record(z.string(), z.unknown()), retention: z.enum(['private', 'no-retain']).default('private'), message: z.string().optional() } }, async ({ diagram_id, editor_revision, parent_revision, metadata_version, metadata, retention, message }) => {
    try {
      const state = await ensureActive(diagram_id); const snapshot = await barrier(state.client, editor_revision, async () => {});
      const saved = await checkpoint({ project: root, diagramId: diagram_id, baseRevision: parent_revision || null, metadataVersion: metadata_version, xml: snapshot.xml, metadata, retention, message: message || '' });
      state.sourceRevision = saved.sourceRevision;
      return textResult('Diagram checkpoint saved', { ...saved, editorRevision: snapshot.revision });
    } catch (error) { return errorResult(error); }
  });
  server.registerTool('sb_diagram_export', { description: 'Export selected pages from an immutable source revision in a separate draw.io session.', inputSchema: { diagram_id: z.string(), source_revision: z.string(), pages: z.array(z.object({ page_id: z.string(), page_name: z.string().optional() })), format: z.enum(['svg', 'png']).default('svg') } }, async ({ diagram_id, source_revision, pages, format }) => {
    let client;
    const temp = await fs.mkdtemp(path.join(root, PRODUCT_STATE_DIR, 'diagram-export-'));
    try {
      const saved = await loadRevision(root, diagram_id, source_revision); client = await makeClient(); await call(client, 'start_session'); await call(client, 'load_diagram', { path: path.join(saved.root, 'diagram.drawio') }); await call(client, 'get_diagram');
      const exported = [];
      for (const page of pages) {
        const file = path.join(temp, `${page.page_id}.${format}`);
        const result = await call(client, 'export_diagram', { path: file, format, page_id: page.page_id });
        if (result.isError) throw new Error(result.content?.[0]?.text || `export failed for ${page.page_id}`);
        exported.push({ pageId: page.page_id, pageName: page.page_name || page.page_id, file });
      }
      const recorded = await recordExport({ project: root, diagramId: diagram_id, sourceRevision: source_revision, pages: exported, editorIdentity: pkg.name + '@' + pkg.version, renderConfig: { format } });
      return textResult('Diagram export recorded', recorded);
    } catch (error) { return errorResult(error); }
    finally { if (client) { await client.close(); clients.delete(client); } await fs.rm(temp, { recursive: true, force: true }); }
  });
  server.registerTool('sb_diagram_verify', { description: 'Verify an immutable source revision and optional recorded export.', inputSchema: { diagram_id: z.string(), source_revision: z.string(), export_id: z.string().optional() } }, async ({ diagram_id, source_revision, export_id }) => {
    try {
      const source = await loadRevision(root, diagram_id, source_revision); const sourceReport = await verifySourceRevision(source.root);
      const exportReport = export_id ? await verifyExport(path.join(diagramRoot(root, diagram_id), 'exports', export_id)) : null;
      const status = sourceReport.status === 'PASS' && (!exportReport || exportReport.status === 'PASS') ? 'PASS' : 'FAIL';
      return textResult(`Diagram verification ${status}`, { status, source: sourceReport, export: exportReport });
    } catch (error) { return errorResult(error); }
  });
  const transport = new StdioServerTransport();
  const close = async () => { for (const client of clients) await client.close().catch(() => {}); };
  process.once('SIGINT', () => close().finally(() => process.exit(0)));
  process.once('SIGTERM', () => close().finally(() => process.exit(0)));
  await server.connect(transport);
}
