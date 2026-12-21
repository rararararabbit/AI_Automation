import {isDeepStrictEqual as same} from 'node:util';
const COLORS={info:['rgb(239, 246, 255)','rgb(59, 130, 246)',0xf99c],warning:['rgb(255, 251, 235)','rgb(245, 158, 11)',0xe60a],error:['rgb(255, 241, 242)','rgb(255, 59, 48)',0xe60a],success:['rgb(240, 253, 244)','rgb(16, 185, 129)',0xf677]};
export function inlineAlertPageLayoutValid(l,requireFooter=false){
 if(!l?.pageMarked||!l.main||!Number.isFinite(l.viewportHeight)||!Number.isFinite(l.main.height)||l.main.height<=0||l.main.y<-.5||l.main.bottom>l.viewportHeight+1||l.bodyScrollHeight>l.bodyClientHeight+1)return false;
 if(!Array.isArray(l.footers)||requireFooter&&!l.footers.length)return false;
 return l.footers.every(f=>f.height>0&&f.y>=-.5&&f.bottom<=l.viewportHeight+1&&f.hit===true);
}
export function inlineAlertEvidenceValid(e){
 const a=e?.expected,o=e?.observed,c=COLORS[a?.type];
 if(!a||!o||!c||o.key!==a.key||o.text!==a.text||o.type!==a.type||o.closable!==(a.closable===true)||o.closeCount!==(a.closable===true?1:0))return false;
 if(o.role!==(['error','warning'].includes(a.type)?'alert':'status')||o.background!==c[0]||o.iconColor!==c[1]||o.glyph!==c[2]||o.iconName!=='alert-'+a.type||!o.fontLoaded||!o.iconFamily?.includes('bip-icons'))return false;
 if(o.borderWidths.some(v=>v!=='0px')||o.radius!=='0px'||o.shadow!=='none'||o.position!=='relative'||o.display!=='flex'||!['flex-start','flow-start'].includes(o.align)||o.padding.join(',')!=='12px,0px,12px,8px')return false;
 if(o.fontSize!=='14px'||o.lineHeight!=='20px'||o.fontWeight!=='400'||o.textColor!=='rgb(17, 24, 39)'||o.iconSize!=='18px'||o.iconMargins.join(',')!=='4px,8px'||!o.visible||!o.inContentFlow)return false;
 if(!Number.isFinite(e.waitedMs)||e.waitedMs<1250||!same(e.observed,e.afterWait)||!same(e.businessBefore,e.businessAfter))return false;
 if(e.scope==='page'){
  if(!inlineAlertPageLayoutValid(e.layoutBefore,e.requireFooter)||!inlineAlertPageLayoutValid(e.layoutAfter,e.requireFooter))return false;
  if(a.closable&&Math.abs((e.layoutAfter.main.height-e.layoutBefore.main.height)-e.close?.contentShift)>1.1)return false;
 }
 if(!a.closable)return e.close===null;
 const x=e.close;
 return Boolean(x&&['click','Space'].includes(x.method)&&x.beforeCount===1&&x.afterCount===0&&x.otherKeysUnchanged===true&&x.containerStillPresent===true&&x.contentShift>0&&x.glyph===0xe76b&&x.iconName==='close'&&x.fontSize==='12px'&&x.color==='rgb(156, 163, 175)'&&x.hoverColor==='rgb(75, 85, 99)'&&x.margins.join(',')==='12px,12px');
}
