import {verifiedRequirementInput} from './requirement-input.mjs';

const need=(ok,message)=>{if(!ok)throw Error('JSON_REPLY_OWNERSHIP_NEEDS_REVIEW: '+message);};
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const shape=(value,required,optional,label)=>need(object(value)&&required.every(key=>Object.hasOwn(value,key))&&Object.keys(value).every(key=>[...required,...optional].includes(key)),label+' has missing or unsupported properties');

// Keep UTF-16 property coordinates and reject duplicate keys. JSON.parse alone
// would silently let a later property erase an earlier contradictory answer.
function parseProperties(text){
 let at=0;const properties=[];
 const ws=()=>{while(/[\x20\t\r\n]/u.test(text[at]||'\0'))at++;};
 const string=()=>{
  const start=at;need(text[at++]==='"','JSON string expected');
  while(at<text.length){const c=text[at++];if(c==='\\'){at++;continue;}if(c==='"'){try{return JSON.parse(text.slice(start,at));}catch{break;}}}
  need(false,'invalid JSON string');
 };
 function value(trail=[],depth=0){
  need(depth<12,'JSON nesting exceeds the reply envelope');ws();const c=text[at];
  if(c==='"')return string();
  if(c==='{'){
   at++;ws();const entries=[],seen=new Set();if(text[at]==='}'){at++;return {};}
   while(true){
    ws();const start=at,key=string(),keyEnd=at;need(!seen.has(key),'duplicate JSON key '+key);seen.add(key);
    need(!['__proto__','prototype','constructor'].includes(key),'unsafe JSON property');
    ws();need(text[at++]===':','JSON colon expected');ws();const valueStart=at,item=value([...trail,key],depth+1),end=at;
    properties.push({path:[...trail,key],start,keyEnd,valueStart,end});entries.push([key,item]);
    ws();if(text[at]==='}'){at++;return Object.fromEntries(entries);}need(text[at++ ]===',','JSON object delimiter expected');
   }
  }
  if(c==='['){
   at++;ws();const items=[];if(text[at]===']'){at++;return items;}
   while(true){items.push(value([...trail,items.length],depth+1));ws();if(text[at]===']'){at++;return items;}need(text[at++ ]===',','JSON array delimiter expected');}
  }
  const scalar=/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/u.exec(text.slice(at));
  need(scalar,'invalid JSON value');at+=scalar[0].length;return JSON.parse(scalar[0]);
 }
 const result=value();ws();need(at===text.length,'reply must be a complete original JSON object, without prose or a code fence');
 return {value:result,properties};
}

// Shared strict parser also reads frozen technical records; it grants no authority.
export {parseProperties as parseOriginalJsonProperties};

/** Only fresh original-input parsing establishes document and source coordinates.
 * The role label and tool ID bind the artifact; they do not authenticate a user. */
export function readJsonUserReplyEnvelope({source,inputContext,documentSha256}={}){
 const proof=verifiedRequirementInput(inputContext,source),parsed=proof.parsedInput;
 const matches=parsed.documents.filter(doc=>doc.documentSha256===documentSha256);
 need(matches.length===1&&matches[0].kind==='text','binding must identify one complete original text input');
 const document=matches[0],text=document.normalizedText;
 need(typeof text==='string','original JSON text is unavailable');
 const maps=parsed.sourceMap.filter(row=>row.evidenceId!==null&&row.source.inputId===document.inputId);
 need(maps.length>0&&maps.every(row=>Number.isSafeInteger(row.source.start)&&Number.isSafeInteger(row.source.end)),'original JSON source coordinates are unavailable');
 const bases=new Set(maps.map(row=>row.start-row.source.start));need(bases.size===1,'JSON source mapping is not contiguous');
 const start=[...bases][0],end=start+text.length;
 need(source.slice(start,end)===text&&maps.every(row=>row.end-row.source.end===start),'complete original JSON body does not match current source');
 const parsedJson=parseProperties(text),envelope=parsedJson.value;
 shape(envelope,['schemaVersion','role','source','toolCallId','selectionState','questions'],['provenanceNote'],'reply envelope');
 need(envelope.schemaVersion===1&&envelope.role==='user'&&envelope.source==='user-submitted-reply'&&envelope.selectionState==='submitted','reply must be an explicitly submitted user-reply artifact');
 need(typeof envelope.toolCallId==='string'&&/^call_[A-Za-z0-9_-]+$/u.test(envelope.toolCallId),'reply needs its original tool call ID');
 need(envelope.provenanceNote===undefined||typeof envelope.provenanceNote==='string','provenanceNote must remain original text');
 need(Array.isArray(envelope.questions)&&envelope.questions.length>0&&envelope.questions.length<=3,'reply must contain one to three distinct supported dimensions');
 const dimensions=new Set();
 for(const question of envelope.questions){
  shape(question,['dimension','question','answer'],[],'reply question');
  need(['purpose','frame','terminal'].includes(question.dimension)&&!dimensions.has(question.dimension),'reply dimensions must be supported and unique');dimensions.add(question.dimension);
  need(typeof question.question==='string'&&question.question.trim()&&typeof question.answer==='string'&&question.answer.trim(),'question and submitted answer must be nonempty original strings');
 }
 const property=trail=>{const row=parsedJson.properties.find(item=>JSON.stringify(item.path)===JSON.stringify(trail));need(row,'JSON property is missing');return {...row,start:row.start+start,keyEnd:row.keyEnd+start,valueStart:row.valueStart+start,end:row.end+start,pointer:'/'+trail.join('/')};};
 const metadata=['schemaVersion','role','source','toolCallId','selectionState'].map(key=>({...property([key]),role:'metadata'}));
 const questions=property(['questions']);metadata.push({...questions,end:questions.valueStart+1,role:'metadata'});
 const answers=envelope.questions.map((question,index)=>{
  metadata.push({...property(['questions',index,'dimension']),role:'metadata'});
  return {...property(['questions',index,'answer']),role:'answer',index,dimension:question.dimension,answer:question.answer,question:property(['questions',index,'question'])};
 });
 verifiedRequirementInput(inputContext,source);
 return {document,manifestSha256:proof.manifestSha256,envelope,start,end,metadata,answers};
}
