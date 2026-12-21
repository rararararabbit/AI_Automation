import {decisionEvidenceQuotes} from './user-choice-evidence.mjs';

// Validate a declared shell choice. Page scope and delivery purpose never select it.
// Unrecognized or ambiguous wording remains a user clarification, not a fallback.
const noun = '(?:工作台(?:外壳|框架|壳)|工作台(?!外壳|框架|壳|首页|主页|页面|应用|功能)|导航(?:外壳|框架|壳)|外壳|壳)';
const modifier = '(?:当前|现有|标准|默认|完整|原有|任何|对应|整个|的|\\s)*';
const withoutVerb = '(?:不要保留|不要|不需要|无需|不含|不带|不保留|不使用|不采用|去掉|去除|移除|取消|隐藏|无)';
const without = new RegExp(withoutVerb + modifier + '(?:(?:左侧|侧边)(?:菜单|导航)[或和与、])?' + noun, 'g');
// A single explicit negation may govern a bounded list of navigation items.
// Keep the full clause: do not consume arbitrary words, cross a comma, or take
// a substring from a conditional, double negative or a workbench-page noun.
const listItem = '(?:首页|主页|(?:左侧|侧边)(?:菜单|导航)|业务流程图|' + noun + ')';
const withoutList = new RegExp('(^|[，,。.;；\\n\\r])(?:(?:我|我们|本次(?:页面)?|本场景|当前页面|该页面|页面)\\s*)?' + withoutVerb + modifier +
  '(' + listItem + '(?:\\s*(?:以及|[、和与或及])\\s*' + listItem + '){1,7})(?=\\s*(?:$|[，,。.;；!?？！\\n\\r]))', 'g');
const exactShellNoun = new RegExp('^' + noun + '$');
const withShell = new RegExp('(?:保留|使用|采用|包含|包括|需要|启用|显示|带上|带|有)' + modifier + noun, 'g');
const uncertain = /(?:是否|要不要|带不带|待确认|待定|无法判断|不能确定|[?？])|(?:并未|没有|没|未)(?:明确)?(?:说|提|声明|要求|确认|选择)|(?:不是|并非|没有)(?:无壳|不带|不要)|(?:不要|不应|不能|不许|不允许|不得|不可|无需)(?:再|继续)?(?:不带|不要|去掉|去除|移除|取消|隐藏|无壳)|(?:if|whether|unsure|not\s+(?:said|say|requested|request|confirmed|confirm))\b/i;
function choice(text) {
  if (uncertain.test(text)) return null;
  const values = new Set();
  let rest = text.replace(withoutList, (clause, boundary, items) => {
    if (!items.split(/\s*(?:以及|[、和与或及])\s*/u).some(item => exactShellNoun.test(item))) return clause;
    values.add('none');
    return boundary;
  });
  rest = rest.replace(without, () => { values.add('none'); return ''; });
  rest = rest.replace(/\b(?:no|without)\s+(?:a\s+|the\s+)?(?:workbench(?:\s+shell)?|shell)\b|\bshell[- ]less\b|\bframe\s*=\s*none\b/gi, () => { values.add('none'); return ''; });
  if (withShell.test(rest) || /\b(?:with|keep|retain|include|use)\s+(?:(?:a|the|existing|standard)\s+)*(?:workbench(?:\s+shell)?|shell)\b|\bframe\s*=\s*workbench\b/i.test(rest)) values.add('workbench');
  // Stateful regexes must not leak a previous quote's lastIndex.
  withShell.lastIndex = 0;
  return values.size === 1 ? [...values][0] : null;
}
// A file containing an agent's assumption is still not a user statement. Keep
// the full source paragraph: clipping after a comma can hide who made the choice.
// This rejects explicit self-authorization; it does not authenticate arbitrary files.
function agentAssumedChoice(context, quote) {
  // Ignore a separate instruction forbidding agent assumptions, while retaining
  // it if the claimed shell quote itself is clipped from that forbidden action.
  const prohibited = /(?:不要|不得|禁止|不许|不允许|不能|不应|无需)[^，,。.;；!?？！\n\r]{0,16}(?:执行者|执行代理|代理|助手|模型|智能体)[^，,。.;；!?？！\n\r]{0,100}/g;
  context = context.replace(prohibited, clause => clause.includes(quote) ? clause : '').replace(/\s+/g,' ');

  const delegated = /(?:执行者|执行代理|代理|助手|模型|智能体)[^。!?？！\n\r]{0,160}(?:代为决定|代答|自行(?:决定|选择|推断|假定)|按[^。!?？！\n\r]{0,60}默认|默认(?:选择|采用|保留|带|不带))|\b(?:agent|assistant|model)\b[^.!?\n\r]{0,160}\b(?:decided|chose|assumed|defaulted|inferred)\b/i;
  const noQuestion = /(?:自动权限|自动模式|无人值守|无法[^。!?？！\n\r]{0,30}(?:问卷|提问|询问))/;
  const assumed = /(?:默认|代为决定|代答|自行(?:决定|选择|推断|假定)|推定)/;
  const awaiting = /(?:等待|等候|待)(?:用户|客户|您)[^。!?？！\n\r]{0,12}(?:确认|答复|回复|选择)/;
  return delegated.test(context) || (noQuestion.test(context) && assumed.test(context)) || awaiting.test(context);
}
function hasExplicitShellStatement(quote, source, frame) {
  if (typeof quote !== 'string' || choice(quote) !== frame) return false;
  // A clipped "不带壳" inside "没说不带壳" is not a real user choice.
  for (let start = source.indexOf(quote); start !== -1; start = source.indexOf(quote, start + 1)) {
    let paragraphBefore = source.slice(0, start).split(/\r?\n[ \t]*\r?\n/).at(-1);
    const paragraphAfter = source.slice(start + quote.length).split(/\r?\n[ \t]*\r?\n/)[0];
    // Ordinary line wrapping does not change the speaker. An explicitly delimited
    // later user reply may, including a reply recorded after a proposal on one line.
    const reply = /(?:^|[。.!?？！；;\n\r])\s*(?:【用户(?:现在|随后|本次|明确|实际|再次|已|真实)*(?:答复|回复|确认|选择)】|用户(?:现在|随后|本次|明确|实际|再次|已|真实)*(?:答复|回复|确认|选择)\s*[：:])\s*/g;
    for (const match of [...paragraphBefore.matchAll(reply)].reverse()) {
      paragraphBefore = paragraphBefore.slice(match.index + match[0].length);
      break;
    }
    if (agentAssumedChoice(paragraphBefore + quote + paragraphAfter, quote)) continue;
    const before = source.slice(0, start).split(/[，,。.;；\n\r!?？！]/).at(-1);
    const after = source.slice(start + quote.length).split(/[，,。.;；\n\r!?？！]/)[0];
    if (choice(before + quote + after) === frame) return true;
  }
  return false;
}

export function hasExplicitShellChoice(quote,source,frame) {
  return decisionEvidenceQuotes(quote,source,{dimension:'frame'}).some(statement=>hasExplicitShellStatement(statement,source,frame));
}
