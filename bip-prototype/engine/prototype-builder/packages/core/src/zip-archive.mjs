import {createHash} from 'node:crypto';
import zlib from 'node:zlib';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const crcTable = [...Array(256)].map((_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = buf => { let c = 0xffffffff; for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const dosTime = date => ((date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() / 2)) & 0xffff;
const dosDate = date => (((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()) & 0xffff;

// Entries carry original bytes, a candidate raw DEFLATE stream and their Unix mode.
export function encodeZip(entries, stamp = new Date(1980, 0, 1)) {
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const entry of entries) {
    const {content, deflated} = entry;
    const nameBytes = Buffer.from(entry.name, 'utf8');
    const useDeflate = deflated.length < content.length;
    const payload = useDeflate ? deflated : content;
    const crc = crc32(content);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);          // UTF-8 file names, so Chinese asset paths survive extraction
    local.writeUInt16LE(useDeflate ? 8 : 0, 8);
    local.writeUInt16LE(dosTime(stamp), 10);
    local.writeUInt16LE(dosDate(stamp), 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(content.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    chunks.push(local, nameBytes, payload);

    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0);
    // High byte 3 = Unix. Measured, not guessed: with 0 (MS-DOS) Apple's /usr/bin/unzip treats the entry as a
    // DOS archive and re-encodes the UTF-8 name into the recipient's locale charset, which dies on the six
    // Chinese asset names with "cannot create ... Illegal byte sequence" (exit 50). Same archive, same name
    // bytes, same 0x0800 flag: only this byte flips the outcome. It also makes the Unix mode we already store
    // in external attributes self-consistent.
    record.writeUInt16LE(0x0314, 4);
    record.writeUInt16LE(20, 6);
    record.writeUInt16LE(0x0800, 8);
    record.writeUInt16LE(useDeflate ? 8 : 0, 10);
    record.writeUInt16LE(dosTime(stamp), 12);
    record.writeUInt16LE(dosDate(stamp), 14);
    record.writeUInt32LE(crc, 16);
    record.writeUInt32LE(payload.length, 20);
    record.writeUInt32LE(content.length, 24);
    record.writeUInt16LE(nameBytes.length, 28);
    record.writeUInt32LE(((0o100000 | (entry.mode & 0o7777)) << 16) >>> 0, 38); // mode from the index; no directory records are written
    record.writeUInt32LE(offset, 42);
    central.push(record, nameBytes);
    offset += 30 + nameBytes.length + payload.length;
  }

  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, directory, end]);
}

// Reads an archive back through its central directory, then follows each local header for the bytes. Length
// and CRC are checked against what the archive itself claims, so a truncated or silently rewritten entry
// cannot be reported as "the declared file".
export function readZip(archive) {
  const endAt = findEndOfCentralDirectory(archive);
  const total = archive.readUInt16LE(endAt + 10);
  let pointer = archive.readUInt32LE(endAt + 16);
  const entries = [];
  for (let i = 0; i < total; i += 1) {
    if (archive.readUInt32LE(pointer) !== 0x02014b50) throw new Error(`中央目录第 ${i} 项签名不对，档案可能被改写`);
    const method = archive.readUInt16LE(pointer + 10);
    const crc = archive.readUInt32LE(pointer + 16);
    const compressedSize = archive.readUInt32LE(pointer + 20);
    const uncompressedSize = archive.readUInt32LE(pointer + 24);
    const nameLength = archive.readUInt16LE(pointer + 28);
    const extraLength = archive.readUInt16LE(pointer + 30);
    const commentLength = archive.readUInt16LE(pointer + 32);
    const externalAttributes = archive.readUInt32LE(pointer + 38);
    const localOffset = archive.readUInt32LE(pointer + 42);
    const name = archive.slice(pointer + 46, pointer + 46 + nameLength).toString('utf8');
    pointer += 46 + nameLength + extraLength + commentLength;

    if (archive.readUInt32LE(localOffset) !== 0x04034b50) throw new Error(`${name}：本地头签名不对`);
    const dataStart = localOffset + 30 + archive.readUInt16LE(localOffset + 26) + archive.readUInt16LE(localOffset + 28);
    const payload = archive.slice(dataStart, dataStart + compressedSize);
    const content = method === 8 ? zlib.inflateRawSync(payload) : Buffer.from(payload);
    if (content.length !== uncompressedSize) throw new Error(`${name}：解压长度 ${content.length} 与档案声明 ${uncompressedSize} 不符`);
    if (crc32(content) !== crc) throw new Error(`${name}：CRC 与档案声明不符`);
    entries.push({ name, content, bytes: content.length, sha256: sha256(content), mode: (externalAttributes >>> 16) & 0o7777 });
  }
  if (pointer !== endAt) throw new Error('中央目录长度与结束记录不一致');
  return { entries, entryCount: total, bytes: archive.length, uncompressedBytes: entries.reduce((sum, entry) => sum + entry.bytes, 0), sha256: sha256(archive) };
}

function findEndOfCentralDirectory(archive) {
  for (let i = archive.length - 22; i >= 0 && i > archive.length - 65557; i -= 1) {
    if (archive.readUInt32LE(i) === 0x06054b50) return i;
  }
  throw new Error('找不到 ZIP 中央目录结束记录：这不是一个完整档案');
}
