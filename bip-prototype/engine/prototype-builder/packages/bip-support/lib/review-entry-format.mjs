import {createHash} from 'node:crypto';
import {REVIEW_ENTRY_MAX_RESPONSE_BYTES} from './review-entry-read.mjs';

/** Lossless JSON layout for the physical review entry. Scalars are never shortened. */
export function serializeReviewEntry(value, {lineBytes = 1600} = {}) {
  if (!Number.isInteger(lineBytes) || lineBytes < 80) throw Error('Review line budget must be an integer of at least 80 bytes');
  const render = (item, depth = 0) => {
    const flat = JSON.stringify(item), pad = '  '.repeat(depth);
    if (item === null || typeof item !== 'object' || Buffer.byteLength(pad + flat) <= lineBytes) return flat;
    const array = Array.isArray(item), rows = array ? item.map((v, i) => [i, v]) : Object.entries(item);
    return (array ? '[' : '{') + '\n' + rows.map(([key, part]) =>
      '  '.repeat(depth + 1) + (array ? '' : JSON.stringify(key) + ': ') + render(part, depth + 1)
    ).join(',\n') + '\n' + pad + (array ? ']' : '}');
  };
  const text = render(JSON.parse(JSON.stringify(value))) + '\n', lines = text.trimEnd().split('\n');
  // Native file readers can fetch these complete line ranges together. A long
  // scalar must still use the byte reader, since a single line may be clipped.
  const ranges=[];
  if(lines.every(line=>Buffer.byteLength(line)<=2000)){
    let firstLine=1,bytesInRange=0;
    for(const [index,line] of lines.entries()){
      const bytes=Buffer.byteLength(line)+1;
      if(bytesInRange+bytes>12*1024){
        ranges.push({firstLine,lineCount:index-firstLine+1});
        firstLine=index+1;bytesInRange=0;
      }
      bytesInRange+=bytes;
    }
    ranges.push({firstLine,lineCount:lines.length-firstLine+1});
  }
  const reading = {
    complete:true, logicalData:'UNCHANGED', bytes:Buffer.byteLength(text), lines:lines.length,
    maxLineBytes:Math.max(...lines.map(line => Buffer.byteLength(line))),
    method:'BOUNDED_READ_REVIEW_ENTRY', encoding:'utf-8',
    entrySha256:createHash('sha256').update(text).digest('hex'),
    ...(ranges.length?{fileReadRanges:ranges}:{}),
    maxResponseBytes:REVIEW_ENTRY_MAX_RESPONSE_BYTES,
    targetLineBytes:lineBytes, scalarOverflow:lines.some(line => Buffer.byteLength(line) > lineBytes + 100)
  };
  return {text, reading};
}
