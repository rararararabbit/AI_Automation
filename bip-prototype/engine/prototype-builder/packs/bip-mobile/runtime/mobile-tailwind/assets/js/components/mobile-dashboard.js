(function(UI){
  'use strict';
  UI.mountDashboard=function({readRecords,allowedActions}){
    const {aggregate,points,format}=window.MobileAnalysis;
    let records=[];
    const root=document.querySelector('.mobile-dashboard');
    const key='dashboard:'+document.body.dataset.mobileNamespace+':'+document.body.dataset.mobileKey;
    let saved;try{saved=JSON.parse(sessionStorage.getItem(key)||'null');}catch{}
    const globalFilters=new Map(),controls=[];
    function element(tag,text,attrs={}){
      const el=document.createElement(tag);
      if(text!=null)el.textContent=text;
      for(const [key,value] of Object.entries(attrs))el.setAttribute(key,value);
      return el;
    }
    const match=(rows,filters)=>rows.filter(row=>[...filters].every(([key,value])=>row[key]===value));
    function bindFilter(select,filters){
      const {scope:owner,filter:field}=select.dataset;
      const cached=saved?.[owner]?.[field];
      if(cached!==undefined)filters.set(field,cached);
      select.onchange=()=>{if(select.value)filters.set(field,JSON.parse(select.value));else filters.delete(field);paint();};
      controls.push({owner,field,select,filters});
    }
    for(const select of root.querySelectorAll('.mobile-dashboard-filters select'))bindFilter(select,globalFilters);
    function drill(c,dimension,filters){
      if(!c.detailPage||!allowedActions.has('drill'))return;
      const u=new URL(c.detailPage+'.html',location.href);
      u.searchParams.set('dashboard',document.body.dataset.mobileKey);
      // Separate predicates preserve an intersection even when global and local scopes use the same key.
      u.searchParams.set('criteria',JSON.stringify([...globalFilters,...filters,[c.dimension,dimension]]));
      location.assign(u.href);
    }
    function chart(c,local,container,rows) {
      const values=points(match(rows,local),c.dimension,c.aggregate,c.measure);
      container.replaceChildren();
      if(!values.length){container.append(element('p','暂无数据'));return;}
      let max=0,min=0;
      for(const {value} of values)if(value!=null){max=Math.max(max,value);min=Math.min(min,value);}
      const span=max-min||1;
      const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
      svg.setAttribute('viewBox','0 0 320 92');svg.setAttribute('aria-hidden','true');
      const y=v=>84-(v-min)/span*76,step=300/values.length;let line='';
      values.forEach(({value},i)=>{
        const x=10+(i+.5)*step;
        if(value===null){line+=' ';return;}
        if(c.type==='bar'){
          const rect=document.createElementNS(ns,'rect');rect.setAttribute('x',x-step*.3);rect.setAttribute('width',step*.6);
          rect.setAttribute('y',Math.min(y(0),y(value)));rect.setAttribute('height',Math.max(1,Math.abs(y(value)-y(0))));svg.append(rect);
        }else{
          line+=(i===0||values[i-1].value===null?'M':'L')+x+' '+y(value)+' ';
          const dot=document.createElementNS(ns,'circle');dot.setAttribute('cx',x);dot.setAttribute('cy',y(value));dot.setAttribute('r','2.7');svg.append(dot);
        }
        const mark=svg.lastElementChild;
        if(c.detailPage){mark.addEventListener('click',()=>drill(c,values[i].key,local));mark.style.cursor='pointer';}
      });
      if(c.type==='line'&&line.trim()){const path=document.createElementNS(ns,'path');path.setAttribute('d',line);path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','2');svg.prepend(path);}
      container.append(svg);
      const details=element('ul',null,{'aria-label':c.title+'数据'});container.append(details);
      for(const point of values){
        const caption=String(point.key??'未填写')+' '+format(point.value),li=element('li');
        if(c.detailPage){const b=element('button',caption,{type:'button','aria-label':caption+' 查看明细'});b.onclick=()=>drill(c,point.key,local);li.append(b);}else li.textContent=caption;
        details.append(li);
      }
    }
    const charts=[];
    for(const section of root.querySelectorAll('[data-chart]')){
      const {chart:key,chartType:type,dimension,measure,aggregate,detail:detailPage}=section.dataset;
      const local=new Map();
      for(const select of section.querySelectorAll('select'))bindFilter(select,local);
      charts.push({spec:{key,type,dimension,measure,aggregate,detailPage,title:section.querySelector('h2').textContent},local,panel:section.querySelector('[data-chart-output]')});
    }
    function paint(){
      const rows=match(records,globalFilters);
      for(const card of root.querySelectorAll('[data-metric]')){
        card.querySelector('strong').textContent=rows.length?format(aggregate(rows,card.dataset.aggregate,card.dataset.measure)):'暂无数据';
      }
      for(const {spec,local,panel} of charts)chart(spec,local,panel,rows);
      const snapshot=Object.create(null);
      for(const {owner,field,select} of controls){if(!select.value)continue;snapshot[owner]||=Object.create(null);snapshot[owner][field]=JSON.parse(select.value);}
      try{sessionStorage.setItem(key,JSON.stringify(snapshot));}catch{}
      root.querySelector('[role=status]').textContent=rows.length?'共 '+rows.length+' 条数据':'暂无数据';
    }
    function refreshFacts(){
      try{records=readRecords();}catch(error){
        root.querySelectorAll('[data-metric] strong').forEach(value=>{value.textContent='—';});
        root.querySelectorAll('[data-chart-output]').forEach(chart=>chart.replaceChildren());
        root.querySelector('[role=status]').textContent='数据加载失败：'+error.message;return;
      }
      for(const {select,field,filters} of controls){
        const values=new Set(records.map(row=>row[field]).filter(v=>['string','number','boolean'].includes(typeof v)));
        select.replaceChildren(new Option('全部',''));
        for(const value of values)select.add(new Option(String(value),JSON.stringify(value)));
        if(values.has(filters.get(field)))select.value=JSON.stringify(filters.get(field));
        else filters.delete(field);
      }
      paint();
    }
    window.addEventListener('pageshow',refreshFacts);
    window.addEventListener('storage',event=>{if(event.key===null||event.key==='mobile-records:'+document.body.dataset.mobileNamespace)refreshFacts();});
    refreshFacts();
  };
})(window.MobileUI);
