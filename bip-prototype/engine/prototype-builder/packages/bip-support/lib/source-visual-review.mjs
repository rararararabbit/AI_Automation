import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const text=value=>typeof value==='string'&&value.trim().length>0;
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const canonical=value=>JSON.stringify(value&&typeof value==='object'?Array.isArray(value)?value.map(item=>JSON.parse(canonical(item))):Object.fromEntries(Object.keys(value).sort().map(key=>[key,JSON.parse(canonical(value[key]))])):value);
const generic=value=>!value.toLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'').replace(/已确认|已同意|已通过|已核对|已看图|已解决|确认|同意|通过|认可|核对|无问题|没问题|无误|好的|收到|请继续|可以继续|继续执行|继续|请执行|执行|请|吧|ok|yes|approved|confirmed|resolved/gu,'');
function stop(code,message,items=[]){
 const detail={code,message,items};const error=Error(code+': '+message+(items.length?'\n'+JSON.stringify(items,null,2):''));
 error.code=code;error.details=detail;throw error;
}
const need=(ok,message)=>{if(!ok)stop('SOURCE_VISUAL_REVIEW_INVALID',message);};
const allowed=(value,keys,label)=>need(object(value)&&Object.keys(value).every(key=>keys.includes(key)),label+' 含不支持的属性或不是对象');

export function sourceVisualReviewTemplate(visuals){
 return {version:1,images:(visuals?.images||[]).map(image=>({imageId:image.id,sha256:image.sha256??null,
  state:image.availability==='LOCAL_MEDIA'?'NOT_VIEWED':'UNAVAILABLE',observation:'',comparison:'UNKNOWN',textEvidence:[],affected:[]}))};
}

/** These are declarations by an agent who actually viewed the originals, not OCR or a vision verdict. */
export function sourceVisualReviewContract(visuals){
 return {
  boundary:'逐图打开 source.visuals 中的原图，按段落、表格单元格及标题锚点与原文对照。脚本只校验证据绑定，不能证明已看图或自动判定图文语义一致。',
  template:sourceVisualReviewTemplate(visuals),
  images:'每个原始 occurrence 恰好一条，保留 imageId 与 sha256；相同图片字节在不同位置出现也不能合并审查身份。',
  states:'state: VIEWED | NOT_VIEWED | UNAVAILABLE；comparison: CONSISTENT | NON_REQUIREMENT | CONFLICT | UNKNOWN。只有可用且实际看过的原图可以填写 CONSISTENT 或 NON_REQUIREMENT。',
  evidence:'observation 写实际可见内容；textEvidence 为 {start,end,sourceQuote}[]，start/end 是 reviewSummary.sourceText 中 UTF-16 精确区间。CONSISTENT/CONFLICT 必须保留对应原文；affected 填实际 page:/field:/action: 控件键。纯装饰或与本次范围无关的图用 NON_REQUIREMENT，写 reason，affected 为空，不需用户确认。',
  conflict:'只有会改变字段属性、动作可用性、关系、状态、默认值、流程或权限等业务行为的实质矛盾才用 CONFLICT，保留双方证据、定位、affected 和具体 question。截图未显示某按钮/字段不等于明确否定正文；颜色、间距、装饰差异不触发业务问询。OCR 不清时先局部查看或补识，不能把猜测写为 CONFLICT 或 CONSISTENT。不得默认图片优先或文字优先。',
  pause:'未看图、不可用或 UNKNOWN 保留待审。CONFLICT 未裁定时 apply-review/materialize 会停止；可继续整理无冲突项草案，但不得固化或交付冲突项。不得用普通 resolved 或 unimplemented/PARTIAL 把冲突核销。',
  clarification:'先提交真实观察且不填 resolution；停止信息会返回当前 conflictSha256、双方证据、锚点和 question，可直接向用户展示。把实际回答或已有明确裁定逐字保存为计划目录内独立确认文件；仅在现有裁定确实适用时复用，不重新询问同一已裁定事项。不得以审查代理自写“已确认”充当用户答复。',
  rebind:'按用户实际裁定修订独立草案并在 plan.userConfirmations 声明 {id,file,quote,action:"source-visual-conflict"}；运行既有 refresh-review 取得当前 entry/answers。重新核对图、原文和影响范围，用当前停止信息的 confirmationTemplate 保存问题上下文及实际答复；替换 choice 和答复占位符，保留图文指纹、文档身份、question、affected。确认文件 sha256 必须是当前字节。已有明确全局优先级可复用实际原话，并为当前文档/问题保存适用上下文和原答复出处；同一无上下文答复不能解决另一个问题。原图或原文改变须重新 prepare；仅裁定/配置改变则 refresh-review 并重新绑定。普通 refresh 已用过一次时，只为新增有效的当前图文用户裁定开放窄例外；同一裁定改名、改 hash 或换审查措辞不得再次刷新。field:/action: 只授权对应字段或动作；跨页、路由或其他配置确需改变时，将实际 page: 范围写入具体问题并重新绑定真实裁定，不能把单字段裁定扩大为整页授权。',
  resolution:'仅 CONFLICT 可加 resolution:{conflictSha256,confirmationId,confirmationSha256,answerQuote,choice:"text"|"image"|"clarification",decision}。answerQuote 与具名用户确认 quote 完全一致并逐字存在于其文件；decision 写具体取舍及适用范围。hash/引文校验不证明答案真实性或语义正确，仍须审查者核对实际会话。'
 };
}

/** Staging may relocate files; it cannot replace the reviewed Word version or its image occurrences. */
export function assertSourceVisualBinding(expected,current){
 const view=value=>Array.isArray(value)?value.map(view):object(value)?Object.fromEntries(Object.entries(value).filter(([key])=>!['path','originalPath','originalRealPath','originalPaths','snapshotPath'].includes(key)).map(([key,item])=>[key,view(item)])):value;
 if(canonical(view(expected?.images||[]))!==canonical(view(current?.images||[])))stop('SOURCE_VISUAL_INPUT_CHANGED','当前输入的 Word/图片版本、出现位置或原图身份与审查入口不同；相同正文不代表相同图文证据。请以当前原件重新 prepare，不得复用旧图入口或旧裁定。');
}

/** Stable across staging paths, bound to the occurrence, whole source and both sides of this conflict. */
export function sourceVisualConflictSha(image,row,source){
 const location=Object.fromEntries(['kind','documentSha256','part','paragraph','block','table','row','cell','paragraphInCell','image'].filter(key=>Object.hasOwn(image.source||{},key)).map(key=>[key,image.source[key]]));
 return hash(canonical({image:{id:image.id,sha256:image.sha256??null,source:location,section:image.section||[]},sourceSha256:hash(source),
  observation:row.observation,textEvidence:row.textEvidence,affected:[...(row.affected||[])].sort(),question:row.question}));
}
function confirmationRecord(image,row,conflictSha256,choice,answer){
 return ['schema: prototype-builder.source-visual-confirmation/v1','conflictSha256: '+conflictSha256,
  'documentSha256: '+image.source.documentSha256,'question: '+row.question,'affected: '+canonical([...row.affected].sort()),
  'choice: '+choice,'userAnswer:',answer,'endUserAnswer'].join('\n');
}

export function assertSourceVisualReview({visuals,review,source,plan={},planFile,controlKeys,parsedInput,inputContext}={}){
 const images=visuals?.images||[];
 if(!images.length){need(review==null,'当前输入没有嵌图，不得声明额外图片审查');return null;}
 const materials=[];
 for(const [file,bytes] of inputContext?.materials||[])materials.push({file,sha256:hash(bytes)});
 for(const item of inputContext?.manifest?.sources||[])if(item.originalPath)materials.push({file:item.originalPath,sha256:item.sha256});
 const recheckInput=()=>{for(const item of materials){try{need(hash(fs.readFileSync(item.file))===item.sha256,'当前原始输入、图片或审查快照已变更，须重新 prepare/refresh：'+item.file);}catch(error){if(error.code==='SOURCE_VISUAL_REVIEW_INVALID')throw error;stop('SOURCE_VISUAL_REVIEW_INVALID','当前原始输入无法重核，请恢复来源或重新 prepare：'+item.file);}}};
 recheckInput();
 if(!review)stop('SOURCE_VISUAL_REVIEW_REQUIRED','原图还未逐图对照。读取当前审查入口 source.visuals，完成真实观察并填写 sourceVisualReview；旧审查入口须 refresh-review。不要直接生成。',images.map(image=>({imageId:image.id,source:image.source,section:image.section,availability:image.availability})));
 allowed(review,['version','images'],'sourceVisualReview');need(review.version===1&&Array.isArray(review.images),'sourceVisualReview.version 必须为 1，images 必须为数组');
 need(review.images.length===images.length,'必须逐个覆盖原图 occurrence，不能遗漏或只按相同 SHA 合并');
 const byId=new Map(),known=new Set(controlKeys||[]),pending=[],conflicts=[],confirmed=[];
 for(const row of review.images){
  allowed(row,['imageId','sha256','state','observation','comparison','textEvidence','affected','reason','question','resolution'],'图片审查');
  need(text(row.imageId)&&!byId.has(row.imageId),'图片审查 imageId 缺失或重复');byId.set(row.imageId,row);
 }
 for(const image of images){
  const row=byId.get(image.id);need(row&&row.sha256===(image.sha256??null),'图片 occurrence 或 SHA 与当前原图不匹配：'+image.id);
  need(['VIEWED','NOT_VIEWED','UNAVAILABLE'].includes(row.state)&&['CONSISTENT','NON_REQUIREMENT','CONFLICT','UNKNOWN'].includes(row.comparison),'图片审查 state/comparison 无效：'+image.id);
  need(Array.isArray(row.textEvidence)&&Array.isArray(row.affected),'图片 textEvidence/affected 必须为数组：'+image.id);
  for(const span of row.textEvidence){
   allowed(span,['start','end','sourceQuote'],'图片对应原文');
   need(Number.isInteger(span.start)&&Number.isInteger(span.end)&&span.start>=0&&span.end>span.start&&span.end<=source.length&&text(span.sourceQuote)&&source.slice(span.start,span.end)===span.sourceQuote,'图片对应原文必须是当前完整原文中的精确区间：'+image.id);
  }
  need(new Set(row.affected).size===row.affected.length&&row.affected.every(key=>typeof key==='string'&&/^(page|field|action):/.test(key)&&known.has(key)),'图片 affected 必须为当前真实页面、字段或动作控件键：'+image.id);
  const reference={imageId:image.id,sha256:image.sha256??null,source:image.source,section:image.section||[],asset:image.asset??null,observation:row.observation,
   textEvidence:row.textEvidence.map(span=>({...span,sources:(parsedInput?.sourceMap||[]).filter(item=>item.start<span.end&&item.end>span.start).map(item=>item.source)})),affected:row.affected};
  if(row.state!=='VIEWED'||image.availability!=='LOCAL_MEDIA'||row.comparison==='UNKNOWN'){
   need(!['CONSISTENT','NON_REQUIREMENT'].includes(row.comparison),'未实际看图或原图不可用，不能宣称一致或装饰图：'+image.id);
   need(row.resolution==null,'未读图/不可用/UNKNOWN 不得用用户裁定冒充已完成视觉对照：'+image.id);
   pending.push({...reference,state:row.state,comparison:row.comparison,reason:image.reason||row.reason||'请先实际打开原图；仍无法判断时保留具体未明需求待审。'});continue;
  }
  need(text(row.observation),'已看图必须记录实际观察内容：'+image.id);
  if(row.comparison==='NON_REQUIREMENT'){
   need(text(row.reason)&&row.affected.length===0&&row.resolution==null,'非需求图片须说明原因、不绑定业务控件、不需要用户确认：'+image.id);continue;
  }
  need(row.textEvidence.length>0&&row.affected.length>0,'一致/冲突结论须同时指明原文证据和实际影响范围：'+image.id);
  if(row.comparison==='CONSISTENT'){need(row.resolution==null,'一致图片不需要用户裁定：'+image.id);continue;}
  need(text(row.question)&&!generic(row.question),'图文冲突必须写出能直接问用户的具体问题：'+image.id);
  const conflictSha256=sourceVisualConflictSha(image,row,source),conflict={...reference,conflictSha256,question:row.question,choices:['按文字','按图片','另行说明'],confirmationTemplate:confirmationRecord(image,row,conflictSha256,'<text|image|clarification>','<逐字实际用户答复>')};
  if(!row.resolution){conflicts.push(conflict);continue;}
  const resolution=row.resolution;allowed(resolution,['conflictSha256','confirmationId','confirmationSha256','answerQuote','choice','decision'],'图文裁定');
  const reject=message=>stop('SOURCE_VISUAL_RESOLUTION_INVALID',message+'；保留冲突，重新核对实际用户答复并 refresh-review/rebind。',[conflict]);
  if(resolution.conflictSha256!==conflictSha256)reject('裁定不是当前图片位置、原文及冲突内容的指纹');
  if(!['text','image','clarification'].includes(resolution.choice)||!text(resolution.decision)||generic(resolution.decision))reject('裁定必须写明选择及具体决定，不能只写已确认');
  const matches=(plan.userConfirmations||[]).filter(item=>item.id===resolution.confirmationId);
  if(matches.length!==1||matches[0].action!=='source-visual-conflict')reject('缺少具名且明确用于本图文裁定的 plan.userConfirmations');
  const confirmation=matches[0],pages=[...new Set(row.affected.map(key=>key.slice(key.indexOf(':')+1).split('.')[0]))];
  if(confirmation.page!=null&&(!pages.includes(confirmation.page)||pages.length!==1))reject('确认 page 与本冲突影响范围不一致');
  if(!text(confirmation.file)||!text(confirmation.quote)||resolution.answerQuote!==confirmation.quote||generic(confirmation.quote))reject('必须显式引用独立确认文件及实际完整答复，不能使用泛化确认或审查结论');
  if(!/^[a-f0-9]{64}$/u.test(resolution.confirmationSha256||''))reject('缺少实际确认文件 SHA-256');
  let file,bytes;
  try{
   const root=fs.realpathSync(path.dirname(path.resolve(planFile)));file=fs.realpathSync(path.resolve(root,confirmation.file));
   if(!file.startsWith(root+path.sep)||!fs.statSync(file).isFile())reject('确认文件越出计划目录或不是普通文件');
   const requirement=plan.requirement&&fs.realpathSync(path.resolve(root,plan.requirement));
   if(file===requirement)reject('图文裁定须显式保存实际用户回答，不能自动复用原需求文件作为确认');
   bytes=fs.readFileSync(file);
  }catch(error){if(error.code==='SOURCE_VISUAL_RESOLUTION_INVALID')throw error;reject('无法读取具名确认文件：'+error.message);}
  if(hash(bytes)!==resolution.confirmationSha256||!bytes.toString('utf8').includes(confirmation.quote))reject('确认文件字节或逐字用户答复与当前裁定不一致');
  if(!bytes.toString('utf8').includes(confirmationRecord(image,row,conflictSha256,resolution.choice,confirmation.quote)))reject('确认文件没有绑定当前问题、文档、影响范围及明确选择；不能把其他问题的答复贴到本冲突');
  confirmed.push({file,sha256:hash(bytes),conflictSha256,confirmationId:confirmation.id});
 }
 if(conflicts.length)stop('NEEDS_USER_DECISION','存在实质图文矛盾。将下列原图观察、原文、定位、影响项和 question 向用户问清；可整理无冲突草案，停止 apply-review/materialize，不固化或交付冲突项。取得实际裁定后按当前审查契约 refresh-review/rebind。',conflicts);
 if(pending.length)stop('SOURCE_VISUAL_REVIEW_REQUIRED','原图仍未完成对照，保持待审。先看原图并核对具体业务含义；无法读取或辨认时说明缺失的证据，不得猜成一致，也不得用 unimplemented 跳过。',pending);
 const result={status:'BOUND_AGENT_VISUAL_REVIEW',images:images.length,resolvedConflicts:confirmed.length,recognition:'AGENT_DECLARATION_NOT_AUTOMATIC',confirmations:confirmed};
 Object.defineProperty(result,'recheck',{value:()=>{recheckInput();for(const item of confirmed)need(hash(fs.readFileSync(item.file))===item.sha256,'用户确认文件在审查期间发生变化：'+item.file);}});
 result.recheck();return result;
}
