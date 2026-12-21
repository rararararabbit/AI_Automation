(function(scope){
  'use strict';
  function aggregate(rows,kind,field) {
    if(!rows.length)return null;
    if(kind==='count')return field?rows.filter(row=>row[field]!=null&&row[field]!=='').length:rows.length;
    return rows.every(row=>typeof row[field]==='number'&&Number.isFinite(row[field]))?rows.reduce((sum,row)=>sum+row[field],0):null;
  }
  function points(rows,dimension,kind,field) {
    const groups=new Map();
    for(const row of rows){const key=row[dimension]??null;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);}
    return [...groups].map(([key,items])=>({key,value:aggregate(items,kind,field)}));
  }
  const format=value=>value==null?'—':value.toLocaleString('zh-CN',{maximumFractionDigits:8});
  scope.MobileAnalysis={aggregate,points,format};
})(globalThis);
