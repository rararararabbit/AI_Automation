// Page and business-dialog alerts share one closed source-bound contract.
// This is a persistent inline component, not an operation toast or a state machine.
export const INLINE_ALERT_TYPES=Object.freeze(['info','warning','error','success']);
export const INLINE_ALERT_CAPABILITY=Object.freeze({
 types:INLINE_ALERT_TYPES,containers:['page','businessDialog'],property:'inlineAlerts',
 item:{key:'unique identifier',type:'info | warning | error | success',text:'continuous original-source text',closable:'optional boolean; design guideline default false; true requires an explicit close declaration',sourceQuote:'exact original inline-alert declaration'},
 workflow:'workflows/inline-alerts.md',dynamicConditions:false,arbitraryHtml:false
});
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const identifier=value=>typeof value==='string'&&/^[A-Za-z][A-Za-z0-9_-]*$/.test(value)&&!['__proto__','constructor','prototype'].includes(value);
const nonempty=value=>typeof value==='string'&&Boolean(value.trim());
const fail=message=>{throw Object.assign(Error('INLINE_ALERT_INVALID: '+message),{code:'INLINE_ALERT_INVALID'});};
const need=(value,message)=>{if(!value)fail(message);};
const inline=/(?:平面(?:提示|消息)|(?:内嵌|嵌入式|行内)(?:提示|消息)|提示(?:条|横幅)|横幅|\b(?:inline\s*)?alert\b)/i;
const persistent=/(?:页面|表单|弹窗|对话框|列表|正文|内容区)[^。!?？！\n]{0,40}(?:持续|一直|固定)(?:显示|展示|保留)?[^。!?？！\n]{0,20}提示/;
const negated=/(?:不要|无需|不需要|不得|禁止|不显示|移除|取消)[^。!?？！\n]{0,18}(?:平面提示|内嵌提示|提示条|提示横幅|横幅|\balert\b)/i;
const conditional=/(?:如果|若|仅当|仅在)[^。!?？！\n]{0,60}(?:平面提示|提示条|横幅|\balert\b)|(?:保存|提交|校验|成功|失败)[^。!?？！\n]{0,10}(?:时|后)[^。!?？！\n]{0,40}(?:提示|\balert\b)/i;
const tones={info:/(?:常规|普通|信息)(?:类|型|式)?(?:平面|内嵌)?提示|\binfo\b/i,warning:/警告|警示|\bwarning\b/i,error:/报错|错误|失败|\b(?:error|danger)\b/i,success:/成功|\bsuccess\b/i};
function explicitDeclaration(item,scope){
 const declaration=item.sourceQuote.replace(item.text,'');
 need(inline.test(declaration)||persistent.test(declaration),'ordinary operation feedback does not declare an inline alert: '+item.key);
 need(!negated.test(declaration),'negated inline alert is not authorization: '+item.key);
 need(!conditional.test(declaration),'conditional inline alerts require a supported state binding; do not render them unconditionally: '+item.key);
 const inDialog=/(?:弹窗|对话框)/.test(declaration),inPage=/(?:页面|列表)/.test(declaration);
 need(!(inDialog&&inPage),'ambiguous page/dialog container requires a narrower original declaration: '+item.key);
 if(scope==='page')need(!inDialog,'dialog-only alert cannot be moved onto the page: '+item.key);
 if(scope==='dialog')need(!inPage,'page-only alert cannot be moved into a dialog: '+item.key);
 const named=Object.entries(tones).filter(([,pattern])=>pattern.test(declaration)).map(([type])=>type);
 need(named.length<=1,'ambiguous alert tone requires a narrower original declaration: '+item.key);
 if(named.length)need(named[0]===item.type,'alert type contradicts its original declaration: '+item.key);
 else need(item.type==='info'||tones[item.type].test(item.text),'non-info alert type requires original tone evidence: '+item.key);
 const noClose=/(?:不可|不允许|禁止|不支持)关闭|(?:不显示|隐藏|不提供)关闭(?:按钮|图标)|\bclosable\s*[:=]\s*false\b/i.test(declaration);
 const canClose=!noClose&&/(?:可|允许|支持)(?:手动)?关闭|(?:带|显示|提供|保留)(?:有)?关闭(?:按钮|图标)|\bclosable\s*[:=]\s*true\b/i.test(declaration);
 need(canClose?item.closable===true:item.closable!==true,'closable must follow the original close declaration; design default is false: '+item.key);
}
export function validateInlineAlerts(alerts,{source,scope='page'}={}){
 if(alerts===undefined)return [];
 need(Array.isArray(alerts)&&alerts.length>0,'inlineAlerts must be a nonempty array');
 need(['page','dialog'].includes(scope),'unknown inline alert container');
 const keys=new Set();
 for(const item of alerts){
  need(object(item),'inline alert must be an object');
  for(const key of Object.keys(item))need(['key','type','text','closable','sourceQuote'].includes(key),'unsupported inline alert option '+key);
  need(identifier(item.key)&&!keys.has(item.key),'alert keys must be unique safe identifiers');keys.add(item.key);
  need(INLINE_ALERT_TYPES.includes(item.type),'unsupported inline alert type: '+item.type);
  need(nonempty(item.text)&&nonempty(item.sourceQuote),'text and sourceQuote are required: '+item.key);
  need(item.sourceQuote.includes(item.text),'alert text must be a continuous exact part of sourceQuote: '+item.key);
  need(item.closable===undefined||typeof item.closable==='boolean','closable must be boolean: '+item.key);
  if(source!==undefined)need(typeof source==='string'&&source.includes(item.sourceQuote),'sourceQuote must occur verbatim in the current original requirement: '+item.key);
  explicitDeclaration(item,scope);
 }
 return alerts;
}
export function compileInlineAlerts(alerts,options){
 if(alerts===undefined)return undefined;
 return structuredClone(validateInlineAlerts(alerts,options));
}
export function inlineAlertControlKeys(page){
 return [
  ...(page.inlineAlerts||[]).map(alert=>'alert:'+page.key+'.'+alert.key),
  ...(page.businessDialogs||[]).flatMap(dialog=>(dialog.inlineAlerts||[]).map(alert=>'alert:'+page.key+'.'+dialog.key+'.'+alert.key))
 ];
}
export function inlineAlertQuotes(page){
 return (page.inlineAlerts||[]).map(alert=>alert.sourceQuote);
}
