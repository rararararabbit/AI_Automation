import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {readStaticHtmlSource,assertExportParentOutsideSource} from './static-html-delivery.mjs';
import {readBusinessObjectRequirementsDelivery} from './mdf-business-object-document.mjs';
import {validateUsageIntentShape} from './usage-intent.mjs';
import {deliveryDataPolicy,createCleanTreeProjection,cleanSourceReference,publicAttestation,assertCleanPublicFiles} from './delivery-data-policy.mjs';

const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const inside = (parent, child) => child === parent || child.startsWith(parent + path.sep);
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const esc = value => String(value).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const decode = value => value.replace(/&(?:amp|quot|apos|lt|gt|#\d+|#x[\da-f]+);/gi, entity => {
  const key = entity.slice(1,-1).toLowerCase();
  if (key[0] === '#') {
    const point = key[1] === 'x' ? parseInt(key.slice(2),16) : Number(key.slice(1));
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : '\ufffd';
  }
  return {amp:'&',quot:'"',apos:"'",lt:'<',gt:'>'}[key];
});
const relative = (owner, target) => {
  const value = path.posix.relative(path.posix.dirname(owner), target);
  return value || path.posix.basename(target);
};
const assetMime = {
  'image/png':['images','png'],'image/jpeg':['images','jpg'],'image/jpg':['images','jpg'],
  'image/gif':['images','gif'],'image/webp':['images','webp'],'image/svg+xml':['images','svg'],
  'image/x-icon':['images','ico'],'image/vnd.microsoft.icon':['images','ico'],
  'font/woff2':['fonts','woff2'],'font/woff':['fonts','woff'],'font/ttf':['fonts','ttf'],
  'font/otf':['fonts','otf'],'application/font-woff':['fonts','woff'],
  'application/x-font-woff':['fonts','woff'],'application/x-font-ttf':['fonts','ttf'],
  'application/x-font-opentype':['fonts','otf'],'application/vnd.ms-fontobject':['fonts','eot']
};
const dataAsset = /^data:(?:image\/|img\/jpg[;,]|font\/|application\/(?:x-font-|font-|vnd\.ms-fontobject))/i;
const executable = type => !type || /^(?:text|application)\/(?:java|ecma)script$/i.test(type);

function legacyRasterType(bytes) {
  // Some bundled tinper assets call PNG bytes "img/jpg". Do not turn that
  // historical typo into permission to externalize arbitrary data or SVG.
  const pngHeader=Buffer.from('89504e470d0a1a0a','hex');
  const pngEnd=Buffer.from('0000000049454e44ae426082','hex');
  if (bytes.length>=45 && bytes.subarray(0,8).equals(pngHeader) &&
      bytes.readUInt32BE(8)===13 && bytes.toString('ascii',12,16)==='IHDR' &&
      bytes.readUInt32BE(16)>0 && bytes.readUInt32BE(20)>0 &&
      bytes.subarray(-12).equals(pngEnd)) return 'image/png';
  if (bytes.length>=4 && bytes[0]===0xff && bytes[1]===0xd8 && bytes[2]===0xff &&
      bytes[bytes.length-2]===0xff && bytes[bytes.length-1]===0xd9) return 'image/jpeg';
  return null;
}

function attributes(raw) {
  const result = [], names = new Set();
  const text = raw.replace(/^<[A-Za-z][\w:-]*/, '').replace(/\/?>$/, '');
  const pattern = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/g;
  for (const match of text.matchAll(pattern)) {
    const name = match[1], lower = name.toLowerCase();
    if (names.has(lower)) throw Error('分立导出不接受重复 HTML 属性：' + name);
    names.add(lower);
    result.push({name, lower, value: match[2] ?? match[3] ?? match[4] ?? null});
  }
  return result;
}
const attr = (items, name) => items.find(item => item.lower === name)?.value;
const attrsHTML = items => items.map(item => ' ' + item.name + (item.value === null ? '' : '="' + esc(item.value) + '"')).join('');

// This scanner follows HTML raw-text boundaries; it does not parse code as markup.
function tokens(source) {
  const result = []; let offset = 0;
  while (offset < source.length) {
    const start = source.indexOf('<', offset);
    if (start < 0) { result.push({kind:'text',raw:source.slice(offset)}); break; }
    if (start > offset) result.push({kind:'text',raw:source.slice(offset,start)});
    if (source.startsWith('<!--',start)) {
      const stop = source.indexOf('-->',start+4);
      if (stop < 0) throw Error('HTML 注释未闭合');
      result.push({kind:'text',raw:source.slice(start,stop+3)}); offset=stop+3; continue;
    }
    const match = source.slice(start).match(/^<(\/?)([A-Za-z][\w:-]*)\b/);
    if (!match) { result.push({kind:'text',raw:'<'}); offset=start+1; continue; }
    let end=start+match[0].length, quote=null;
    for (; end<source.length; end++) {
      const char=source[end];
      if (quote) { if (char===quote) quote=null; }
      else if (char==='"'||char==="'") quote=char;
      else if (char==='>') break;
    }
    if (end===source.length) throw Error('HTML 标签未闭合');
    const tag=match[2].toLowerCase(), raw=source.slice(start,end+1), closing=!!match[1];
    if (!closing && ['script','style','svg'].includes(tag) && !/\/>$/.test(raw)) {
      let stop, tail;
      if (tag==='svg') {
        const boundary=/<\/?svg\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi; boundary.lastIndex=end+1;
        let depth=1, next;
        while ((next=boundary.exec(source))) {
          depth += /^<\//.test(next[0]) ? -1 : /\/>$/.test(next[0]) ? 0 : 1;
          if (!depth) { stop=next.index; tail=next[0]; break; }
        }
      } else {
        const boundary=new RegExp('</'+tag+'\\s*>','gi'); boundary.lastIndex=end+1;
        const next=boundary.exec(source); if (next) { stop=next.index; tail=next[0]; }
      }
      if (stop===undefined) throw Error('HTML '+tag+' 未闭合');
      result.push({kind:tag,raw:source.slice(start,stop+tail.length),open:raw,body:source.slice(end+1,stop)});
      offset=stop+tail.length;
    } else {
      result.push({kind:'tag',tag,closing,raw}); offset=end+1;
    }
  }
  return result;
}

function checkIntent(snapshot) {
  const intent=validateUsageIntentShape(snapshot.manifest.usageIntent,{required:true});
  if (!digest(intent.requirementSha256) || intent.requirementSha256!==snapshot.manifest.production?.requirementSha256)
    throw Error('usageIntent 与原交付的需求来源摘要不一致');
  if (intent.frame!==(snapshot.manifest.frame==='workbench-home'?'workbench':snapshot.manifest.frame)) throw Error('usageIntent.frame 与原交付 frame 不一致');
  if (intent.deliveryFormat!=='split-files') throw Error('用途未确认 split-files；不能改写已确认的交付格式');
  if (intent.scenario==='code-generation' && (snapshot.manifest.pageMap.host!==null ||
      snapshot.manifest.pageMap.pages.some(page=>page.tab!=null)))
    throw Error('代码交付要求原生无 workbench shell 的 pageMap；请按已确认用途重新生成');
  return structuredClone(intent);
}

function transformation(snapshot, dataPolicy) {
  const boots=[];
  if(dataPolicy==='clean')for(const [name,content]of snapshot.content)if(/\.html$/i.test(name))for(const token of tokens(content.toString('utf8')))if(token.kind==='script'&&attr(attributes(token.open),'id')==='delivery-data')boots.push(JSON.parse(token.body));
  const clean=dataPolicy==='clean'?createCleanTreeProjection(snapshot,boots):null;
  const files=new Map(snapshot.content), changes=[], generatedImages=new Set(), businessStyles=new Map();
  const assetRoot='__prototypeSplitAssets_'+snapshot.manifestSha256.slice(0,16);
  const rootScript='assets/js/split-files/asset-root.js';
  function put(name, bytes, from, kind) {
    bytes=Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes);
    if (files.has(name) && !files.get(name).equals(bytes)) throw Error('派生资源路径冲突：'+name);
    files.set(name,bytes);
    const record={file:name,source:from,kind};
    if (!changes.some(row=>row.file===name&&row.source===from&&row.kind===kind)) changes.push(record);
    return name;
  }
  function generated(folder, extension, bytes, from, kind) {
    bytes=Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes);
    return put('assets/'+folder+'/split-files/'+sha(bytes)+'.'+extension,bytes,from,kind);
  }
  function materialize(uri, from) {
    const fragmentAt=uri.indexOf('#'), fragment=fragmentAt<0?'':uri.slice(fragmentAt);
    if (fragmentAt>=0) uri=uri.slice(0,fragmentAt);
    const match=uri.match(/^data:([^;,]+)((?:;[^,]*)?),(.*)$/is);
    if (!match || !assetMime[match[1].toLowerCase()] && match[1].toLowerCase()!=='img/jpg') throw Error('不支持外置的图片或字体 data URI：'+from);
    let mime=match[1].toLowerCase();
    const legacyRaster=mime==='img/jpg', metadata=match[2].toLowerCase(), payload=match[3];
    let bytes;
    if (metadata.split(';').includes('base64')) {
      const compact=payload.replace(/\s/g,'');
      if (!/^[A-Za-z0-9+/]*={0,2}$/.test(compact)||compact.length%4===1) throw Error('无效 base64 图片或字体：'+from);
      bytes=Buffer.from(compact,'base64');
      if (legacyRaster && bytes.toString('base64').replace(/=+$/,'')!==compact.replace(/=+$/,''))
        throw Error('无效 base64 旧版图片：'+from);
    } else {
      if (mime!=='image/svg+xml') throw Error('非 SVG 二进制 data URI 必须使用 base64：'+from);
      try { bytes=Buffer.from(decodeURIComponent(payload)); } catch { throw Error('SVG data URI 编码无效：'+from); }
    }
    if (!bytes.length || bytes.length>10*1024*1024) throw Error('外置图片或字体大小无效：'+from);
    if (legacyRaster) {
      mime=legacyRasterType(bytes);
      if (!mime) throw Error('旧版 img/jpg data URI 未识别到 PNG 或 JPEG 文件：'+from);
    }
    if (mime==='image/svg+xml') {
      const svg=bytes.toString('utf8');
      // Data images become allowlisted files. Never promote active/network SVGs.
      const nonlocalCSS=[...svg.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi)].some(match=>!(match[1]??match[2]??match[3]).trim().startsWith('#'));
      if (!/<svg\b/i.test(svg)||/<!DOCTYPE|<!ENTITY|<(?:script|foreignObject|iframe|object|embed|image)\b|\son[a-z]+\s*=|(?:href|src)\s*=\s*["'](?!#)|@import/i.test(svg)||nonlocalCSS)
        throw Error('SVG data URI 含不支持的活动或外部资源：'+from);
    }
    const [folder,extension]=assetMime[mime], name=generated(folder,extension,bytes,from,legacyRaster?'legacy-data-uri':'data-uri');
    if (folder==='images') generatedImages.add(name);
    return name+fragment;
  }
  function ref(value, from, to) {
    value=decode(value).trim();
    if (dataAsset.test(value)) {
      const name=materialize(value,from), at=name.indexOf('#');
      return relative(to,at<0?name:name.slice(0,at))+(at<0?'':name.slice(at));
    }
    if (!value || value.startsWith('#')) return value;
    if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(value)) throw Error('分立资源必须使用本地路径：'+from+' → '+value);
    const base=new URL('https://prototype.invalid/'+from), url=new URL(value,base);
    let name; try { name=decodeURIComponent(url.pathname.slice(1)); } catch { throw Error('资源路径编码无效：'+from); }
    if (url.origin!==base.origin||!files.has(name)) throw Error('资源未包含在交付清单中：'+from+' → '+value);
    return relative(to,name)+url.search+url.hash;
  }
  function css(source, from, to) {
    if (/@import\b/i.test(source)) throw Error('分立导出不支持 CSS @import：'+from);
    return source.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi, (all,double,single,bare) =>
      'url("'+ref(double??single??bare,from,to).replaceAll('\\','\\\\').replaceAll('"','\\"')+'")');
  }
  function json(value, from) {
    if (typeof value==='string' && dataAsset.test(value)) return materialize(value,from);
    if (Array.isArray(value)) return value.map(item=>json(item,from));
    if (value && typeof value==='object') return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,json(item,from)]));
    return value;
  }
  function javascript(source, from) {
    if (from==='assets/js/components/document-fields.js') {
      // One owned, fixed stylesheet; no evaluation of source code or generic JS rewriting.
      const pattern=/function style\(\)\{\s*if\(document.getElementById\('bip-document-field-style'\)\)return;\s*const node=document.createElement\('style'\);node.id='bip-document-field-style';\s*node.textContent='([^'\\]*)';\s*document.head.append\(node\);\s*\}/g;
      const matches=[...source.matchAll(pattern)];
      if (matches.length!==1) throw Error('document-fields 固定样式结构已变化，不能安全外置：'+from);
      const stylesheet=generated('css','css',css(matches[0][1],from,'assets/css/split-files/document-fields.css'),from,'owned-static-stylesheet');
      businessStyles.set(from,stylesheet);
      source=source.replace(pattern,'function style(){ /* Static stylesheet is linked by split export. */ }');
    }
    // Match complete string tokens, not quotes inside an HTML string. Prefixes
    // used by runtime sanitizers/data generators are code, not embedded assets.
    const output=source.replace(/'(?:\\[\s\S]|[^'\\])*'|"(?:\\[\s\S]|[^"\\])*"/g, literal => {
      const uri=literal.slice(1,-1);
      if (!dataAsset.test(uri)||!/^data:[^,]+,.+/s.test(uri)) return literal;
      if (uri.includes('\\')) throw Error('不支持带 JavaScript 转义的 data URI；请先使用资源文件：'+from);
      return '(new URL('+JSON.stringify(materialize(uri,from))+',globalThis['+JSON.stringify(assetRoot)+']).href)';
    });
    if (/data:(?:image\/|img\/|font\/)[^,\s"'<>]*;base64,[A-Za-z0-9+/]{16}/i.test(output))
      throw Error('脚本中有不能安全外置的嵌入图片或字体：'+from);
    return output;
  }
  put(rootScript,'globalThis['+JSON.stringify(assetRoot)+']=new URL("../../../",document.currentScript.src).href;\n','delivery-manifest.json','asset-root');
  for (const [name,bytes] of snapshot.content) {
    if (/\.json$/i.test(name)) {
      const old=JSON.parse(bytes);
      if(clean&&name!=='data/mock.json')throw Error('clean delivery cannot publish unclassified JSON: '+name);
      const next=json(clean?clean.mock(old):old,name);
      if (JSON.stringify(old)!==JSON.stringify(next)) files.set(name,Buffer.from(JSON.stringify(next,null,2)+'\n'));
    } else if (clean&&/\.md$/i.test(name)) files.set(name,Buffer.from(clean.document(name)));
    else if (/\.css$/i.test(name)) files.set(name,Buffer.from(css(bytes.toString('utf8'),name,name)));
    else if (/\.js$/i.test(name)) files.set(name,Buffer.from(javascript(bytes.toString('utf8'),name)));
  }

  function html(source,file) {
    const rules=[], records=[], pageImages=new Set(), linkedBusinessStyles=new Set();
    const cssOwner='assets/css/split-files/inline.css';
    function tag(raw) {
      const match=raw.match(/^<([A-Za-z][\w:-]*)/);
      if (!match) return raw;
      const items=attributes(raw).map(item=>({...item,value:item.value===null?null:decode(item.value)}));
      for (const item of items) {
        if (/^on[a-z]+$/i.test(item.lower)) throw Error('分立导出不接受 HTML 事件代码属性：'+file);
        if (item.value!==null && /^javascript:/i.test(item.value.trim())) throw Error('分立导出不接受 javascript URL：'+file);
        if (item.value!==null && (['src','href','xlink:href','poster'].includes(item.lower)||dataAsset.test(item.value))) {
          const externalAnchor=match[1].toLowerCase()==='a'&&item.lower==='href'&&/^(?:https?:|mailto:|tel:)/i.test(item.value.trim());
          if (!externalAnchor) item.value=ref(item.value,file,file);
        }
      }
      const style=items.find(item=>item.lower==='style');
      if (style) {
        const declaration=css(style.value||'',file,cssOwner), id=sha(declaration).slice(0,20);
        // Three impossible ID exclusions retain native inline-style precedence;
        // later runtime element.style still takes precedence over normal rules.
        rules.push('[data-split-style="'+id+'"]:not(#split-style-guard-a):not(#split-style-guard-b):not(#split-style-guard-c){'+declaration+'}');
        items.splice(items.indexOf(style),1);
        if (items.some(item=>item.lower==='data-split-style')) throw Error('保留属性 data-split-style 已被使用：'+file);
        items.push({name:'data-split-style',lower:'data-split-style',value:id});
      }
      return '<'+match[1]+attrsHTML(items)+(/\/>$/.test(raw)?'/>':'>');
    }
    let output='';
    for (const token of tokens(source)) {
      if (token.kind==='text'||token.closing) { output+=token.raw; continue; }
      if (token.kind==='tag') { output+=tag(token.raw); continue; }
      if (token.kind==='style') {
        const items=attributes(token.open).filter(item=>!['type','scoped'].includes(item.lower)).map(item=>({...item,value:item.value===null?null:decode(item.value)}));
        const name=generated('css','css',css(token.body,file,cssOwner),file,'inline-style');
        output+='<link rel="stylesheet" href="'+esc(relative(file,name))+'"'+attrsHTML(items)+'>'; continue;
      }
      if (token.kind==='svg') {
        const svgFor=owner=>token.raw.replace(/\b((?:xlink:)?href|src)\s*=\s*(["'])([\s\S]*?)\2/gi,(all,name,quote,uri)=>
          name+'="'+esc(ref(uri,file,owner))+'"');
        const svg=svgFor(file);
        const svgFile=generated('images','svg',svgFor('assets/images/split-files/vector.svg'),file,'structural-svg-source');
        const script='document.currentScript.insertAdjacentHTML("beforebegin",'+JSON.stringify(svg)+');\n';
        const name=generated('js','js',script,file,'structural-svg-bootstrap');
        output+='<script src="'+esc(relative(file,name))+'" data-svg-source="'+esc(relative(file,svgFile))+'"></script>'; continue;
      }
      const items=attributes(token.open).map(item=>({...item,value:item.value===null?null:decode(item.value)}));
      if (attr(items,'src')!==undefined) {
        const scriptURL=new URL(attr(items,'src'),new URL(file,'https://prototype.invalid/'));
        const scriptPath=decodeURIComponent(scriptURL.pathname.slice(1));
        if (businessStyles.has(scriptPath)) linkedBusinessStyles.add(businessStyles.get(scriptPath));
        if (token.body.trim()) throw Error('外部脚本同时包含内联代码：'+file);
        output+=tag(token.open)+'</script>'; continue;
      }
      const type=attr(items,'type')||'';
      if (type.toLowerCase()==='application/json') {
        let value; try { value=JSON.parse(token.body); } catch { throw Error('页面 JSON 数据无效：'+file); }
        if(clean){const id=attr(items,'id');if(id==='delivery-data')value=clean.boot(value);else if(id==='composition-data')value=clean.composition(value);else throw Error('clean tree delivery rejects unclassified page data or image catalogs');}
        const before=new Set(generatedImages), converted=json(value,file);
        for (const image of generatedImages) if (!before.has(image)) pageImages.add(image);
        const placeholder='<!--prototype-split-json-'+records.length+'-->';
        records.push({items,value:converted,placeholder}); output+=placeholder;
      } else if (executable(type)) {
        const name=generated('js','js',javascript(token.body,file),file,'inline-script');
        // async/defer have no effect on classic inline scripts; retain original ordering.
        output+='<script'+attrsHTML(items.filter(item=>!['async','defer'].includes(item.lower)))+' src="'+esc(relative(file,name))+'"></script>';
      } else throw Error('不支持外置的脚本数据类型：'+file+' → '+type);
    }
    let catalog=records.find(record=>attr(record.items,'id')==='delivery-image-assets');
    if (catalog && (!Array.isArray(catalog.value)||catalog.value.some(pair=>!Array.isArray(pair)||pair.length!==2)))
      throw Error('页面离线图片目录无效：'+file);
    if (!catalog && (pageImages.size||generatedImages.size) && records.some(record=>attr(record.items,'id')==='delivery-data')) {
      catalog={items:[{name:'type',lower:'type',value:'application/json'},{name:'id',lower:'id',value:'delivery-image-assets'}],value:[],placeholder:'<!--prototype-split-added-images-->'};
      records.push(catalog); output=output.replace(/<\/body\s*>/i,catalog.placeholder+'</body>');
    }
    if (catalog) {
      const entries=new Map(catalog.value);
      for (const name of generatedImages) if (!entries.has(name)) entries.set(name,name);
      catalog.value=[...entries].map(([key,value])=>[key,typeof value==='string'&&files.has(value)?relative(file,value):value]);
    }
    for (const record of records) {
      if (attr(record.items,'id')==='delivery-empty-card-image'&&typeof record.value==='string'&&files.has(record.value))
        record.value=relative(file,record.value);
      const props=Object.fromEntries(record.items.map(item=>[item.name,item.value??'']));
      const script='(function(){const node=document.createElement("script");for(const [key,value] of Object.entries('+JSON.stringify(props)+'))node.setAttribute(key,value);node.textContent=JSON.stringify('+JSON.stringify(record.value)+');document.currentScript.before(node);})();\n';
      const name=generated('js','js',script,file,'page-data-bootstrap');
      output=output.replace(record.placeholder,'<script src="'+esc(relative(file,name))+'"></script>');
    }
    if (linkedBusinessStyles.size) {
      output=output.replace(/<\/head\s*>/i,[...linkedBusinessStyles].map(name=>'<link rel="stylesheet" href="'+esc(relative(file,name))+'">').join('')+'</head>');
    }
    if (rules.length) {
      const name=generated('css','css',[...new Set(rules)].join('\n')+'\n',file,'style-attributes');
      output=output.replace(/<\/head\s*>/i,'<link rel="stylesheet" href="'+esc(relative(file,name))+'"></head>');
    }
    output=output.replace(/<head\b[^>]*>/i,head=>head+'<script src="'+esc(relative(file,rootScript))+'"></script>');
    if (records.some(record=>output.includes(record.placeholder))) throw Error('页面缺少必要插入位置：'+file);
    return output;
  }
  for (const [name,bytes] of snapshot.content) if (/\.html$/i.test(name)) files.set(name,Buffer.from(html(bytes.toString('utf8'),name)));
  if(clean)files.set('配置说明.md',Buffer.from(clean.describe));
  return {files,changes,clean};
}

function validateOutput(files) {
  function check(value,from,{anchor=false}={}) {
    value=decode(value).trim();
    if (!value||value.startsWith('#')) return;
    if (anchor&&/^(?:https?:|mailto:|tel:)/i.test(value)) return;
    if (/^[\/\\]/.test(value)) throw Error('导出仍有不可搬迁的根相对资源：'+from+' → '+value);
    if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(value)) throw Error('导出仍有非本地资源：'+from+' → '+value);
    const base=new URL('https://prototype.invalid/'+from), url=new URL(value,base);
    let member; try { member=decodeURIComponent(url.pathname.slice(1)); } catch { throw Error('导出资源路径编码无效：'+from); }
    if (url.origin!==base.origin||!files.has(member)) throw Error('导出资源引用未闭合：'+from+' → '+value);
  }
  for (const [file,bytes] of files) {
    const source=bytes.toString('utf8');
    if (/\.html$/i.test(file)) for (const token of tokens(source)) {
      if (token.kind==='style'||token.kind==='svg'||token.kind==='script'&&token.body.trim()) throw Error('导出 HTML 仍有内联样式、图形或代码：'+file);
      if (token.kind==='text'||token.closing) continue;
      const name=token.kind==='tag'?token.tag:token.kind, items=attributes(token.open||token.raw);
      for (const item of items) {
        if (item.lower==='style'||/^on[a-z]+$/i.test(item.lower)) throw Error('导出 HTML 仍有内联属性代码：'+file);
        if (item.value!==null&&['src','href','xlink:href','poster','data-svg-source'].includes(item.lower))
          check(item.value,file,{anchor:name==='a'});
      }
      if (token.kind==='script'&&attr(items,'src')===undefined) throw Error('导出 HTML 脚本缺少独立文件：'+file);
    }
    if (/\.css$/i.test(file)) for (const match of source.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi))
      check(match[1]??match[2]??match[3],file);
    if (/\.(?:html|css|js|json)$/i.test(file)&&/data:(?:image\/|img\/|font\/)[^,\s"'<>]*;base64,[A-Za-z0-9+/]{16}/i.test(source))
      throw Error('导出仍包含嵌入图片或字体：'+file);
  }
}

/** A transport derivation from native files, never a new business acceptance. */
export async function exportSplitFiles({deliveryDir,outputDir,dataPolicy='preserve'}) {
  dataPolicy=deliveryDataPolicy(dataPolicy);
  if (typeof deliveryDir!=='string'||!deliveryDir||typeof outputDir!=='string'||!outputDir) throw Error('必须提供 deliveryDir 和 outputDir');
  const snapshot=await readStaticHtmlSource(deliveryDir), usageIntent=checkIntent(snapshot);
  const businessObjectRequirements=await readBusinessObjectRequirementsDelivery({deliveryDir:snapshot.root,manifestSha256:snapshot.manifestSha256});
  const output=path.resolve(outputDir), parent=path.dirname(output);
  if (inside(snapshot.root,output)||inside(output,snapshot.root)) throw Error('导出目录必须位于原交付目录之外，且不能包含原交付');
  await assertExportParentOutsideSource({parent,realSourceRoot:snapshot.realRoot});
  await fs.mkdir(parent,{recursive:true});
  const realParent=await fs.realpath(parent);
  if (inside(snapshot.realRoot,realParent)) throw Error('导出目录不能通过目录别名写入原交付');
  try { await fs.lstat(output); throw Error('拒绝覆盖已有导出目录：'+output); } catch(error) { if(error.code!=='ENOENT') throw error; }
  const {files,changes,clean}=transformation(snapshot,dataPolicy);
  if (files.has('source-delivery-manifest.json')) throw Error('原交付占用了来源清单保留路径');
  files.set('source-delivery-manifest.json',clean?Buffer.from(JSON.stringify(cleanSourceReference(snapshot.manifestSha256),null,2)+'\n'):snapshot.manifestBytes);
  validateOutput(files);
  const members=[...files.keys()].sort(), hashes=Object.fromEntries(members.map(name=>[name,sha(files.get(name))]));
  const publishedManifest=clean?clean.manifest():snapshot.manifest;
  const report={...publishedManifest,
    schemaVersion:'prototype-builder.split-files-export/v1',status:'EXPORTED_SPLIT_FILES',
    files:members,hashes,usageIntent:clean?publishedManifest.usageIntent:usageIntent,entryFile:snapshot.entry,
    sourceManifestSha256:snapshot.manifestSha256,sourceManifestFile:'source-delivery-manifest.json',
    sourceEntry:snapshot.entry,sourceFilesSha256:snapshot.manifest.hashes,
    sourceBytes:snapshot.totalBytes,outputBytes:[...files.values()].reduce((sum,bytes)=>sum+bytes.length,0),
    transformations:changes,browserAcceptance:'NOT_RUN',persistentServiceRequired:false,
    offlineResources:'RELATIVE_FILES',structuralSvg:'EXTERNAL_BOOTSTRAP_WITH_SVG_SOURCE',
    preservedSourceStatuses:{parityStatus:snapshot.manifest.parityStatus??null,requirementAttestation:clean?publicAttestation(snapshot.manifest.requirementAttestation):snapshot.manifest.requirementAttestation??null,businessObjectRequirements:businessObjectRequirements.status},
    scope:'Transport export only; original native delivery and business acceptance statuses are unchanged.',
    limits:['Keep the directory together; move it as a unit.','External synchronous data and SVG bootstraps preserve file:// behavior without fetching local JSON.','Structural SVG XML is also present in its bootstrap for file:// compatibility.','Vendor and business runtime dynamic styling remains in its existing JavaScript.','Existing browser storage is not transferred; persistence remains scoped to the browser and opened address.']
  };
  const manifestBytes=Buffer.from(JSON.stringify(report,null,2)+'\n'), manifestSha256=sha(manifestBytes);
  if(clean)assertCleanPublicFiles(new Map([...files,['delivery-manifest.json',manifestBytes]]));
  const stage=await fs.mkdtemp(path.join(realParent,'.split-files-'));
  let reserved=null,published=false;
  try {
    for (const [name,bytes] of files) {
      const target=path.join(stage,...name.split('/')); await fs.mkdir(path.dirname(target),{recursive:true}); await fs.writeFile(target,bytes,{flag:'wx'});
    }
    await fs.writeFile(path.join(stage,'delivery-manifest.json'),manifestBytes,{flag:'wx'});
    const second=await readStaticHtmlSource(deliveryDir);
    if (second.manifestSha256!==snapshot.manifestSha256) throw Error('导出期间原交付发生变化');
    // Reserve the new target exclusively. Rename atomically replaces only our
    // own empty reservation; an existing or concurrently populated directory survives.
    await fs.mkdir(output); reserved=await fs.lstat(output);
    await fs.rename(stage,output); published=true;
  } finally {
    if (!published) {
      await fs.rm(stage,{recursive:true,force:true});
      if (reserved) {
        const stat=await fs.lstat(output).catch(()=>null);
        if (stat?.ino===reserved.ino&&stat.dev===reserved.dev&&(await fs.readdir(output)).length===0) await fs.rmdir(output);
      }
    }
  }
  return {status:report.status,directory:output,entry:path.join(output,...snapshot.entry.split('/')),entryFile:snapshot.entry,
    manifestFile:path.join(output,'delivery-manifest.json'),sha256:manifestSha256,sourceManifestSha256:snapshot.manifestSha256,
    ...(clean?{deliveryDataPolicy:report.deliveryDataPolicy}:{}),usageIntent:report.usageIntent,files:members.length,bytes:report.outputBytes,browserAcceptance:'NOT_RUN',persistentServiceRequired:false,
    businessObjectRequirements:{status:clean?report.businessObjectRequirements.status:businessObjectRequirements.status,files:businessObjectRequirements.files.map(item=>({...item,sha256:hashes[item.relativePath],bytes:files.get(item.relativePath).length,path:path.join(output,...item.relativePath.split('/'))}))}};
}
