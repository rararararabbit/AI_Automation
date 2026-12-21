(function (UI) {
  'use strict';
  const e = UI.escape;
  const colors = ['#b62546','#e4a365','#5b80a9','#7f72ab','#5b9c87','#cf6370'];
  const num = value => Number.isFinite(Number(value)) ? Number(value) : 0;
  const fmt = value => Number(value).toLocaleString('zh-CN',{maximumFractionDigits:1});
  function aggregate(rows, key, metric) {
    const map = new Map();
    for (const row of rows) map.set(String(row[key]||'未分类'),(map.get(String(row[key]||'未分类'))||0)+num(row[metric]));
    return [...map].sort((a,b)=>b[1]-a[1]);
  }
  function barChart(data) {
    const max = Math.max(1,...data.map(x=>x[1]));
    const bars = data.slice(0,6).map(([name,value],i)=>{
      const y=30+i*37, width=Math.max(0,Math.round(value/max*335));
      return `<text x="125" y="${y+13}" text-anchor="end">${e(name)}</text><rect x="140" y="${y}" width="335" height="20" rx="4" fill="#f1f3f7"/><rect x="140" y="${y}" width="${width}" height="20" rx="4" fill="${colors[i%colors.length]}"/><text x="${Math.min(490,148+width)}" y="${y+14}" font-weight="650">${fmt(value)}</text>`;
    }).join('');
    return `<svg viewBox="0 0 550 265" role="img" aria-label="柱状图：${e(data.map(([name,val])=>name+' '+fmt(val)).join('，'))}">${bars}</svg>`;
  }
  function lineChart(data) {
    const sorted=[...data].sort((a,b)=>a[0].localeCompare(b[0]));
    const max=Math.max(1,...sorted.map(x=>x[1]));
    const pt=sorted.map(([,v],i)=>[55+i*440/Math.max(1,sorted.length-1),214-(v/max)*160]);
    const d=pt.map(([x,y],i)=>`${i?'L':'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
    const labels=sorted.map(([name,val],i)=>`<text x="${pt[i][0]}" y="242" text-anchor="middle">${e(name)}</text><circle cx="${pt[i][0]}" cy="${pt[i][1]}" r="5" fill="#b62546"/><text x="${pt[i][0]}" y="${pt[i][1]-12}" text-anchor="middle">${fmt(val)}</text>`).join('');
    return `<svg viewBox="0 0 550 265" role="img" aria-label="折线图：${e(sorted.map(([name,val])=>name+' '+fmt(val)).join('，'))}"><path d="M55 35 V220 H510" fill="none" stroke="#dde2e8" stroke-width="1"/><path d="${d}" fill="none" stroke="#b62546" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>${labels}</svg>`;
  }
  function donutChart(data) {
    const total=data.reduce((n,x)=>n+x[1],0);
    let a=0;
    const segments=data.map(([name,value],i)=>{
      const portion=total>0?value/total:0;
      const offset=a;a+=portion;
      return `<circle cx="180" cy="128" r="83" fill="none" stroke="${colors[i%colors.length]}" stroke-width="36" pathLength="100" stroke-dasharray="${(portion*100).toFixed(3)} ${(100-portion*100).toFixed(3)}" stroke-dashoffset="${(-offset*100).toFixed(3)}" transform="rotate(-90 180 128)"><title>${e(name)} ${fmt(value)}</title></circle>`;
    }).join('');
    const legend=data.map(([name,value],i)=>`<rect x="332" y="${66+i*33}" width="11" height="11" rx="2" fill="${colors[i%colors.length]}"/><text x="350" y="${76+i*33}">${e(name)}  ${total?Math.round(100*value/total):0}%</text>`).join('');
    return `<svg viewBox="0 0 550 265" role="img" aria-label="环形图：${e(data.map(([name,val])=>name+' '+fmt(val)).join('，'))}">${segments}<text x="180" y="121" text-anchor="middle" style="font-size:24px;font-weight:700;fill:#243044">${fmt(total)}</text><text x="180" y="144" text-anchor="middle">合计</text>${legend}</svg>`;
  }
  function safeRows(raw) {
    if (!Array.isArray(raw) || raw.length > 10000) throw new Error('数据集必须为不超过 10000 条的数组');
    const ids=new Set();
    return raw.map(row=>{
      if (!row || typeof row!=='object' || Array.isArray(row) || typeof row.id!=='string' || !row.id.trim() || ids.has(row.id) || row.id.length>100) throw new Error('数据存在无效或重复的记录 ID');
      ids.add(row.id);
      for (const field of ['name','org','period','level','status']) if (typeof row[field]!=='string' || row[field].length>200) throw new Error('缺少或无效的文本字段：'+field);
      for (const field of ['metric','balance','rate','count','high','alerts']) if (typeof row[field]!=='number'||!Number.isFinite(row[field])) throw new Error('缺少或无效的数值字段：'+field);
      return {id:row.id,name:row.name,org:row.org,period:row.period,level:row.level,metric:row.metric,balance:row.balance,rate:row.rate,count:row.count,high:row.high,alerts:row.alerts,status:row.status};
    });
  }
  UI.register('dashboard', root => {
    const state={page:1,size:8,active:{},rows:UI.records};
    const dataset=UI.model.dataset;
    const controls=Object.fromEntries([...root.querySelectorAll('[data-dash-filter]')].map(x=>[x.dataset.dashFilter,x]));
    const setOptions=()=>{
      for (const field of ['org','period','level']) {
        const el=controls[field], prev=el.value;
        const names=[...new Set(state.rows.map(row=>row[field]))].sort((a,b)=>a.localeCompare(b,'zh-CN'));
        const defaultLabel={org:'全部组织',period:'全部月份',level:'全部等级'}[field];
        el.innerHTML=`<option value="">${defaultLabel}</option>`+names.map(v=>`<option value="${e(v)}">${e(v)}</option>`).join('');
        el.value=names.includes(prev)?prev:'';
      }
    };
    const scoped=()=>state.rows.filter(row=>Object.entries(state.active).every(([key,v])=>!v||(key==='search'?[row.name,row.org,row.status,row.id].some(s=>String(s).toLowerCase().includes(v.toLowerCase())):row[key]===v)));
    const calc=(rows,field)=>rows.reduce((sum,row)=>sum+num(row[field]),0);
    function render() {
      const rows=scoped();
      for (const item of root.querySelectorAll('[data-dash-kpi]')) {
        const field=item.dataset.dashKpi;
        const val=field==='rate'?(rows.length?calc(rows,field)/rows.length:0):calc(rows,field);
        item.textContent=fmt(val);
      }
      const charts=UI.model.dashboard.chartTypes;
      root.querySelectorAll('[data-dash-chart]').forEach((el,index)=>{
        if(!rows.length){el.innerHTML='<div class="dash-empty">暂无符合当前条件的图表数据</div>';return;}
        const type=charts[index],key=type==='donut'?'level':(index===0?'org':'period');
        const data=aggregate(rows,key,type==='donut'?'count':'metric');
        el.innerHTML=type==='donut'?donutChart(data):type==='line'?lineChart(data):barChart(data);
      });
      const pages=Math.max(1,Math.ceil(rows.length/state.size));state.page=Math.min(state.page,pages);
      const first=(state.page-1)*state.size;
      root.querySelector('[data-dash-rows]').innerHTML=rows.length?rows.slice(first,first+state.size).map(row=>`<tr><td>${e(row.name)}</td><td>${e(row.org)}</td><td>${e(row.period)}</td><td><span class="dash-risk" data-risk="${e(row.level)}">${e(row.level)}</span></td><td>${fmt(row.metric)}</td><td>${fmt(row.alerts)}</td><td>${e(row.status)}</td></tr>`).join(''):'<tr><td colspan="7" class="dash-empty">暂无匹配数据；可重置筛选条件或导入本地数据</td></tr>';
      root.querySelector('[data-dash-total]').textContent=`共 ${rows.length} 条记录`;
      root.querySelector('[data-dash-range]').textContent=rows.length?`显示 ${first+1}–${Math.min(first+state.size,rows.length)} / ${rows.length}`:'显示 0 条';
      root.querySelector('[data-dash-page]').textContent=`${state.page} / ${pages} 页`;
      root.querySelector('[data-action="dash-prev"]').disabled=state.page<=1;
      root.querySelector('[data-action="dash-next"]').disabled=state.page>=pages;
    }
    const apply=()=>{state.active=Object.fromEntries(Object.entries(controls).map(([key,el])=>[key,el.value.trim()]));state.page=1;render();};
    const reset=()=>{Object.values(controls).forEach(el=>el.value='');state.active={};state.page=1;render();};
    const exportData=()=>UI.download(`${dataset}.json`,{version:1,datasets:{[dataset]:{records:state.rows}}});
    const downloadCsv=()=>{
      const keys=['id','name','org','period','level','metric','balance','rate','count','high','alerts','status'];
      const quote=value=>{const raw=String(value??'');const guarded=/^[\s]*[=+@\-\t\r]/.test(raw)?"'"+raw:raw;return '"'+guarded.replace(/"/g,'""')+'"';};
      const csv='\uFEFF'+keys.map(quote).join(',')+'\r\n'+scoped().map(row=>keys.map(key=>quote(row[key])).join(',')).join('\r\n');
      const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=`${dataset}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    };
    const upload=root.querySelector('[data-dash-upload]');
    upload.addEventListener('change',async()=>{
      if(!upload.files[0])return;
      let saved=false;
      try {
        if(upload.files[0].size>3_000_000)throw new Error('导入文件超过 3MB');
        const incoming=JSON.parse(await upload.files[0].text());
        if(incoming.version!==1 || !incoming.datasets?.[dataset])throw new Error(`需要 version=1 且包含 datasets.${dataset}`);
        const rows=safeRows(incoming.datasets[dataset].records);
        if(!UI.write(`records:${dataset}`,rows))throw new Error('无法写入本地数据，原数据和输入已保留');
        state.rows=rows;UI.records=rows;UI.data.records=rows;UI.bundle.datasets[dataset]={records:rows};
        setOptions();reset();saved=true;UI.message?.(`成功导入 ${rows.length} 条演示记录`);
      }catch(error){UI.message?.('导入失败：'+error.message,'warning');}finally{if(saved)upload.value='';}
    });
    UI.on('dash-query',apply);UI.on('dash-reset',reset);
    UI.on('dash-next',()=>{state.page++;render();});UI.on('dash-prev',()=>{state.page=Math.max(1,state.page-1);render();});
    UI.on('dash-export',exportData);UI.on('dash-csv',downloadCsv);UI.on('dash-import',()=>upload.click());
    controls.search.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();apply();}});
    setOptions();render();
  });
})(window.DeliveryUI);
