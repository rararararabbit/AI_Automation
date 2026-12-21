import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {engineStatus,launchBrowser} from '../browser/engine.mjs';

function need(ok,why){if(!ok)throw Error('REFERENCE_OBSERVATION_REQUIRED: '+why);}
function groupLines(words){
  const grouped=[];
  for(const w of [...words].sort((a,b)=>a.y+a.height/2-b.y-b.height/2)){
    const center=w.y+w.height/2;
    const prev=grouped.at(-1);
    if(prev && Math.abs(prev.center-center)<Math.max(4,w.height*.45))prev.items.push(w);
    else grouped.push({center,items:[w]});
  }
  return grouped.map(l=>l.items.sort((a,b)=>a.x-b.x));
}
export async function observeScreenshot(bytes, instructions){
  need(process.platform==='darwin','local screenshot OCR requires macOS Vision and Swift');
  const helper=fileURLToPath(new URL('../scripts/reference-replica-ocr.swift',import.meta.url));
  function recognize(crop=[]){
    const result=spawnSync('swift',[helper,...crop.map(String)],{input:bytes,timeout:90000,maxBuffer:4_000_000,encoding:'utf8'});
    need(result.status===0,'Vision OCR failed: '+(result.error?.message||result.stderr));
    return JSON.parse(result.stdout);
  }
  const words=recognize(),lines=groupLines(words);
  need(lines.length>=5,'expected title, filter, header and at least two visible data rows');
  const last=lines.at(-1),width=last.length,action=last.at(-1).text;
  let index=lines.length-1;
  while(index>=0 && lines[index].length===width && lines[index].at(-1).text===action)index--;
  need(index===2 && width>=4 && lines[index].length===width && lines.length-index>2,'ambiguous screenshot table or additional regions');
  const [heading,toolbar,header,...data]=lines;
  need(toolbar.length===2 || (toolbar.length===3 && /^[<>⌄∨﹀▼]$/.test(toolbar[2].text)),'unrecognized filter controls');
  // A native select chevron can be recognized as part of its selected label.
  // Read the text portion again; use the result only when explicit instructions corroborate it.
  const selection=toolbar[1];let selected=selection;
  if(toolbar.length===2 && selection.confidence<.5 && /[vV<>⌄∨﹀▼]$/.test(selection.text)){
    const crop=[selection.x-3,selection.y-4,selection.width+3-Math.round(selection.height*.8),selection.height+8];
    const corrected=recognize(crop);
    if(corrected.length===1 && corrected[0].confidence>=.5 && selection.text.slice(0,-1).trim()===corrected[0].text
      && instructions.includes(corrected[0].text) && !instructions.includes(selection.text))selected=corrected[0];
  }
  need([...heading,toolbar[0],selected,...header,...data.flat()].every(x=>x.confidence>=.5),'low confidence in a business value or label');
  const columns=header.slice(0,-1).map(w=>w.text),filter=toolbar.find(w=>columns.includes(w.text));
  need(heading.length===1 && filter && toolbar[1] && filter===toolbar[0],'ambiguous filter label or heading');
  const rows=data.map(row=>row.slice(0,-1).map(w=>w.text));
  const runtime=await launchBrowser(engineStatus(),{boundedShutdown:true});
  try{
    const page=await runtime.browser.newPage();
    const layout=await page.evaluate(async ({base64,heading,filter,header,data})=>{
      const raw=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
      const image=await createImageBitmap(new Blob([raw],{type:'image/png'}));
      const {width:w,height:h}=image;
      if(w*h>16_000_000)throw Error('screenshot exceeds pixel budget');
      const c=new OffscreenCanvas(w,h).getContext('2d');c.drawImage(image,0,0);
      const pixels=c.getImageData(0,0,w,h).data;
      const rgb=(x,y)=>{const i=(Math.floor(y)*w+Math.floor(x))*4;return (pixels[i]<<16)|(pixels[i+1]<<8)|pixels[i+2];};
      const hex=v=>'#'+v.toString(16).padStart(6,'0');
      function span(x,y){
        const color=rgb(x,y);let left=x,right=x;
        while(left>0 && rgb(left-1,y)===color)left--;
        while(right+1<w && rgb(right+1,y)===color)right++;
        return {left,right,width:right-left+1,color};
      }
      const mid=header[0],x=mid.x+2;
      let band;
      for(let y=Math.max(0,mid.y-6);y<mid.y+mid.height;y++){
        const s=span(x,y);
        if(s.left<=header[0].x && s.right>=header.at(-1).x+header.at(-1).width && (!band || s.width>band.width))band={...s,y};
      }
      if(!band||band.width>=w)throw Error('REFERENCE_OBSERVATION_REQUIRED: no distinct table header band');
      let y1=band.y,y2=y1;while(y1>0&&rgb(band.left+2,y1-1)===band.color)y1--;
      while(y2+1<h&&rgb(band.left+2,y2+1)===band.color)y2++;
      const canvas=rgb(0,0);let stripe;
      for(let y=0;y<heading.y;y++){
        const s=span(Math.floor((band.left+band.right)/2),y);
        if(s.color!==canvas && s.width>=band.width && s.width<w) {stripe={...s,y};break;}
      }
      if(!stripe)throw Error('REFERENCE_OBSERVATION_REQUIRED: missing top rule above table');
      const first=data[0],last=data.at(-1);
      const row=Math.round(((last[0].y+last[0].height/2)-(first[0].y+first[0].height/2))/(data.length-1));
      function foreground(box){
        const counts=new Map();
        for(let y=box.y;y<box.y+box.height;y++)for(let x=box.x;x<box.x+box.width;x++){
          const v=rgb(x,y);
          if(((v>>16)+((v>>8)&255)+(v&255))<390)counts.set(v,(counts.get(v)||0)+1);
        }
        return [...counts].sort((a,b)=>b[1]-a[1])[0]?.[0];
      }
      const ink=foreground(heading);if(ink===undefined)throw Error('REFERENCE_OBSERVATION_REQUIRED: ambiguous title text color');
      const edit=first.at(-1),button=rgb(edit.x+2,edit.y-3);
      let headingSize=12, best=Infinity;
      for(let size=12;size<=80;size++){
        c.font='700 '+size+'px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif';
        const error=Math.abs(c.measureText(heading.text).width-heading.width);
        if(error<best){headingSize=size;best=error;}
      }
      return {viewport:[w,h],width:stripe.width,top:stripe.y,inset:band.left-stripe.left-1,
        row,head:y2-y1+1,heading:headingSize,filterAlign:filter.x>band.left+band.width/2?'right':'left',
        canvas:hex(canvas),ink:hex(ink),accent:hex(stripe.color),line:hex(rgb(stripe.left,y1)),headFill:hex(band.color),buttonFill:hex(button)};
    },{base64:bytes.toString('base64'),heading:heading[0],filter,header,data});
    return {title:heading[0].text,operation:header.at(-1).text,edit:action,columns,rows,filter:filter.text,all:selected.text,layout,ocr:words,selectedTextRechecked:selected!==selection};
  }finally{
    try{for(const context of runtime.browser.contexts())await context.close();await runtime.close();}
    catch(error){await runtime.abort();throw error;}
  }
}

export async function measureStaticHtml(html,viewport=[1280,800]){
  const runtime=await launchBrowser(engineStatus(),{boundedShutdown:true});
  try{
    const ctx=await runtime.browser.newContext({viewport:{width:viewport[0],height:viewport[1]},javaScriptEnabled:false,offline:true,serviceWorkers:'block'});
    const page=await ctx.newPage(),url='https://reference.invalid/local-input';
    await ctx.route('**/*',route=>route.request().url()===url && route.request().isNavigationRequest()
      ?route.fulfill({contentType:'text/html; charset=utf-8',headers:{'Content-Security-Policy':"sandbox; default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'"},body:html})
      :route.abort());
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:8000});
    return await page.evaluate(()=>{
      const h=document.querySelector('h1'), table=document.querySelector('table'), head=table?.rows[0], row=table?.rows[1];
      const select=[...document.querySelectorAll('select')].find(s=>!s.closest('dialog') && s.getBoundingClientRect().height>0);
      if(!h||!row||!select||!select.labels.length)throw Error('REFERENCE_OBSERVATION_REQUIRED: expected labeled filter and populated table');
      const box=el=>el.getBoundingClientRect(),style=el=>getComputedStyle(el);
      const hex=rgb=>{const m=rgb.match(/^rgb\((\d+), (\d+), (\d+)\)$/);if(!m)throw Error('REFERENCE_OBSERVATION_REQUIRED: color cannot be resolved');return '#'+m.slice(1).map(v=>Number(v).toString(16).padStart(2,'0')).join('');};
      function painted(el,prop='backgroundColor'){
        while(el && ['rgba(0, 0, 0, 0)','transparent'].includes(style(el)[prop]))el=el.parentElement;
        return el?hex(style(el)[prop]):'#ffffff';
      }
      let frame=table.parentElement;while(frame && !frame.contains(h))frame=frame.parentElement;
      let panel=table.parentElement;while(panel && !panel.contains(select))panel=panel.parentElement;
      const rule=[frame,h.parentElement,h].find(el=>parseFloat(style(el).borderTopWidth)>0);
      const edit=row.querySelector('button');if(!rule||!edit)throw Error('REFERENCE_OBSERVATION_REQUIRED: no supported heading rule or row edit control');
      const col=head.cells[0],options=[...select.options].map(o=>o.textContent.trim());
      return {filter:select.labels[0].textContent.trim(),all:options[0],options:options.slice(1),
        layout:{viewport:[innerWidth,innerHeight],width:Math.round(box(frame).width),top:Math.round(box(rule).top),
          inset:Math.round(box(table).left-box(panel).left-parseFloat(style(panel).borderLeftWidth)),row:Math.round(box(row).height),head:Math.round(box(head).height),
          heading:Math.round(parseFloat(style(h).fontSize)),filterAlign:box(select).left>box(table).left+box(table).width/2?'right':'left',
          canvas:painted(document.body),ink:hex(style(h).color),accent:hex(style(rule).borderTopColor),line:hex(style(panel).borderLeftColor),
          headFill:painted(col),buttonFill:painted(edit)}};
    });
  }finally{
    try{for(const context of runtime.browser.contexts())await context.close();await runtime.close();}
    catch(error){await runtime.abort();throw error;}
  }
}
