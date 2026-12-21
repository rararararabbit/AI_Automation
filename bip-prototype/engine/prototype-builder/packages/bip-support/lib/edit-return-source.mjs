// Conservative structural checks, not natural-language or authorship proof.
const cleanSentence=value=>String(value??'').trim().replace(/[。！？!?]$/u,'').trim();
const titleKey=value=>String(value??'').trim().replace(/(?:页面|页)$/u,'');
const returnList=/(?:返回(?:到|至)?|回到|回至|回(?=(?:原|该|当前|上一级)?列表))[^。！？!?；;\n]{0,24}?列表(?:页)?/;
const bareReturn=/^(?:支持)?(?:(?:保存|保存为草稿|取消)(?:、|和|及))*返回列表$/u;
const bareCancel=/^取消(?:后)?返回列表(?:且不保存修改)?$/u;
const saveOnly=/^保存(?:成功)?后(?:进入|跳转至|跳转到|返回|回到)(?:该|本|当前)?[\p{L}\p{N}]{0,20}(?:详情|详情页|列表|列表页)(?:，(?:(?:并)?提示保存成功|回到列表和刷新(?:页面)?后数据一致))?$/u;

function subjects(subject,pageTitles){
 const named=titleKey(subject),titles=pageTitles.map(titleKey).filter(Boolean);
 if(named==='编辑')return titles;
 if(!/^[\p{L}\p{N}]{2,}编辑$/u.test(named))return [];
 return titles.filter(title=>title.endsWith(named));
}
function directSubject(quote){
 const sentence=cleanSentence(quote),match=sentence.match(/^(.*?)(?:支持)?(?:(?:保存|保存为草稿|取消)(?:、|和|及))*返回列表$/u);
 return match?match[1]:null;
}
function belongsTo(subject,title,pageTitles){
 const owners=subjects(subject,pageTitles);
 return owners.length===1&&owners[0]===titleKey(title);
}

function navigationEntity(title,listTitle){
 const key=titleKey(title);if(!/编辑$/u.test(key))return null;
 const editor=key.replace(/编辑$/u,'');if(!editor)return null;
 if(!listTitle)return editor;
 const list=String(listTitle).trim().match(/^(.+)列表(?:页面|页)?$/u)?.[1];
 if(!list||(!list.endsWith(editor)&&!editor.endsWith(list)))return null;
 return list.length>=editor.length?list:editor;
}
function ownListTarget(target,title,listTitle,pageTitles=[title]){
 const entity=navigationEntity(title,listTitle);
 if(!entity)return false;
 if(['列表','列表页',entity+'列表',entity+'列表页'].includes(target))return true;
 const current=target.match(/^(?:本|该|当前)([\p{L}\p{N}]+)列表(?:页)?$/u)?.[1];
 // A deictic business-name suffix must identify exactly one editor; do not
 // borrow '订单' between purchase and sales editors or a different list route.
 return Boolean(current&&entity.endsWith(current)&&pageTitles.filter(value=>navigationEntity(value)?.endsWith(current)).length===1);
}
const combinedNavigationParts=quote=>cleanSentence(quote).replace(/[，,](?:不能误保存|不得误保存)$/u,'').match(/^(.*?)(?:取消(?:和|及|与)返回|返回(?:和|及|与)取消)(?:均|都)(?:返回(?:到|至)?|回到|回至)([\p{L}\p{N}]+)$/u);
const stripNavigationIntro=sentence=>sentence.replace(/^(?:本次)?(?:保存|草稿|取消|返回)(?:(?:、|和|及)(?:保存|草稿|取消|返回)){1,5}规则如下[：:]/u,'');
const dirtyConfirmation=/^未保存(?:时)?离开(?:应|需|需要)确认[，,](?:选择)?继续编辑保留(?:当前)?输入[，,](?:选择)?放弃才丢弃$/u;
// A mixed save/cancel/return sentence is syntax only here. Its source must
// separately establish a complete detail-to-edit transition for a unique editor.
function entryFlowControl(quote,title,pageTitles,listTitle){
 const parts=cleanSentence(quote).split(/[，,]/u);
 if(parts.length!==2||!saveOnly.test(parts[0]))return false;
 const target=parts[1].match(/^(?:取消(?:和|及|与)返回|返回(?:和|及|与)取消)(?:均|都)?(?:进入|返回(?:到|至)?|回到|回至)(.+)$/u)?.[1];
 return Boolean(target&&ownListTarget(target,title,listTitle,pageTitles));
}
function jointNavigation(quote,title,pageTitles,listTitle){
 const parts=combinedNavigationParts(quote);
 return Boolean(parts&&sectionSubject(parts[1],title,pageTitles)&&ownListTarget(parts[2],title,listTitle,pageTitles));
}
const topReturnParts=quote=>cleanSentence(quote).replace(/[，,]未保存输入需先选择保留或放弃$/u,'').match(/^(.*?)(?:顶部|页头)(?:的)?(?:返回按钮(?:返回(?:到|至)?|回到|回至)|返回(?:到|至)?)([\p{L}\p{N}]+)$/u);
const cancelParts=quote=>combinedNavigationParts(quote)||cleanSentence(quote).replace(/[，,](?:未保存修改需要确认[，,]放弃后不得误保存|不能误保存|不得误保存)$/u,'').match(/^(.*?)(?:点击)?取消(?:后)?(?:返回(?:到|至)?|回到|回至)([\p{L}\p{N}]+?)(?:且不保存修改)?$/u);
function sectionSubject(subject,title,pageTitles){
 const named=titleKey(subject.replace(/的$/u,''));
 return (!named||named==='编辑'||belongsTo(named,title,pageTitles))&&pageTitles.map(titleKey).filter(value=>value===titleKey(title)).length===1;
}
// New control-specific sentences require an edit chapter, or an entity chapter
// plus a unique named editor. They are not added to the unscoped prose fallback.
function sectionTopReturn(quote,title,pageTitles,listTitle){
 const match=topReturnParts(quote);
 return Boolean(match&&sectionSubject(match[1],title,pageTitles)&&ownListTarget(match[2],title,listTitle,pageTitles));
}
function sectionContextRisk(visible,section){
 const prefix=visible.slice(0,section.index),level=section[0].match(/^#+/u)[0].length,parents=[];
 const risk=/(?:历史|旧版|旧方案|旧规则|原方案|此前|以前|曾经|未来|假设|示例|举例|例如|如果|假如|仅当|仅在|只有|除非|待确认|尚未确认|暂不实施|暂不采用|仅供参考)/u;
 for(const match of prefix.matchAll(/^ {0,3}(#{1,6})[ \t]+([^\n]+)$/gm)){
  while(parents.length&&parents.at(-1).level>=match[1].length)parents.pop();
  parents.push({level:match[1].length,title:match[2]});
 }
 const previous=prefix.trimEnd().split('\n').at(-1)||'';
 return parents.some(parent=>parent.level<level&&risk.test(parent.title))||
  (/^(?:历史|旧|假设|示例|举例|例如|如果|假如|仅当|仅在|只有|除非|暂不|这是|以下|下面)/u.test(previous.trim())&&risk.test(previous));
}
function sectionCancel(quote,title,pageTitles,listTitle){
 const match=cancelParts(quote);
 return Boolean(match&&sectionSubject(match[1],title,pageTitles)&&ownListTarget(match[2],title,listTitle,pageTitles));
}
function separateEditAction(sentence,title,pageTitles,fieldGroup,listTitle){
 if(sectionCancel(sentence,title,pageTitles,listTitle))return true;
 const locked=sentence.match(/^已有[\p{L}\p{N}]{1,20}的(.+)保持原值[，,]不允许修改$/u);
 if(locked)return fieldGroup(locked[1]);
 // Only separate field, persistence and dirty-dialog statements are ignored.
 // Any other context, including conditions/history about the return rule, blocks.
 if(/(?:返回|回到|回至|跳转|入口|该按钮|此按钮|这个按钮|该规则|此规则|上述|以上|历史|旧版|示例|假设|仅|只有|如果|暂不)/u.test(sentence))return false;
 return /^(?:可以|可)(?:编辑|修改|填写|维护|录入)[\p{L}\p{N}、和及与]+$/u.test(sentence)||
  /^保存后列表显示最新数据(?:[，,]刷新页面后仍保留已保存数据)?$/u.test(sentence)||
  /^(?:存在|有)未保存修改时[，,]离开编辑(?:页面|页)需要确认$/u.test(sentence)||
  /^选择继续编辑(?:应)?保留当前输入[，,]选择放弃(?:应)?丢弃未保存修改$/u.test(sentence)||
  /^再次进入编辑(?:页面|页)不应残留(?:之前|此前)的确认弹(?:窗|框)$/u.test(sentence);
}

// Syntax/identity check only. The source inspector must separately verify context.
// Bare legacy wording remains legal only when the source inspector finds its section.
export function isDirectEditReturnQuote(quote,title,pageTitles=[title],listTitle){
 const sentence=cleanSentence(quote);
 if(bareReturn.test(sentence)||sectionTopReturn(sentence,title,pageTitles,listTitle)||jointNavigation(sentence,title,pageTitles,listTitle)||entryFlowControl(sentence,title,pageTitles,listTitle))return true;
 const subject=directSubject(sentence);
 return Boolean(subject&&belongsTo(subject,title,pageTitles));
}

export function isLegacyEditCancelQuote(quote){return bareCancel.test(cleanSentence(quote));}
// The complete four-transition request has one owner only when the plan has
// one editor and its declared list belongs to the same business object.
function completeListDetailCancel(quote,title,pageTitles,listTitle){
 const entity=String(listTitle||'').match(/^(.+)列表(?:页面|页)?$/u)?.[1];
 const editor=titleKey(title);
 return Boolean(entity&&pageTitles.length===1&&titleKey(pageTitles[0])===editor
  &&[entity,entity+'编辑'].includes(editor)
  &&/^从列表进入详情[，,]从详情进入编辑[，,]保存返回详情[，,]取消返回列表$/u.test(cleanSentence(quote)));
}

export function isDirectEditCancelQuote(quote,title,pageTitles=[title],listTitle){
 return completeListDetailCancel(quote,title,pageTitles,listTitle)||bareCancel.test(cleanSentence(quote))||sectionCancel(quote,title,pageTitles,listTitle)||entryFlowControl(quote,title,pageTitles,listTitle);
}

function leadingSubject(sentence){
 return sentence.match(/^([\p{L}\p{N}]*编辑(?:页面|页)?)(?=支持|保存|取消|返回|回到|回至|不|禁止|无需|无须|不要|仅|只|必须|应|可以|可|在|$)/u)?.[1]||null;
}
function inspectProse(visible,title,pageTitles,listTitle){
 const sentences=visible.split(/[。！？!?；;\n]/u).map(s=>s.trim()).filter(Boolean);
 const owner=subject=>subjects(subject,pageTitles);
 // Ignore only a complete simple return action belonging to exactly one other page.
 // A mixed clause may qualify this page after a comma or contrast, so keep it visible.
 const otherPage=s=>{const subject=leadingSubject(s),owners=subject?owner(subject):[],action=subject?s.slice(subject.length):'';return owners.length===1&&owners[0]!==titleKey(title)&&/^(?:支持)?(?:保存、取消和)?返回(?:(?:列表|详情)(?:页)?)?$/u.test(action);};
 const relevant=sentences.filter(s=>!otherPage(s));
 const possible=relevant.some(s=>returnList.test(s)&&/编辑/u.test(s));
 const direct=relevant.filter(s=>{const subject=directSubject(s);return subject&&belongsTo(subject,title,pageTitles)||pageTitles.length===1&&jointNavigation(s,title,pageTitles,listTitle);});
 if(!direct.length)return {state:'SCOPE_UNVERIFIED',direct:[],possible};
 // Prose has no trusted section boundary. Do not promote a historical/example rule,
 // a conditional rule or a later qualification into an unconditional page behavior.
 const contextualRisk=/(?:历史|旧版|旧方案|旧规则|原方案|此前|以前|曾经|上一个版本|上一版本|上一版|未来|假设|示例|举例|例如|如果|假如|仅当|仅在|只有|除非|条件|待确认|尚未确认|暂不实施|暂不采用|仅供参考|上述|以上|该功能|此功能|该规则|此规则|该要求|此要求|(?:^|[，,])若|(?:当|在).{0,30}时)/u;
 const ambiguous=relevant.some(s=>{
  if(direct.includes(s)||dirtyConfirmation.test(s)||saveOnly.test(stripNavigationIntro(s)))return false;
  if(contextualRisk.test(s))return true;
  const subject=leadingSubject(s),action=subject?s.slice(subject.length).trim():s;
  // Save/cancel destinations are different actions; do not infer them from return.
  if(saveOnly.test(action)||sectionCancel(s,title,pageTitles,listTitle)||/^取消(?:后)?返回(?:列表|详情)(?:页)?(?:且不保存修改)?$/u.test(action))return false;
  return /(?:返回|回到|回至|回列表|跳转|该按钮|此按钮|这个按钮)/u.test(s);
 });
 return {state:ambiguous?'CONTEXT_UNVERIFIED':'SCOPED',direct,possible,scope:'explicit-edit-subject'};
}


function inspectCancelProse(visible,title,pageTitles,listTitle){
 const sentences=visible.split(/[。！？!?；;\n]/u).map(value=>value.trim()).filter(Boolean);
 const direct=sentences.filter(sentence=>{
  const parts=cancelParts(sentence);
  if(!parts||!sectionCancel(sentence,title,pageTitles,listTitle))return false;
  const subject=titleKey(parts[1]);
  return subject&&subject!=='编辑'?belongsTo(subject,title,pageTitles):pageTitles.length===1&&titleKey(pageTitles[0])===titleKey(title);
 });
 const possible=sentences.some(sentence=>/取消/u.test(sentence)&&returnList.test(sentence));
 if(!direct.length)return {state:'SCOPE_UNVERIFIED',direct:[],possible};
 const contextRisk=/(?:历史|旧版|旧方案|旧规则|原方案|此前|以前|曾经|上一个版本|上一版本|上一版|未来|假设|示例|举例|例如|如果|假如|仅当|仅在|只有|除非|条件|待确认|尚未确认|暂不实施|暂不采用|仅供参考|上述|以上|该规则|此规则|该要求|此要求|(?:^|[，,])若|(?:当|在).{0,30}时)/u;
 const ambiguous=sentences.some(sentence=>{
  if(direct.includes(sentence)||saveOnly.test(stripNavigationIntro(sentence))||dirtyConfirmation.test(sentence))return false;
  if(contextRisk.test(sentence))return true;
  if(isDirectEditReturnQuote(sentence,title,pageTitles,listTitle))return false;
  return /(?:返回|回到|回至|回列表|跳转|离开|退出|取消|该按钮|此按钮|这个按钮)/u.test(sentence);
 });
 return {state:ambiguous?'CONTEXT_UNVERIFIED':'SCOPED',direct,possible,scope:'unique-edit-prose'};
}

// A semicolon-separated navigation paragraph may bind its following controls
// through one exact, uniquely named editor. This is deliberately narrower than
// treating every unheaded requirement as a page section.
function inspectNamedNavigationParagraph(visible,title,pageTitles,action,listTitle){
 const lines=visible.split('\n').map(value=>value.trim()).filter(Boolean);
 const named=line=>{
  const subject=leadingSubject(line);
  return subject&&titleKey(subject)!=='编辑'&&belongsTo(subject,title,pageTitles)?subject:null;
 };
 const candidates=lines.filter(line=>{
  const subject=named(line);
  return subject&&/[；;]/u.test(line)&&saveOnly.test(line.slice(subject.length).split(/[。！？!?；;]/u)[0]);
 });
 if(!candidates.length)return null;
 const possible=candidates.some(line=>/取消/u.test(line)&&returnList.test(line));
 if(candidates.length!==1)return {state:'SCOPE_UNVERIFIED',direct:[],possible};
 const paragraph=candidates[0],subject=named(paragraph);
 const sentences=paragraph.split(/[。！？!?；;]/u).map(value=>value.trim()).filter(Boolean);
 const direct=sentences.filter(sentence=>action==='cancel'?sectionCancel(sentence,title,pageTitles,listTitle):sectionTopReturn(sentence,title,pageTitles,listTitle));
 if(!direct.length)return {state:'SCOPE_UNVERIFIED',direct:[],possible};
 const risk=/(?:历史|旧版|旧方案|旧规则|原方案|此前|以前|曾经|上一个版本|上一版本|上一版|未来|假设|示例|举例|例如|如果|假如|仅当|仅在|只有|除非|条件|待确认|尚未确认|暂不实施|暂不采用|仅供参考|(?:^|[，,])若|(?:当|在).{0,30}时)/u;
 const navigation=/(?:返回|回到|回至|回列表|跳转|离开|退出|取消)/u;
 const persistence='只有点击保存才更新正式记录，草稿与正式记录分开';
 const localRisk=sentences.some((sentence,index)=>{
  if(index===0&&saveOnly.test(sentence.slice(subject.length)))return false;
  if(sectionCancel(sentence,title,pageTitles,listTitle)||sectionTopReturn(sentence,title,pageTitles,listTitle)||sentence===persistence)return false;
  return risk.test(sentence)||navigation.test(sentence)||/(?:该按钮|此按钮|这个按钮|该规则|此规则|上述|以上)/u.test(sentence);
 });
 const outsideRisk=lines.some(line=>{
  if(line===paragraph)return false;
  // Other complete, uniquely named editor paragraphs are independent. A mixed
  // line containing this editor or a shared/short title remains in scope.
  const other=leadingSubject(line),owners=other?subjects(other,pageTitles):[];
  if(owners.length===1&&owners[0]!==titleKey(title)&&!line.includes(titleKey(title))&&
     !/(?:但|然而|上述|以上|前述|该规则|此规则|不再|改为)/u.test(line))return false;
  if(/(?:上述|以上|前述|该规则|此规则|该要求|此要求|该按钮|此按钮|这个按钮)/u.test(line))return true;
  // Unheaded history/condition introductions can qualify all following text.
  if(/^(?:历史|旧版|旧方案|旧规则|原方案|此前|以前|曾经|未来|假设|示例|举例|例如|如果|假如|仅当|仅在|只有|除非|条件|待确认|暂不实施|暂不采用|仅供参考)/u.test(line))return true;
  if(!/(?:返回|回到|回至|回列表|跳转|离开|退出|取消(?:后|时|返回|回到|按钮))/u.test(line))return false;
  if(named(line))return true;
  return /(?:编辑|取消|返回)/u.test(line)&&risk.test(line)||/(?:编辑|取消|返回).{0,18}(?:禁止|不再|不允许|不能|不返回|改为|不得)/u.test(line);
 });
 return {state:localRisk||outsideRisk?'CONTEXT_UNVERIFIED':'SCOPED',direct,possible,scope:'unique-named-edit-paragraph'};
}

function inspectEntityNavigationSection(visible,allSections,title,pageTitles,action,listTitle){
 const entity=navigationEntity(title,listTitle),sections=allSections.filter(section=>section[1].trim()===entity);
 if(!sections.length)return null;
 const possible=sections.some(section=>returnList.test(section[2]));
 if(sections.length!==1)return {state:'SCOPE_UNVERIFIED',direct:[],possible};
 const sentences=sections[0][2].split(/[。！？!?；;\n]/u).map(value=>value.trim()).filter(Boolean);
 const namedAction=(sentence,kind)=>{
  const parts=kind==='cancel'?cancelParts(sentence):topReturnParts(sentence);
  const subject=parts?titleKey(parts[1].replace(/的$/u,'')):'';
  return Boolean(subject&&subject!=='编辑'&&belongsTo(subject,title,pageTitles)&&
   (kind==='cancel'?sectionCancel(sentence,title,pageTitles,listTitle):sectionTopReturn(sentence,title,pageTitles,listTitle)));
 };
 const direct=sentences.filter(sentence=>namedAction(sentence,action));
 if(!direct.length)return {state:'SCOPE_UNVERIFIED',direct:[],possible};
 // Entity chapters contain field/calculation rules. Only an explicit uniquely
 // owned control sentence establishes navigation; unresolved navigation/context
 // cannot be hidden by otherwise unrelated business sentences.
 const contextRisk=/(?:历史|旧版|旧方案|旧规则|原方案|此前|以前|曾经|上一个版本|上一版本|上一版|未来|假设|示例|举例|例如|如果|假如|仅当|仅在|只有|除非|条件|待确认|尚未确认|暂不实施|暂不采用|仅供参考|(?:^|[，,])若|(?:当|在).{0,30}时)/u;
 const ambiguous=sectionContextRisk(visible,sections[0])||sentences.some(sentence=>{
  if(direct.includes(sentence)||namedAction(sentence,action==='cancel'?'return':'cancel'))return false;
  return contextRisk.test(sentence)||/(?:返回|回到|回至|回列表|跳转|离开|退出|取消|该按钮|此按钮|这个按钮|该规则|此规则|前述|上述|以上)/u.test(sentence);
 });
 return {state:ambiguous?'CONTEXT_UNVERIFIED':'SCOPED',direct,possible,scope:'same-entity-chapter-and-unique-edit-subject',entityTitle:entity};
}

// A generic detail-to-edit transition has one possible owner only when the
// plan has one editor. Keep every clause and surrounding qualifier intact.
function inspectEntryFlowParagraph(visible,title,pageTitles,listTitle){
 if(pageTitles.length!==1||titleKey(pageTitles[0])!==titleKey(title))return null;
 const lines=visible.split('\n').map(value=>value.trim()).filter(Boolean);
 const entry=/^详情(?:页)?支持查看和编辑[，,]点击编辑进入编辑页$/u;
 const parts=line=>line.split(/[。！？!?；;]/u).map(value=>value.trim()).filter(Boolean);
 const candidates=lines.filter(line=>entry.test(parts(line)[0]||''));
 if(!candidates.length)return null;
 if(candidates.length!==1)return {state:'SCOPE_UNVERIFIED',direct:[],possible:true};
 const paragraph=candidates[0],sentences=parts(paragraph);
 if(/[！？!?]/u.test(paragraph)||sentences.length!==3||!entryFlowControl(sentences[1],title,pageTitles,listTitle)||
    !/^未保存(?:时)?离开(?:应|需|需要)确认$/u.test(sentences[2]))return {state:'SCOPE_UNVERIFIED',direct:[],possible:true};
 const start=visible.indexOf(paragraph),end=start+paragraph.length;
 const spans=[...visible.matchAll(/“[^”]*”|‘[^’]*’|"[^"]*"|'[^']*'|\x60[^\x60]*\x60/gu)];
 const quoteOverlap=spans.some(span=>span.index<end&&span.index+span[0].length>start);
 const unmatchedQuotes=visible.replace(/“[^”]*”|‘[^’]*’|"[^"]*"|'[^']*'|\x60[^\x60]*\x60/gu,'').match(/[“”‘’"'\x60]/u);
 const risk=/(?:历史|旧版|旧方案|旧规则|原方案|此前|以前|曾经|未来|假设|示例|举例|如果|假如|仅当|仅在|只有|除非|条件|待确认|尚未确认|暂不实施|暂不采用|仅供参考|上述|以上|前述|该按钮|此按钮|该规则|此规则)/u;
 const actionCatalog=/^提供(?:列表|详情|编辑|新增|保存|取消|返回)(?:、(?:列表|详情|编辑|新增|保存|取消|返回))*[。]?$/u;
 const outsideRisk=lines.some(line=>line!==paragraph&&!actionCatalog.test(line)&&
  (risk.test(line)||/(?:返回|回到|回至|跳转|离开|退出|取消)/u.test(line)));
 return {state:quoteOverlap||unmatchedQuotes||outsideRisk?'CONTEXT_UNVERIFIED':'SCOPED',direct:[sentences[1]],possible:true,scope:'unique-detail-to-edit-flow'};
}

// Bind this exact complete navigation sentence inside the current business
// chapter. Field conditions elsewhere do not qualify a cancel action; another
// navigation instruction, historical introduction or later qualifier does.
function inspectCompleteListDetailCancel(visible,allSections,title,pageTitles,listTitle){
 const sentences=visible.split(/[。！？!?；;\n]/u).map(value=>value.trim()).filter(Boolean);
 const direct=sentences.filter(sentence=>completeListDetailCancel(sentence,title,pageTitles,listTitle));
 if(!direct.length)return null;
 const entity=String(listTitle).match(/^(.+)列表(?:页面|页)?$/u)[1];
 const chapters=allSections.filter(section=>[entity,String(title).trim()].includes(section[1].trim()));
 const failed={state:'SCOPE_UNVERIFIED',direct:[],possible:true};
 if(direct.length!==1||chapters.length!==1)return failed;
 const chapter=chapters[0],quote=direct[0];
 if(!chapter[2].split(/[。！？!?；;\n]/u).some(value=>value.trim()===quote))return failed;
 const lines=visible.split('\n').map(value=>value.trim()).filter(Boolean);
 const paragraph=lines.find(line=>line.split(/[。！？!?；;]/u).some(value=>value.trim()===quote));
 const at=lines.indexOf(paragraph),previous=lines[at-1]||'';
 const introduction=/^(?:历史|旧版|旧方案|旧规则|原方案|此前|以前|曾经|未来|假设|示例|举例|例如|如果|假如|若|仅当|仅在|只有|除非|条件|待确认|尚未确认|暂不实施|暂不采用|仅供参考|(?:当|在).{0,80}时(?:[，,:：]|$)|(?:本段|本节|以下|下面|这里).{0,40}(?:历史|旧版|旧方案|假设|示例|引用|仅供参考))/u;
 const navigation=/返回|回到|回至|跳转|离开|退出|取消|上述|以上|前述|该按钮|此按钮|这个按钮|该规则|此规则|该要求|此要求/u;
 const outsideRisk=sentences.some(sentence=>{
  if(sentence===quote||/^#{1,6}\s/u.test(sentence))return false;
  if(introduction.test(sentence))return true;
  // An explicit action catalogue and its separate save-persistence clause are
  // independent of the cancel destination. Unknown cancel prose remains a risk.
  return sentence.split(/[，,]/u).some(clause=>navigation.test(clause)
   &&!/^编辑支持保存和取消$/u.test(clause.trim()));
 });
 const start=visible.indexOf(quote),end=start+quote.length;
 const quoteOverlap=[...visible.matchAll(/“[^”]*”|‘[^’]*’|"[^"]*"|'[^']*'|\x60[^\x60]*\x60/gu)]
  .some(span=>span.index<end&&span.index+span[0].length>start);
 const unmatchedQuotes=visible.replace(/“[^”]*”|‘[^’]*’|"[^"]*"|'[^']*'|\x60[^\x60]*\x60/gu,'').match(/[“”‘’"'\x60]/u);
 if(sectionContextRisk(visible,chapter)||introduction.test(previous)||outsideRisk||quoteOverlap||unmatchedQuotes)
  return {...failed,state:'CONTEXT_UNVERIFIED'};
 return {state:'SCOPED',direct,possible:true,scope:'unique-list-detail-edit-cancel'};
}

function inspectEditNavigationSection(source,title,fieldLabels,pageTitles,action,listTitle){
 let fence=null;const visible=String(source).replace(/<!--[\s\S]*?(?:-->|$)/g,text=>text.replace(/[^\n]/g,'' )).split('\n').map(line=>{const mark=line.match(/^\s*(\x60{3,}|~{3,})/);if(mark){if(!fence)fence={char:mark[1][0],length:mark[1].length};else if(mark[1][0]===fence.char&&mark[1].length>=fence.length)fence=null;return '';}return fence?'':line;}).join('\n');
 const allSections=[...visible.matchAll(/^#{1,6}\s*(?:页面[：:]\s*)?([^\n]+)\n([\s\S]*?)(?=^#{1,6}\s|$(?![\s\S]))/gm)],sections=allSections.filter(m=>m[1].trim()===String(title).trim());
 const complete=inspectCompleteListDetailCancel(visible,allSections,title,pageTitles,listTitle);
 if(action==='cancel'&&complete)return complete;
 // A verified exclusive cancel flow names no separate top-return control.
 // Any other navigation or qualifier makes that proof unscoped and keeps the
 // existing return audit below; never infer or erase a return declaration.
 if(action==='return'&&complete?.state==='SCOPED')return {...complete,direct:[],possible:false};
 if(!sections.length){
  const entityScope=inspectEntityNavigationSection(visible,allSections,title,pageTitles,action,listTitle);
  if(entityScope)return entityScope;
  const paragraph=inspectEntryFlowParagraph(visible,title,pageTitles,listTitle)||inspectNamedNavigationParagraph(visible,title,pageTitles,action,listTitle);
  const prose=paragraph||(action==='cancel'?inspectCancelProse(visible,title,pageTitles,listTitle):inspectProse(visible,title,pageTitles,listTitle));
  // A different or unverified heading is not an unscoped prose requirement.
  // Keep the new fallback confined to documents with no Markdown chapters.
  const hasHeading=/^ {0,3}#{1,6}(?:[ \t]+|$)/m.test(visible)||/^ {0,3}\S[^\n]*\n {0,3}(?:=+|-+)[ \t]*$/m.test(visible);
  if(hasHeading&&prose.state==='SCOPED')return {state:'SCOPE_UNVERIFIED',direct:[],possible:prose.possible};
  return prose;
 }
 if(sections.length!==1)return {state:'SCOPE_UNVERIFIED',direct:[],possible:visible.split(/[。！？!?；;\n]/u).some(s=>returnList.test(s)&&(s.includes(String(title))||s.includes('编辑页')))};
 const sentences=sections[0][2].split(/[。！？!?；;\n]/).map(s=>s.trim()).filter(Boolean);
 const direct=sentences.filter(s=>action==='cancel'?sectionCancel(s,title,pageTitles,listTitle):bareReturn.test(s)||sectionTopReturn(s,title,pageTitles,listTitle)||jointNavigation(s,title,pageTitles,listTitle));
 const explicitControl=action==='cancel'?direct.length>0:direct.some(s=>sectionTopReturn(s,title,pageTitles,listTitle));
 // Only narrow, structurally separate statements are treated as unrelated. Everything
 // else in the section can modify the return rule, including a sentence without a subject.
 const unrelatedAction=/^(?:不需要|无需|不提供|提供)(?:审批|打印)(?:按钮|功能|操作)?$/;
 const fieldDisplay=/^(?:显示|展示)(?:旧|原)?[\p{L}\p{N}]{1,30}(?:编码|名称|金额|日期|状态)$/u;
 const labels=[...new Set(fieldLabels.filter(x=>typeof x==='string'&&x.trim()).map(x=>x.trim()))].sort((a,b)=>b.length-a.length);
 const fieldGroup=text=>{let rest=text.trim();while(rest){const label=labels.find(value=>rest.startsWith(value));if(!label)return false;rest=rest.slice(label.length);if(!rest)return true;const separator=rest.match(/^(?:、|和|及|与)/);if(!separator)return false;rest=rest.slice(separator[0].length);}return false;};
 const fieldClause=clause=>{const match=clause.match(/^(.+?)(?:必填|可选|不能为空|可为空|(?:默认为|默认值为)(?:当天|今日|今天|当前日期|空|是|否|true|false|[+-]?[0-9]+(?:\.[0-9]+)?|[0-9]{4}-[0-9]{2}-[0-9]{2})|长度(?:不超过|不能超过|最多)[0-9０-９]{1,4}(?:字|位|字符))$/u);return Boolean(match&&fieldGroup(match[1]));};
 const fieldStatements=s=>s.split(/[，,]/).every(fieldClause);
 const fieldIntro=s=>{if(!s.startsWith(String(title)))return false;const rest=s.slice(String(title).length).match(/^(?:页)?(?:可以|可|用于)?(?:填写|维护|录入)(.+)$/u);return Boolean(rest&&fieldGroup(rest[1]));};
 const separate=s=>saveOnly.test(s)||(!/(?:返回|回到|跳转|入口|该按钮|此按钮|这个按钮|该功能|此功能|这个功能|上述|以上)/.test(s)&&(unrelatedAction.test(s)||fieldDisplay.test(s)||fieldStatements(s)||fieldIntro(s)));
 const separateNavigation=s=>action==='cancel'&&(bareReturn.test(s)||sectionTopReturn(s,title,pageTitles,listTitle));
 const ambiguous=direct.length?(sentences.some(s=>!direct.includes(s)&&!separate(s)&&!(explicitControl&&(separateEditAction(s,title,pageTitles,fieldGroup,listTitle)||separateNavigation(s))))||(explicitControl&&sectionContextRisk(visible,sections[0]))):false;
 return {state:ambiguous?'CONTEXT_UNVERIFIED':'SCOPED',direct,possible:sentences.some(s=>returnList.test(s))};
}

export function inspectEditReturnSection(source,title,fieldLabels=[],pageTitles=[title],listTitle){
 return inspectEditNavigationSection(source,title,fieldLabels,pageTitles,'return',listTitle);
}
export function inspectEditCancelSection(source,title,fieldLabels=[],pageTitles=[title],listTitle){
 return inspectEditNavigationSection(source,title,fieldLabels,pageTitles,'cancel',listTitle);
}
