// Narrow, rendered-geometry audit: only reverse edges with one simple straight
// stroke and supported per-element translations are measured. It is not a
// general diagram-layout, label-collision or visual-parity validator.
export function reverseEdgePairs(document,limit=128){
 const pairs=[];let truncated=false;
 for(const page of document.pages||[]){const seen=new Map();for(const edge of page.cells||[]){if(!edge.edge||!edge.source||!edge.target||edge.source===edge.target)continue;const key=JSON.stringify([edge.source,edge.target]),reverse=JSON.stringify([edge.target,edge.source]);for(const previous of seen.get(reverse)||[]){if(pairs.length>=limit){truncated=true;break;}pairs.push({pageId:page.id,first:previous.id,second:edge.id});}if(truncated)break;const values=seen.get(key)||[];values.push(edge);seen.set(key,values);}if(truncated)break;}
 return {pairs,truncated};
}

export async function inspectReverseEdgeGeometry(page,pair){
 return page.evaluate(({pageId,first,second})=>{
  const diagram=[...document.querySelectorAll('[data-diagram-page]')].find(e=>e.getAttribute('data-diagram-page')===pageId);
  if(!diagram)return {status:'NOT_VERIFIABLE',reason:'diagram page missing'};
  const svg=diagram.querySelector('svg');if(!svg)return {status:'NOT_VERIFIABLE',reason:'SVG missing'};
  const number='[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
  const straight=new RegExp('^\\s*M\\s*('+number+')[,\\s]+('+number+')\\s*L\\s*('+number+')[,\\s]+('+number+')\\s*$','i');
  const translations=/^\s*translate\(\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?(?:[\s,]+[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)?\s*\)\s*$/;
  function line(id){
   const cells=[...svg.querySelectorAll('[data-cell-id]')].filter(e=>e.getAttribute('data-cell-id')===id);
   if(cells.length!==1)return {reason:'edge SVG cell missing or non-unique'};
   const paths=[...cells[0].querySelectorAll('path[fill="none"][stroke]')];
   if(paths.length!==1)return {reason:'edge must have exactly one explicit straight stroke'};
   const p=paths[0],d=p.getAttribute('d')||'';if(!straight.test(d))return {reason:'path is not one simple M/L segment'};
   const clips=[];let effectiveOpacity=1;
   for(let node=p;node;node=node.parentElement){
    const transform=node.getAttribute('transform');if(transform&&!translations.test(transform))return {reason:'unsupported transform'};
    const style=node.getAttribute('style')||'';if(/(?:^|;)\s*(?:transform|clip-path|mask|filter)\s*:/i.test(style)||['clip-path','mask','filter'].some(k=>node.hasAttribute(k)))return {reason:'unsupported style or clipping'};
    const computed=getComputedStyle(node),opacity=Number(computed.opacity);if(computed.display==='none'||computed.visibility==='hidden'||!Number.isFinite(opacity)||opacity<=0)return {reason:'edge is not visibly measurable'};effectiveOpacity*=opacity;
    if((computed.clipPath&&computed.clipPath!=='none')||(computed.maskImage&&computed.maskImage!=='none')||(computed.filter&&computed.filter!=='none'))return {reason:'computed clipping, mask or filter is not supported'};
    if(computed.transform&&computed.transform!=='none'){try{const matrix=new DOMMatrix(computed.transform);if(!matrix.is2D||Math.abs(matrix.a-1)>1e-9||Math.abs(matrix.b)>1e-9||Math.abs(matrix.c)>1e-9||Math.abs(matrix.d-1)>1e-9)return {reason:'unsupported computed transform'};}catch{return {reason:'computed transform is not parseable'};}}
    if(/^(?:hidden|clip|scroll|auto)$/.test(computed.overflowX)||/^(?:hidden|clip|scroll|auto)$/.test(computed.overflowY)){const box=node.getBoundingClientRect();clips.push({left:box.left,right:box.right,top:box.top,bottom:box.bottom,x:/^(?:hidden|clip|scroll|auto)$/.test(computed.overflowX),y:/^(?:hidden|clip|scroll|auto)$/.test(computed.overflowY)});}
   }
   const stroke=getComputedStyle(p),width=parseFloat(stroke.strokeWidth),strokeOpacity=Number(stroke.strokeOpacity),color=stroke.stroke;
   if(!Number.isFinite(strokeOpacity)||strokeOpacity<=0||!Number.isFinite(width)||width<=0)return {reason:'stroke is not visibly measurable'};
   const rgb=/^rgb\(\s*\d+(?:\.\d+)?\s*,\s*\d+(?:\.\d+)?\s*,\s*\d+(?:\.\d+)?\s*\)$/i,rgba=/^rgba\(\s*\d+(?:\.\d+)?\s*,\s*\d+(?:\.\d+)?\s*,\s*\d+(?:\.\d+)?\s*,\s*(0(?:\.\d+)?|1(?:\.0+)?)\s*\)$/i;
   const alpha=color.match(rgba);if(!rgb.test(color)&&!alpha)return {reason:'stroke colour or alpha cannot be verified'};
   effectiveOpacity*=strokeOpacity*(alpha?Number(alpha[1]):1);if(!Number.isFinite(effectiveOpacity)||effectiveOpacity<0.1)return {reason:'effective opacity too low for reliable visual overlap'};
   if(stroke.strokeDasharray&&stroke.strokeDasharray!=='none')return {reason:'dashed stroke not supported'};if(stroke.vectorEffect&&stroke.vectorEffect!=='none')return {reason:'nonstandard stroke scaling not supported'};
   const m=p.getScreenCTM(),length=p.getTotalLength();if(!m||!Number.isFinite(length)||length<=0)return {reason:'edge matrix or length unavailable'};const scaleX=Math.hypot(m.a,m.b),scaleY=Math.hypot(m.c,m.d),dot=m.a*m.c+m.b*m.d;if(![scaleX,scaleY,dot].every(Number.isFinite)||scaleX<=0||scaleY<=0||Math.abs(scaleX-scaleY)>Math.max(scaleX,scaleY)*1e-6||Math.abs(dot)>scaleX*scaleY*1e-6)return {reason:'nonuniform or skewed viewport transform'};const start=p.getPointAtLength(0),end=p.getPointAtLength(length),a=new DOMPoint(start.x,start.y).matrixTransform(m),b=new DOMPoint(end.x,end.y).matrixTransform(m),screenWidth=width*scaleX;
   if(!Number.isFinite(screenWidth)||screenWidth<=0)return {reason:'stroke width cannot be measured'};
   const points=[a,b],inside=(point,box)=> (!box.x||point.x>=box.left&&point.x<=box.right)&&(!box.y||point.y>=box.top&&point.y<=box.bottom);
   if(points.some(point=>point.x<0||point.y<0||point.x>innerWidth||point.y>innerHeight)||clips.some(box=>points.some(point=>!inside(point,box))))return {reason:'edge clipped by viewport or container'};
   return {a:{x:a.x,y:a.y},b:{x:b.x,y:b.y},width:screenWidth};
  }
  const one=line(first),two=line(second);if(one.reason||two.reason)return {status:'NOT_VERIFIABLE',reason:one.reason||two.reason};
  const dx=one.b.x-one.a.x,dy=one.b.y-one.a.y,ex=two.b.x-two.a.x,ey=two.b.y-two.a.y,len=Math.hypot(dx,dy),other=Math.hypot(ex,ey);if(![len,other].every(x=>Number.isFinite(x)&&x>0))return {status:'NOT_VERIFIABLE',reason:'zero or invalid line length'};
  const project=p=>((p.x-one.a.x)*dx+(p.y-one.a.y)*dy)/len,t1=project(two.a),t2=project(two.b),lo=Math.max(0,Math.min(t1,t2)),hi=Math.min(len,Math.max(t1,t2)),overlap=Math.max(0,hi-lo),ratio=overlap/Math.min(len,other);
  if(overlap<=0)return {status:'NO_DEFINITE_OVERLAP',reason:'line projections do not overlap'};
  if(overlap<12||Math.abs(t2-t1)<1e-9)return {status:'NOT_VERIFIABLE',reason:'intersection too short to assess',overlapPx:Number(overlap.toFixed(2))};
  const signed=p=>(dx*(p.y-one.a.y)-dy*(p.x-one.a.x))/len,d1=signed(two.a),d2=signed(two.b),distanceAt=t=>d1+(d2-d1)*(t-t1)/(t2-t1),a=distanceAt(lo),b=distanceAt(hi),maxDistance=Math.max(Math.abs(a),Math.abs(b)),minDistance=a*b<=0?0:Math.min(Math.abs(a),Math.abs(b)),proximity=(one.width+two.width)/2+0.5;
  // At subpixel widths anti-aliasing makes apparent visibility unreliable.
  // A definite overlap also requires centreline proximity relative to both strokes.
  if(one.width<0.5||two.width<0.5)return {status:'NOT_VERIFIABLE',reason:'subpixel stroke visibility is not reliably measurable'};
  const definiteTolerance=Math.min(0.25,(one.width+two.width)/4);
  if(ratio>=0.85&&maxDistance<=definiteTolerance)return {status:'OVERLAP',overlapPx:Number(overlap.toFixed(2)),shorterFraction:Number(ratio.toFixed(4)),maxDistancePx:Number(maxDistance.toFixed(4))};
  if(minDistance<=proximity)return {status:'NOT_VERIFIABLE',reason:'strokes may intersect or be visually close but definite sustained overlap is not established',overlapPx:Number(overlap.toFixed(2)),minDistancePx:Number(minDistance.toFixed(4))};
  return {status:'NO_DEFINITE_OVERLAP',reason:'visible strokes separated over their common projected span'};
 },pair);
}
