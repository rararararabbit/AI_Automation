(function(UI){
  const e=UI.escape;
  const apply=root=>{if(root.dataset.dateDraft==='true'){root.querySelectorAll('input').forEach(input=>input.value=input.value.replaceAll('-','/'));root.onDraftChange?.();}else{if(UI.model.businessProduction)return;const scheme=UI.model.businessProduction?UI.getSchemes?.().find(item=>item.id===(UI.activeScheme||'default')):null;if(scheme?.autoQuery===false)return;UI.search.apply(root.closest('form'));}};
  const icon=name=>`<i class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs[name]};</i>`;
  const make=(year,month,day=1)=>{const d=new Date(0);d.setFullYear(year,month,day);d.setHours(0,0,0,0);return d;};
  const iso=date=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
  const add=(date,days)=>make(date.getFullYear(),date.getMonth(),date.getDate()+days);
  const parse=value=>{
    const text=String(value||'').trim();if(!text)return null;
    const match=text.match(/^(\d{4})[-/]?(\d{2})[-/]?(\d{2})$/)||text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if(!match)return null;const [year,month,day]=match.slice(1).map(Number),date=make(year,month-1,day);
    return year>=1&&year<=9999&&date.getFullYear()===year&&date.getMonth()===month-1&&date.getDate()===day?date:null;
  };
  function preset(key,now=new Date()){
    const today=make(now.getFullYear(),now.getMonth(),now.getDate());let from=today,to=today;
    if(key==='tomorrow')from=to=add(today,1);
    else if(key==='yesterday')from=to=add(today,-1);
    else if(key==='beforeYesterday')from=to=add(today,-2);
    else if(/^last\d+Days$/.test(key))from=add(today,-Number(key.match(/\d+/)[0])+1);
    else if(key==='toPast')return['',iso(today)];
    else if(key==='toFuture')return[iso(today),''];
    else if(/Week$/.test(key)){const shift=key.startsWith('last')?-7:key.startsWith('next')?7:0;from=add(today,-((today.getDay()+6)%7)+shift);to=add(from,6);}
    else if(/Month$/.test(key)){const shift=key.startsWith('last')?-1:key.startsWith('next')?1:0;from=make(today.getFullYear(),today.getMonth()+shift,1);to=make(from.getFullYear(),from.getMonth()+1,0);}
    else if(/Quarter$/.test(key)){const shift=key.startsWith('last')?-3:key.startsWith('next')?3:0;from=make(today.getFullYear(),Math.floor(today.getMonth()/3)*3+shift,1);to=make(from.getFullYear(),from.getMonth()+3,0);}
    else if(/Year$/.test(key)){const shift=key.startsWith('last')?-1:key.startsWith('next')?1:0;from=make(today.getFullYear()+shift,0,1);to=make(from.getFullYear(),11,31);}
    else if(key!=='today')throw new Error(`Unsupported date preset: ${key}`);
    return[iso(from),iso(to)];
  }
  UI.dates={make,iso,parse,preset};
  UI.refreshDateRange=root=>{
    const from=root.querySelector('[name$=":from"]'),to=root.querySelector('[name$=":to"]');
    root.classList.toggle('bip-date-has-value',Boolean(from?.value||to?.value));
  };
  UI.register('date-range',root=>{
    const inputs=[...root.querySelectorAll('input')];
    const clear=document.createElement('button');clear.type='button';clear.className='bip-date-clear';clear.dataset.action='date-clear';clear.setAttribute('aria-label','清空日期');clear.innerHTML=icon('date-clear');root.append(clear);
    inputs.forEach(input=>{
      input.addEventListener('click',()=>UI.openDateRange(root,input.name.endsWith(':to')?'end':'start'));
      input.addEventListener('focus',()=>{input._lastDateValue=input.value;});
      input.addEventListener('change',()=>{
        const date=parse(input.value);
        if(input.value&&!date){if(UI.model.businessProduction){UI.refreshDateRange(root);apply(root);return;}input.value=input._lastDateValue||'';UI.message('请输入有效日期，格式为 YYYY-MM-DD','warning');return;}
        input.value=date?iso(date):'';UI.refreshDateRange(root);apply(root);
      });
      input.addEventListener('keydown',event=>{if(event.key==='ArrowDown'){event.preventDefault();UI.openDateRange(root,input.name.endsWith(':to')?'end':'start');}});
    });
    UI.refreshDateRange(root);
  });
  UI.on('date-clear',target=>{const root=target.closest('[data-ui="date-range"]');root.querySelectorAll('input').forEach(input=>input.value='');root.datePopup?.close();UI.refreshDateRange(root);apply(root);});
  UI.openDateRange=(root,phase='start')=>{
    if(root.datePopup?.matches(':popover-open'))return;
    const inputs=[root.querySelector('[name$=":from"]'),root.querySelector('[name$=":to"]')];
    const today=make(new Date().getFullYear(),new Date().getMonth(),new Date().getDate());
    const first=parse(inputs[0].value)||today,second=parse(inputs[1].value)||make(first.getFullYear(),first.getMonth()+1,1);
    const state={views:[make(first.getFullYear(),first.getMonth()),make(second.getFullYear(),second.getMonth())],from:inputs[0].value,to:inputs[1].value,phase,header:null,hover:''};
    const content=document.createElement('div');content.className='bip-calendar';
    const pop=UI.popover(root,content,{width:563,placement:'bottomLeft',label:'选择日期范围',restore:()=>{root.datePopup=null;root.classList.remove('bip-date-open');inputs[state.phase==='end'?1:0].focus();}});
    root.datePopup=pop;pop.classList.add('bip-date-popover');root.classList.add('bip-date-open');pop.state=state;
    const commit=()=>{inputs[0].value=state.from;inputs[1].value=state.to;UI.refreshDateRange(root);apply(root);};
    const decorate=()=>{
      const end=state.hover&&state.phase==='end'?state.hover:state.to;
      let from=state.from,to=end;if(from&&to&&from>to)[from,to]=[to,from];
      content.querySelectorAll('[data-date]').forEach(cell=>{const value=cell.dataset.date;cell.classList.toggle('bip-date-start',value===state.from);cell.classList.toggle('bip-date-end',Boolean(state.to)&&value===state.to);cell.classList.toggle('bip-date-between',Boolean(from&&to&&value>from&&value<to));});
    };
    const render=()=>{
      content.innerHTML=`<div class="bip-calendar-panels">${state.views.map((view,index)=>{
        const year=view.getFullYear(),month=view.getMonth();const start=add(make(year,month),-((make(year,month).getDay()+6)%7));
        const nav=(key,title,delta)=>`<button type="button" class="bip-calendar-nav" data-action="date-nav" data-panel="${index}" data-delta="${delta}" aria-label="${index?'右':'左'}日历${title}">${icon(key)}</button>`;
        return `<section class="bip-calendar-month"><header class="bip-calendar-header">${nav('date-year-prev','上一年',-12)}${nav('arrow-left','上个月',-1)}<button class="bip-calendar-caption" data-action="date-header" data-panel="${index}" aria-label="选择${index?'右':'左'}日历年月"><span class="bip-calendar-year-month"><span>${year}年</span><span>${month+1}月</span></span><span class="bip-calendar-caption-caret">${icon('date-caret')}</span></button>${nav('arrow-right','下个月',1)}${nav('date-year-next','下一年',12)}<button class="bip-calendar-today" data-action="date-today" data-panel="${index}" aria-label="${index?'右':'左'}日历回到今天">${icon('find')}</button></header><div class="bip-calendar-body"><table class="bip-calendar-grid" role="grid" aria-label="${year}年${month+1}月"><thead><tr>${['一','二','三','四','五','六','日'].map(day=>`<th scope="col">${day}</th>`).join('')}</tr></thead><tbody>${Array.from({length:6},(_,week)=>`<tr>${Array.from({length:7},(_,day)=>{const date=add(start,week*7+day),value=iso(date);return `<td role="gridcell" tabindex="${value===iso(today)?0:-1}" aria-label="${value}" data-action="date-pick" data-keydown="date-key" data-date="${value}" data-panel="${index}" class="${date.getMonth()!==month?'bip-date-outside ':''}${value===iso(today)?'bip-date-today':''}"><div>${date.getDate()}</div></td>`;}).join('')}</tr>`).join('')}</tbody></table></div></section>`;
      }).join('')}</div><ul class="bip-calendar-presets">${(UI.model.datePresets||[]).map(item=>`<li><button data-action="date-preset" data-key="${e(item.key)}">${e(item.label)}</button></li>`).join('')}</ul>`;
      decorate();
    };
    pop.render=render;
    pop.pick=(value,index)=>{
      state.hover='';
      if(state.phase==='start'){state.from=value;if(state.to&&state.to<value&&(!UI.model.businessProduction||parse(state.to)))state.to='';state.phase='end';const date=parse(value);state.views[index]=make(date.getFullYear(),date.getMonth());commit();render();}
      else{state.to=value;if(state.from&&state.to<state.from&&(!UI.model.businessProduction||parse(state.from)))[state.from,state.to]=[state.to,state.from];commit();pop.close();}
    };
    pop.preset=key=>{[state.from,state.to]=UI.model.datePresets.find(item=>item.key===key)?.range||preset(key,today);commit();pop.close();};
    pop.header=index=>{
      if(state.header===index){content.querySelector('.bip-calendar-month-menu')?.remove();content.querySelector('.bip-calendar-dim')?.remove();content.querySelectorAll('.bip-calendar-caption').forEach(n=>n.setAttribute('aria-expanded','false'));state.header=null;delete root.dataset.headerInput;return;}
      content.querySelector('.bip-calendar-month-menu')?.remove();content.querySelector('.bip-calendar-dim')?.remove();state.header=index;
      content.querySelectorAll('.bip-calendar-caption').forEach((n,i)=>n.setAttribute('aria-expanded',String(i===index)));root.dataset.headerInput=String(index);
      const view=state.views[index],year=view.getFullYear(),month=view.getMonth()+1;
      const dim=document.createElement('div');dim.className='bip-calendar-dim';dim.dataset.action='date-header-close';content.append(dim);
      const menu=document.createElement('div');menu.className='bip-calendar-month-menu';menu.style.left=`${index*281+34}px`;
      menu.innerHTML=`<div class="bip-calendar-years"><ul>${Array.from({length:401},(_,i)=>today.getFullYear()-200+i).filter(y=>y>0&&y<10000).map(y=>`<li><button data-action="date-set-year" data-year="${y}" aria-selected="${y===year}">${y}${y===year?' 年':''}</button></li>`).join('')}</ul></div><div class="bip-calendar-months"><ul>${Array.from({length:12},(_,i)=>`<li><button data-action="date-set-month" data-month="${i}" aria-selected="${i+1===month}">${i+1}${i+1===month?' 月':''}</button></li>`).join('')}</ul></div>`;
      content.append(menu);menu.querySelector('.bip-calendar-years').scrollTop=(year-(today.getFullYear()-200))*40-80;menu.querySelector('.bip-calendar-months').scrollTop=(month-1)*40-80;
    };
    pop.setYear=year=>{const index=state.header;state.views[index]=make(year,state.views[index].getMonth());state.header=null;render();pop.header(index);};
    pop.setMonth=month=>{state.views[state.header]=make(state.views[state.header].getFullYear(),month);state.header=null;delete root.dataset.headerInput;render();};
    pop.nav=(index,delta)=>{const date=state.views[index];state.views[index]=make(date.getFullYear(),date.getMonth()+delta);state.header=null;render();};
    pop.today=index=>{state.views[index]=make(today.getFullYear(),today.getMonth());state.header=null;render();};
    content.addEventListener('mouseover',event=>{const cell=event.target.closest('[data-date]');if(cell&&state.phase==='end'){state.hover=cell.dataset.date;decorate();}});
    content.addEventListener('mouseleave',()=>{state.hover='';decorate();});
    render();
    const box=pop.getBoundingClientRect(),bounds=root.getBoundingClientRect();
    pop.style.left=`${Math.floor(Math.max(8,Math.min(bounds.left,innerWidth-box.width-8)))}px`;
    pop.style.top=`${Math.floor(Math.max(8,Math.min(bounds.bottom+4,innerHeight-box.height-8)))}px`;
  };
  const owner=target=>target.closest('[data-ui="popover"]');
  UI.on('date-nav',target=>owner(target).nav(Number(target.dataset.panel),Number(target.dataset.delta)));
  UI.on('date-today',target=>owner(target).today(Number(target.dataset.panel)));
  UI.on('date-header',target=>owner(target).header(Number(target.dataset.panel)));
  UI.on('date-header-close',target=>{const pop=owner(target);pop.header(pop.state.header);});
  UI.on('date-set-year',target=>owner(target).setYear(Number(target.dataset.year)));
  UI.on('date-set-month',target=>owner(target).setMonth(Number(target.dataset.month)));
  UI.on('date-pick',target=>owner(target).pick(target.dataset.date,Number(target.dataset.panel)));
  UI.on('date-preset',target=>owner(target).preset(target.dataset.key));
  UI.on('date-key',(target,event)=>{
    if(event.key==='Enter'||event.key===' '){event.preventDefault();target.click();return;}
    const deltas={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};if(!(event.key in deltas))return;
    event.preventDefault();const date=add(parse(target.dataset.date),deltas[event.key]),value=iso(date),pop=owner(target),index=Number(target.dataset.panel);
    let next=pop.querySelector(`[data-panel="${index}"][data-date="${value}"]`);
    if(!next){pop.state.views[index]=make(date.getFullYear(),date.getMonth());pop.render();next=pop.querySelector(`[data-panel="${index}"][data-date="${value}"]`);}
    next?.focus();
  });
})(window.DeliveryUI);
