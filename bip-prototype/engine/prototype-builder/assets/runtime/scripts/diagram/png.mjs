import { requireValue } from './common.mjs';

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'pHYs']);

export function sanitizePng(input) {
  const data = Buffer.from(input);
  requireValue(data.length >= 20 && data.subarray(0, 8).equals(SIGNATURE), 'invalid PNG signature');
  const chunks = [SIGNATURE];
  const removed = [];
  let offset = 8;
  let sawHeader = false, sawData = false, sawEnd = false;
  while (offset < data.length) {
    requireValue(offset + 12 <= data.length, 'truncated PNG chunk');
    const length = data.readUInt32BE(offset);
    requireValue(length <= 32 * 1024 * 1024 && offset + 12 + length <= data.length, 'invalid PNG chunk length');
    const type = data.subarray(offset + 4, offset + 8).toString('ascii');
    const chunk = data.subarray(offset, offset + 12 + length);
    if (type === 'IHDR') sawHeader = true;
    if (type === 'IDAT') sawData = true;
    if (type === 'IEND') sawEnd = true;
    if (KEEP.has(type)) chunks.push(chunk); else removed.push(type);
    offset += chunk.length;
    if (type === 'IEND') break;
  }
  requireValue(sawHeader && sawData && sawEnd, 'PNG is missing required chunks');
  requireValue(offset === data.length, 'PNG has trailing data');
  return { data: Buffer.concat(chunks), removed };
}
