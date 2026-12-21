(function(UI){
  'use strict';
  // Inline only on production list pages that declare a picture slot.
  try { const data=document.getElementById('delivery-image-assets');UI.deliveryImageFiles=new Map(data?JSON.parse(data.textContent):[]);const empty=document.getElementById('delivery-empty-card-image');UI.deliveryEmptyCardImage=empty?JSON.parse(empty.textContent):''; }
  catch { UI.deliveryImageFiles=new Map();UI.deliveryEmptyCardImage=''; }
  const svgNS='http://www.w3.org/2000/svg',xlinkNS='http://www.w3.org/1999/xlink',xmlnsNS='http://www.w3.org/2000/xmlns/';
  const tags=new Set('svg g defs path rect circle ellipse line polyline polygon text tspan linearGradient radialGradient stop clipPath mask use title desc style'.split(' '));
  const attrs=new Set('id class viewBox width height x y x1 y1 x2 y2 cx cy r rx ry d points fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset opacity transform gradientUnits gradientTransform offset stop-color stop-opacity clip-path clip-rule mask maskUnits maskContentUnits preserveAspectRatio font-family font-size font-weight font-style text-anchor dominant-baseline dx dy role aria-label'.split(' '));
  const styles=new Set('fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset opacity stop-color stop-opacity font-family font-size font-weight font-style text-anchor dominant-baseline'.split(' '));
  const fragment=/^#[A-Za-z_][\w:.-]*$/;
  const cap=10*1024*1024;
  const invalid=()=>({error:'图片不可用：资源不在交付范围或未通过安全检查'});
  function decode64(s){if(!/^[A-Za-z0-9+/]+={0,2}$/.test(s)||s.length%4===1||s.length>Math.ceil(cap/3)*4)return null;try{const b=atob(s);return b.length<=cap?b:null;}catch{return null;}}
  function validStyle(value){
    if(/[\\@&<>]/.test(value)||/https?:|\/\/|\/\*|\*\/|var\s*\(|expression\s*\(/i.test(value))return false;
    return value.split(';').filter(part=>part.trim()).every(part=>{
      const i=part.indexOf(':'),name=part.slice(0,i).trim(),v=part.slice(i+1).trim();
      return i>0&&styles.has(name)&&!!v&&(!/url\s*\(/i.test(v)||/^url\(\s*#[A-Za-z_][\w:.-]*\s*\)$/i.test(v));
    });
  }
  function validStyleSheet(value){
    if(/[\\@&<>]/.test(value)||/https?:|\/\/|\/\*|\*\//i.test(value))return false;
    let end=0,count=0;const rule=/([^{}]+)\{([^{}]*)\}/g;
    for(const m of value.matchAll(rule)){if(value.slice(end,m.index).trim()||!/^[A-Za-z0-9 _#.,>:+~*\-\[\]="']+$/.test(m[1])||!validStyle(m[2]))return false;end=m.index+m[0].length;count++;}
    return !value.slice(end).trim()&&(!value.trim()||count>0);
  }
  function safeSvg(data){
    if(!data||new TextEncoder().encode(data).length>cap||/<!DOCTYPE|<!ENTITY/i.test(data))return null;
    let xml=data.replace(/^\ufeff/,'');
    if(/^<\?xml(?=\s|\?)/.test(xml)){
      const declaration=xml.match(/^<\?xml\s+version\s*=\s*(?:"1\.[01]"|'1\.[01]')(?:\s+encoding\s*=\s*(?:"UTF-8"|'UTF-8'))?(?:\s+standalone\s*=\s*(?:"(?:yes|no)"|'(?:yes|no)'))?\s*\?>/i);
      if(!declaration)return null;xml=xml.slice(declaration[0].length);
    }
    if(/<\?/.test(xml))return null;
    const document=new DOMParser().parseFromString(xml,'image/svg+xml'),root=document.documentElement;
    if(document.doctype||!root||root.localName!=='svg'||root.namespaceURI!==svgNS||document.getElementsByTagName('parsererror').length)return null;
    const nodes=[root,...root.querySelectorAll('*')];if(nodes.length>10000)return null;
    for(const node of nodes){
      if(node.namespaceURI!==svgNS||!tags.has(node.localName))return null;
      if(node.localName==='style'&&!validStyleSheet(node.textContent||''))return null;
      for(const a of node.attributes){
        if(node.localName==='style'&&!a.namespaceURI&&a.localName==='type'&&a.value==='text/css')continue;
        if(a.namespaceURI===xmlnsNS){if(![svgNS,xlinkNS].includes(a.value))return null;continue;}
        if(a.namespaceURI==='http://www.w3.org/XML/1998/namespace'&&a.localName==='space'&&['default','preserve'].includes(a.value))continue;
        if(a.localName==='href'&&(!a.namespaceURI||a.namespaceURI===xlinkNS)){if(!fragment.test(a.value))return null;continue;}
        if(a.namespaceURI||a.localName.toLowerCase().startsWith('on'))return null;
        if(a.localName==='style'){if(!validStyle(a.value))return null;continue;}
        if(!attrs.has(a.localName))return null;
        if(/[\\@&<>]/.test(a.value)||/https?:|\/\/|\/\*|\*\//i.test(a.value))return null;
        if(/url\s*\(/i.test(a.value)&&!/^url\(\s*#[A-Za-z_][\w:.-]*\s*\)$/.test(a.value))return null;
      }
    }
    return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(root));
  }
  function fromData(raw){
    const match=/^data:image\/(png|jpeg|gif|webp|svg\+xml)(?:;charset=utf-8)?(;base64)?,([\s\S]*)$/i.exec(raw);if(!match)return null;
    if(match[3].length>(match[2]?Math.ceil(cap/3)*4:cap*3))return null;
    const type=match[1].toLowerCase();
    if(type==='svg+xml'){
      let text;try{if(match[2]){const b=decode64(match[3]);if(b===null)return null;text=new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(b,c=>c.charCodeAt(0)));}else text=decodeURIComponent(match[3]);}catch{return null;}
      return safeSvg(text);
    }
    let b;if(match[2])b=decode64(match[3]);else{
      const value=match[3],bytes=new Uint8Array(Math.min(value.length,cap+1));let used=0;
      const hex=c=>c>=48&&c<=57?c-48:c>=65&&c<=70?c-55:c>=97&&c<=102?c-87:-1;
      for(let i=0;i<value.length;i++){let c=value.charCodeAt(i);if(c===37){const a=hex(value.charCodeAt(++i)),d=hex(value.charCodeAt(++i));if(a<0||d<0)return null;c=a*16+d;}else if(c>127||c===35)return null;if(used>=cap)return null;bytes[used++]=c;}
      const chunks=[];for(let i=0;i<used;i+=32768)chunks.push(String.fromCharCode(...bytes.subarray(i,Math.min(used,i+32768))));b=chunks.join('');
    }
    if(b===null)return null;const n=i=>b.charCodeAt(i);
    const valid=type==='png'?b.length>=45&&[137,80,78,71,13,10,26,10,0,0,0,13].every((v,i)=>n(i)===v)&&b.slice(12,16)==='IHDR'&&b.slice(-8,-4)==='IEND':type==='jpeg'?b.length>=4&&[255,216,255].every((v,i)=>n(i)===v)&&n(b.length-2)===255&&n(b.length-1)===217:type==='gif'?b.length>=14&&/^GIF8[79]a/.test(b)&&n(b.length-1)===59:b.length>=20&&b.slice(0,4)==='RIFF'&&b.slice(8,12)==='WEBP';
    return valid?(match[2]?raw:`data:image/${type};base64,${btoa(b)}`):null;
  }
  function fromLocal(raw){
    if(/[\\\u0000-\u001f]/.test(raw))return null;
    const parts=/^([^?#]+)(\?[A-Za-z0-9_.~=&%-]{0,1024})?(#[A-Za-z_][\w:.-]*)?$/.exec(raw);if(!parts)return null;
    let value=parts[1];if(value.startsWith('/assets/')){const rel=value.slice(1);if(new URL(value,location.href).href!==new URL(rel,location.href).href)return null;value=rel;}
    if(value.startsWith('./'))value=value.slice(2);
    let segments;try{segments=value.split('/').map(decodeURIComponent);}catch{return null;}
    if(segments.some(segment=>!segment||segment==='.'||segment==='..'||/[\\/\u0000-\u001f]/.test(segment)))return null;
    const relative=segments.join('/');if(!relative.startsWith('assets/')||!(UI.deliveryImageFiles instanceof Map)||!UI.deliveryImageFiles.has(relative))return null;
    return UI.deliveryImageFiles.get(relative)+(parts[3]||'');
  }
  UI.resolveOfflineImage=raw=>{
    if(raw==null||raw==='')return {src:''};
    if(typeof raw!=='string'||raw.length>cap*3+256)return invalid();
    const isData=/^data:/i.test(raw);if(!isData&&raw.length>4096)return invalid();
    const src=isData?fromData(raw):fromLocal(raw);return src?{src}:invalid();
  };
})(window.DeliveryUI);
