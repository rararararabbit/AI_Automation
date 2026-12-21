// Attribute a leading skill invocation only when the complete business clause
// immediately after it is covered by an exact, original source-quote clause.
// The requirement bytes and hashes are never rewritten.
export function ownsLeadingSkillClause(source, sentence, quote) {
  if (typeof source !== 'string' || typeof sentence !== 'string' || typeof quote !== 'string') return false;
  const prefix = /^请使用[ \t]+\$(?:bip-)?prototype-builder[ \t]+/.exec(source);
  if (!prefix) return false;
  const first = source.split(/[。；;，,\n]/, 1)[0].trim();
  if (sentence.trim() !== first || !first.startsWith(prefix[0])) return false;
  const business = first.slice(prefix[0].length).trim();
  if (!/^(?:制作|生成|创建|构建|搭建).{2,}$/.test(business) || /(?:不|禁止|如果|假如|除非|历史|此前|该字样|此字样|上述字样)/.test(business)) return false;
  if (/(?:显示|展示|输出|保留|出现)[^。；;\n]{0,24}(?:\$(?:bip-)?prototype-builder|该字样|此字样|上述字样)/.test(source.slice(prefix[0].length))) return false;
  if (!source.includes(quote)) return false;
  return quote.split(/[。；;，,\n]/, 1)[0].trim() === business;
}
