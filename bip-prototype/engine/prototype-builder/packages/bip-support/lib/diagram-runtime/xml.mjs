// This parser ships with the BIP family runtime closure as well as the aggregate re-export path.
import zlib from 'node:zlib';
import { requireValue, sha256 } from './common.mjs';

const MAX_SOURCE = 10 * 1024 * 1024;
const MAX_INFLATED = 24 * 1024 * 1024;
const MAX_PAGES = 64;
const MAX_CELLS = 10000;

function decodeEntities(value) {
  return value.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
export function stripTags(value) { return decodeEntities(String(value ?? '').replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim(); }
function attrs(source) {
  const out = {};
  for (const match of source.matchAll(/\s([:\w.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[match[1]] = decodeEntities(match[2] ?? match[3] ?? '');
  return out;
}
function inflateDiagram(text) {
  const decoded = Buffer.from(text.trim(), 'base64');
  requireValue(decoded.length <= MAX_SOURCE, 'compressed diagram exceeds byte limit');
  const inflated = zlib.inflateRawSync(decoded, { maxOutputLength: MAX_INFLATED });
  return decodeURIComponent(inflated.toString('utf8'));
}

export function normalizeDrawio(input) {
  requireValue(typeof input === 'string' && input.length > 0, 'diagram XML is required');
  requireValue(Buffer.byteLength(input) <= MAX_SOURCE, 'diagram exceeds byte limit');
  requireValue(!/<!DOCTYPE|<!ENTITY/i.test(input), 'DTD and external entities are not allowed');
  let xml = input.trim();
  // A standard XML declaration may precede either supported root. Remove it
  // before wrapping a bare mxGraphModel, where it would otherwise be invalid.
  if (/^<\?xml(?=\s|\?)/.test(xml)) {
    const declaration = xml.match(/^<\?xml\s+version\s*=\s*(?:"1\.[01]"|'1\.[01]')(?:\s+encoding\s*=\s*(?:"[A-Za-z][A-Za-z0-9._-]*"|'[A-Za-z][A-Za-z0-9._-]*'))?(?:\s+standalone\s*=\s*(?:"(?:yes|no)"|'(?:yes|no)'))?\s*\?>/);
    requireValue(declaration, 'invalid XML declaration');
    // Callers read XML as UTF-8; do not silently accept a conflicting declaration.
    const encoding = declaration[0].match(/\s+encoding\s*=\s*(?:"([^"]+)"|'([^']+)')/);
    requireValue(!encoding || /^utf-8$/i.test(encoding[1] ?? encoding[2]), 'unsupported XML encoding; expected UTF-8');
    xml = xml.slice(declaration[0].length).trimStart();
  }
  if (/^<mxGraphModel(?=[\s/>])/i.test(xml)) return `<mxfile host="yondesign"><diagram id="page-1" name="Page-1">${xml}</diagram></mxfile>`;
  requireValue(/^<mxfile(?=[\s/>])/i.test(xml), 'expected mxfile or mxGraphModel');
  return xml;
}

export function parseDrawio(input) {
  const xml = normalizeDrawio(input);
  const pages = [];
  const diagramPattern = /<diagram\b([^>]*)>([\s\S]*?)<\/diagram>/gi;
  for (const match of xml.matchAll(diagramPattern)) {
    const pageAttrs = attrs(match[1]);
    let body = match[2].trim();
    if (!/^<mxGraphModel\b/i.test(body)) body = inflateDiagram(body);
    requireValue(/^<mxGraphModel\b/i.test(body), `page ${pageAttrs.id || pages.length} has invalid content`);
    const cells = [];
    const objects = new Map();
    for (const object of body.matchAll(/<(?:object|UserObject)\b([^>]*)>([\s\S]*?)<\/(?:object|UserObject)>/gi)) {
      const objectAttrs = attrs(object[1]);
      const cell = object[2].match(/<mxCell\b([^>]*)\/?>(?:[\s\S]*?<\/mxCell>)?/i);
      if (cell) objects.set(attrs(cell[1]).id || objectAttrs.id, objectAttrs);
    }
    // Only scan opening tags here. A pattern that optionally consumes a closing
    // tag lets a self-closing root cell swallow the next non-self-closing cell.
    for (const cell of body.matchAll(/<mxCell\b([^>]*)>/gi)) {
      const item = attrs(cell[1]);
      if (!item.id) continue;
      const metadata = objects.get(item.id) || {};
      const rawLabel = metadata.label ?? metadata.value ?? item.value ?? '';
      cells.push({ id: item.id, parent: item.parent || null, source: item.source || null, target: item.target || null, edge: item.edge === '1', vertex: item.vertex === '1', label: stripTags(rawLabel), rawLabel, style: item.style || '', metadata });
    }
    pages.push({ id: pageAttrs.id || `page-${pages.length + 1}`, name: pageAttrs.name || `Page-${pages.length + 1}`, cells, xml: body });
  }
  requireValue(pages.length > 0 && pages.length <= MAX_PAGES, 'diagram page count is invalid');
  requireValue(pages.reduce((sum, page) => sum + page.cells.length, 0) <= MAX_CELLS, 'diagram cell count exceeds limit');
  return { xml, sha256: sha256(xml), pages };
}

export function validateGraph(document) {
  const failures = [];
  const pageIds = new Set();
  for (const page of document.pages) {
    if (pageIds.has(page.id)) failures.push(`duplicate page id: ${page.id}`);
    pageIds.add(page.id);
    const ids = new Set();
    for (const cell of page.cells) {
      if (ids.has(cell.id)) failures.push(`${page.id}: duplicate cell id ${cell.id}`);
      ids.add(cell.id);
    }
    for (const cell of page.cells) {
      if (cell.parent && !ids.has(cell.parent)) failures.push(`${page.id}:${cell.id}: missing parent ${cell.parent}`);
      if (cell.edge && (!cell.source || !cell.target || !ids.has(cell.source) || !ids.has(cell.target))) failures.push(`${page.id}:${cell.id}: invalid edge endpoints`);
    }
  }
  return failures;
}

export function rejectActiveContent(document) {
  const failures = [];
  for (const page of document.pages) for (const cell of page.cells) {
    const haystack = `${cell.rawLabel}\n${cell.style}\n${JSON.stringify(cell.metadata)}`;
    if (/(?:javascript\s*:|<script\b|\bon\w+\s*=)/i.test(haystack)) failures.push(`${page.id}:${cell.id}: active content`);
    if (/(?:https?:)?\/\//i.test(haystack)) failures.push(`${page.id}:${cell.id}: remote resource`);
  }
  return failures;
}
