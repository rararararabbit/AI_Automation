/* 当前模板实验室移动列表的查询控件。 */
(function () {
  const UI = window.MobileUI;
  const checkedIcon = '<svg width="19" height="19" viewBox="0 0 19 19" fill="none" xmlns="http://www.w3.org/2000/svg"><path fill="var(--color-bg-selector-selected)" d="M9 0C13.9705 0 18 4.02951 18 9C18 13.9705 13.9705 18 9 18C4.02951 18 0 13.9705 0 9C0 4.02951 4.02951 0 9 0ZM9 4.99998C7.93913 4.99998 6.92171 5.42141 6.17156 6.17156C5.42141 6.92171 4.99998 7.93913 4.99998 9C4.99998 10.0609 5.42141 11.0783 6.17156 11.8284C6.92171 12.5786 7.93913 13 9 13C10.0609 13 11.0783 12.5786 11.8284 11.8284C12.5786 11.0783 13 10.0609 13 9C13 7.93913 12.5786 6.92171 11.8284 6.17156C11.0783 5.42141 10.0609 4.99998 9 4.99998Z"></path></svg>';

  UI.mountListQueries = function (root, state, onChange) {
    const production=document.body.dataset.productionMode==='reviewed-production';
    const labels=Object.fromEntries(Array.from(document.querySelector('template[data-query-fields]')?.content.children||[]).map(node=>[node.dataset.role,node.textContent]));
    const statusChoices=production?Array.from(document.querySelector('template[data-query-statuses]')?.content.children||[]).map(node=>[node.dataset.value,node.textContent]):window.MobileListQuery.statuses.map(value=>[value,value]);
    const statusOptions=[['all','全部'],...statusChoices];
    const sortOptions=production?[...(labels.billDate?[['billDateDesc',labels.billDate+'降序'],['billDateAsc',labels.billDate+'升序']]:[]),['billNoAsc',(labels.billNo||'编号')+'升序'],...(labels.customer?[['customerAsc',labels.customer+'升序']]:[])]:[['billDateDesc','单据时间降序'],['billDateAsc','单据时间升序'],['billNoAsc','编码升序'],['customerAsc','客户升序']];
    if(production){state.sortKey=sortOptions[0][0];root.querySelector('[data-list-dropdown="sort"] .mt-dropdown-item-title-text').textContent=sortOptions[0][1];root.querySelector('[data-list-dropdown="status"]').hidden=!labels.billStatus;root.querySelector('[data-list-dropdown="timeRange"]').hidden=!labels.billDate;}
    let popup = null, active = '';
    const header = key => root.querySelector(`[data-list-dropdown="${key}"]`);
    const close = () => {
      if (popup) UI.Layer.close(popup);
      root.querySelector('.standard-list-card__query-dropdown').classList.remove('mt-dropdown-open');
      header(active)?.classList.remove('mt-dropdown-item-active');
      header(active)?.querySelector('.mt-dropdown-item-title-arrow').classList.remove('mt-dropdown-item-title-arrow-active');
      popup = null; active = '';
    };
    const radioMenu = key => {
      if (active === key) { close(); return; }
      close(); active = key;
      root.querySelector('.standard-list-card__query-dropdown').classList.add('mt-dropdown-open');
      const options = key === 'sort' ? sortOptions : statusOptions;
      const field = key === 'sort' ? 'sortKey' : 'statusFilter';
      const node = document.createElement('div'); popup = node;
      node.className = 'mt-popup mt-dropdown-popup'; node.setAttribute('role','tooltip');
      node.style.touchAction = 'none';
      node.style.top = root.querySelector('.standard-list-card__query-dropdown').getBoundingClientRect().bottom + 'px';
      node.onMaskClose = close;
      node.innerHTML = '<div class="mt-popup-body mt-dropdown-popup-body mt-popup-body-position-top" style="pointer-events:unset;transform:translate(0px,0%)"><div class="mt-popup-title" style="display:none"></div><div><div class="mt-dropdown-item-content"><div class="standard-list-card__dropdown-panel"><div class="mt-space mt-space-block mt-space-vertical" style="--gap-vertical:0"></div></div></div></div></div>';
      const choices = node.querySelector('.mt-space');
      const paint = () => {
        if (!choices.children.length) choices.innerHTML = options.map(([value,text])=>`<div class="mt-space-item"><label class="mt-radio mt-radio-block standard-list-card__dropdown-option"><input type="radio" value="${UI.escape(value)}"><div class="mt-radio-icon"></div><div class="mt-radio-content">${UI.escape(text)}</div></label></div>`).join('');
        choices.querySelectorAll('label').forEach((label,index)=>{
          const selected=state[field]===options[index][0];
          label.classList.toggle('mt-radio-checked',selected);
          label.querySelector('input').checked=selected;
          label.querySelector('.mt-radio-icon').innerHTML=selected?checkedIcon:'';
        });
      };
      choices.addEventListener('change',event=>{
        if (!event.target.matches('input[type=radio]')) return;
        state[field] = event.target.value;
        header(key).querySelector('.mt-dropdown-item-title-text').textContent = options.find(option=>option[0]===state[field])[1];
        header(key).classList.toggle('mt-dropdown-item-highlight',key==='sort'||state.statusFilter!=='all');
        paint(); onChange();
      });
      paint(); header(key).classList.add('mt-dropdown-item-active');
      header(key).querySelector('.mt-dropdown-item-title-arrow').classList.add('mt-dropdown-item-title-arrow-active');
      UI.Layer.push(node);
      node.querySelector('[data-layer-mask]').classList.add('mt-dropdown-popup-mask');
    };
    for (const key of ['sort','status']) header(key).addEventListener('click',()=>radioMenu(key));
    let timeKey = 'all', timeTitle = '全部时间';
    const dateText = value => String(value).slice(0,10);
    const format = date => {
      const pad=value=>String(value).padStart(2,'0');
      return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
    };
    const ranges = () => {
      const now = new Date(document.body.dataset.clock || Date.now());
      const start = new Date(now), end = new Date(now); start.setHours(0,0,0,0); end.setHours(23,59,59,999);
      const monthStart = new Date(start); monthStart.setDate(1);
      const monthEnd = new Date(end); monthEnd.setMonth(monthEnd.getMonth()+1,0);
      const ago = days => {const value=new Date(start);value.setDate(value.getDate()-days);return value;};
      return [['all','全部时间',window.MobileListQuery.allDates()],['currentMonth','本月',[format(monthStart),format(monthEnd)]],['last7d','近7天',[format(ago(6)),format(end)]],['last30d','近30天',[format(ago(29)),format(end)]]];
    };
    const updateTimeTitle = () => {
      header('timeRange').querySelector('.mt-dropdown-item-title-text').textContent=timeTitle;
      header('timeRange').classList.toggle('mt-dropdown-item-highlight',timeTitle!=='全部时间');
    };
    header('timeRange').addEventListener('click',()=>{
      if(active==='timeRange'){close();return;}
      close();active='timeRange';
      root.querySelector('.standard-list-card__query-dropdown').classList.add('mt-dropdown-open');
      const node=document.createElement('div');popup=node;node.className='mt-popup mt-dropdown-popup';node.setAttribute('role','tooltip');node.style.touchAction='none';
      node.style.top=root.querySelector('.standard-list-card__query-dropdown').getBoundingClientRect().bottom+'px';node.onMaskClose=close;
      node.innerHTML='<div class="mt-popup-body mt-dropdown-popup-body mt-popup-body-position-top" style="pointer-events:unset;transform:translate(0px,0%)"><div class="mt-popup-title" style="display:none"></div><div><div class="mt-dropdown-item-content"><div class="standard-list-card__dropdown-panel standard-list-card__time-options-panel"><div class="mt-time-range-options standard-list-card__time-options"></div></div></div></div></div>';
      const content=node.querySelector('.mt-time-range-options');
      const paintTime=()=>{
        const box='width:2.96rem;height:0.56rem;background:var(--mui-color-border);border-radius:0.08rem;display:flex;align-items:center;justify-content:center;font-weight:400;font-size:0.26rem;color:var(--mui-color-title-text);text-wrap:nowrap';
        content.innerHTML=`<div class="mt-time-range-options-ranges-wrapper"><div class="mt-time-range-options-tags mt-radio-control mt-radio-control-tag-wrapper"><div class="mt-radio-control-items">${ranges().map(([key,label])=>`<div class="mt-radio-control-tag${timeKey===key?' mt-radio-control-tag-active':''}" title="${label}" data-time-key="${key}"><div class="mt-radio-control-tag-text">${label}</div></div>`).join('')}</div></div></div><div class="mt-time-range-picker"><div style="position:relative"><div class="mt-time-range-picker-input mt-input"><div class="mt-input-wrap-no-tips"><div class="mt-input-content"><input type="text" class="mt-input-box" value=""><div class="mt-input-clear-box" style="display:none"></div></div></div></div><div class="mt-time-range-picker-input-inner" data-time-range style="position:absolute;top:0;left:0;display:flex;align-items:center;width:100%;height:100%;justify-content:center;gap:0.38rem;cursor:pointer;box-sizing:border-box"><span style="${box}">${UI.escape(dateText(state.timeRangeValue[0]))}</span><span class="mt-time-range-picker-connector" style="color:var(--mui-color-weak)">-</span><span style="${box}">${UI.escape(dateText(state.timeRangeValue[1]))}</span></div></div></div>`;
      };
      content.addEventListener('click',event=>{
        const tag=event.target.closest('[data-time-key]');
        if(tag){const option=ranges().find(item=>item[0]===tag.dataset.timeKey);if(timeKey===option[0]){timeKey='';timeTitle='自定义';}else{[timeKey,timeTitle,state.timeRangeValue]=option;}updateTimeTitle();paintTime();onChange();}
        if(event.target.closest('[data-time-range]')) UI.datePicker({title:'日期时间范围',range:state.timeRangeValue,withTime:false,onClear(){timeKey='';timeTitle='自定义';updateTimeTitle();paintTime();onChange();},onConfirm(value){state.timeRangeValue=value.map((date,index)=>date.length===10?date+(index?' 23:59:59':' 00:00:00'):date);const match=ranges().find(item=>item[2].every((date,index)=>date===state.timeRangeValue[index]));timeKey=match?.[0]||'';timeTitle=match?.[1]||'自定义';updateTimeTitle();paintTime();onChange();}});
      });
      paintTime();header('timeRange').classList.add('mt-dropdown-item-active');header('timeRange').querySelector('.mt-dropdown-item-title-arrow').classList.add('mt-dropdown-item-title-arrow-active');UI.Layer.push(node);node.querySelector('[data-layer-mask]').classList.add('mt-dropdown-popup-mask');
    });

    root.querySelector('[data-list-advanced]').addEventListener('click',()=>{
      close();let draft={...state.advancedFilters};
      const node=document.createElement('div');node.className='mt-popup standard-list-card__advanced-popup';node.setAttribute('role','tooltip');node.style.touchAction='none';
      const row=(label,html,extra='')=>`<div class="mt-form-item-list-wrapper" style="position:relative"><div class="mt-list-item mt-form-item mt-form-item-horizontal mt-form-item mt-form-item-horizontal ${extra}"><div class="mt-list-item-content"><div class="mt-list-item-content-prefix"><label class="mt-form-item-label">${label}</label></div><div class="mt-list-item-content-main"><div class="mt-form-item-child mt-form-item-child-position-normal"><div class="mt-form-item-child-inner">${html}</div></div></div></div></div></div>`;
      const input=(key,date=false)=>`${date?`<div class="mt-date-time-picker" data-filter-date="${key}"><div class="mt-date-time-picker">`:''}<div class="mt-input${date?' mt-date-time-picker-input mt-input-wrapper-readonly':''}"><div class="mt-input-wrap-no-tips"><div class="mt-input-content"><input type="text" class="mt-input-box" data-filter="${key}" placeholder="${date?'请选择日期':'请输入'}" value="${UI.escape(draft[key])}"${date?' readonly':''}><div class="mt-input-clear-box" data-filter-clear="${key}" style="display:none"><svg viewBox="0 0 1024 1024" fill="currentColor" style="width:0.36rem;height:0.36rem"><use href="#icon-arcclose-circle-Fill"></use></svg></div>${date?'<div class="mt-input-suffix mt-input-suffix-readonly"><svg width="0.32rem" height="0.32rem" viewBox="0 0 1024 1024" fill="currentColor" style="width:0.44rem;height:0.44rem"><use href="#icon-arccalendar"></use></svg></div>':''}</div></div></div>${date?'</div></div>':''}`;
      const textFields=[['billNo','编码'],['customer','客户'],['tradeType','交易类型'],['shippingStatus','发货状态'],['materialCode','物料编码'],['materialName','物料名称']].filter(([key])=>!production||labels[key]).map(([key,label])=>[key,production?UI.escape(labels[key]):label]);
      const paint=()=>{
        const mask=node.querySelector(':scope > [data-layer-mask]');
        node.innerHTML=`<div class="mt-popup-body standard-list-card__advanced-body mt-popup-body-position-bottom" style="height:90vh;pointer-events:unset;transform:translate(0px,0%)"><a class="mt-popup-close-icon mt-plain-anchor" data-advanced-close><svg width="0.44rem" height="0.44rem" fill="currentColor" viewBox="0 0 1024 1024"><use href="#icon-arcclose"></use></svg></a><div class="mt-popup-title" style="display:flex">高级筛选</div><div class="standard-list-card__advanced"><div class="standard-list-card__advanced-content"><form class="mt-form standard-list-card__advanced-form"><div class="mt-list mt-list-default" style="--border-top:unset;--border-bottom:unset"><div class="mt-list-body"><div class="mt-list-body-inner">${textFields.map(([key,label])=>row(label,input(key))).join('')}${production&&!labels.billStatus?'':row(production?UI.escape(labels.billStatus):'单据状态',`<div class="mt-selector" role="listbox" style="--flex:auto;--item-width:1.44rem"><div class="mt-grid" style="--columns:2">${statusChoices.map(([status,statusLabel])=>`<div class="mt-selector-item${draft.status===status?' mt-selector-item-active':''}" role="option" aria-selected="${draft.status===status}" data-filter-status="${UI.escape(status)}"><div class="mt-selector-item-label"> ${UI.escape(statusLabel)}</div>${draft.status===status?'<div class="mt-selector-check-mark-wrapper"><svg width="17px" height="13px" viewBox="0 0 17 13" version="1.1" xmlns="http://www.w3.org/2000/svg"><g stroke="none" stroke-width="1" fill="none" fill-rule="evenodd" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(-2832.000000, -1103.000000)" stroke="var(--mui-selector-color-icon-mark-group-selector-selected)" stroke-width="3"><g transform="translate(2610.000000, 955.000000)"><g transform="translate(24.000000, 91.000000)"><g transform="translate(179.177408, 36.687816)"><polyline points="34.2767388 22 24.797043 31.4796958 21 27.6826527"></polyline></g></g></g></g></g></svg></div>':''}</div>`).join('')}</div></div>`,'standard-list-card__selector-item')}${production&&!labels.billDate?'':row(production?UI.escape(labels.billDate)+'起':'开始日期',input('startDate',true))+row(production?UI.escape(labels.billDate)+'止':'结束日期',input('endDate',true))}</div></div></div></form></div><div class="standard-list-card__advanced-footer">${[['cancel','取消'],['reset','重置'],['confirm','确定']].map(([key,text])=>`<button class="mt-button mt-button-middle mt-button-${key==='confirm'?'primary':'default'}" data-advanced-action="${key}"><span>${text}</span></button>`).join('')}</div></div></div>`;
        if(mask)node.prepend(mask);else UI.Layer.mask(node);
        UI.inlineIcons(node);
      };
      node.addEventListener('submit',event=>event.preventDefault());
      node.addEventListener('focusin',event=>{const key=event.target.dataset.filter;if(key&&!event.target.readOnly)node.querySelector(`[data-filter-clear="${key}"]`).style.display=draft[key]?'':'none';});
      node.addEventListener('focusout',event=>{const key=event.target.dataset.filter;if(key)node.querySelector(`[data-filter-clear="${key}"]`).style.display='none';});
      node.addEventListener('mousedown',event=>{if(event.target.closest('[data-filter-clear]'))event.preventDefault();});
      node.addEventListener('input',event=>{const key=event.target.dataset.filter;if(key){draft[key]=event.target.value;node.querySelector(`[data-filter-clear="${key}"]`).style.display=draft[key]?'':'none';}});
      const updateHighlight=()=>root.querySelector('[data-list-advanced]').classList.toggle('standard-list-card__advanced-trigger--active',Object.values(state.advancedFilters).some(Boolean));
      node.addEventListener('click',event=>{
        const target=event.target.closest('[data-advanced-close],[data-advanced-action],[data-filter-clear],[data-filter-status],[data-filter-date]');if(!target)return;
        if(target.hasAttribute('data-advanced-close')||target.dataset.advancedAction==='cancel')UI.Layer.close(node);
        if(target.dataset.advancedAction==='reset'){draft=window.MobileListQuery.emptyAdvanced();state.advancedFilters={...draft};paint();updateHighlight();onChange();}
        if(target.dataset.advancedAction==='confirm'){state.advancedFilters={...draft};updateHighlight();onChange();UI.Layer.close(node);}
        if(target.dataset.filterClear){const key=target.dataset.filterClear;draft[key]='';const field=node.querySelector(`[data-filter="${key}"]`);field.value='';target.style.display='none';field.focus();}
        if(target.dataset.filterStatus){draft.status=draft.status===target.dataset.filterStatus?'':target.dataset.filterStatus;paint();}
        if(target.hasAttribute('data-filter-date')){const key=target.dataset.filterDate;UI.datePicker({container:target.querySelector('.mt-date-time-picker'),title:key==='startDate'?'开始日期':'结束日期',withTime:false,value:draft[key],onConfirm(value){draft[key]=value;paint();}});}
      });
      paint();UI.Layer.push(node);
    });
  };
})();
