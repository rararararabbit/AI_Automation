// Text evidence validation is not speaker authentication. A file hash or a role
// label cannot prove that a host received an actual user click/message. Hosts
// must preserve that event; this module rejects known non-answer text instead
// of turning an offered option, agent summary or terminal constraint into it.
const answerLabel = /(?:^|[\n\r。.!?？！；;])\s*(?:答(?:复)?|回答|用户(?:现在|随后|本次|明确|实际|再次|已|真实)*(?:答复|回复|确认|选择))\s*[：:]\s*|【用户(?:现在|随后|本次|明确|实际|再次|已|真实)*(?:答复|回复|确认|选择)】\s*/g;
const answerPrefix = /^\s*(?:(?:答(?:复)?|回答|用户(?:现在|随后|本次|明确|实际|再次|已|真实)*(?:答复|回复|确认|选择))\s*[：:]\s*|【用户(?:现在|随后|本次|明确|实际|再次|已|真实)*(?:答复|回复|确认|选择)】\s*)/;
const question = /[?？]|^(?:问(?:题)?|提问|question)\s*[：:]|^(?:(?:本次|这次|您|你)\s*)?(?:是否|要不要|带不带|需不需要)|(?:请选择|请问)/i;
const recommendation = /(?:[（(]\s*(?:推荐|recommended)\s*[）)]|推荐选项|默认选项|推荐选择)/i;
const summary = /(?:^|[\n\r。.!?？！；;])\s*(?:已收到|已确认|已接受|已选择|收到|确认结果)\s*[：:]|(?:^|[\n\r])\s*(?:assistant|助手|模型|智能体|思考(?:过程)?)\s*[：:]/i;
const unanswered = /(?:已答\s*0\s*[/／]|未(?:作出|进行)?(?:选择|回答|答复)|尚未(?:选择|回答|答复)|等待(?:用户|客户|您)(?:确认|答复|回复|选择)|确认选择\s*(?:disabled|禁用)|默认(?:选择|采用|选用|第[一1]项|首项|按(?:第[一1]项|首项))|选项(?:列表)?(?:的)?(?:第一项|首项))/i;
const optionLine = /^\s*(?:[-*+]\s+|\d+[.、)）\] ]\s*|[A-D][.、)）\] ]\s*|[①②③④⑤]\s*)(?:客户演示|需求调研|开发接入维护|代码生成|保留工作台外壳|不带(?:工作台)?外壳|带工作台|同意切换|(?:同意|确认|接受)?(?:切换为?|改为)?(?:标准左树右表|左表右卡)|不同意)/i;
const exampleHeading = /(?:^|\n)\s*(?:#{1,6}\s*)?(?:示例|举例|例如|假设|选项|候选项|推荐项|问卷选项|example|options)(?:[：:\s]|$)/i;

// Two adjacent, mutually exclusive short labels are a menu even when the host
// omits numbering, recommendation badges and an explicit "options" heading.
// Scope this to the current contiguous group: a later standalone reply or an
// explicit answer marker must remain usable without prescribing its wording.
const plainMenuLabels = {
  purpose:[/^(?:客户演示|演示用途|customer demo)$/i,/^(?:需求调研|requirements discovery)$/i,/^(?:开发接入维护|开发接入|开发维护|代码生成|交给开发继续接入和维护(?:代码)?|code generation)$/i],
  frame:[/^(?:保留(?:工作台)?外壳|带工作台(?:外壳)?|保留工作台|keep workbench shell)$/i,/^(?:不带(?:工作台)?外壳|不保留(?:工作台)?外壳|无工作台(?:外壳)?|no workbench shell)$/i],
  layout:[/^(?:(?:同意|确认|接受)(?:切换为?|改为)?标准左树右表|切换为标准左树右表|标准左树右表)(?:[，,](?:继续构建|继续))?$/,/^(?:(?:同意|确认|接受)(?:切换为?|改为)?左表右卡|切换为左表右卡|左表右卡)(?:[，,](?:继续构建|继续))?$/,/^(?:不同意(?:切换)?|拒绝切换)(?:[，,](?:停止构建|无法继续构建|不再构建|停止))?$/],
  deliveryFormat:[/^(?:单(?:文件)?\s*html|single html)$/i,/^(?:分离(?:的)?(?:文件|代码)?(?:目录)?|split files)$/i],
};
function inPlainMenu(source,start,end,dimension) {
  const patterns=plainMenuLabels[dimension];
  if(!patterns)return false;
  const lines=source.split(/\r?\n/);
  const first=source.slice(0,start).split('\n').length-1;
  const last=source.slice(0,Math.max(start,end-1)).split('\n').length-1;
  const label=line=>{
    // Decorations identify an offered menu; stripping them here never turns
    // the original marked text into an answer or changes a returned quotation.
    const value=String(line||'').trim()
      .replace(/^(?:[-*+]\s+|\d+[.、)）\] ]\s*|[A-D][.、)）\] ]\s*|[①②③④⑤]\s*)/i,'')
      .replace(/\s*[（(]\s*(?:推荐|recommended)\s*[）)]\s*$/i,'')
      .replace(/^[“”"'「『`]+|[“”"'」』`。.!！]+$/g,'').trim();
    return patterns.findIndex(pattern=>pattern.test(value));
  };
  if(dimension==='layout')for(const line of lines.slice(first,last+1)) {
    // One-line alternatives are still a menu, including a clipped label from
    // it. Comma-separated rejection/selection statements are not menu syntax.
    const parts=line.split(/\s*[/／|｜]\s*/);
    if(parts.length<2)continue;
    parts[0]=parts[0].split(/[：:]/).at(-1);
    const offered=parts.map(label);
    if(offered.every(value=>value>=0)&&new Set(offered).size>1)return true;
  }
  for(let index=first;index<=last;index++) {
    const choice=label(lines[index]);if(choice<0)continue;
    const offered=new Set([choice]);
    for(const step of [-1,1])for(let next=index+step;next>=0&&next<lines.length;next+=step) {
      const value=label(lines[next]);if(value<0)break;
      offered.add(value);
    }
    if(offered.size>1)return true;
  }
  return false;
}

function terminalOnly(text) {
  const value=text.replace(answerPrefix,'').trim();
  if (!/(?:\bpc\b|\bmobile\b|\bdesktop\b|移动|手机|电脑|桌面)/i.test(value)) return false;
  const rest=value.replace(/(?:\bpc\b|\bmobile\b|\bdesktop\b|\bonly\b|\bnot\b|\bno\b|\bjust\b|移动|手机|电脑|桌面|只要|仅要|只做|只需|本次|当前|只|仅|生成|页面|任务|产物|需要|不要|不需要|不做|无需|不生成|仅支持|支持|版本|端|的|和|与)/gi,'');
  return /^[\s，,。.;；、：:!！-]*$/.test(rest);
}
function candidates(quote) {
  const answers=[...quote.matchAll(answerLabel)];
  if (!answers.length) return [quote.trim()];
  return answers.map((match,index)=>{
    // Keep the answer marker so the surviving quote is still contiguous source.
    const marker=match[0].replace(/^[\n\r。.!?？！；;]\s*/,'');
    const start=match.index+match[0].length-marker.length;
    const end=index+1<answers.length?answers[index+1].index:quote.length;
    const tail=quote.slice(start,end).split(/\r?\n\s*(?:问(?:题)?|提问|question)\s*[：:]/i)[0];
    return tail.trim();
  }).filter(Boolean);
}
function contextOf(source,start,end) {
  const lineStart=source.lastIndexOf('\n',start-1)+1;
  const lineEnd=source.indexOf('\n',end);
  const line=source.slice(lineStart,lineEnd<0?source.length:lineEnd);
  const before=source.slice(0,start);
  let paragraph=before.split(/\r?\n[ \t]*\r?\n/).at(-1);
  const selected=source.slice(start,end);
  const after=/[。.!?？！；;\n\r]$/.test(selected)?'':source.slice(end).split(/[。.!?？！；;\n\r]/)[0];
  const localBefore=source.slice(0,start).split(/[。.!?？！；;\n\r]/).at(-1);
  const clauseBefore=source.slice(0,start).split(/[，,。.!?？！；;\n\r]/).at(-1);
  const clauseAfter=/[，,。.!?？！；;\n\r]$/.test(selected)?'':source.slice(end).match(/^[^，,。.!?？！；;\n\r]*/)[0];
  const rightBoundary=/[，,。.!?？！；;\n\r]$/.test(selected)?'':source[end+clauseAfter.length]||'';
  const inQuestion=question.test(clauseBefore+selected+clauseAfter)||/[?？]/.test(rightBoundary);

  // A later actual reply can follow an earlier suggestion in the same paragraph.
  let explicitReply=answerPrefix.test(source.slice(start,end));
  for(const marker of [...paragraph.matchAll(answerLabel)].reverse()) {
    paragraph=paragraph.slice(marker.index+marker[0].length);explicitReply=true;break;
  }
  const lineBefore=source.slice(lineStart,start);
  if(answerPrefix.test(lineBefore)) explicitReply=true;
  const fences=before.match(/(?:^|\n)\s*```/g)||[];
  return {line,inQuestion,local:localBefore+selected+after,paragraph:paragraph+selected+after,explicitReply,inExample:fences.length%2===1};
}
// A complete requirement sentence in a current requirements section is not an
// offered option merely because Markdown uses a bullet. Keep this exception
// frame-only; bare labels, numbered menus and unknown contexts remain unchanged.
function currentFrameBullet(context,source,start) {
  if(!/^\s*[-*+]\s+(?:保留工作台外壳|不带(?:工作台)?外壳|带工作台)[。.!！]\s*$/u.test(context.line))return false;
  const rawBefore=source.slice(0,start);
  if(rawBefore.lastIndexOf('<!--')>rawBefore.lastIndexOf('-->'))return false;
  const before=rawBefore.replace(/<!--[\s\S]*?(?:-->|$)/gu,text=>text.replace(/[^\r\n]/g,' '));
  const current=/^(?:使用场景|需求(?:说明|要求)?|(?:本次|当前|用户)(?:需求|要求|选择)|交付要求|页面要求|外壳(?:选择|要求)|用户(?:答复|回复|确认|选择))$/u;
  const blocked=/(?:历史|旧版|以往|未来|后续|将来|条件|如果|假设|示例|选项|候选|推荐|问卷|提案|建议)/u;
  const sections=[];let fence=null,offset=0;
  for(const line of before.split(/(\r\n|\n|\r)/u)) {
    if(/^(?:\r\n|\n|\r)$/u.test(line)){offset+=line.length;continue;}
    const delimiter=/^ {0,3}(\x60{3,}|~{3,})(.*)$/u.exec(line);
    if(fence){if(delimiter&&delimiter[1][0]===fence[0]&&delimiter[1].length>=fence.length&&!delimiter[2].trim())fence=null;offset+=line.length;continue;}
    if(delimiter){fence=delimiter[1];offset+=line.length;continue;}
    const heading=/^ {0,3}(#{1,6})[ \t]+(.+?)[ \t]*$/u.exec(line);
    if(heading){
      const level=heading[1].length,title=heading[2].replace(/[ \t]+#+[ \t]*$/u,'').replace(/[：:]$/u,'').trim();
      while(sections.length&&sections.at(-1).level>=level)sections.pop();
      sections.push({level,current:current.test(title),blocked:blocked.test(title),start:offset+line.length});
    }
    offset+=line.length;
  }
  if(fence||sections.some(section=>section.blocked))return false;
  const active=sections.findLast(section=>section.current);
  if(!active)return false;
  const preceding=before.slice(active.start);
  if(question.test(preceding)||recommendation.test(preceding)||summary.test(preceding)||unanswered.test(preceding)||exampleHeading.test(preceding))return false;
  if(/(?:^|[\n\r。；;])\s*(?:[-*+]\s+)?(?:如果|假如|若|仅当|仅在|除非|只有|当[^\n\r，,。]{1,40}时|(?:以下|下列|这些)?(?:是|为)?(?:可选项|选项|候选项)|历史|旧版)/u.test(preceding))return false;
  return true;
}
function acceptableOccurrence(source,start,end,dimension) {
  const context=contextOf(source,start,end);
  if(inPlainMenu(source,start,end,dimension))return false;
  if(context.inExample||context.inQuestion||recommendation.test(context.local))return false;
  if(optionLine.test(context.line)&&!(dimension==='frame'&&currentFrameBullet(context,source,start)))return false;
  if(/(?:\"label\"|\"options\"|\"recommended\")\s*:/.test(context.line))return false;
  // An answer marker does not turn an agent summary into a real user reply.
  if(summary.test(context.local)||unanswered.test(context.local))return false;
  if(!context.explicitReply&&(summary.test(context.paragraph)||unanswered.test(context.paragraph)||exampleHeading.test(context.paragraph)))return false;
  return true;
}

/** Return only contiguous decision statements from the current source. Mixed
 * Q+A quotes retain answer spans only; offered options and questions stay out.
 * This never infers a selected value and never authenticates arbitrary files. */
export function decisionEvidenceQuotes(quote,source,{dimension='purpose'}={}) {
  if(typeof quote!=='string'||typeof source!=='string'||!quote.trim()||!source.includes(quote))return [];
  const result=[];
  for(const candidate of candidates(quote)) {
    const body=candidate.replace(answerPrefix,'').trim();
    if(!body||question.test(body)||recommendation.test(body)||summary.test(candidate)||unanswered.test(body)||terminalOnly(candidate))continue;
    // A multi-line questionnaire without an explicit answer remains a question.
    if(!answerPrefix.test(candidate)&&candidate.includes('\n')&&candidate.split(/\r?\n/).some(line=>optionLine.test(line)||question.test(line)))continue;
    let valid=false;
    for(let start=source.indexOf(candidate);start!==-1;start=source.indexOf(candidate,start+1)) {
      if(acceptableOccurrence(source,start,start+candidate.length,dimension)){valid=true;break;}
    }
    if(valid&&!result.includes(candidate))result.push(candidate);
  }
  return result;
}
