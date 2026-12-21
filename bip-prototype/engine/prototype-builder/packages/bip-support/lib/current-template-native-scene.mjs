import {svgMarkupPaths} from './current-template-svg-path.mjs';

const px=x=>parseFloat(x)||0;
const round=x=>Math.round(x*1000000)/1000000;
const intersect=(a,b)=>{const x=Math.max(a.x,b.x),y=Math.max(a.y,b.y),right=Math.min(a.x+a.width,b.x+b.width),bottom=Math.min(a.y+a.height,b.y+b.height);return {x,y,width:Math.max(0,right-x),height:Math.max(0,bottom-y)};};
export function cssColor(value) {
  if(value==='transparent'||value==='none')return {color:null,alpha:0};
  if(/^#[0-9a-f]{6}$/i.test(value||''))return {color:value.toLowerCase(),alpha:1};
  const m=(value||'').match(/^rgba?\(\s*([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/);
  if(!m)throw Error('Unsupported computed colour '+value);
  return {color:'#'+m.slice(1,4).map(x=>Math.round(Number(x)).toString(16).padStart(2,'0')).join(''),alpha:m[4]===undefined?1:Number(m[4])};
}
function roundedPath(width,height,radii) {
  const [tl,tr,br,bl]=radii.map(r=>Math.max(0,Math.min(r,width/2,height/2))),k=.5522847498307936,points=[];
  const p=(x,y,lower,higher)=>{const q={x:x/width,y:y/height};if(lower)q.lower=[lower[0]/width,lower[1]/height];if(higher)q.higher=[higher[0]/width,higher[1]/height];points.push(q);};
  p(tl,0,tl?[tl*(1-k),0]:null);p(width-tr,0,null,tr?[width-tr+k*tr,0]:null);
  p(width,tr,tr?[width,tr*(1-k)]:null);p(width,height-br,null,br?[width,height-br+k*br]:null);
  p(width-br,height,br?[width-br+k*br,height]:null);p(bl,height,null,bl?[bl*(1-k),height]:null);
  p(0,height-bl,bl?[0,height-bl+k*bl]:null);p(0,tl,null,tl?[0,tl*(1-k)]:null);
  return [{closed:true,points}];
}
function sourceValue(record,fieldKey,lineId) {
  if(!fieldKey)return null;
  const object=lineId?record.details.lines.find(x=>x.id===lineId):record;
  if(!object)throw Error('Foreign source line '+lineId);
  return Object.hasOwn(object,fieldKey)?{state:object[fieldKey]===null?'null':'value',value:object[fieldKey]}:{state:'missing'};
}
export function sceneFromCurrentCapture({capture,outline,record,headerFields,lineColumns,sourceRefs,title}) {
  if(record.id!==capture.sourceRecordId)throw Error('Capture record mismatch');
  const expectedLines=record.details.lines.map(x=>x.id);
  if(JSON.stringify(expectedLines)!==JSON.stringify(capture.sourceLineIds))throw Error('Capture line isolation mismatch');
  const role=capture.role||'edit';
  const widgets=[],notMapped=[],glyphReport=[],vectorReport=[],semanticCorrections=[],mappedShadows=[],geometryCorrections=[];
  const pageBounds={x:0,y:0,...capture.viewport};
  let serial=0;
  const binding=(item,part)=>({...item.binding,part,captureKind:item.kind,sourceValue:sourceValue(record,item.binding.fieldKey,item.binding.sourceLineId),currentTemplate:capture.template});
  const add=(w,item,part)=>{if(w.width<.01||w.height<.01)return;const b=intersect(w,pageBounds);if(b.width<w.width-.01||b.height<w.height-.01)throw Error('Mapper emitted out-of-page object');widgets.push({id:'current-'+String(++serial).padStart(4,'0')+'-'+part,...Object.fromEntries(Object.entries(w).map(([k,v])=>[k,typeof v==='number'?round(v):v])),sourceBinding:binding(item,part)});};
  const rect=(bounds,fill,item,part,options={})=>{const visible=intersect(bounds,item.clip);if(!visible.width||!visible.height)return;const c=cssColor(fill);if(!c.alpha)return;add({type:'rect',...visible,fill:c.color,stroke:null,radius:0,opacity:item.opacity*c.alpha,...options},item,part);};
  const nativeFont=item=>{
    const key=item.style.fontFamily+'|'+(/[\u3400-\u9fff]/u.test(item.text)?'cjk':'latin')+'|'+item.style.fontWeight;
    const resolved=capture.platformFonts[key]?.fonts||[];
    const family=(/[\u3400-\u9fff]/u.test(item.text)?resolved.find(x=>x.familyName==='PingFang SC'):resolved.find(x=>x.familyName!== 'PingFang SC'))?.familyName||resolved[0]?.familyName;
    if(!family)throw Error('Unresolved actual text font '+key);
    return family === '.SF NS' ? '.AppleSystemUIFont' : family;
  };
  const writeText=(item,control=false)=>{
    const s=item.style,b=item.bounds;let text=item.text;
    if(text===record.id&&!item.binding.fieldKey){const original=text;text='—';semanticCorrections.push({selector:item.binding.selector,reason:'technical record id is not missing business document number',original,replacement:'—'});}
    const c=cssColor(s.color);if(!c.alpha)return;
    let box=control?{x:b.x+px(s.paddingLeft)+px(s.borderLeftWidth),y:b.y+px(s.borderTopWidth),width:b.width-px(s.paddingLeft)-px(s.paddingRight)-px(s.borderLeftWidth)-px(s.borderRightWidth),height:b.height-px(s.borderTopWidth)-px(s.borderBottomWidth)}:{...b,width:Math.min(b.width+1,item.clip.x+item.clip.width-b.x)};
    let align=control?(s.textAlign==='right'?'right':s.textAlign==='center'?'center':'left'):'left';
    if(!control&&item.binding.displayTransformation==='computed-css-text-overflow-ellipsis'){
      box={...b,width:item.binding.ellipsis.availableWidth};align='left';
      item={...item,binding:{...item.binding,nativeTextLayout:'actual-ellipsis-content-width; full source label retained'}};
    }
    const periodField=headerFields.find(f=>f.key===item.binding.fieldKey&&f.control==='period');
    if(!control&&periodField&&item.text===String(record[periodField.key])){
      let candidates=capture.items.filter(x=>x.kind==='box'&&!x.pseudo&&x.binding.selector===item.binding.selector);
      if(role==='edit')candidates=capture.items.filter(x=>x.kind==='box'&&!x.pseudo&&x.binding.tag==='button'&&x.binding.attributes.role==='combobox'&&x.binding.fieldKey===periodField.key&&b.x>=x.bounds.x&&b.x+b.width<=x.bounds.x+x.bounds.width&&b.y>=x.bounds.y&&b.y+b.height<=x.bounds.y+x.bounds.height);
      if(candidates.length!==1)throw Error('Period text has no unique actual value container');
      const owner=candidates[0],os=owner.style,ob=owner.bounds;
      let right=ob.x+ob.width-px(os.borderRightWidth)-px(os.paddingRight);
      if(role==='edit'){
        const icons=capture.items.filter(x=>x.kind==='glyph'&&x.binding.fieldKey===periodField.key&&!x.binding.sourceLineId&&x.elementBounds.x>=ob.x&&x.elementBounds.x+x.elementBounds.width<=ob.x+ob.width&&x.elementBounds.y>=ob.y&&x.elementBounds.y+x.elementBounds.height<=ob.y+ob.height);
        if(icons.length!==1||!Number.isFinite(parseFloat(os.columnGap)))throw Error('Period value gap/icon geometry is not traced');
        right=Math.min(right,icons[0].elementBounds.x-px(os.columnGap));
      }
      if(right-b.x<b.width)throw Error('Actual period value area is smaller than its visible source Range');
      box={x:b.x,y:b.y,width:right-b.x,height:b.height};align='left';
      item={...item,binding:{...item.binding,nativeTextLayout:'actual-period-value-container-available-width',originalTextRangeBounds:b,valueAreaBounds:box,ownerSelector:owner.binding.selector,computedColumnGap:role==='edit'?os.columnGap:null}};
    }
    if(!control&&role==='detail'&&item.binding.tag==='td'&&Object.hasOwn(item.binding.attributes,'data-number')&&s.textAlign==='right'){
      const cells=capture.items.filter(x=>x.kind==='box'&&!x.pseudo&&x.binding.selector===item.binding.selector);if(cells.length!==1)throw Error('Readonly numeric text has no unique actual cell');
      const cell=cells[0].bounds,content={x:cell.x+px(s.borderLeftWidth)+px(s.paddingLeft),y:b.y,width:cell.width-px(s.borderLeftWidth)-px(s.borderRightWidth)-px(s.paddingLeft)-px(s.paddingRight),height:b.height};
      if(Math.abs(content.x+content.width-(b.x+b.width))>.1)throw Error('Readonly numeric Range does not end at actual right-aligned content edge');
      box=content;align='right';item={...item,binding:{...item.binding,nativeTextLayout:'actual-numeric-cell-content-width-and-right-alignment',originalTextRangeBounds:b,cellContentBounds:content}};
    }
    add({type:'text',...box,text,fontFamily:nativeFont(item),fontSize:px(s.fontSize),fontWeight:Number(s.fontWeight)||400,lineHeight:control?(px(s.lineHeight)||px(s.fontSize)*1.2):b.height,color:c.color,fill:null,stroke:null,opacity:item.opacity*c.alpha,align,valign:control?'middle':'top',padding:0,wrap:false},item,item.placeholder||item.kind==='date-placeholder'?'placeholder':'text');
  };
  const renderGlyph=(item,code,base)=>{
    const glyph=outline.glyphs[code.toString(16)];if(!glyph)throw Error('Current font glyph not extracted '+code.toString(16));
    const scale=px(item.style.fontSize)/outline.units;
    const baseline=base?.baseline??item.bounds.y+item.metrics.ascent,originX=base?.x??item.bounds.x;
    const [gx,gy,gw,gh]=glyph.bounds,b={x:originX+gx*scale,y:baseline-(gy+gh)*scale,width:gw*scale,height:gh*scale};
    const clip=intersect(b,item.clip),full=Math.abs(clip.width-b.width)<.01&&Math.abs(clip.height-b.height)<.01;
    glyphReport.push({codepoint:'U+'+code.toString(16).toUpperCase(),glyphId:glyph.glyphId,selector:item.binding.selector,bounds:b,clip:item.clip,completeInInitialViewport:full,sourceFont:outline.sourcePath,sourceUnits:outline.units,baseline});
    if(!full){notMapped.push({kind:'partially-clipped-glyph',codepoint:code,bounds:b,selector:item.binding.selector});return;}
    const paths=glyph.paths.map(p=>({closed:p.closed,points:p.points.map(q=>{const v={x:(q.x-gx)/gw,y:(gy+gh-q.y)/gh};for(const h of ['lower','higher'])if(q[h])v[h]=[(q[h][0]-gx)/gw,(gy+gh-q[h][1])/gh];return v;})}));
    const c=cssColor(item.style.color);
    add({type:'path',...b,paths,fill:c.color,stroke:null,opacity:item.opacity*c.alpha},item,'source-glyph-'+code.toString(16));
  };
  const renderPseudoGlyph=item=>{
    const code=item.text.codePointAt(0),glyph=outline.glyphs[code.toString(16)];if(!glyph)throw Error('Current pseudo font glyph not extracted '+code.toString(16));
    const scale=px(item.style.fontSize)/outline.units,quad=item.contentQuad,size=item.localContentSize;
    const point=(x,y)=>{const u=x*scale/size.width,v=(item.metrics.ascent-y*scale)/size.height;return [quad[0]+u*(quad[2]-quad[0])+v*(quad[6]-quad[0]),quad[1]+u*(quad[3]-quad[1])+v*(quad[7]-quad[1])];};
    const [gx,gy,gw,gh]=glyph.bounds,corners=[[gx,gy],[gx+gw,gy],[gx+gw,gy+gh],[gx,gy+gh]].map(p=>point(...p)),x=Math.min(...corners.map(p=>p[0])),y=Math.min(...corners.map(p=>p[1])),width=Math.max(...corners.map(p=>p[0]))-x,height=Math.max(...corners.map(p=>p[1]))-y,b={x,y,width,height};
    const visible=intersect(b,item.clip),full=Math.abs(visible.width-width)<.01&&Math.abs(visible.height-height)<.01;
    glyphReport.push({codepoint:'U+'+code.toString(16).toUpperCase(),glyphId:glyph.glyphId,selector:item.binding.selector,pseudo:item.pseudo,geometrySource:'actual-CDP-pseudo-content-quad',contentQuad:quad,localContentSize:size,fontMetrics:item.metrics,bounds:b,clip:item.clip,completeInInitialViewport:full,sourceFont:outline.sourcePath,sourceUnits:outline.units});
    if(!full){notMapped.push({kind:'partially-clipped-pseudo-glyph',codepoint:code,bounds:b,selector:item.binding.selector});return;}
    const local=(a,b)=>{const p=point(a,b);return [(p[0]-x)/width,(p[1]-y)/height];};
    const paths=glyph.paths.map(p=>({closed:p.closed,points:p.points.map(q=>{const [px,py]=local(q.x,q.y),v={x:px,y:py};for(const h of ['lower','higher'])if(q[h])v[h]=local(...q[h]);return v;})}));
    const color=cssColor(item.style.color);add({type:'path',...b,paths,fill:color.color,stroke:null,opacity:item.opacity*color.alpha},item,'source-pseudo-glyph-'+code.toString(16));
  };
  const renderSvg=(item,markup)=>{
    const parsed=svgMarkupPaths(markup),b=item.bounds,[vx,vy,vw,vh]=parsed.viewBox;
    for(const shape of parsed.paths){
      const fill=shape.fill==='currentColor'?item.style.color:(item.systemColors?.[shape.fill]||shape.fill),c=cssColor(fill);
      if(!c.alpha)continue;
      if(shape.stroke!=='none')throw Error('Current SVG stroke unsupported in this capture');
      const paths=shape.paths.map(p=>({closed:p.closed,points:p.points.map(q=>{const r={x:(q.x-vx)/vw,y:(q.y-vy)/vh};for(const k of ['lower','higher'])if(q[k])r[k]=[(q[k][0]-vx)/vw,(q[k][1]-vy)/vh];return r;})}));
      add({type:'path',...b,paths,fill:c.color,stroke:null,opacity:item.opacity*c.alpha},item,'source-svg-path');
      vectorReport.push({selector:item.binding.selector,sourceD:shape.sourceD,arcCount:shape.arcs,arcMaxSegmentRadians:shape.arcMaxSegmentRadians,arcConversion:shape.arcs?'elliptical-arc-to-cubic-22.5-degree-max':'none',editablePath:true});
    }
  };
  for(const item of capture.items){
    const s=item.style,b=item.bounds;
    if(item.kind==='box'){
      const fill=cssColor(s.backgroundColor),clipped=intersect(b,item.clip),radii=['TopLeft','TopRight','BottomRight','BottomLeft'].map(k=>{const value=s['border'+k+'Radius'];return value?.includes('%')?px(value)*Math.min(b.width,b.height)/100:px(value);});
      const full=Math.abs(clipped.width-b.width)<.01&&Math.abs(clipped.height-b.height)<.01;
      const backgroundStart=widgets.length;let mappedOuterShadow=false;
      const trimCollapsedHeader=item.binding.tag==='th'&&!item.pseudo&&item.binding.selector.includes('>thead:')&&s.borderBottomStyle==='solid'&&cssColor(s.borderBottomColor).alpha===1?px(s.borderBottomWidth):0;
      const background=trimCollapsedHeader?{...b,height:Math.max(0,b.height-trimCollapsedHeader)}:b;
      if(trimCollapsedHeader&&fill.alpha)geometryCorrections.push({selector:item.binding.selector,part:'background',rule:'header-background-stops-before-opaque-bottom-border',sourceBounds:b,nativeBackgroundBounds:background,borderBoundsUnchanged:true});
      if(fill.alpha&&clipped.width&&clipped.height){
        if(full&&radii.some(Boolean)&&!radii.every(x=>x===radii[0]))add({type:'path',...background,paths:roundedPath(background.width,background.height,radii),fill:fill.color,stroke:null,opacity:item.opacity*fill.alpha},item,item.pseudo?'pseudo-background':'background');
        else rect(background,s.backgroundColor,item,item.pseudo?'pseudo-background':'background',{radius:full?radii[0]:0});
      }
      const outerMatch=s.boxShadow.match(/^(rgba?\([^)]+\)) (-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px (-?[\d.]+)px$/);
      if(outerMatch){
        const host=widgets.slice(backgroundStart).find(w=>['background','pseudo-background'].includes(w.sourceBinding.part)&&['rect','path'].includes(w.type)&&w.fill);
        if(!host)throw Error('Current CSS outer shadow lacks exact filled geometry host');
        const shadowColor=cssColor(outerMatch[1]);host.outerShadow={offsetX:Number(outerMatch[2]),offsetY:Number(outerMatch[3]),blur:Number(outerMatch[4]),spread:Number(outerMatch[5]),color:shadowColor.color,opacity:shadowColor.alpha};
        mappedShadows.push({widgetId:host.id,selector:item.binding.selector,css:s.boxShadow,outerShadow:host.outerShadow,hostGeometryUnchanged:true});mappedOuterShadow=true;
      }
      const edges=['Top','Right','Bottom','Left'],widths=edges.map(k=>px(s['border'+k+'Width'])),colors=edges.map(k=>cssColor(s['border'+k+'Color']));
      if(s.transform!=='none'&&widths.some((w,i)=>w&&colors[i].alpha)){
        const matrix=s.transform.match(/^matrix\(([^)]+)\)$/)?.[1].split(',').map(Number);
        const contentBox=s.boxSizing!=='border-box',bw=px(s.width)+(contentBox?widths[1]+widths[3]+px(s.paddingLeft)+px(s.paddingRight):0),bh=px(s.height)+(contentBox?widths[0]+widths[2]+px(s.paddingTop)+px(s.paddingBottom):0);
        if(!matrix||matrix.length!==6||!bw||!bh)throw Error('Untraced CSS transform geometry');
        const [a,bb,c,d,tx,ty]=matrix,[ox,oy]=s.transformOrigin.split(' ').map(px);
        const local=(x,y)=>[a*(x-ox)+c*(y-oy)+ox+tx,bb*(x-ox)+d*(y-oy)+oy+ty];
        const corners=[[0,0],[bw,0],[bw,bh],[0,bh]].map(p=>local(...p)),minX=Math.min(...corners.map(p=>p[0])),minY=Math.min(...corners.map(p=>p[1]));
        const transform=(x,y)=>{const q=local(x,y);return [b.x+q[0]-minX,b.y+q[1]-minY];};
        const polygons=[[[0,0],[bw,0],[bw,widths[0]],[0,widths[0]]],[[bw-widths[1],0],[bw,0],[bw,bh],[bw-widths[1],bh]],[[0,bh-widths[2]],[bw,bh-widths[2]],[bw,bh],[0,bh]],[[0,0],[widths[3],0],[widths[3],bh],[0,bh]]];
        polygons.forEach((poly,i)=>{if(!widths[i]||!colors[i].alpha)return;const pts=poly.map(p=>transform(...p)),x=Math.min(...pts.map(p=>p[0])),y=Math.min(...pts.map(p=>p[1])),w=Math.max(...pts.map(p=>p[0]))-x,h=Math.max(...pts.map(p=>p[1]))-y;
          add({type:'path',x,y,width:w,height:h,paths:[{closed:true,points:pts.map(p=>({x:(p[0]-x)/w,y:(p[1]-y)/h}))}],fill:colors[i].color,stroke:null,opacity:item.opacity*colors[i].alpha},item,'css-transformed-border-'+edges[i].toLowerCase());});
        continue;
      }
      if(full&&widths[0]&&widths.every(x=>x===widths[0])&&colors.every(x=>x.alpha===colors[0].alpha&&x.color===colors[0].color)&&colors[0].alpha&&radii.some(Boolean)){
        const w=widths[0],box={...b};
        const endpointHeight=Math.round(b.y+b.height)-Math.round(b.y),separateHeight=Math.round(b.height);
        if(role==='edit'&&item.binding.scope==='header'&&item.binding.attributes.role==='combobox'&&w===1&&endpointHeight-separateHeight===1){
          box.height=endpointHeight;
          geometryCorrections.push({selector:item.binding.selector,part:'border-rounded',rule:'observed-RP11-header-combobox-endpoint-rounding-compensation',sourceBounds:b,nativeBounds:{...box},cssPaintLastRow:Math.round(b.y+b.height)-1,priorNativePaintLastRow:Math.round(b.y)+separateHeight-1,scope:'one-pixel discrepancy observed for fractional-y header combobox; not asserted as a global renderer algorithm'});
        }
        if(box.width>0&&box.height>0)add({type:'path',...box,paths:roundedPath(box.width,box.height,radii),fill:null,stroke:colors[0].color,strokeWidth:w,opacity:item.opacity*colors[0].alpha},item,'border-rounded');
        geometryCorrections.push({selector:item.binding.selector,part:'border-rounded',rule:'native-stroke-uses-original-CSS-border-box-without-second-half-stroke-inset',sourceBounds:b,nativeBounds:box,strokeWidth:w,sourceRadii:radii});
      }else edges.forEach((edge,i)=>{
        const w=widths[i];if(!w||!colors[i].alpha||s['border'+edge+'Style']==='none')return;
        const boxes=[{x:b.x,y:b.y,width:b.width,height:w},{x:b.x+b.width-w,y:b.y,width:w,height:b.height},{x:b.x,y:b.y+b.height-w,width:b.width,height:w},{x:b.x,y:b.y,width:w,height:b.height}];
        rect(boxes[i],s['border'+edge+'Color'],item,'border-'+edge.toLowerCase());
      });
      if(s.boxShadow!=='none'){
        const shadow=s.boxShadow.match(/^(rgba?\([^)]+\)) 0px ([\d.]+)px 0px 0px inset$/);
        const fullInset=s.boxShadow.match(/^(rgba?\([^)]+\)) 0px 0px 0px ([\d.]+)px inset$/);
        if(shadow)rect({x:b.x,y:b.y,width:b.width,height:Math.min(b.height,Number(shadow[2]))},shadow[1],item,'css-zero-blur-inset-shadow');
        else if(fullInset&&Number(fullInset[2])*2>=Math.min(b.width,b.height))rect(b,fullInset[1],item,'css-zero-blur-full-inset',{radius:radii[0]});
        else if(!mappedOuterShadow)notMapped.push({kind:'css-box-shadow',selector:item.binding.selector,pseudo:item.pseudo||null,value:s.boxShadow});
      }
    }else if(item.kind==='text')writeText(item);
    else if(item.kind==='input-text'||item.kind==='date-placeholder')writeText(item,true);
    else if(item.kind==='glyph'){for(const char of item.text)renderGlyph(item,char.codePointAt(0));}
    else if(item.kind==='pseudo-glyph')renderPseudoGlyph(item);
    else if(item.kind==='svg')renderSvg(item,item.markup);
    else if(item.kind==='image'){
      if(item.source.startsWith('data:image/svg+xml;base64,'))renderSvg(item,Buffer.from(item.source.split(',')[1],'base64').toString('utf8'));
      else notMapped.push({kind:'raster-source-image-not-embedded',selector:item.binding.selector,source:item.source.slice(0,80)});
    }else if(item.kind==='native-checkbox'){
      add({type:'rect',...b,fill:'#ffffff',stroke:'#d9d9d9',strokeWidth:1,radius:2,opacity:item.opacity},item,'browser-checkbox-outline');
      notMapped.push({kind:'browser-native-checkbox-style-equivalence-unverified',selector:item.binding.selector,checked:item.checked});
    }else if(item.kind==='date-indicator'){
      notMapped.push({kind:'browser-native-calendar-indicator-no-public-outline',selector:item.binding.selector,bounds:b});
    }else throw Error('Unknown captured object '+item.kind);
  }
  const covered=new Set(widgets.map(w=>w.sourceBinding.fieldKey).filter(Boolean));
  const fieldCoverage=[...headerFields.map(x=>({scope:'header',key:x.key,label:x.label})),...(role==='list'?[]:lineColumns.map(x=>({scope:'line',key:x.key,label:x.label})))].map(x=>({...x,nativeObjects:widgets.filter(w=>w.sourceBinding.fieldKey===x.key).length,present:covered.has(x.key),sourceValue:sourceValue(record,x.key,x.scope==='line'?expectedLines[0]:null)}));
  if(fieldCoverage.some(x=>!x.present))throw Error('Some actual source fields lack native objects');
  const scene={schemaVersion:'prototype-builder.native-scene/v1',sourceRefs,pages:[{id:'current-'+role+'-'+record.id,title:title||'储能光伏费用录入 · '+record.field_h_d046061379+' · 当前'+({edit:'编辑',detail:'详情',list:'列表'}[role]),role,width:capture.viewport.width,height:capture.viewport.height,sourceRecordId:record.id,sourceLineIds:expectedLines,widgets}],
    metadata:{implementationScope:'editable-native-current-template-initial-viewport',consumerOpenVerified:false,visualFitVerified:false,noRasterScreenshotOrHtmlObject:true,sourceTemplate:capture.template,sourceUrl:capture.url,recordIsolation:'one-source-record-per-page',omittedInitialViewportItems:capture.omitted.length,semanticCorrections}};
  const report={schemaVersion:'prototype-builder.current-template-scene-mapping/v1',status:'NATIVE_SCENE_CANDIDATE_AWAITING_CONSUMER_VISUAL_REVIEW',sourceRecordId:record.id,sourceLineIds:expectedLines,widgetCount:widgets.length,fieldCoverage,glyphReport,vectorReport,mappedShadows,geometryCorrections,notMapped,omitted:capture.omitted,captureWarnings:capture.unsupported,semanticCorrections,limitations:['Current 1440×900 initial viewport only; below-viewport assistant content is listed, not falsely claimed visible.','The remaining inset blurred shadow and browser-owned textarea resize grip remain disclosed; three outer shadows use native VectorShape shadow properties; the calendar indicator and date placeholders are traced from actual UA shadow DOM/SVG.','Native design objects are individually editable; original HTML business interactions are not asserted for RP.','Browser-native unchecked checkbox outline is a disclosed primitive equivalence awaiting consumer review.']};
  return {scene,report};
}
