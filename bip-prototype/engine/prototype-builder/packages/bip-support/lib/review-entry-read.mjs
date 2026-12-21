import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {TextDecoder} from 'node:util';

export const REVIEW_ENTRY_MAX_RESPONSE_BYTES = 16 * 1024;
const publicCli = fileURLToPath(new URL('../../../scripts/requirement-plan.mjs', import.meta.url));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const encode = value => JSON.stringify(value) + '\n';

/**
 * Read a contiguous, hash-bound slice of the physical canonical entry.
 * JSON is validated, never reconstructed: unknown keys and exact source bytes survive.
 * The returned text is the entire stdout response, including its final newline.
 * endOffset is the exclusive fragment boundary. nextOffset is the continuation
 * cursor and becomes -1 at EOF in the v2 contract. Prefer nextReadCommand;
 * complete=true and nextReadCommand=null end the read. Explicit EOF reads are
 * rejected so empty terminal reads cannot masquerade as complete review.
 */
export function readReviewEntryFragment({entryFile, offset = 0, sha256, node = process.execPath, cli = publicCli} = {}) {
  if (typeof entryFile !== 'string' || !entryFile.trim()) throw Error('read-review-entry requires --entry <review entry.json>');
  if (!/^(?:0|[1-9]\d*)$/.test(String(offset)) || !Number.isSafeInteger(Number(offset))) throw Error('Review entry offset must be a nonnegative safe integer byte offset');
  offset = Number(offset);
  if (sha256 !== undefined && (typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256))) throw Error('Review entry sha256 must be the complete 64-character lowercase SHA256');
  if (offset > 0 && sha256 === undefined) throw Error('Continuation reads require --sha256 from the first response; do not mix entry versions');

  const file = path.resolve(entryFile), bytes = fs.readFileSync(file), entrySha256 = digest(bytes);
  if (sha256 !== undefined && sha256 !== entrySha256) throw Error('Review entry SHA256 mismatch: the entry changed or belongs to another review; restart at offset 0 with the current bound entry');
  if (offset > bytes.length) throw Error('Review entry offset is beyond the end of the entry');
  const boundary = index => index === bytes.length || (bytes[index] & 0xc0) !== 0x80;
  if (!boundary(offset)) throw Error('Review entry offset must be a UTF-8 byte boundary');
  try {
    JSON.parse(new TextDecoder('utf-8', {fatal:true, ignoreBOM:true}).decode(bytes));
  } catch {
    throw Error('Review entry must contain valid UTF-8 JSON; its bytes were not changed');
  }
  if (offset === bytes.length) {
    throw Object.assign(Error('REVIEW_ENTRY_ALREADY_COMPLETE: offset is at EOF with no unread bytes. Stop after complete=true or nextReadCommand=null; nextOffset=-1 is the terminal cursor; endOffset is only the fragment boundary. An EOF request alone does not establish complete semantic review.'), {code:'REVIEW_ENTRY_ALREADY_COMPLETE'});
  }

  const responseAt = end => {
    const complete = end === bytes.length;
    return {
      schemaVersion:'prototype-builder.review-entry-fragment/v2', command:'read-review-entry',
      entryFile:file, entrySha256, encoding:'utf-8', offset, fragmentBytes:end - offset,
      endOffset:end, nextOffset:complete ? -1 : end, totalBytes:bytes.length, complete,
      fragment:bytes.subarray(offset, end).toString('utf8'),
      nextReadCommand:complete ? null : [node, cli, 'read-review-entry', '--entry', file, '--offset', String(end), '--sha256', entrySha256],
      stdoutMaxBytes:REVIEW_ENTRY_MAX_RESPONSE_BYTES
    };
  };
  const encodedAt = end => {
    const value = responseAt(end), text = encode(value);
    return {value, text, size:Buffer.byteLength(text)};
  };
  const finish = candidate => ({value:candidate.value, text:candidate.text});
  const limit = Math.min(bytes.length, offset + REVIEW_ENTRY_MAX_RESPONSE_BYTES);
  // The final response drops the next command. Try it separately because that
  // metadata reduction makes final/nonfinal response sizes non-monotonic.
  if (limit === bytes.length) {
    const final = encodedAt(bytes.length);
    if (final.size <= REVIEW_ENTRY_MAX_RESPONSE_BYTES) return finish(final);
  }
  const ends = [];
  for (let end = offset + 1; end <= limit && end < bytes.length; end++) if (boundary(end)) ends.push(end);
  let low = 0, high = ends.length - 1, best = null;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2), candidate = encodedAt(ends[middle]);
    if (candidate.size <= REVIEW_ENTRY_MAX_RESPONSE_BYTES) {
      best = candidate; low = middle + 1;
    } else high = middle - 1;
  }
  if (!best) throw Error('Review entry response metadata exceeds the 16384-byte stdout budget; use shorter entry and command paths');
  return finish(best);
}
