import crypto from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {verifiedRequirementInput} from './requirement-input.mjs';
import {readJsonUserReplyEnvelope} from './json-user-reply-source.mjs';
import {originalSourceSpan,frozenJsonRecord} from './source-artifact-records.mjs';
import {sourceParts} from './source-disposition.mjs';

const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const need=(ok,message)=>{if(!ok)throw Error('HOST_FRAME_SOURCE_NEEDS_REVIEW: '+message);};
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/u.test(value);
const shape=(value,keys,label)=>need(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key)),label+' has missing or unsupported properties');
const selected=value=>String(value).trim().replace(/\s*[（(]推荐[）)]$/u,'').replace(/\s+/gu,'');
const countDigits='零一二三四五六七八九';
function countValue(value){
 if(/^(?:0|[1-9]\d*)$/u.test(value)){const count=Number(value);return Number.isSafeInteger(count)?count:null;}
 if(value.length===1&&countDigits.includes(value))return countDigits.indexOf(value);
 const tens=/^([二三四五六七八九])?十([一二三四五六七八九])?$/u.exec(value);
 return tens?(tens[1]?countDigits.indexOf(tens[1]):1)*10+(tens[2]?countDigits.indexOf(tens[2]):0):null;
}
const hostName=value=>typeof value==='string'&&value===value.trim()&&/^[\p{L}\p{N}][\p{L}\p{N} ._+-]*$/u.test(value);
function declaredHosts(question){
 const declaration=/^([零一二三四五六七八九十0-9]+)宿主已确定为 ([^；\r\n]+)；它们(?:生成哪个端别|各自生成的页面端别选哪个)[？?]$/u.exec(question);
 need(declaration,'prior reply needs one complete explicit delivery-host declaration');
 const hosts=declaration[2].split('、');
 need(hosts.every(hostName)&&new Set(hosts.map(host=>host.toLowerCase())).size===hosts.length&&countValue(declaration[1])===hosts.length,
  'prior reply host names must be distinct and match its exact declared count');
 return hosts;
}
function visibleText(text){
 // Keep UTF-16 code-unit coordinates, including astral characters in comments.
 const lines=text.replace(/<!--[\s\S]*?(?:-->|$)/g,part=>part.replace(/[^\r\n]/g,' ')).split('\n');let fence=null;
 return lines.map(line=>{
  const marker=/^ {0,3}(\x60{3,}|~{3,})(.*)$/u.exec(line);let hidden=Boolean(fence);
  if(fence){if(marker&&marker[1][0]===fence.char&&marker[1].length>=fence.length&&!marker[2].trim())fence=null;}
  else if(marker){hidden=true;fence={char:marker[1][0],length:marker[1].length};}
  return hidden?line.replace(/[^\r\n]/g,' '):line;
 }).join('\n');
}
function quotedAt(prefix){
 const stack=[],pairs=new Map([['“','”'],['‘','’'],['「','」'],['『','』']]);
 for(let i=0;i<prefix.length;i++){
  const c=prefix[i];if(c==='\\'){i++;continue;}
  if(pairs.has(c))stack.push(pairs.get(c));
  else if(['”','’','」','』'].includes(c)){if(stack.at(-1)!==c)return true;stack.pop();}
  else if(['"',"'","\x60"].includes(c)){if(stack.at(-1)===c)stack.pop();else stack.push(c);}
 }
 return stack.length>0;
}
function directStatement(text,start,end,quote,label){
 need(text.slice(start,end)===quote&&text.indexOf(quote)===start&&text.lastIndexOf(quote)===start,label+' must be one unique complete original statement');
 const visible=visibleText(text),prefix=visible.slice(0,start),lineStart=prefix.lastIndexOf('\n')+1,linePrefix=prefix.slice(lineStart),next=visible.indexOf('\n',end);
 need(visible.slice(start,end)===quote&&!quotedAt(prefix),'quoted, fenced or commented '+label+' is not a current instruction');
 need(!/^(?: {4}| {0,3}\t|\s*>)/u.test(visible.slice(lineStart,next<0?visible.length:next)),'indented or blockquoted '+label+' requires review');
 need(!linePrefix.trim()||/[。！？!?；;]\s*$/u.test(linePrefix),label+' is clipped from a larger clause');
 need(!/(?:不是|并非|不得|不应|若|如果|假如|除非|示例|例如|引用|历史|旧版|文案|字符串)/u.test(linePrefix),label+' has a negative, conditional or historical prefix');
 const previous=visible.slice(0,lineStart).trimEnd().split('\n').at(-1)||'';
 need(!/[:：=（(]\s*$/u.test(previous)&&!/^(?:历史(?:记录|说明)?|旧版|示例|引用|若|如果)(?:[：:\s]|$)/u.test(previous),label+' belongs to an introduced quotation, history or condition');
 const headings=[];
 for(const line of visible.slice(0,lineStart).split('\n')){
  const m=/^ {0,3}(#{1,6})\s+(.+)$/u.exec(line);if(!m)continue;
  while(headings.length&&headings.at(-1).level>=m[1].length)headings.pop();headings.push({level:m[1].length,title:m[2].trim()});
 }
 need(!headings.some(({title})=>/^(?:页面[：:]|历史|旧版|示例|引用|如果|若)/u.test(title)||/(?:列表|详情|编辑|新增)(?:页|页面)?$/u.test(title)),label+' belongs to another page, history or conditional section');
 const suffix=visible.slice(end);
 need(!/(?:上述|前述|该(?:需求|要求|说法)|此(?:要求|说法))[^。！？!?\n]*(?:撤销|取消|作废|不再有效)/u.test(suffix),label+' is subsequently withdrawn in the same original input');
}
function currentProjection(contract,instance,frame){
 need(contract?.terminal==='pc'&&instance?.terminal==='pc','host frame update preserves the PC terminal');
 need(contract?.usageIntent?.scenario==='customer-demo'&&instance?.usageIntent?.scenario==='customer-demo','host frame update preserves the original customer-demo purpose');
 need(instance.frame===frame&&contract.usageIntent.frame===frame&&instance.usageIntent.frame===frame&&(!Object.hasOwn(contract,'frame')||contract.frame===frame),'actual frame differs from the declared target-host policy');
 for(const usage of [contract.usageIntent,instance.usageIntent]){
  if(usage.assessment?.frame)need(usage.assessment.frame.value===frame,'actual frame assessment differs from target-host policy');
  if(usage.assessment?.purpose)need(usage.assessment.purpose.value==='customer-demo','actual purpose assessment changed');
 }
 need(Array.isArray(instance.pages)&&instance.pages.length>0&&Array.isArray(contract.pages)&&instance.pages.length===contract.pages.length&&
  new Set(contract.pages.map(p=>p.key)).size===contract.pages.length&&instance.pages.every(page=>isDeepStrictEqual(contract.pages.find(p=>p.key===page.key)?.definition,page)),
  'host frame proof requires the current exact page projection');
}

/** A target-host declaration selects the delivery scope. It is not a claim
 * about the caller's process, native app, authenticated user or remote session.
 * The optional replyEnvelope is deliberately not an authority: read it fresh. */
export function verifyHostFrameSource({source,inputContext,binding,contract,instance,replyEnvelope,occurrences=[]}={}){
 const result={indices:new Set(),sourceProvenance:[],targetHost:null,previousFrame:null,currentFrame:null,superseded:false};
 if(binding===undefined)return result;
 shape(binding,['targetHost','priorReplyDocumentSha256','policy','update','updateQuote'],'hostFrame binding');
 need(hostName(binding.targetHost)&&hex(binding.priorReplyDocumentSha256),'hostFrame needs an explicit delivery host and the complete prior reply SHA');
 const proof=verifiedRequirementInput(inputContext,source);
 const prior=readJsonUserReplyEnvelope({source,inputContext,documentSha256:binding.priorReplyDocumentSha256});
 const answers=new Map(prior.answers.map(row=>[row.dimension,row]));
 need(answers.size===3&&selected(answers.get('purpose')?.answer)==='客户演示'&&selected(answers.get('frame')?.answer)==='保留工作台外壳'&&
  selected(answers.get('terminal')?.answer)==='仅PC页面','prior common reply must retain its submitted customer-demo, workbench and PC answers');
 const hosts=declaredHosts(prior.envelope.questions.find(row=>row.dimension==='terminal').question);
 need(hosts.includes(binding.targetHost),'target host must belong to the original submitted delivery-host declaration');
 shape(binding.policy,['documentSha256','start','end','sourceQuote'],'current policy locator');
 const policy=/^本答复不改变 (.+) 本轮无工作台外壳选择；其余([零一二三四五六七八九十0-9]+)工具保持此前带壳选择。$/u.exec(binding.policy.sourceQuote);
 need(policy&&hostName(policy[1])&&hosts.includes(policy[1])&&countValue(policy[2])===hosts.length-1&&binding.policy.documentSha256!==binding.priorReplyDocumentSha256,
  'current policy must name one original delivery host and preserve the exact remaining-host count');
 const changedHost=policy[1],policySentence=binding.policy.sourceQuote,updateSentence='最新有效需求仅'+changedHost+'不带外壳，仍客户演示和PC。';
 const span=originalSourceSpan(inputContext,source,binding.policy);
 directStatement(span.text,span.start,span.end,policySentence,'current host policy');
 shape(binding.update,['sha256','pointer'],'frozen host update locator');
 need(binding.update.pointer==='/event'&&binding.updateQuote===updateSentence,'host update must bind the original event and the complete latest-only target-host sentence');
 const update=frozenJsonRecord(inputContext,source,binding.update),event=update.record;
 shape(event,['sessionUpdate','content','tag','ringVersion','timestamp'],'frozen user-message event');
 shape(event.content,['type','text'],'frozen user-message content');
 need(event.sessionUpdate==='user_message'&&event.content.type==='text'&&typeof event.content.text==='string'&&Number.isSafeInteger(event.ringVersion)&&event.ringVersion>=0&&
  typeof event.tag==='string'&&event.tag.trim()&&typeof event.timestamp==='string'&&Number.isFinite(Date.parse(event.timestamp)),
  'host update requires the preserved user-message event shape and recorded timestamp');
 const eventStart=event.content.text.indexOf(updateSentence);
 need(eventStart>=0,'latest limited host instruction is absent from the complete original event');
 directStatement(event.content.text,eventStart,eventStart+updateSentence.length,updateSentence,'host update');
 const currentFrame=binding.targetHost===changedHost?'none':'workbench',superseded=binding.targetHost===changedHost;
 currentProjection(contract,instance,currentFrame);
 const canonical=sourceParts(source,[],{includeOccurrences:true}).requiredOccurrences.filter(row=>row.start>=binding.policy.start&&row.end<=binding.policy.end);
 const policyClauses=policySentence.slice(0,-1).split('；');
 need(canonical.length===2&&canonical.every((row,index)=>row.sourceQuote===policyClauses[index]),'current host policy must preserve both original source clauses');
 const evidence={priorReply:{documentSha256:binding.priorReplyDocumentSha256,toolCallId:prior.envelope.toolCallId,framePointer:answers.get('frame').pointer,frameAnswer:answers.get('frame').answer,purposeAnswer:answers.get('purpose').answer,terminalAnswer:answers.get('terminal').answer},
  update:{...binding.update,tag:event.tag,ringVersion:event.ringVersion,timestamp:event.timestamp,textStart:eventStart,textEnd:eventStart+updateSentence.length,sourceQuote:updateSentence},policy:structuredClone(binding.policy),
  orderingBasis:'Explicit latest limited update and current unchanged-host policy; no file mtime or invented prior timestamp',scope:'DECLARED_DELIVERY_TARGET_HOST_FRAME_ONLY',
  targetHost:binding.targetHost,previousFrame:'workbench',currentFrame,superseded,sourceAuthentication:'UNVERIFIED',remoteIdentity:'UNVERIFIED',nativeProcessIdentity:'UNVERIFIED',nativeAcceptance:'NOT_ASSERTED'};
 for(const match of canonical){
  const found=occurrences.map((row,index)=>({row,index})).filter(({row})=>row.start===match.start&&row.end===match.end);
  need(found.length<=1,'duplicate current host-policy occurrence');
  if(!found.length)continue;const {row,index}=found[0];
  need(row.sourceQuote===match.sourceQuote&&row.sha256===sha(match.sourceQuote),'host-policy ownership requires the exact complete source occurrence');
  result.indices.add(index);result.sourceProvenance.push({...row,classification:'SOURCE_PROVENANCE',rule:'verified-host-frame-source/v1',sourceSha256:sha(source),manifestSha256:proof.manifestSha256,
   documentSha256:span.document.documentSha256,inputId:span.document.inputId,...evidence});
 }
 verifiedRequirementInput(inputContext,source);
 return {...result,targetHost:binding.targetHost,previousFrame:'workbench',currentFrame,superseded};
}
