// Trace current SVG path commands to native cubic paths. No raster assets are emitted.
const TAU=Math.PI*2;
export function svgPathToContours(d) {
  const tokens=d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/g)||[];
  let i=0,command='',x=0,y=0,start=[0,0],points=[],paths=[],lastC=null,lastQ=null,arcs=0;
  const take=n=>{const a=tokens.slice(i,i+n).map(Number);if(a.length!==n||a.some(v=>!Number.isFinite(v)))throw Error('Invalid SVG path numbers');i+=n;return a;};
  const add=(px,py)=>{points.push({x:px,y:py});x=px;y=py;};
  const cubic=(a,b,end)=>{if(!points.length)throw Error('SVG curve lacks start');points.at(-1).higher=a;add(...end);points.at(-1).lower=b;lastC=b;};
  const finish=closed=>{if(points.length>=2){if(closed&&points.length>2&&Math.abs(points[0].x-points.at(-1).x)<1e-9&&Math.abs(points[0].y-points.at(-1).y)<1e-9){if(points.at(-1).lower)points[0].lower=points.at(-1).lower;points.pop();}paths.push({closed,points});}points=[];};
  const arc=(rx,ry,angle,large,sweep,nx,ny)=>{
    arcs++;rx=Math.abs(rx);ry=Math.abs(ry);
    if(!rx||!ry||x===nx&&y===ny){add(nx,ny);return;}
    const phi=angle*Math.PI/180,cp=Math.cos(phi),sp=Math.sin(phi),dx=(x-nx)/2,dy=(y-ny)/2;
    const xp=cp*dx+sp*dy,yp=-sp*dx+cp*dy,scale=xp*xp/(rx*rx)+yp*yp/(ry*ry);
    if(scale>1){rx*=Math.sqrt(scale);ry*=Math.sqrt(scale);}
    const num=Math.max(0,rx*rx*ry*ry-rx*rx*yp*yp-ry*ry*xp*xp),den=rx*rx*yp*yp+ry*ry*xp*xp;
    const k=(large===sweep?-1:1)*Math.sqrt(den?num/den:0),cxp=k*rx*yp/ry,cyp=-k*ry*xp/rx;
    const cx=cp*cxp-sp*cyp+(x+nx)/2,cy=sp*cxp+cp*cyp+(y+ny)/2;
    const u=[(xp-cxp)/rx,(yp-cyp)/ry],v=[(-xp-cxp)/rx,(-yp-cyp)/ry];
    let theta=Math.atan2(u[1],u[0]),delta=Math.atan2(u[0]*v[1]-u[1]*v[0],u[0]*v[0]+u[1]*v[1]);
    if(!sweep&&delta>0)delta-=TAU;if(sweep&&delta<0)delta+=TAU;
    const count=Math.max(1,Math.ceil(Math.abs(delta)/(Math.PI/8))),step=delta/count;
    const p=t=>[cx+cp*rx*Math.cos(t)-sp*ry*Math.sin(t),cy+sp*rx*Math.cos(t)+cp*ry*Math.sin(t)];
    const dv=t=>[-cp*rx*Math.sin(t)-sp*ry*Math.cos(t),-sp*rx*Math.sin(t)+cp*ry*Math.cos(t)];
    for(let n=0;n<count;n++){const a=theta+n*step,b=a+step,pa=p(a),pb=p(b),da=dv(a),db=dv(b),t=4/3*Math.tan(step/4);cubic([pa[0]+t*da[0],pa[1]+t*da[1]],[pb[0]-t*db[0],pb[1]-t*db[1]],n===count-1?[nx,ny]:pb);}
  };
  while(i<tokens.length){
    if(/^[a-zA-Z]$/.test(tokens[i]))command=tokens[i++];
    if(!command)throw Error('SVG command missing');
    const upper=command.toUpperCase(),relative=command!==upper,base=[x,y],point=(a,b)=>[a+(relative?base[0]:0),b+(relative?base[1]:0)];
    if(upper==='Z'){finish(true);[x,y]=start;lastC=null;lastQ=null;command='';continue;}
    if(upper==='M'){const a=take(2);finish(false);const p=point(...a);add(...p);start=p;command=relative?'l':'L';lastC=null;lastQ=null;continue;}
    if(upper==='L'){add(...point(...take(2)));lastC=null;lastQ=null;}
    else if(upper==='H'){const [a]=take(1);add(a+(relative?x:0),y);lastC=null;lastQ=null;}
    else if(upper==='V'){const [a]=take(1);add(x,a+(relative?y:0));lastC=null;lastQ=null;}
    else if(upper==='C'){const a=take(6);cubic(point(a[0],a[1]),point(a[2],a[3]),point(a[4],a[5]));lastQ=null;}
    else if(upper==='S'){const a=take(4),c=lastC?[2*x-lastC[0],2*y-lastC[1]]:[x,y];cubic(c,point(a[0],a[1]),point(a[2],a[3]));lastQ=null;}
    else if(upper==='Q'||upper==='T'){const a=take(upper==='Q'?4:2),q=upper==='Q'?point(a[0],a[1]):lastQ?[2*x-lastQ[0],2*y-lastQ[1]]:[x,y],end=point(a.at(-2),a.at(-1));cubic([x+(q[0]-x)*2/3,y+(q[1]-y)*2/3],[end[0]+(q[0]-end[0])*2/3,end[1]+(q[1]-end[1])*2/3],end);lastQ=q;lastC=null;}
    else if(upper==='A'){const a=take(7);if(![0,1].includes(a[3])||![0,1].includes(a[4]))throw Error('SVG arc flags invalid');arc(a[0],a[1],a[2],a[3],a[4],...point(a[5],a[6]));lastC=null;lastQ=null;}
    else throw Error('Unsupported SVG path command '+command);
  }
  finish(false);return {paths,arcs,arcMaxSegmentRadians:Math.PI/8};
}
export function svgMarkupPaths(markup) {
  const attr=tag=>Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*["']([^"']*)["']/g)].map(m=>[m[1],m[2]]));
  const root=attr(markup.slice(0,markup.indexOf('>')+1)),viewBox=(root.viewBox||'0 0 24 24').trim().split(/[\s,]+/).map(Number);
  if(viewBox.length!==4||viewBox.some(x=>!Number.isFinite(x))||viewBox[2]<=0||viewBox[3]<=0)throw Error('Invalid SVG viewBox');
  const shapes=[...markup.matchAll(/<path\b[^>]*>/g)].map(m=>attr(m[0]));
  if(!shapes.length||/<(?:rect|circle|ellipse|polygon|polyline|line|use)\b/.test(markup))throw Error('Unresolved SVG primitive');
  return {viewBox,paths:shapes.map(s=>{if(s.transform)throw Error('SVG path transform not yet traced');if(!s.d)throw Error('Empty SVG path');return {...svgPathToContours(s.d),fill:s.fill||root.fill||'currentColor',stroke:s.stroke||root.stroke||'none',sourceD:s.d};})};
}
