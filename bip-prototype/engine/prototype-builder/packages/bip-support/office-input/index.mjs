import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import { attachProseDocumentFields } from '../lib/document-field-semantics.mjs';
import { resolveOfficePython } from './python-runtime.mjs';

const execute = promisify(execFile);
const parser = fileURLToPath(new URL('./parser.py', import.meta.url));

/** Read-only parser. policy/previous are JSON file paths, out is an unused path. */
export async function parseRequirementInputs({ inputs, policy, previous, out, mediaDirectory, python } = {}) {
  if (!Array.isArray(inputs) || !inputs.length || inputs.some(p => typeof p !== 'string')) {
    throw new TypeError('inputs must be a nonempty array of local file paths');
  }
  // This JSON protocol is UTF-8 even when the host inherits a legacy Windows code page.
  const args = ['-X', 'utf8', parser, ...inputs.flatMap(p => ['--input', path.resolve(p)])];
  for (const [flag, value] of [['--policy', policy], ['--previous', previous], ['--out', out], ['--media-dir', mediaDirectory]]) {
    if (value !== undefined) {
      if (typeof value !== 'string') throw new TypeError(flag + ' must be a local JSON path');
      args.push(flag, path.resolve(value));
    }
  }
  const runtime = await resolveOfficePython(python);
  let stdout;
  try {
    ({ stdout } = await execute(runtime.command, [...runtime.args, ...args], {
      encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, timeout: 60000, windowsHide: true,
      env: runtime.env
    }));
  } catch (error) {
    // Parse errors have a structured report and exit 2; process failures are not fabricated as reports.
    if (error.code !== 2) throw error;
    stdout = error.stdout;
  }
  const result = JSON.parse(out ? await fs.readFile(path.resolve(out), 'utf8') : stdout);
  if (result.schemaVersion !== 1 || !Array.isArray(result.documents)) throw new Error('Invalid Office parser response');
  attachProseDocumentFields(result);
  if (!result.documents.some(doc => doc.kind === 'html')) return result;
  // The field parser locates properties inside a Markdown row. For a row
  // projected from HTML, retain the exact cell span and bind it to the frozen
  // HTML row's evidence, which can be replayed after the input is relocated.
  const htmlRows = new Map();
  for (const row of result.sourceMap) {
    if (row.source.kind !== 'html' || !row.source.row) continue;
    const text = result.normalizedText.slice(row.start, row.end);
    htmlRows.set(row.start + text.length - text.trimStart().length, row);
  }
  for (const field of result.fields) {
    if (field.source?.kind !== 'markdown-field-table') continue;
    const row = htmlRows.get(field.source.start);
    if (!row) continue;
    // Keep the canonical Markdown row locator used by STRUCTURE_V2. The
    // generic prose fallback annotation is not part of that locator.
    delete field.source.origin;
    for (const property of Object.values(field.properties)) {
      for (const item of property.sources) {
        if (item.source.start < row.start || item.source.end > row.end ||
            result.normalizedText.slice(item.source.start, item.source.end) !== item.quote) {
          throw Error('HTML field property does not match its source row: ' + field.name);
        }
        item.evidenceId = row.evidenceId;
      }
    }
  }
  return result;
}
