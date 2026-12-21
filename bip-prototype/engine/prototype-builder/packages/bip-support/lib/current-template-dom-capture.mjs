import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {pathToFileURL} from 'node:url';

export const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
export async function fileRef(file, role) {
  const resolved = await fs.realpath(file), bytes = await fs.readFile(resolved);
  return {role, path:resolved, sha256:sha256(bytes), bytes:bytes.length};
}
// A CDP sample can be empty for a visible control. Only cache an observed font,
// so later real nodes with the same computed family/script/weight can resolve it.
// Keep failed samples as evidence; unresolved keys stay empty for the mapper to reject.
export async function capturePlatformFonts(cdp, documentNodeId, items) {
  const fonts = {};
  for (const item of items) {
    if (!['text','input-text','date-placeholder'].includes(item.kind)) continue;
    const key = item.style.fontFamily+'|'+(/[\u3400-\u9fff]/u.test(item.text)?'cjk':'latin')+'|'+item.style.fontWeight;
    if (fonts[key]?.fonts.length) continue;
    const attempt = {selector:item.binding.selector,fonts:[]};
    const attempts = [...(fonts[key]?.attempts || []),attempt];
    try {
      const node = await cdp.send('DOM.querySelector',{nodeId:documentNodeId,selector:attempt.selector});
      attempt.nodeId = node.nodeId || 0;
      if (attempt.nodeId) {
        const result = await cdp.send('CSS.getPlatformFontsForNode',{nodeId:attempt.nodeId});
        if (!Array.isArray(result.fonts)) throw Error('Invalid CDP platform font response');
        attempt.fonts = result.fonts;
      }
    } catch (error) {
      attempt.error = String(error);
    }
    // Preserve the raw CDP response above; only named fonts used for actual glyphs
    // may become a successful mapping. Never substitute a platform default.
    const observed = attempt.fonts.filter(font=>typeof font?.familyName==='string'&&font.familyName.trim()&&Number.isFinite(font.glyphCount)&&font.glyphCount>0);
    fonts[key] = {selector:attempt.selector,fonts:observed,attempts};
    if (attempt.error) fonts[key].error = attempt.error;
  }
  return fonts;
}

export async function captureCurrentDocumentPage(page, {html,recordId,headerKeys,lineKeys,lineIds,width=1440,height=900,role='edit',beforeCapture=null}) {
  const url = pathToFileURL(html);
  url.searchParams.set('id',recordId);url.searchParams.set('mode',role==='edit'?'edit':'view');url.searchParams.set('embedded','1');
  const errors = [];
  page.on('pageerror',error=>errors.push(String(error)));
  await page.goto(url.href,{waitUntil:'load'});
  await page.waitForSelector(role==='list'?'#main-table tbody tr[data-row]':'#main-form .yd-field');
  const viewActions=beforeCapture?await beforeCapture(page):[];
  await page.evaluate(()=>document.fonts.ready);
  const capture = await page.evaluate(({headerKeys,lineKeys,lineIds,recordId,width,height,role})=>{
    const items=[], omitted=[], unsupported=[];
    const cssKeys=['width','height','boxSizing','columnGap','rowGap','textOverflow','direction','borderCollapse','display','position','visibility','backgroundColor','color','fontFamily','fontSize','fontWeight','lineHeight','letterSpacing','textAlign','whiteSpace','borderTopWidth','borderRightWidth','borderBottomWidth','borderLeftWidth','borderTopColor','borderRightColor','borderBottomColor','borderLeftColor','borderTopStyle','borderRightStyle','borderBottomStyle','borderLeftStyle','borderTopLeftRadius','borderTopRightRadius','borderBottomRightRadius','borderBottomLeftRadius','paddingTop','paddingRight','paddingBottom','paddingLeft','boxShadow','opacity','overflow','overflowX','overflowY','transform','transformOrigin','zIndex'];
    const num=x=>parseFloat(x)||0;
    const css=e=>{const s=getComputedStyle(e);return Object.fromEntries(cssKeys.map(k=>[k,s[k]]));};
    const rect=r=>({x:r.x,y:r.y,width:r.width,height:r.height});
    const intersect=(a,b)=>{const x=Math.max(a.x,b.x),y=Math.max(a.y,b.y),right=Math.min(a.x+a.width,b.x+b.width),bottom=Math.min(a.y+a.height,b.y+b.height);return {x,y,width:Math.max(0,right-x),height:Math.max(0,bottom-y)};};
    const viewport={x:0,y:0,width,height};
    const selector=e=>{if(e.id)return '#'+CSS.escape(e.id);const parts=[];let n=e;while(n&&n!==document.body){const siblings=n.parentElement?[...n.parentElement.children].filter(x=>x.tagName===n.tagName):[n];parts.unshift(n.tagName.toLowerCase()+':nth-of-type('+(siblings.indexOf(n)+1)+')');n=n.parentElement;}return 'body>'+parts.join('>');};
    const clipping=e=>{let clip=viewport,opacity=1;for(let p=e;p;p=p.parentElement){const s=getComputedStyle(p);if(s.display==='none'||s.visibility==='hidden')return {visible:false,clip,opacity:0};opacity*=Number(s.opacity);if(p!==e&&['hidden','auto','scroll','clip'].some(v=>s.overflowX===v||s.overflowY===v)){const b=p.getBoundingClientRect();clip=intersect(clip,rect(b));}}return {visible:opacity>0,clip,opacity};};
    const bind=e=>{
      const label=e.closest('.yd-field'),cell=e.closest('td,th'),input=e.matches('input,textarea,select')?e:label?.querySelector('[name]');
      let fieldKey=input?.name||(label?.htmlFor?.startsWith('field-')?label.htmlFor.slice(6):null);if(!headerKeys.includes(fieldKey))fieldKey=null;let scope=fieldKey?'header':null,sourceLineId=null;
      if(role==='list'&&cell?.dataset.columnKey&&headerKeys.includes(cell.dataset.columnKey)){fieldKey=cell.dataset.columnKey;scope='header';}
      if(cell&&cell.closest('.bip-detail-table')){const index=cell.cellIndex-2;if(index>=0&&index<lineKeys.length){fieldKey=lineKeys[index];scope='line';sourceLineId=cell.parentElement.dataset.row||lineIds[cell.parentElement.sectionRowIndex]||lineIds[0]||null;}}
      return {selector:selector(e),tag:e.tagName.toLowerCase(),scope,fieldKey,sourceRecordId:recordId,sourceLineId,
        attributes:Object.fromEntries([...e.attributes].filter(x=>x.name.startsWith('data-')||['name','type','role','aria-label'].includes(x.name)).map(x=>[x.name,x.value]))};
    };
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    const metrics=(text,s)=>{ctx.font=s.fontWeight+' '+s.fontSize+' '+s.fontFamily;const m=ctx.measureText(text);return {width:m.width,ascent:m.fontBoundingBoxAscent,descent:m.fontBoundingBoxDescent,actualAscent:m.actualBoundingBoxAscent,actualDescent:m.actualBoundingBoxDescent};};
    const pseudo=(e,which,base,clip,opacity)=>{
      const p=getComputedStyle(e,which);
      if(p.content==='none'||p.content==='normal'||p.display==='none')return;
      const s=Object.fromEntries(cssKeys.map(k=>[k,p[k]])),w=num(p.width),h=num(p.height);
      if(s.fontFamily.includes('bip-icons')&&p.content.startsWith('"')&&p.content!=='""'){
        const text=JSON.parse(p.content);if([...text].length!==1)throw Error('Only one actual pseudo-font glyph is supported');
        items.push({kind:'pseudo-glyph-pending',text,pseudo:which,bounds:base,clip,opacity:opacity*Number(p.opacity),style:s,metrics:metrics(text,s),binding:{...bind(e),pseudo:which,geometrySource:'actual-CDP-pseudo-content-quad'}});
        return;
      }
      if(!w||!h)return;
      const pos=(value,total)=>value.endsWith('%')?num(value)*total/100:num(value);
      const parentStyle=getComputedStyle(e),cw=base.width-num(parentStyle.borderLeftWidth)-num(parentStyle.borderRightWidth),ch=base.height-num(parentStyle.borderTopWidth)-num(parentStyle.borderBottomWidth);
      let x=base.x+num(parentStyle.borderLeftWidth),y=base.y+num(parentStyle.borderTopWidth);
      if(p.left!=='auto')x+=pos(p.left,cw);else if(p.right!=='auto')x+=cw-pos(p.right,cw)-w;
      if(p.top!=='auto')y+=pos(p.top,ch);else if(p.bottom!=='auto')y+=ch-pos(p.bottom,ch)-h;
      const b={x,y,width:w,height:h};
      if(intersect(b,clip).width&&intersect(b,clip).height)items.push({kind:'box',pseudo:which,bounds:b,clip,style:s,opacity:opacity*Number(p.opacity),binding:bind(e),transform:p.transform,transformOrigin:p.transformOrigin});
      if(p.content&&p.content!=='""'&&p.content!=="''")unsupported.push({selector:selector(e),kind:'pseudo-text',which,content:p.content});
    };
    const textNodes=e=>{
      for(const n of e.childNodes){if(n.nodeType!==Node.TEXT_NODE||!n.textContent.trim())continue;
        const s=css(e),c=clipping(e);if(!c.visible)continue;
        if(s.fontFamily.includes('bip-icons')){
          const range=document.createRange();range.selectNodeContents(n);const b=rect(range.getBoundingClientRect());
          if(!intersect(b,c.clip).width||!intersect(b,c.clip).height)continue;
          items.push({kind:'glyph',text:n.textContent.trim(),bounds:b,elementBounds:rect(e.getBoundingClientRect()),clip:c.clip,opacity:c.opacity,style:s,metrics:metrics(n.textContent.trim(),s),binding:bind(e)});continue;
        }
        // Only this current footer label needs per-script fallback. Preserve its source
        // spacing through actual DOM sub-Ranges, rather than substituting a whole mixed font.
        if(role==='list'&&e.closest('footer')&&s.fontFamily==='system-ui'&&s.whiteSpace==='nowrap'&&/^已选 \d+ 行$/.test(n.textContent)){
          const originalText=n.textContent,match=/^(已选) (\d+) (行)$/.exec(originalText),segments=[{text:match[1],start:0},{text:match[2],start:3},{text:match[3],start:4+match[2].length}];
          for(const part of segments){const range=document.createRange();range.setStart(n,part.start);range.setEnd(n,part.start+part.text.length);const b=rect(range.getBoundingClientRect());
            items.push({kind:'text',text:part.text,bounds:b,clip:c.clip,opacity:c.opacity,style:s,binding:{...bind(e),originalText,displayTransformation:'current-list-selected-count-per-script-range',sourceTextRange:{start:part.start,end:part.start+part.text.length},spacingSource:'original non-whitespace DOM Range positions'}});
          }continue;
        }
        const groups=[];let offset=0;
        for(const char of n.textContent){const r=document.createRange();r.setStart(n,offset);offset+=char.length;r.setEnd(n,offset);const b=rect(r.getBoundingClientRect());
          if(!b.width||!b.height)continue;
          let g=groups.find(x=>Math.abs(x.bounds.y-b.y)<.5);
          if(!g){g={text:'',bounds:{...b}};groups.push(g);}
          g.text+=char;const right=Math.max(g.bounds.x+g.bounds.width,b.x+b.width);g.bounds.x=Math.min(g.bounds.x,b.x);g.bounds.width=right-g.bounds.x;g.bounds.height=Math.max(g.bounds.height,b.height);
        }
        for(const g of groups){g.text=g.text.replace(/\s+/g,' ').trim();if(!g.text)continue;
          if(s.textOverflow==='ellipsis'&&s.whiteSpace==='nowrap'&&['hidden','clip'].includes(s.overflowX)){
            const eb=rect(e.getBoundingClientRect()),content={x:eb.x+num(s.borderLeftWidth)+num(s.paddingLeft),y:eb.y+num(s.borderTopWidth)+num(s.paddingTop),width:eb.width-num(s.borderLeftWidth)-num(s.borderRightWidth)-num(s.paddingLeft)-num(s.paddingRight),height:eb.height-num(s.borderTopWidth)-num(s.borderBottomWidth)-num(s.paddingTop)-num(s.paddingBottom)};
            const available=content.x+content.width-g.bounds.x;
            if(g.bounds.width>available+.1){
              if(s.direction!=='ltr'||!['left','start'].includes(s.textAlign)||num(s.letterSpacing)!==0||e.childNodes.length!==1)throw Error('Unmapped ellipsis text layout '+selector(e));
              const originalText=g.text,segments=[...new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(originalText)].map(x=>x.segment),ellipsis='…';
              let prefix='';for(const ch of segments){if(metrics(prefix+ch+ellipsis,s).width>available+.01)break;prefix+=ch;}
              const text=prefix+ellipsis,m=metrics(text,s);if(m.width>available+.01)throw Error('Ellipsis alone exceeds actual content width');
              items.push({kind:'text',text,bounds:{...g.bounds,width:m.width},clip:intersect(c.clip,content),opacity:c.opacity,style:s,binding:{...bind(e),originalText,displayTransformation:'computed-css-text-overflow-ellipsis',ellipsis:{availableWidth:available,contentBounds:content,originalRangeBounds:g.bounds,visiblePrefix:prefix,marker:ellipsis,measuredVisibleWidth:m.width,measurement:'actual browser canvas with computed font; original DOM content unchanged'}}});continue;
            }
          }
          const visible=intersect(g.bounds,c.clip);
          if(!visible.width||!visible.height){omitted.push({kind:'text',text:g.text,reason:'outside-initial-viewport',binding:bind(e)});continue;}
          const partial=visible.width<g.bounds.width-.1||visible.height<g.bounds.height-.1;
          if(partial){omitted.push({kind:'text',text:g.text,reason:'partially-clipped-at-initial-viewport',bounds:g.bounds,clip:c.clip,binding:bind(e)});continue;}
          items.push({kind:'text',text:g.text,bounds:g.bounds,clip:c.clip,opacity:c.opacity,style:s,binding:bind(e)});
        }
      }
    };
    const visit=e=>{
      if(['SCRIPT','STYLE','LINK','META','TITLE','TEMPLATE','NOSCRIPT'].includes(e.tagName))return;
      const c=clipping(e),b=rect(e.getBoundingClientRect());if(!c.visible)return;
      const s=css(e),visible=intersect(b,c.clip);
      if(b.width&&b.height&&visible.width&&visible.height){
        items.push({kind:'box',bounds:b,clip:c.clip,opacity:c.opacity,style:s,binding:bind(e)});
        if(s.boxShadow!=='none')unsupported.push({kind:'css-box-shadow',selector:selector(e),value:s.boxShadow});
        pseudo(e,'::before',b,c.clip,c.opacity);
        if(e.tagName==='INPUT'||e.tagName==='TEXTAREA'){
          const type=e.type||'text';
          if(type==='checkbox'){
            items.push({kind:'native-checkbox',bounds:b,clip:c.clip,opacity:c.opacity,checked:e.checked,style:s,binding:bind(e)});
          }else if(type==='radio'){
            // Current custom radio geometry comes from its real CSS box and pseudo elements; its value is not rendered text.
          }else if(type!=='hidden'){
            const value=e.value;
            const text=value||(e.placeholder||'');
            if(text)items.push({kind:'input-text',text,value,placeholder:!value,bounds:b,clip:c.clip,opacity:c.opacity,style:s,binding:bind(e)});
            if(type==='date'&&!value)items.push({kind:'date-placeholder',text:'年 /月/日',value:'',bounds:b,clip:c.clip,opacity:c.opacity,style:s,binding:bind(e)});
            if(type==='date')items.push({kind:'date-indicator',bounds:{x:b.x+b.width-num(s.paddingRight)-15,y:b.y+(b.height-13)/2,width:13,height:13},clip:c.clip,opacity:c.opacity,style:s,binding:bind(e)});
            if(e.tagName==='TEXTAREA'&&s.resize!=='none')unsupported.push({kind:'browser-native-textarea-resize-grip',selector:selector(e)});
          }
        }else if(e.tagName==='IMG'){
          items.push({kind:'image',source:e.currentSrc||e.src,bounds:b,clip:c.clip,opacity:c.opacity,style:s,binding:bind(e)});
        }else if(e.tagName.toLowerCase()==='svg'){
          const use=e.querySelector('use'),symbol=use?document.getElementById((use.getAttribute('href')||use.getAttribute('xlink:href')||'').slice(1)):null;
          items.push({kind:'svg',markup:(symbol||e).outerHTML,bounds:b,clip:c.clip,opacity:c.opacity,style:s,binding:bind(e)});return;
        }
      }
      if(e.tagName!=='INPUT'&&e.tagName!=='TEXTAREA'&&e.tagName!=='IMG')textNodes(e);
      for(const child of e.children)visit(child);
      if(b.width&&b.height&&visible.width&&visible.height)pseudo(e,'::after',b,c.clip,c.opacity);
    };
    visit(document.body);
    return {role,schemaVersion:'prototype-builder.current-dom-capture/v1',url:location.href,title:document.title,template:document.body.dataset.template,viewport:{width,height},items,omitted,unsupported,sourceRecordId:recordId,sourceLineIds:lineIds,bodyText:document.body.innerText,
      headerDisplays:[...document.querySelectorAll('#main-form .yd-field')].map(e=>({key:e.htmlFor?.slice(6),label:e.firstElementChild?.textContent,text:e.querySelector('.bip-form-value')?.innerText??null})),
      lineHeaders:[...document.querySelectorAll('.bip-detail-table thead tr:first-child th')].filter(e=>!e.hasAttribute('data-select')&&!e.hasAttribute('data-sequence')&&!e.hasAttribute('data-settings-gutter')).map((e,i)=>({key:lineKeys[i],label:e.querySelector('.bip-header-content>span')?.textContent||e.innerText})),
      lineDisplays:[...document.querySelectorAll('.bip-detail-table tbody tr[data-row]')].map(row=>({sourceLineId:row.dataset.row,values:[...row.cells].filter(e=>!e.hasAttribute('data-select')&&!e.hasAttribute('data-sequence')&&!e.hasAttribute('data-settings-gutter')).map((e,i)=>({key:lineKeys[i],text:e.innerText}))})),
      viewControls:[...document.querySelectorAll('input[type=radio]')].map(e=>({name:e.name,value:e.value,checked:e.checked})),
      listHeaders:[...document.querySelectorAll('#main-table thead th[data-column-key]')].filter(e=>headerKeys.includes(e.dataset.columnKey)).map(e=>({key:e.dataset.columnKey,label:e.querySelector('.bip-header-content>span')?.textContent||e.innerText})),
      listRows:[...document.querySelectorAll('#main-table tbody tr[data-row]')].map(row=>({sourceRecordId:row.dataset.row,values:[...row.cells].filter(e=>headerKeys.includes(e.dataset.columnKey)).map(e=>({key:e.dataset.columnKey,text:e.innerText}))})),
      headers:[...document.querySelectorAll('#main-form [name]')].map(e=>({key:e.name,value:e.value,type:e.type,hidden:e.type==='hidden'})),
      lineInputs:[...document.querySelectorAll('.bip-detail-table tbody input')].map(e=>({name:e.name,value:e.value,attrs:Object.fromEntries([...e.attributes].map(x=>[x.name,x.value]))}))};
  },{headerKeys,lineKeys,lineIds,recordId,width,height,role});
  if(errors.length)throw new Error('Current HTML page errors: '+errors.join('; '));
  const expectedTemplate={edit:'DetailPageTinperTemplateEdit',detail:'DetailPageTinperTemplate',list:'StandardListTinperTemplate'}[role];
  if(capture.template!==expectedTemplate)throw new Error('Wrong actual template: '+capture.template);
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');await cdp.send('CSS.enable');
  const doc=await cdp.send('DOM.getDocument',{depth:0});
  const fonts=await capturePlatformFonts(cdp,doc.root.nodeId,capture.items);
  const pseudoGlyphEvidence=[];
  for(const item of capture.items.filter(i=>i.kind==='pseudo-glyph-pending')){
    const owner=await cdp.send('DOM.querySelector',{nodeId:doc.root.nodeId,selector:item.binding.selector});
    const described=await cdp.send('DOM.describeNode',{nodeId:owner.nodeId,depth:1});
    const candidates=(described.node.pseudoElements||[]).filter(n=>n.pseudoType===item.pseudo.slice(2));
    if(candidates.length!==1)throw Error('Actual pseudo-font node must be unique');
    const actual=await cdp.send('DOM.getBoxModel',{nodeId:candidates[0].nodeId}),quad=actual.model.content;
    const width=Math.hypot(quad[2]-quad[0],quad[3]-quad[1]),height=Math.hypot(quad[6]-quad[0],quad[7]-quad[1]);
    if(width<=0||height<=0||Math.abs(width-item.metrics.width)>.1)throw Error('Untraced pseudo-font content quad');
    item.kind='pseudo-glyph';item.contentQuad=quad;item.localContentSize={width,height};
    item.bounds={x:Math.min(...[0,2,4,6].map(i=>quad[i])),y:Math.min(...[1,3,5,7].map(i=>quad[i])),width:Math.max(...[0,2,4,6].map(i=>quad[i]))-Math.min(...[0,2,4,6].map(i=>quad[i])),height:Math.max(...[1,3,5,7].map(i=>quad[i]))-Math.min(...[1,3,5,7].map(i=>quad[i]))};
    pseudoGlyphEvidence.push({selector:item.binding.selector,pseudo:item.pseudo,text:item.text,contentQuad:quad,localContentSize:item.localContentSize,metrics:item.metrics});
  }
  capture.pseudoGlyphEvidence=pseudoGlyphEvidence;
  const pierced=await cdp.send('DOM.getDocument',{depth:-1,pierce:true});
  const uaNodes=[];
  const visitUA=(node,owner=null)=>{
    const attrs=Object.fromEntries(Array.from({length:(node.attributes||[]).length/2},(_,i)=>[node.attributes[2*i],node.attributes[2*i+1]]));
    const next=node.nodeName==='INPUT'&&attrs.type==='date'?attrs.id:owner;
    if(next&&node.nodeType===1&&attrs.pseudo&&(/-webkit-datetime-edit-(year|month|day)-field/.test(attrs.pseudo)||attrs.pseudo==='-webkit-datetime-edit-text'||attrs.pseudo==='-webkit-calendar-picker-indicator'))uaNodes.push({nodeId:node.nodeId,owner:next,attrs});
    for(const child of [...(node.children||[]),...(node.shadowRoots||[])])visitUA(child,next);
  };visitUA(pierced.root);
  const dateParts=new Map(),dateIcons=new Map(),uaEvidence=[];
  for(const node of uaNodes){
    const resolved=await cdp.send('DOM.resolveNode',{nodeId:node.nodeId});
    const response=await cdp.send('Runtime.callFunctionOn',{objectId:resolved.object.objectId,returnByValue:true,functionDeclaration:`function(){
      const s=getComputedStyle(this),range=document.createRange();range.selectNodeContents(this);const rawText=this.textContent,text=rawText.trim();
      if(this.childNodes.length===1&&this.firstChild.nodeType===Node.TEXT_NODE&&text){const start=rawText.indexOf(text);range.setStart(this.firstChild,start);range.setEnd(this.firstChild,start+text.length);}
      const r=range.getBoundingClientRect();
      const rect=b=>({x:b.x,y:b.y,width:b.width,height:b.height});
      const properties=['fontFamily','fontSize','fontWeight','lineHeight','color','textAlign','paddingTop','paddingRight','paddingBottom','paddingLeft','backgroundImage','backgroundSize','backgroundOrigin','backgroundPositionX','backgroundPositionY','width','height'];
      const style=Object.fromEntries(properties.map(k=>[k,s[k]]));
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');ctx.fillStyle='WindowText';
      return {text,rawText,bounds:rect(r),elementBounds:rect(this.getBoundingClientRect()),style,systemColors:{WindowText:ctx.fillStyle}};
    }`});
    await cdp.send('Runtime.releaseObject',{objectId:resolved.object.objectId});
    const actual=response.result.value;uaEvidence.push({...node,...actual});
    const original=capture.items.find(i=>i.kind==='date-indicator'&&i.binding.selector==='#'+node.owner);if(!original)throw Error('UA control has no traced date input');
    if(node.attrs.pseudo==='-webkit-calendar-picker-indicator'){
      const match=actual.style.backgroundImage.match(/^url\("?(data:image\/svg\+xml;base64,[^")]+)"?\)$/);
      if(!match||actual.style.backgroundSize!=='contain'||actual.style.backgroundOrigin!=='content-box'||actual.style.backgroundPositionX!=='0%'||actual.style.backgroundPositionY!=='0%')throw Error('Unmapped current UA calendar background contract');
      const markup=Buffer.from(match[1].split(',')[1],'base64').toString('utf8'),root=markup.slice(0,markup.indexOf('>')+1),naturalW=Number(root.match(/\bwidth="([\d.]+)"/)?.[1]),naturalH=Number(root.match(/\bheight="([\d.]+)"/)?.[1]);
      if(!naturalW||!naturalH)throw Error('UA calendar intrinsic dimensions missing');
      const box=actual.elementBounds,cw=parseFloat(actual.style.width),ch=parseFloat(actual.style.height),scale=Math.min(cw/naturalW,ch/naturalH),imageW=naturalW*scale,imageH=naturalH*scale;
      const contentX=box.x+parseFloat(actual.style.paddingLeft),contentY=box.y+parseFloat(actual.style.paddingTop),viewBox=markup.match(/viewBox="([\d. ]+)"/)?.[1].split(' ').map(Number);
      if(!viewBox||viewBox.length!==4)throw Error('UA calendar viewBox missing');
      const innerScale=Math.min(imageW/viewBox[2],imageH/viewBox[3]),w=viewBox[2]*innerScale,h=viewBox[3]*innerScale;
      dateIcons.set(node.owner,{...original,kind:'svg',markup,bounds:{x:contentX+(imageW-w)/2,y:contentY+(imageH-h)/2,width:w,height:h},systemColors:actual.systemColors,binding:{...original.binding,uaPseudo:node.attrs.pseudo,geometrySource:'actual-UA-shadow-background-contain-and-SVG-preserveAspectRatio'}});
    }else if(actual.text&&actual.bounds.width&&actual.bounds.height){
      const item={...original,kind:'text',text:actual.text,bounds:actual.bounds,style:{...original.style,...actual.style},binding:{...original.binding,uaPseudo:node.attrs.pseudo,rawUaText:actual.rawText,contentRole:'date-placeholder'}};
      if(!dateParts.has(node.owner))dateParts.set(node.owner,[]);dateParts.get(node.owner).push(item);
    }
  }
  capture.items=capture.items.flatMap(item=>{
    if(item.kind==='date-placeholder')return dateParts.get(item.binding.attributes.id||item.binding.selector.slice(1))||[item];
    if(item.kind==='date-indicator')return dateIcons.get(item.binding.selector.slice(1))||[item];
    return [item];
  });
  capture.uaEvidence=uaEvidence;

  await cdp.detach();capture.platformFonts=fonts;capture.errors=errors;capture.viewActions=viewActions;
  if(errors.length)throw new Error('Current HTML page errors during measurement: '+errors.join('; '));
  return capture;
}
