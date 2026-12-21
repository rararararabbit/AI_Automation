import {isDeepStrictEqual as same} from 'node:util';
import {result,STATUS} from './judgements.mjs';
import {INTERACTION_PROBE as P} from './contract.mjs';
import {inlineAlertEvidenceValid} from './inline-alert-evidence.mjs';
const frame=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const business=page=>page.evaluate(()=>{
 const ui=window.DeliveryUI,key=ui?.namespace&&ui?.model?.dataset?ui.namespace+':records:'+ui.model.dataset:null;
 return {key,raw:key?localStorage.getItem(key):null,records:structuredClone(ui?.records),parent:{current:structuredClone(ui?.current),original:structuredClone(ui?.original),editing:ui?.editing,dirty:ui?.dirty,creating:ui?.businessCreating},
 forms:[...document.querySelectorAll('[data-dialog-form]')].map(body=>ui?.dialogForms?.get(body)?.collect()??null)};
});
const observe=(page,{root,key})=>page.evaluate(({root,key,P})=>{
 const container=document.querySelector(root),region=container?.querySelector(':scope > '+P.inlineAlerts),a=region?.querySelector(P.inlineAlert.replace('$KEY',key));if(!a)return null;
 const s=getComputedStyle(a),text=a.querySelector(P.inlineAlertText),icon=a.querySelector(P.inlineAlertIcon),glyph=icon?.querySelector(P.standardIcon),g=glyph&&getComputedStyle(glyph),t=text&&getComputedStyle(text),i=icon&&getComputedStyle(icon),r=a.getBoundingClientRect(),close=a.querySelectorAll(P.inlineAlertClose);
 return {key:a.dataset.inlineAlert,type:a.dataset.alertType,closable:a.dataset.alertClosable==='true',text:text?.textContent,role:a.getAttribute('role'),closeCount:close.length,
 background:s.backgroundColor,borderWidths:[s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth],radius:s.borderRadius,shadow:s.boxShadow,position:s.position,display:s.display,align:s.alignItems,padding:[s.paddingTop,s.paddingRight,s.paddingBottom,s.paddingLeft],
 fontSize:t?.fontSize,lineHeight:t?.lineHeight,fontWeight:t?.fontWeight,textColor:t?.color,iconName:glyph?.dataset.standardIcon,glyph:glyph?.textContent?.codePointAt(0),iconColor:g?.color,iconSize:g?.fontSize,iconFamily:g?.fontFamily,iconMargins:[i?.marginLeft,i?.marginRight],
 fontLoaded:Boolean(g&&document.fonts.check('18px '+g.fontFamily)),visible:r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none',
 inContentFlow:region?.parentElement===container&&s.position!=='fixed'&&s.position!=='absolute'};
},{root,key,P:{inlineAlerts:P.inlineAlerts,inlineAlert:P.inlineAlert,inlineAlertText:P.inlineAlertText,inlineAlertIcon:P.inlineAlertIcon,inlineAlertClose:P.inlineAlertClose,standardIcon:P.standardIcon}});
export const measureInlineAlertPageLayout=page=>page.evaluate(footerSelector=>{
 const main=document.querySelector('body>main'),box=node=>{const r=node.getBoundingClientRect();return {y:r.y,height:r.height,bottom:r.bottom};};
 const footers=[...document.querySelectorAll(footerSelector)].filter(n=>n.getBoundingClientRect().width>0&&n.getBoundingClientRect().height>0).map(n=>{const r=n.getBoundingClientRect();return {...box(n),hit:n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};});
 return {pageMarked:document.body.dataset.inlineAlertPage==='true',viewportHeight:innerHeight,bodyScrollHeight:document.body.scrollHeight,bodyClientHeight:document.body.clientHeight,main:main?box(main):null,footers};
},P.inlineAlertPageFooter);
export async function inlineAlertSequences({page,pageSpec,target,alerts=pageSpec.inlineAlerts,dialogKey=null}){
 if(!alerts?.length)return [];
 const root=dialogKey?P.businessDialog(dialogKey)+' '+P.businessDialogBody:'body',rows=[],scope=dialogKey?'dialog:'+dialogKey:'page',observed=new Map(),start=Date.now();
 await page.evaluate(()=>document.fonts.ready);
 for(const alert of alerts)observed.set(alert.key,await observe(page,{root,key:alert.key}));
 // The shipped operation toast disappears after 1200ms. A persistent Alert must survive that window.
 await page.waitForTimeout(1350);
 for(const alert of alerts){
  const here={...target,action:scope+':'+alert.key,sequence:'inline-alert'},e={scope,expected:structuredClone(alert),observed:observed.get(alert.key),afterWait:await observe(page,{root,key:alert.key}),waitedMs:Date.now()-start,close:null};
  try{
   e.businessBefore=await business(page);
   if(!dialogKey){e.requireFooter=pageSpec.template==='StandardListTinperTemplate';e.layoutBefore=await measureInlineAlertPageLayout(page);}
   if(!e.observed||!e.afterWait)throw Error('声明的提示未出现在所属内容容器');
   if(alert.closable===true){
    const region=page.locator(root).locator(':scope > '+P.inlineAlerts),node=region.locator(P.inlineAlert.replace('$KEY',alert.key)),close=node.locator(P.inlineAlertClose);
    // A prior close can move the next button under the stationary pointer; measure its idle state deliberately.
    await node.locator(P.inlineAlertText).hover();
    const before=await region.evaluate((region,key)=>{
     const alert=region.querySelector('[data-inline-alert="'+key+'"]'),button=alert?.querySelector('[data-action="inline-alert-close"]'),glyph=button?.querySelector('[data-standard-icon]'),s=button&&getComputedStyle(button),g=glyph&&getComputedStyle(glyph);
     const anchor=region.nextElementSibling;
     return {otherKeys:[...region.children].filter(n=>n!==alert).map(n=>n.dataset.inlineAlert),anchorTop:anchor?.getBoundingClientRect().top,close:{beforeCount:button?1:0,glyph:glyph?.textContent?.codePointAt(0),iconName:glyph?.dataset.standardIcon,fontSize:g?.fontSize,color:s?.color,margins:[s?.marginLeft,s?.marginRight]}};
    },alert.key);
    await close.hover();const hoverColor=await close.evaluate(node=>getComputedStyle(node).color);
    await close.press('Space');await frame(page);
    const after=await region.evaluate(region=>({otherKeys:[...region.children].map(n=>n.dataset.inlineAlert),anchorTop:region.nextElementSibling?.getBoundingClientRect().top}));
    e.close={...before.close,method:'Space',hoverColor,afterCount:await node.count(),otherKeysUnchanged:same(before.otherKeys,after.otherKeys),contentShift:before.anchorTop-after.anchorTop,containerStillPresent:await page.locator(root).count()===1};
   }
   e.businessAfter=await business(page);
   if(!dialogKey)e.layoutAfter=await measureInlineAlertPageLayout(page);
   if(!inlineAlertEvidenceValid(e))throw Error('声明提示的来源映射、持续显示、官方样式或关闭隔离证据不符');
   rows.push(result('sequence-inline-alert',here,STATUS.PASS,e));
  }catch(error){e.businessAfter??=await business(page).catch(()=>null);rows.push(result('sequence-inline-alert',here,STATUS.FAIL,{...e,reason:error.message},'INLINE_ALERT_SEQUENCE_FAILED'));}
 }
 return rows;
}
