(function (UI) {
  'use strict';
  UI.treeRecordNodes = (records, mapping) => {
    if(!Array.isArray(records))throw Error('分类记录必须为数组');
    const rows=new Map(records.map(row=>[row.id,row])),nodes=new Map(),roots=[];
    if(rows.size!==records.length)throw Error('分类标识重复');
    for(const row of records){
      if(typeof row.id!=='string'||!row.id.trim()||row.id===mapping.rootValue)throw Error('分类标识无效');
      const parent=row[mapping.parentField],seen=new Set([row.id]);let ancestor=parent;
      while(ancestor!==mapping.rootValue){if(seen.has(ancestor)||!rows.has(ancestor))throw Error('分类层级无效');seen.add(ancestor);ancestor=rows.get(ancestor)[mapping.parentField];}
      const label=String(row[mapping.nameField]??''),code=mapping.codeField?String(row[mapping.codeField]??''):'';
      if(!label.trim())throw Error('分类名称缺失');
      const id='record-'+Array.from(new TextEncoder().encode(row.id),n=>n.toString(16).padStart(2,'0')).join('');
      const disabled=Boolean(mapping.statusField&&row[mapping.statusField]===mapping.disabledValue);
      nodes.set(row.id,{id,recordId:row.id,label:label+(code?'（'+code+'）':'')+(disabled?' [停用]':''),record:{name:label,code,disabled},children:[]});
    }
    for(const row of [...records].sort((a,b)=>Number(a[mapping.orderField]??0)-Number(b[mapping.orderField]??0)))(row[mapping.parentField]===mapping.rootValue?roots:nodes.get(row[mapping.parentField]).children).push(nodes.get(row.id));
    return roots;
  };
})(typeof window==='undefined'?module.exports:window.DeliveryUI);
