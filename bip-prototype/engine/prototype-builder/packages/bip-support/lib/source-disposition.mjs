import crypto from 'node:crypto';
import {isVerifiedStructureResult} from './source-structure-bindings.mjs';
const tableSeparator = line => /^\s*\|(?:\s*:?-{3,}:?\s*\|)+\s*$/.test(line || '');
// Preserve adjacent digit-comma-digit sequences as literal text. They may be
// grouped numbers or numeric lists; do not decide their business meaning here.
export function splitRequirementPieces(line) {
  const grouped = /(?<![\d,])\d+(?:,\d+)+(?:\.\d+)?(?![\d,])/g;
  const protectedCommas = new Set();
  for (const hit of line.matchAll(grouped)) for (let i = 0; i < hit[0].length; i++) if (hit[0][i] === ',') protectedCommas.add(hit.index + i);
  const parts = []; let start = 0;
  for (let i = 0; i < line.length; i++) if ('。；;，,'.includes(line[i]) && !protectedCommas.has(i)) { parts.push(line.slice(start, i)); start = i + 1; }
  parts.push(line.slice(start));
  return parts.map(part => part.replace(/^[-*]\s+/, '').trim()).filter(part => part.length >= 4);
}
const pieces = splitRequirementPieces;

// These are the two explicit provenance forms used by the current raw inputs,
// not a QA keyword filter. A complete closing sentence precedes any separately
// required business text. Only known noun sets can change order; no new noun,
// value, behavior, caller declaration or partial fragment grants an exemption.
function exactNames(text,names,separator){
  const values=text.split(separator);
  return values.length===names.length&&new Set(values).size===names.length&&values.every(value=>names.includes(value));
}
function qaProvenancePrefix(line){
  // Markdown permits table rows without a leading pipe. Never classify even a
  // matching prefix of a table cell or an otherwise ambiguous pipe-bearing line.
  if(line.includes('|'))return null;
  const start=/^ */.exec(line)[0].length,end=line.indexOf('。',start);
  if(start>3||end<0)return null;
  const sourceQuote=line.slice(start,end+1),compact=sourceQuote.replace(/[ \t\u3000]/g,'');
  const local=/^这是本地隔离QA示例[；;]下面给定的(.+)都是测试数据[，,]不是企业主数据。$/.exec(compact);
  const generic=/^这是(?:独立通用|通用独立)QA示例[，,]不代表(.+)。$/.exec(compact);
  const rule=local&&exactNames(local[1],['编码','层级','日期','金额'],/[、和及]/)?'local-isolated-qa-data/v1':
    generic&&exactNames(generic[1],['能源业务公式','企业主数据'],/或/)?'independent-general-qa-origin/v1':null;
  return rule?{start,sourceQuote,prefixEnd:end+1,rule}:null;
}
const digest = value => crypto.createHash('sha256').update(value).digest('hex');

// Only guard the provenance recognizer. Existing treatment of quoted/code/table
// requirements is unchanged. Ambiguous prose introductions remain conservative.
function provenanceGuards(lines) {
  let fence = null, introduced = false;
  const quotes = [], pairs = new Map([['“','”'],['‘','’'],['「','」'],['『','』']]);
  const closers = new Set(pairs.values()), symmetric = new Set(['"', "'", '\x60']);
  return lines.map(line => {
    const marker = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1][0] === fence.char && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
      return true;
    }
    if (marker) { fence = {char:marker[1][0], length:marker[1].length}; return true; }
    const blocked = introduced || quotes.length > 0 || /^(?: {4}| {0,3}\t)/.test(line);
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '\\') { i++; continue; }
      if (pairs.has(char)) quotes.push(pairs.get(char));
      else if (closers.has(char)) {
        if (quotes.at(-1) === char) quotes.pop(); else introduced = true;
      } else if (symmetric.has(char)) {
        if (quotes.at(-1) === char) quotes.pop(); else quotes.push(char);
      }
    }
    // A preceding display/assignment/quotation/conditional introduction makes
    // a later identical string ambiguous. Do not infer where that scope ends.
    if (/[:：=（(]\s*$/.test(line) || /^\s*[><]/.test(line) ||
        /<<[-~]?\s*['"]?[\w]+['"]?\s*$/.test(line) ||
        /^\s*(?:echo|printf|cat|node|python\d*|sh|bash|zsh)\b/.test(line) ||
        /^\s*(?:#{1,6}\s*)?(?:若|如果|当|假如|只要|除非|历史|旧版|此前|原方案|引用|原文)/.test(line) ||
        /(?:本段|以下|下面|下述).*(?:历史|旧版|引用|原文|文案)/.test(line)) introduced = true;
    return blocked;
  });
}

// Only a label immediately followed by a syntactically valid Markdown table is structural.
export function sourceParts(text, declarations = [], {strictStructure = false, structureVerification = null, includeOccurrences = false} = {}) {
  const source = String(text || ''), lines = source.split('\n');
  if (!Array.isArray(declarations)) throw Error('contextDeclarations must be an array');
  const expected = crypto.createHash('sha256').update(source).digest('hex'), indices = new Set();
  for (const item of declarations) {
    if (!item || Object.keys(item).some(k => !['sourceSha256','lineNumber','lineSha256','classification'].includes(k)) || item.sourceSha256 !== expected || !Number.isSafeInteger(item.lineNumber) || item.lineNumber < 1 || item.lineNumber > lines.length || typeof item.lineSha256 !== 'string' || item.lineSha256 !== crypto.createHash('sha256').update(lines[item.lineNumber-1]).digest('hex') || item.classification !== 'CONTEXT_PENDING_REVIEW' || !lines[item.lineNumber-1].trim() || indices.has(item.lineNumber-1)) throw Error('contextDeclarations must bind unique complete source lines to the exact requirement SHA and bind a whole line digest and pending classification');
    const index = item.lineNumber-1;
    if (tableSeparator(lines[index]) || (lines[index].includes('|') && !tableSeparator(lines[index+1]))) throw Error('contextDeclarations cannot classify table data rows');
    indices.add(index);
  }
    const fenceIndices = new Set();
  if (structureVerification != null) {
    if (!isVerifiedStructureResult(structureVerification)) throw Error('fact fence formatting requires a fresh verified structure result');
    if (structureVerification.sourceSha256 !== expected) throw Error('fact fence formatting requires the same complete source SHA');
    let at = 0;
    const starts = lines.map(line => {const start = at; at += line.length + 1; return start;});
    for (const item of structureVerification.factFences) {
      const index = item.lineNumber - 1, line = lines[index];
      if (!Number.isSafeInteger(item.lineNumber) || index < 0 || index >= lines.length || fenceIndices.has(index)
        || !['opening','closing'].includes(item.role) || item.sourceSha256 !== expected
        || item.start !== starts[index] || item.end !== starts[index] + line.length
        || source.slice(item.start,item.end) !== item.sourceQuote || item.sourceQuote !== line
        || crypto.createHash('sha256').update(line).digest('hex') !== item.lineSha256)
        throw Error('verified fact fence must bind a unique exact complete source line');
      fenceIndices.add(index);
    }
  }
  const required = [], pending = [], structural = [], sourceProvenance = [], requiredOccurrences = [];
  const guarded = provenanceGuards(lines);
  let offset = 0;
  lines.forEach((line, index) => {
    const lineStart = offset; offset += line.length + 1;
    const requirePieces = (quotes, from = 0) => {
      let cursor = from;
      for (const sourceQuote of quotes) {
        required.push(sourceQuote);
        if (includeOccurrences) {
          const at = line.indexOf(sourceQuote, cursor);
          if (at < cursor) throw Error('required source occurrence cannot be located in its physical original line');
          const start = lineStart + at, end = start + sourceQuote.length;
          requiredOccurrences.push({lineNumber:index+1,start,end,sourceQuote,sha256:digest(sourceQuote)});
          cursor = at + sourceQuote.length;
        }
      }
    };
    // Explicit pending declarations retain precedence over automatic provenance.
    if (fenceIndices.has(index) && !indices.has(index)) return;
    if (/^\s*$/.test(line) || tableSeparator(line)) return;
    const header = /^\s*#/.test(line) || (line.includes('|') && tableSeparator(lines[index+1]));
    if (header) { if (indices.has(index)) pending.push(line.trim()); else if (strictStructure) {requirePieces([line.trim()]); structural.push(line.trim());} return; }
    if (/^\s*初始模拟数据[：:]\s*$/.test(line)) {
      let next = index+1; while (next < lines.length && /^\s*$/.test(lines[next])) next++;
      if (/^\s*\|/.test(lines[next] || '') && tableSeparator(lines[next+1])) return;
    }
    if (indices.has(index)) { pending.push(...pieces(line)); return; }
    const provenance = !guarded[index] && qaProvenancePrefix(line);
    if (provenance && !/^[ \t]*[”’"'」』\x60]/.test(line.slice(provenance.prefixEnd))) {
      const start = lineStart + provenance.start, sourceQuote = provenance.sourceQuote, end = start + sourceQuote.length;
      sourceProvenance.push({classification:'SOURCE_PROVENANCE',rule:provenance.rule,
        binding:'sourceParts input text; structured wrappers use requiredNarrative',
        sourceSha256:expected,lineNumber:index+1,lineSha256:digest(line),sourceLine:line,start,end,sourceQuote});
      requirePieces(pieces(line.slice(provenance.prefixEnd)),provenance.prefixEnd);
    } else requirePieces(pieces(line));
  });
  return {required, pending, structural, declarations, sourceProvenance,
    ...(includeOccurrences ? {requiredOccurrences} : {})};
}
