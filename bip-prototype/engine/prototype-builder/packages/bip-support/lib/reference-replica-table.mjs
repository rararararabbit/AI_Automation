import crypto from 'node:crypto';

const escape = value => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');

// This renderer owns all executable code. The reviewed model supplies plain display values.
function startTable() {
  const model=JSON.parse(document.getElementById('model').textContent);
  const {rows,fields,labels}=model;
  const table=document.querySelector('tbody'), filter=document.getElementById('filter');
  const dialog=document.querySelector('dialog'), form=dialog.querySelector('form');
  const entry=form.elements.namedItem('entry'), choice=form.elements.namedItem('choice');
  let activeRow=null;
  function render(){
    table.replaceChildren();
    for(const row of rows){
      if(filter.selectedIndex>0 && filter.value!==row[fields.choice])continue;
      const tr=table.insertRow();
      for(const value of row)tr.insertCell().textContent=value;
      const button=document.createElement('button');
      button.type='button';button.textContent=labels.edit;
      button.addEventListener('click',()=>{
        activeRow=row;entry.value=row[fields.text];choice.value=row[fields.choice];dialog.showModal();
      });
      tr.insertCell().append(button);
    }
  }
  filter.addEventListener('change',render);
  document.getElementById('dismiss').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',()=>{if(!dialog.open)activeRow=null;});
  form.addEventListener('submit',event=>{
    event.preventDefault();if(!activeRow)return;
    activeRow[fields.text]=entry.value;activeRow[fields.choice]=choice.value;
    dialog.close();render();
  });
  render();
}

export function renderReviewedTable({labels,columns,rows,fields,options,layout:l}) {
  const opt=values=>values.map(value=>'<option>'+escape(value)+'</option>').join('');
  const headers=[...columns,labels.operation].map(value=>'<th scope="col">'+escape(value)+'</th>').join('');
  const data=JSON.stringify({labels:{edit:labels.edit},fields:{text:fields.text,choice:fields.choice},rows}).replaceAll('<','\\u003c');
  const script='('+startTable.toString()+')();';
  const scriptHash=crypto.createHash('sha256').update(script).digest('base64');
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${scriptHash}'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'; connect-src 'none'">
<title>${escape(labels.title)}</title><style>
*{box-sizing:border-box}body{margin:0;background:${l.canvas};color:${l.ink};font:15px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif}
main{max-width:${l.width}px;width:calc(100% - 64px);margin:${l.top}px auto 32px;border-top:5px solid ${l.accent}}
h1{margin:24px 0 26px;font-size:${l.heading}px;line-height:1.25}
article{border:1px solid ${l.line};background:#fff;border-radius:8px;padding:${l.inset}px;overflow:auto}
.search{display:flex;justify-content:${l.filterAlign==='right'?'flex-end':'flex-start'};align-items:center;gap:12px;margin-bottom:20px}.search label{font-size:16px;font-weight:700}
button,select,input{color:inherit;font:inherit}select,input{height:36px;padding-inline:10px;border-radius:4px;border:1px solid #a6b5ae;background:white}
table{width:100%;border-spacing:0;border-collapse:collapse;text-align:left}
th,td{padding:0 14px;border-bottom:1px solid #dde4e0}th{height:${l.head}px;background:${l.headFill};font-size:14px;color:#466057}td{height:${l.row}px}
button{cursor:pointer;border:0;border-radius:4px;padding:6px 10px}td button{background:${l.buttonFill};color:${l.accent};font-weight:600}
dialog{padding:26px;width:min(370px,90vw);border:1px solid ${l.line};border-radius:9px;color:inherit}dialog::backdrop{background:rgb(16 35 28 / 33%)}
h2{margin:0 0 20px;font-size:22px}.field{display:grid;gap:6px;margin-block:14px}
.actions{display:flex;justify-content:flex-end;gap:10px;margin-top:20px}.actions button{padding:8px 17px}button[type=submit]{background:${l.accent};color:white}
</style></head><body><main><h1>${escape(labels.title)}</h1><article>
<div class="search"><label for="filter">${escape(columns[fields.choice])}</label><select id="filter">${opt([labels.all,...options])}</select></div>
<table><thead><tr>${headers}</tr></thead><tbody></tbody></table></article></main>
<dialog aria-labelledby="dialog-title"><h2 id="dialog-title">${escape(labels.dialog)}</h2><form>
<label class="field">${escape(columns[fields.text])}<input name="entry" required></label>
<label class="field">${escape(columns[fields.choice])}<select name="choice">${opt(options)}</select></label>
<div class="actions"><button id="dismiss" type="button">${escape(labels.cancel)}</button><button type="submit">${escape(labels.save)}</button></div></form></dialog>
<script type="application/json" id="model">${data}</script><script>${script}</script></body></html>\n`;
}
