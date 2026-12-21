/* Behaviors for build-time static pages. No React, runtime schema, fetch or page renderer. */
(function () {
  'use strict';
  const UI = window.MobileUI, Records = window.MobileRecords;
  if (!UI || !Records) throw new Error('Mobile record runtime is missing');
  const ownValue = (object, key) => Object.prototype.hasOwnProperty.call(object, key) ? object[key] : undefined;
  const body = document.body;
  const production=body.dataset.productionMode==='reviewed-production';
  const allowedActions = new Set((body.dataset.allowedActions || '').split(',').filter(Boolean));
  const allowedModes = new Set((body.dataset.allowedModes || '').split(',').filter(Boolean));
  const adaptiveDetail=production&&new URLSearchParams(location.search).get('adaptiveDetail')==='1'&&window.parent!==window;
  const parentFields=(body.dataset.hierarchyParents||'').split(',').filter(Boolean);
  const lockedWrites=production && (body.dataset.attachmentLock==='true'||parentFields.length>0);
  const recordKey=body.dataset.recordKey || 'OrderNo';
  const fieldMap=Object.fromEntries(Array.from(document.querySelector('template[data-field-map]')?.content.children || []).map(item=>[item.dataset.role,item.dataset.key]));
  const mode = body.dataset.mobilePage;
  if (!mode) return;
  let saving = false, pendingLeave = false, pendingShell = null;
  function respondShell(decision) {
    if (!pendingShell) return;
    clearInterval(pendingShell.heartbeat);
    window.parent.postMessage({type:'mobile-shell-leave-response',requestId:pendingShell.requestId,decision}, '*');
    pendingShell = null;
  }
  function announcePage() {
    if(window.parent!==window)window.parent?.postMessage({type:'mobile-page-ready',key:body.dataset.mobileKey,title:document.querySelector('.mt-navbar-title-text')?.textContent||body.dataset.titleEdit,saveGuard:(lockedWrites||adaptiveDetail) && mode==='mobile-detail-edit'},'*');
  }
  window.addEventListener('pageshow',announcePage);
  window.addEventListener('message',event=>{
    if(event.source!==window.parent)return;
    if(event.data?.type==='mobile-shell-request-page')announcePage();
    if (event.data?.type==='mobile-shell-cancel-leave' && pendingShell?.requestId===event.data.requestId) {
      clearInterval(pendingShell.heartbeat);pendingShell.dialog?.close();pendingShell=null;
    }
    if (event.data?.type==='mobile-shell-request-leave' && (lockedWrites||adaptiveDetail)) {
      const acknowledge=()=>window.parent.postMessage({type:'mobile-shell-leave-ack',requestId:event.data.requestId}, '*');
      acknowledge();
      if (pendingShell?.requestId === event.data.requestId) return;
      if (pendingShell) {clearInterval(pendingShell.heartbeat);pendingShell.dialog?.close();}
      pendingShell = {requestId:event.data.requestId,heartbeat:setInterval(acknowledge,2000)};
      if (mode !== 'mobile-detail-edit') respondShell('proceed');
      else if (saving) { pendingLeave = false; UI.toast('正在保存，完成后切换', 'info'); }
      else if (!readOnly && inputSnapshot() !== cleanSnapshot) {
        let dialog;
        dialog = UI.dialog({content:'确定离开此页面吗？未保存的数据将丢失',closeOnMaskClick:false,actions:[[{text:'取消',onClick(){dialog.close();respondShell('cancel');}},{text:'确定',primary:true,onClick(){dialog.close();respondShell('proceed');}}]]});
        pendingShell.dialog=dialog;
      } else respondShell('proceed');
    }
    if(window.parent!==window && event.data?.type==='mobile-preview-theme' && ['light','dark'].includes(event.data.theme))UI.applyTheme(event.data.theme);
  });
  const seedRoot = document.querySelector('template[data-initial-records]');
  function readSeedObject(node) {
    const record = Object.create(null);
    Array.from(node.children).forEach(field => {
      if (field.hasAttribute('data-seed-collection')) {
        record[field.dataset.seedCollection]=Array.from(field.children).map(readSeedObject);
        return;
      }
      if (!field.hasAttribute('data-seed-key')) return;
      const key = field.dataset.seedKey;
      if (field.hasAttribute('data-array-empty')) { record[key] = []; return; }
      const value = field.dataset.valueType === 'null' ? null : field.dataset.valueType === 'number' ? Number(field.dataset.value) :
        field.dataset.valueType === 'boolean' ? field.dataset.value === 'true' : field.dataset.value;
      if (field.hasAttribute('data-array')) (record[key] ||= []).push(value);
      else record[key] = value;
    });
    return record;
  }
  const seed = Array.from(seedRoot.content.querySelectorAll('[data-seed-id]')).map(readSeedObject);
  const storageKey = `mobile-records:${body.dataset.mobileNamespace}`;
  const storage = body.dataset.recordStorage==='session' ? sessionStorage : localStorage;
  let initial = seed, storageSeen=false;
  function readStored(fallback) {
    const raw=storage.getItem(storageKey);
    if (raw===null) { if(storageSeen)throw new Error('已使用的本地记录被移除，请重新打开');return fallback; }
    const saved=Records.validate(JSON.parse(raw),recordKey);
    for(const key of parentFields)Records.validateHierarchy(saved,recordKey,key);
    storageSeen=true;return saved;
  }
  if (production) {
    try { initial=readStored(seed);body.dataset.recordReadState='ready'; }
    catch(error) {body.dataset.recordReadState='error';UI.dialog({title:'数据加载失败',content:error.message,actions:[{text:'重新加载',primary:true,onClick:()=>location.reload()}]});return;}
  } else {
    try { const saved = JSON.parse(storage.getItem(storageKey)); if (Array.isArray(saved)) initial = saved; } catch { /* Initial static data remains usable. */ }
  }
  const clock = () => body.dataset.clock ? new Date(body.dataset.clock) : new Date();
  const store = Records.create(initial, clock, recordKey, {production});
  function commit(action) {
    const transact = () => {
      const before = store.getAll();
      try {
        if(production)store.restore(readStored(before));
        const result = action();
        const next=store.getAll();
        for(const key of parentFields)Records.validateHierarchy(next,recordKey,key);
        storage.setItem(storageKey, JSON.stringify(next));
        if(production)storageSeen=true;
        return result;
      } catch (error) { store.restore(before); throw new Error(`无法保存本地数据：${error.message}`); }
    };
    if (!lockedWrites) return transact();
    if (!navigator.locks?.request) throw new Error('当前环境不支持安全的跨页面本地保存，输入已保留');
    return navigator.locks.request('bip-mobile:' + storageKey, {mode:'exclusive'}, transact);
  }
  const idOf = node => node.closest('[data-record-id]')?.dataset.recordId || '';
  const dashboardQuery=new URLSearchParams(location.search),dashboardOrigin=dashboardQuery.get('dashboard');
  const allowedDashboardFields=body.dataset.dashboardSources?JSON.parse(body.dataset.dashboardSources)[dashboardOrigin]:null;
  let factCriteria=null;
  if(dashboardOrigin&&Array.isArray(allowedDashboardFields)){
    try{
      const predicates=JSON.parse(dashboardQuery.get('criteria'));
      if(!Array.isArray(predicates)||!predicates.length||predicates.some(p=>!Array.isArray(p)||p.length!==2||!allowedDashboardFields.includes(p[0])||p[1]!==null&&!['string','number','boolean'].includes(typeof p[1])))throw Error();
      factCriteria=predicates;
    }catch{factCriteria=[];}
  }
  if(mode==='mobile-dashboard'){
    UI.mountDashboard({readRecords:()=>readStored(seed),allowedActions});
    return;
  }
  const returnMarker = `bip-mobile-return:${body.dataset.mobileNamespace || ''}`;
  const listTarget = (() => {
    const file = body.dataset.listPage || '';
    if (!/^[A-Za-z0-9_-]+\.html$/.test(file)) return null;
    const target = new URL(file, location.href);
    return target.pathname !== location.pathname ? target : null;
  })();
  let listContext=null;
  const navigate = (action, id) => {
    const destination = Records.route(action, id, body.dataset.detailPage);
    if(listContext?.open(action,id,destination))return;
    if (production && mode === 'mobile-list-card') {
      try { sessionStorage.setItem(returnMarker, JSON.stringify({ from: location.href, to: new URL(destination, location.href).href, historyLength: history.length, listKey: body.dataset.mobileKey })); } catch {}
    }
    window.location.href = destination;
  };
  const back = () => {
    if(adaptiveDetail){window.parent.postMessage({type:'mobile-adaptive-back'},location.protocol==='file:'?'*':location.origin);return;}
    if(listContext?.back())return;
    if(factCriteria){
      const target=new URL(dashboardOrigin+'.html',location.href);
      const from=document.referrer?new URL(document.referrer):null;
      if(from&&from.origin===target.origin&&(from.pathname===target.pathname||from.pathname===new URL('index.html',target).pathname)&&history.length>1)history.back();
      else location.assign(target.href);
      return;
    }
    if (production) {
      if (mode === 'mobile-list-card') { if (listTarget) window.location.href = listTarget.href; return; }
      if (listTarget) {
        let previous, source;
        try { previous = JSON.parse(sessionStorage.getItem(returnMarker)); if (previous) source = new URL(previous.from); } catch {}
        const sourceIsList = source?.pathname === listTarget.pathname || (source?.pathname === new URL('index.html', listTarget).pathname && previous?.listKey + '.html' === body.dataset.listPage);
        if (previous && previous.to === location.href && previous.historyLength + 1 === history.length && source?.origin === listTarget.origin && sourceIsList) {
          try { sessionStorage.removeItem(returnMarker); } catch {}
          history.back();
        } else window.location.href = listTarget.href;
        return;
      }
    }
    if (history.length > 1) history.back();
    else if (body.dataset.listPage) window.location.href = body.dataset.listPage;
  };
  function replaceDetailLocation(url) {
    const before=location.href;history.replaceState(null,'',url);
    try {const marker=JSON.parse(sessionStorage.getItem(returnMarker));if(marker?.to===before){marker.to=location.href;sessionStorage.setItem(returnMarker,JSON.stringify(marker));}} catch {}
  }
  let keyword = '';
  const nativeList = document.querySelector('[data-native-list-query]');
  const searchLabels = Object.create(null);
  if (production) document.querySelectorAll('template[data-label-options]').forEach(template => {
    searchLabels[template.dataset.labelOptions] = Array.from(template.content.children).map(option => ({value:option.dataset.optionValue, label:option.textContent}));
  });
  const listState = {production,searchText:'',statusFilter:'all',sortKey:'billDateDesc',
    timeRangeValue:window.MobileListQuery?.allDates(),advancedFilters:window.MobileListQuery?.emptyAdvanced()};
  function refreshList() {
    const root = document.querySelector('[data-record-list]');
    if (!root) return;
    const orgs = Array.from(document.querySelector('template[data-label-options="VenderName"]')?.content.children || []).map(option=>({value:option.dataset.optionValue,text:option.textContent}));
    let records = nativeList ? window.MobileListQuery.query((production?store.filter(keyword,body.dataset.searchFields.split(','),searchLabels):store.getAll()).map(record=>window.MobileListQuery.normalize(record,orgs,fieldMap,recordKey,production)),production?{...listState,searchText:''}:listState).map(view=>({...store.get(view.orderNo),...view,[recordKey]:view.orderNo})) : store.filter(keyword,(body.dataset.searchFields || `${recordKey},Remark,PurchaserPhone`).split(','),searchLabels);
    if(factCriteria)records=factCriteria.length?records.filter(row=>factCriteria.every(([k,v])=>store.get(row[recordKey])?.[k]===v)):[];
    if(listContext)records=listContext.filter(records);
    const parentIds=body.dataset.parentField?new Set(store.getAll().map(item=>item[body.dataset.parentField])):null;
    const existing = new Map(Array.from(root.querySelectorAll(':scope > [data-record-id]')).map(node => [node.dataset.recordId,node]));
    const prototype = document.querySelector('template[data-row-prototype]');
    root.querySelector('[data-empty-state]')?.remove();
    for (const record of records) {
      let node = existing.get(record[recordKey]);
      if (!node) { node = prototype.content.firstElementChild.cloneNode(true); node.dataset.recordId = record[recordKey]; }
      node.hidden = false;
      const title = node.querySelector('.mt-card-header-title');
      if (title) {const key=production?(nativeList?fieldMap.customer:body.dataset.displayTitle):null,raw=key?ownValue(store.get(record[recordKey]),key):undefined;const label=value=>searchLabels[key]?.find(option=>String(option.value)===String(value))?.label??value;title.textContent=raw!=null?(Array.isArray(raw)?raw.map(label).join('、'):label(raw)):nativeList?record.customer:ownValue(record,body.dataset.displayTitle)??record[recordKey];}
      node.querySelectorAll('[data-display-field]').forEach(field => {
        const key = field.dataset.displayField;
        const original = production && (field.hasAttribute('data-display-boolean')||field.hasAttribute('data-display-document-control')) ? store.get(record[recordKey]) : null;
        const value = original ? ownValue(original, key) : ownValue(record, key);
        const options = Array.from(document.querySelector(`template[data-label-options="${key}"]`)?.content.children || []);
        const label=value=>options.find(option=>option.dataset.optionValue===String(value))?.textContent??value??'--';
        const displayed=field.hasAttribute('data-display-boolean')&&typeof value==='boolean'?(value?'是':'否'):Array.isArray(value)?value.map(label).join(field.hasAttribute('data-display-temporal-range')?' – ':'、'):label(value);
        field.textContent = displayed + (field.dataset.displaySuffix || '');
      });
      const status = node.querySelector('.mt-card-header .mt-tag');
      if (status) {
        const value = nativeList ? record.billStatus : window.MobileListQuery.normalize(record,orgs,fieldMap,recordKey,production).billStatus;
        const tone = nativeList ? ({开立:'start',审批中:'warning',已驳回:'danger',已审核:'success',已取消:'invalid'})[value] : record.statusTone || ({开立:'start',审批中:'warning',已驳回:'danger',已审核:'success',已取消:'invalid'})[value] || 'warning';
        status.className = status.className.replace(/mt-tag-color-[\w-]+/, 'mt-tag-color-' + tone);
        status.querySelector('.mt-tag-text').textContent = value;
        status.dataset.voucherStatus = value;
      }
      listContext?.decorate(node,record,parentIds);
      root.appendChild(node);
      existing.delete(record[recordKey]);
    }
    existing.forEach(node => { node.hidden = true; });
    if (!records.length) {
      const empty = document.querySelector('template[data-empty-row]').content.firstElementChild.cloneNode(true);
      empty.dataset.emptyState = ''; root.appendChild(empty);
    }
    const count = root.querySelector('[data-list-count]'), more = root.querySelector('[data-list-no-more]');
    if (count) { count.replaceChildren(document.createTextNode('共计'), document.createTextNode(String(records.length)), document.createTextNode('条')); count.closest('.mt-list-item').hidden = !records.length; }
    if (more) { more.closest('.mt-list-item').hidden = !records.length; root.appendChild(more.closest('.mt-list-item')); }
  }
  UI.on('record-browse', node => { if (!production || allowedActions.has('browse')) navigate('browse', idOf(node)); });
  UI.on('record-edit', node => { if (!production || allowedActions.has('edit')) navigate('edit', idOf(node)); });
  UI.on('record-copy', node => { if ((!production || allowedActions.has('copy')) && store.copy(idOf(node))) navigate('copy', idOf(node)); });
  UI.on('record-create', () => { if (!production || allowedActions.has('create')) navigate('create', ''); });
  UI.on('record-delete', node => {
    if (production && !allowedActions.has('delete')) return;
    const id = idOf(node);
    const expected = lockedWrites ? store.get(id) : null;
    UI.confirm(production?'确定删除这条记录吗？':'确定删除这条标准示例单据吗？', () => {
      const result = commit(() => {
        if (lockedWrites && !Records.equal(store.get(id), expected)) throw new Error('记录已被其他页面修改或删除，请重新打开');
        return store.remove(id);
      });
      if (lockedWrites) return result.then(() => refreshList());
      refreshList();
    }, {confirmText:'删除'});
  });
  UI.on('record-navigate', node => { window.location.href = node.dataset.href; });
  if (mode === 'mobile-list-card') {
    if (production) {
      const original = document.querySelector('[data-action="record-back"]');
      if (original) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = original.className;
        button.append(...original.childNodes);
        button.setAttribute('aria-label', factCriteria ? '返回仪表板' : listTarget ? '返回上级页面' : '当前为入口页面，无上级页面');
        if (listTarget||factCriteria) button.dataset.action = 'record-back';
        else { button.hidden = true; button.disabled = true; button.title = '当前为入口页面，无上级页面'; }
        original.replaceWith(button);
      }
    }
    const search = document.querySelector('[data-ui="search"]');
    const searchChanged = event => { keyword = event.detail.value || ''; listState.searchText = keyword; refreshList(); };
    search?.addEventListener('search-submit', searchChanged);
    search?.addEventListener('search-input', searchChanged);
    for (const name of ['search-clear','search-cancel']) search?.addEventListener(name, () => { keyword = ''; listState.searchText = ''; refreshList(); });
    if (production) window.addEventListener('pageshow', event => {
      const input = search?.querySelector('input');
      if (input && input.value !== keyword) input.dispatchEvent(new Event('input', { bubbles: true }));
      if (!event.persisted) return;
      try {
        store.restore(readStored(store.getAll()));
        body.dataset.recordReadState='ready';
        refreshList();
      } catch (error) {
        body.dataset.recordReadState='error';
        const root=document.querySelector('[data-record-list]');if(root)root.hidden=true;
        UI.dialog({title:'数据加载失败',content:error.message,actions:[{text:'重新加载',primary:true,onClick:()=>location.reload()}]});
      }
    });
    UI.on('record-back', back);
    if (nativeList) UI.mountListQueries(nativeList,listState,refreshList);
    if(body.dataset.parentField||body.dataset.adaptive){
      listContext=UI.mountListContext({body,store,idKey:recordKey,state:listState,refresh:refreshList,setKeyword:value=>{keyword=value;}});
      listContext.restore();
    }else refreshList();
    return;
  }
  if (['mobile-detail-browse','mobile-detail-flow-browse'].includes(mode)) {
    const id = new URLSearchParams(location.search).get('orderNo') || seed[0]?.[recordKey];
    const record = store.get(id);
    if (!record) {
      document.querySelector('.browse-scroll').hidden = true;
      UI.dialog({title:'记录不存在',content:'当前单据已不存在，请返回列表重新打开。',actions:[{text:'关闭',primary:true}]});
    } else document.dispatchEvent(new CustomEvent('mobile-browse-ready', {detail:record}));
    return;
  }
  if (mode !== 'mobile-detail-edit') return;
  const form = document.querySelector('[data-record-form]');
  const fields = Array.from(form.querySelectorAll('[data-field]'));
  const configs=new Map(fields.map(field=>{const template=field.closest('[data-field-row]').querySelector('template[data-document-control]');return [field,template?JSON.parse(template.content.textContent):null];}));
  const arrayControl=field=>field.matches('[data-choice-selector],[data-choice-reference],[data-temporal-range]');
  const fieldDefaults = new Map(fields.map(field=>[field,arrayControl(field) ? JSON.parse(field.defaultValue || '[]') : field.type === 'checkbox' ? field.hasAttribute('checked') : field.defaultValue]));
  function readField(field){
    if(arrayControl(field))return JSON.parse(field.value||'[]');
    if(field.dataset.valueShape==='array')return field.value?[field.value]:[];
    if(field.type==='checkbox')return !!field.checked;
    if(field.type==='number'&&field.value)return Number(field.value);
    return field.dataset.dateMode==='day'?field.value.replaceAll('/','-'):field.value;
  }
  const params = new URLSearchParams(location.search);
  let readOnly = !!params.get('orderNo') && params.get('mode') !== 'edit';
  let orderNo = params.get('orderNo') || '';
  const copyFrom = params.get('copyFrom');
  let copyMode = params.get('mode') === 'copy';
  if (copyFrom) readOnly = false;
  if (production && !(params.get('orderNo') ? allowedModes.has('edit') : copyFrom ? allowedModes.has('copy') : allowedModes.has('create'))) readOnly = true;
  const data = copyFrom ? store.copy(copyFrom) : store.get(orderNo);
  let originalRecord=orderNo?store.get(orderNo):null;
  let fieldSourceStates={};
  try{const parsed=JSON.parse(data?.prototypeFieldState||'{}');if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))fieldSourceStates=parsed;}catch{}
  const referenceNodes=new Map([...configs].filter(([,config])=>config?.control==='reference').map(([field,config])=>[field,UI.createReferenceState({options:config.options,reference:config.reference||{},multiple:config.reference?.multiple??field.hasAttribute('data-choice-reference'),value:field.hasAttribute('data-choice-reference')?[]:''}).byKey]));
  const initialControlValues=new Map(fields.map(field=>[field,ownValue(data||{},field.dataset.field)??fieldDefaults.get(field)]));
  function controlError(field){
    const config=configs.get(field);if(!config)return null;
    try{
      const value=readField(field);
      if(config.control==='temporal')window.MobileDateTime.validate(value,config.temporal);
      if(config.control==='reference'&&config.reference){
        const many=config.reference.multiple===true;
        if(many?!Array.isArray(value):typeof value!=='string')throw Error('参照值形状不正确');
        const values=many?value:value===''?[]:[value],options=referenceNodes.get(field),original=initialControlValues.get(field),originalKeys=Array.isArray(original)?original:[original];
        if(new Set(values).size!==values.length||values.some(key=>typeof key!=='string'||!options.has(key)))throw Error('参照值包含未知或重复编码');
        if(values.some(key=>options.get(key).option.disabled&&!originalKeys.includes(key)))throw Error('不能新选禁选项');
        if(originalKeys.some(key=>options.get(key)?.option.disabled&&!values.includes(key)))throw Error('不能移除原有禁选项');
      }
    }catch(error){return error.message;}
    return null;
  }
  const backfillSources=[...configs].filter(([,config])=>config?.backfill?.length);
  function paintFieldSources(){
    for(const field of fields){
      const row=field.closest('[data-field-row]'),state=fieldSourceStates[field.dataset.field];
      row.querySelector('[data-field-source-hint]')?.remove();
      if(state?.kind!=='missing'&&!(state?.kind==='manual'&&Object.prototype.hasOwnProperty.call(state,'suggestion')))continue;
      const hint=document.createElement('span');hint.className='mobile-field-source-hint';hint.dataset.fieldSourceHint='';
      hint.textContent=state.kind==='missing'?'候选未配置此值，请补充':'已保留手改值';
      if(state.kind==='manual'&&!readOnly&&!field.disabled){const button=document.createElement('button');button.type='button';button.dataset.action='record-use-default';button.dataset.defaultField=field.dataset.field;button.textContent='采用新默认';hint.append(button);}
      row.append(hint);
    }
  }
  function markManual(field){
    if(!backfillSources.some(([,config])=>config.backfill.some(rule=>rule.to===field.dataset.field)))return;
    fieldSourceStates[field.dataset.field]={kind:'manual'};paintFieldSources();
  }
  function applyBackfill(field,value,previous){
    const config=configs.get(field);if(!config?.backfill?.length)return;
    const options=referenceNodes.get(field),option=options.get(String(value))?.option,prior=options.get(String(previous))?.option;
    for(const rule of config.backfill){
      const target=fields.find(item=>item.dataset.field===rule.to);if(!target)throw Error('回填目标不在当前单据范围');
      const found=!!option?.data&&Object.prototype.hasOwnProperty.call(option.data,rule.from),next=found?option.data[rule.from]:'';
      const current=readField(target),existing=fieldSourceStates[rule.to],priorHas=!!prior?.data&&Object.prototype.hasOwnProperty.call(prior.data,rule.from);
      const manual=existing?.kind==='manual'||(!existing&&current!==''&&current!=null&&(!priorHas||String(current)!==String(prior.data[rule.from])));
      const provenance={reference:field.dataset.field,option:option?String(option.value):'',source:config.optionSource?.label||'声明的候选数据',from:rule.from};
      if(manual&&rule.policy!=='always'&&!target.hasAttribute('data-always-disabled'))fieldSourceStates[rule.to]={kind:'manual',suggestion:next,suggestionMissing:!found,...provenance};
      else{updateField(target,next);fieldSourceStates[rule.to]={kind:found?'auto':'missing',...provenance};showValidation(target);}
    }
    paintFieldSources();
  }
  const collectionPanels=Array.from(document.querySelectorAll('[data-collection]'));
  const collectionValues=Object.create(null), collectionDefaults=Object.create(null);
  function paintCollection(panel) {
    const rows=collectionValues[panel.dataset.collection],prototype=panel.querySelector('template[data-collection-row-template]');
    const nodes=rows.map(row=>{
      const node=prototype.content.firstElementChild.cloneNode(true);
      node.dataset.collectionRow=String(ownValue(row,panel.dataset.rowKey));
      node.querySelectorAll('[data-collection-field]').forEach(field=>{const value=ownValue(row,field.dataset.collectionField);field.textContent=value==null || value===''?'--':value;});
      node.querySelectorAll('[data-collection-input]').forEach(input=>{const value=ownValue(row,input.dataset.collectionInput) ?? 0;input.value=input.dataset.precision?Number(value).toFixed(Number(input.dataset.precision)):value;});
      return node;
    });
    panel.querySelector('[data-collection-rows]').replaceChildren(...nodes);
    UI.inlineIcons(panel.querySelector('[data-collection-rows]'));UI.mount(panel.querySelector('[data-collection-rows]'));
    panel.querySelector('[data-collection-count]').textContent=String(rows.length);
    const batch=panel.querySelector('[data-collection-batch-select]');if(batch)batch.hidden=readOnly || !rows.length;
    panel.querySelector('[data-collection-empty]').hidden=rows.length>0 || !!panel.querySelector('.mobile-collection-tools');
    const total=panel.querySelector('[data-collection-total]');
    if(total){total.hidden=!rows.length;total.querySelector('[data-total-value]').textContent=rows.reduce((sum,row)=>sum+(Number(row[total.dataset.collectionTotal]) || 0),0).toFixed(Number(total.dataset.totalPrecision));}
  }
  collectionPanels.forEach(panel=>{
    const key=panel.dataset.collection;
    collectionDefaults[key]=Array.from(panel.querySelector('template[data-collection-initial]').content.children).map(readSeedObject);
    collectionValues[key]=JSON.parse(JSON.stringify(data && ownValue(data,key) || collectionDefaults[key]));
    paintCollection(panel);
    const change=event=>{
      const input=event.target.matches('[data-collection-input]')?event.target:event.target.querySelector('[data-collection-input]');
      if(!input || readOnly)return;
      const row=collectionValues[key].find(row=>String(row[panel.dataset.rowKey])===input.closest('[data-collection-row]').dataset.collectionRow);
      row[input.dataset.collectionInput]=Math.max(0,Number(input.value) || 0);input.value=input.dataset.precision?row[input.dataset.collectionInput].toFixed(Number(input.dataset.precision)):String(row[input.dataset.collectionInput]);
    };
    panel.addEventListener('stepper-change',change);panel.addEventListener('change',change);
  });
  UI.on('record-collection-add',button=>{
    if(readOnly)return;
    const panel=button.closest('[data-collection]'), key=panel.dataset.collection;
    const items=Array.from(panel.querySelector('template[data-material-options]').content.children).map(option=>({code:option.dataset.materialCode,name:option.dataset.materialName,spec:option.dataset.materialSpec,model:option.dataset.materialModel,image:option.dataset.materialImage,record:readSeedObject(option)}));
    if(!items.length){UI.toast('暂无物料数据','info');return;}
    const quantityKeys=Array.from(panel.querySelector('template[data-collection-fields]').content.querySelectorAll('[data-stepper-field]')).map(field=>field.dataset.key);
    UI.materialPicker({items,onConfirm:selected=>{if(readOnly)return;for(const item of selected)collectionValues[key].push({...item.record,[panel.dataset.rowKey]:crypto.randomUUID(),...Object.fromEntries(quantityKeys.map(key=>[key,item.quantity]))});paintCollection(panel);}});
  });
  for(const action of ['delete','copy','price'])UI.on('record-line-'+action,button=>{
    if(readOnly)return;
    const panel=button.closest('[data-collection]'), key=panel.dataset.collection;
    const id=button.closest('[data-collection-row]').dataset.collectionRow, row=collectionValues[key].find(row=>String(row[panel.dataset.rowKey])===id);
    if(action==='delete')UI.confirm('确定要删除吗?',()=>{collectionValues[key]=collectionValues[key].filter(row=>String(row[panel.dataset.rowKey])!==id);paintCollection(panel);});
    else if(action==='copy'){collectionValues[key].push({...row,[panel.dataset.rowKey]:crypto.randomUUID()});paintCollection(panel);}
    else {UI.emit(panel,'collection-price',{row:{...row}});UI.toast('静态预览尚未接入取价服务','info');}
  });
  const invalidField = field => !!controlError(field)||(field.dataset.required==='true'&&field.type!=='checkbox'&&(arrayControl(field)?!JSON.parse(field.value||'[]').length:!field.value))||(field.type==='number'&&field.value&&!Number.isFinite(Number(field.value)));
  function showValidation(field, invalid = invalidField(field)) {
    const row = field.closest('[data-field-row]');
    field.setAttribute('aria-invalid', String(!!invalid));
    row.querySelector('.mt-form-item').classList.toggle('mt-form-item-has-error', !!invalid);
    let error = row.querySelector('.mt-form-item-feedback-error');
    if (invalid && !error) {
      error = document.createElement('div');
      error.className = 'mt-form-item-feedback-error';
      error.textContent = controlError(field) || '请输入' + row.querySelector('label').textContent.replace('*', '');
      row.appendChild(error);
    }
    if (!invalid) error?.remove();
  }
  form.addEventListener('input', event => { if(fields.includes(event.target)&&!readOnly&&!event.target.disabled){markManual(event.target);showValidation(event.target);} });
  form.addEventListener('change',event=>{
    const field=event.target;
    if (fields.includes(field) && field.type==='checkbox' && !readOnly && !field.disabled) {field.value=String(!!field.checked);markManual(field);syncSwitch(field);showValidation(field);}
  });
  form.addEventListener('selector-change',event=>{
    const field=event.target.closest('[data-field-row]')?.querySelector('[data-choice-selector]');
    if (field && !readOnly && !field.disabled) {updateField(field,event.detail.value);markManual(field);showValidation(field);}
  });
  function updateField(field, value) {
    if(configs.get(field)?.control==='temporal'){
      const isRange=configs.get(field).temporal.range===true,selected=isRange?(Array.isArray(value)?value:JSON.parse(value||'[]')):value??'';
      field.value=isRange?JSON.stringify(selected):selected;
      const display=field.closest('[data-field-row]').querySelector('[data-temporal-display]');
      display.value=isRange?selected.join(' – '):selected;
      return;
    }
    if (field.hasAttribute('data-choice-reference')) {
      const selected=Array.isArray(value)?value:JSON.parse(value || '[]');
      field.value=JSON.stringify(selected);
      const row=field.closest('[data-field-row]'), options=Array.from(row.querySelector('template[data-options]').content.children);
      row.querySelector('.mt-radio-control-items-selected-value').textContent=selected.map(value=>options.find(option=>option.dataset.optionValue===value)?.textContent || value).join('、');
      return;
    }
    if (field.hasAttribute('data-choice-selector')) {
      const selected=Array.isArray(value)?value:JSON.parse(value || '[]');
      field.value=JSON.stringify(selected);
      const selector=field.closest('[data-field-row]').querySelector('[data-ui="selector"]');
      selector.querySelectorAll('[data-value]').forEach(item=>item.classList.toggle('mt-selector-item-active',selected.includes(item.dataset.value)));
      UI.syncSelector(selector);
      return;
    }
    if (field.type === 'checkbox') {
      field.checked = value === true || value === 'true';
      field.value = String(field.checked);
      syncSwitch(field);
      return;
    }
    field.value = field.dataset.valueShape==='array' ? (Array.isArray(value)?value[0]??'':value??'') : field.dataset.dateMode==='day' ? String(value ?? '').slice(0,10).replaceAll('-','/') : value ?? '';
    const row = field.closest('[data-field-row]');
    const display = row.querySelector('.mt-radio-control-items-selected-value');
    if (display) {
      const options = Array.from(row.querySelector('template[data-options]').content.children);
      display.textContent = options.find(option => option.dataset.optionValue === String(value))?.textContent || value || (field.hasAttribute('data-radio-control') || row.hasAttribute('data-reference-row') || row.hasAttribute('data-wheel-picker')?'':'请选择');
      const placeholder=row.querySelector('[data-radio-placeholder]');
      if (placeholder) placeholder.hidden=field.value!=='';
    }
  }
  fields.filter(field=>field.hasAttribute('data-default-current-date')).forEach(field=>{
    field.defaultValue = field.dataset.dateMode==='day' ? UI.formatDateTime(clock()).slice(0,10) : UI.formatDateTime(clock());
    fieldDefaults.set(field,field.defaultValue);
    if (!data) updateField(field,field.defaultValue);
  });
  fields.filter(field => field.type === 'checkbox').forEach(field => updateField(field, fieldDefaults.get(field)));
  fields.filter(field => field.hasAttribute('data-choice-selector')).forEach(field => updateField(field,fieldDefaults.get(field)));
  if (data) fields.forEach(field => updateField(field, ownValue(data, field.dataset.field) ?? field.value));
  function refreshPreviewSequence() {
    if(production)return;
    const field=fields.find(field=>field.hasAttribute('data-preview-sequence'));
    if(!field || !/^\d+$/.test(field.defaultValue))return;
    let value=BigInt(field.defaultValue);
    while(store.get(String(value).padStart(field.defaultValue.length,'0')))value++;
    updateField(field,String(value).padStart(field.defaultValue.length,'0'));
  }
  if(!data || copyFrom)refreshPreviewSequence();
  function refreshCurrentDateDefaults() {
    fields.filter(field=>field.hasAttribute('data-default-current-date')).forEach(field=>{field.defaultValue=field.dataset.dateMode==='day'?UI.formatDateTime(clock()).slice(0,10):UI.formatDateTime(clock());fieldDefaults.set(field,field.defaultValue);});
  }
  const attachmentRoot = production ? document.querySelector('[data-production-attachments]') : null;
  const previewAttachments = production ? null : document.querySelector('[data-ui="attachments"]');
  if (previewAttachments) UI.mount(previewAttachments);
  if (attachmentRoot) {
    UI.mount(attachmentRoot);
    if (!attachmentRoot.bipAttachments) throw new Error('图片附件控件初始化失败');
    attachmentRoot.bipAttachments.load(data?.__bipImages ?? []);
  }
  document.querySelector('[data-ui="image-uploader"]')?.addEventListener('upload-change',refreshCurrentDateDefaults);
  function setReadOnly(value) {
    if(readOnly!==value)refreshCurrentDateDefaults();
    readOnly = value;
    fields.forEach(field => {
      field.disabled = readOnly || field.hasAttribute('data-always-disabled') || field.hasAttribute('data-preview-sequence') && !!orderNo && !copyMode;
      if (field.type === 'checkbox') syncSwitch(field);
      if (field.hasAttribute('data-choice-selector')) {
        const selector=field.closest('[data-field-row]').querySelector('[data-ui="selector"]');selector.dataset.selectorDisabled=String(field.disabled);
        selector.querySelectorAll('[data-value]').forEach(item=>item.classList.toggle('mt-selector-item-disabled',field.disabled || item.hasAttribute('data-option-disabled')));
      }
      const input = field.closest('.mt-input');
      input?.classList.toggle('mt-input-wrapper-disabled',field.disabled);
      input?.querySelectorAll('.mt-input-prefix,.mt-input-suffix').forEach(part => {
        const kind = part.classList.contains('mt-input-suffix') ? 'suffix' : 'prefix';
        part.classList.toggle('mt-input-'+kind+'-disabled',field.disabled);
      });
      const date = field.closest('[data-field-row]').querySelector('[data-action="record-date"]');
      if (date) {
        date.setAttribute('aria-disabled',String(field.disabled));
        const display=date.querySelector('[data-temporal-display]');if(display)display.disabled=field.disabled;
        const inner = date.querySelector(':scope > .mt-date-time-picker');
        if (readOnly && inner) inner.replaceWith(...inner.childNodes);
        else if (!readOnly && !inner) {
          const wrapper=document.createElement('div'); wrapper.className='mt-date-time-picker';
          wrapper.append(...date.childNodes); date.appendChild(wrapper);
        }
      }
      field.closest('[data-field-row]').querySelector('.mt-list-item').classList.toggle('mt-list-item-disabled',readOnly);
      const pick=field.closest('[data-field-row]').querySelector('[data-action="record-pick"]');
      if(pick){pick.tabIndex=field.disabled?-1:0;pick.setAttribute('aria-disabled',String(field.disabled));}
    });
    paintFieldSources();
    attachmentRoot?.bipAttachments.setReadOnly(readOnly);
    previewAttachments?.mobileAttachments.setReadOnly(readOnly);
    document.querySelectorAll('.mobile-collection-tools').forEach(tools=>{tools.hidden=readOnly;});
    document.querySelectorAll('.mobile-line-toolbar').forEach(tools=>{tools.hidden=readOnly;});
    collectionPanels.forEach(panel=>{const batch=panel.querySelector('[data-collection-batch-select]');if(batch)batch.hidden=readOnly || !collectionValues[panel.dataset.collection].length;});
    document.querySelectorAll('.mobile-line-record input,.mobile-line-record .mt-stepper button').forEach(input=>{input.disabled=readOnly;});
    document.querySelector('[data-edit-footer]').hidden = readOnly;
    document.querySelector('[data-browse-footer]').hidden = !readOnly;
    document.querySelector('.mt-navbar-title-text').textContent = readOnly ? body.dataset.titleBrowse : copyMode ? body.dataset.titleCopy : body.dataset.titleEdit;
    document.querySelector('.standard-detail-edit').style.setProperty('--tma-bottom-height', readOnly ? '1rem' : '1.24rem');
    announcePage();
  }
  setReadOnly(readOnly);
  const inputSnapshot=()=>JSON.stringify([fields.map(field=>field.type==='checkbox'?field.checked:field.value),collectionValues,fieldSourceStates,attachmentRoot?.bipAttachments.snapshot()]);
  let cleanSnapshot=inputSnapshot();
  function syncSwitch(field) {
    const checkbox=field.closest('.mt-checkbox');
    if (checkbox) {UI.syncCheckbox(checkbox);return;}
    const toggle=field.closest('.mt-switch');
    if (!toggle) return;
    toggle.classList.toggle('mt-switch-checked',!!field.checked);
    toggle.classList.toggle('mt-switch-disabled',!!field.disabled);
    toggle.setAttribute('aria-checked',String(!!field.checked));
    toggle.setAttribute('aria-disabled',String(!!field.disabled));
  }
  const requiredOnly=document.querySelector('[data-required-only-input]');
  function applyFieldVisibility() {
    if (!requiredOnly) return;
    const more=document.querySelector('[data-action="record-more"]');
    if (more) more.hidden=!!requiredOnly.checked;
    const expanded=more?.getAttribute('aria-expanded') !== 'false';
    fields.forEach(field=>{
      const row=field.closest('[data-field-row]');
      row.hidden=(requiredOnly.checked && field.dataset.required!=='true') || (!expanded && row.dataset.more==='true');
    });
  }
  if (requiredOnly) { requiredOnly.checked=requiredOnly.hasAttribute('checked'); syncSwitch(requiredOnly); applyFieldVisibility(); }
  UI.on('record-required-only',node=>{
    const input=node.querySelector('[data-required-only-input]');
    if (!input || input.disabled) return;
    input.checked=!input.checked;syncSwitch(input);applyFieldVisibility();
  });
  UI.on('record-switch',node=>{
    const field=node.querySelector('[data-field]');
    if (!field || readOnly || field.disabled) return;
    updateField(field,!field.checked);markManual(field);showValidation(field);
  });
  window.addEventListener('beforeunload', event => { if (saving) { event.preventDefault(); event.returnValue = ''; } });
  function leave() {
    if (saving) { respondShell('cancel'); pendingLeave = true; UI.toast('正在保存，完成后返回', 'info'); return; }
    if (production ? !readOnly && inputSnapshot()!==cleanSnapshot : fields.some(field => field.value !== '')) UI.confirm('确定退出此页面吗？若有未保存数据将丢失', back);
    else back();
  }
  UI.on('record-back', leave);
  UI.on('record-cancel', leave);
  UI.on('record-enable-edit', () => { if (production && !allowedActions.has('edit')) return; if (saving) { UI.toast('正在保存，请稍候', 'info'); return; } setReadOnly(false); });
  UI.on('record-more', node => {
    refreshCurrentDateDefaults();
    const rows = form.querySelectorAll('[data-more="true"]');
    const expanded = node.getAttribute('aria-expanded') !== 'false';
    rows.forEach(row => { row.hidden = expanded; });
    node.setAttribute('aria-expanded', String(!expanded));
    applyFieldVisibility();
    node.querySelector('span').textContent = expanded ? '查看更多' : '收起更多';
    const arrow = node.querySelector('svg');
    if (arrow) arrow.innerHTML = `<use href="#icon-arcchevron-${expanded ? 'down' : 'up'}"></use>`;
  });
  function save(next) {
    if (readOnly || saving || production && !allowedActions.has(next ? 'save-next' : 'save')) return;
    const invalid = fields.filter(invalidField);
    const invalidCollections=collectionPanels.filter(panel=>panel.dataset.required==='true' && !collectionValues[panel.dataset.collection].length);
    fields.forEach(field => showValidation(field, invalid.includes(field)));
    if (invalid.length || invalidCollections.length) {
      const labels = fields.filter(field => field.dataset.required === 'true'||invalid.includes(field)).map(field => field.closest('[data-field-row]').querySelector('label').textContent.replace('*',''));
      invalidCollections.forEach(panel=>labels.push(panel.querySelector('h3').textContent));
      UI.dialog({title:'校验异常',content:'以下数据项校验失败：'+labels.join('、'),actions:[{text:'关闭',primary:true}]});
      return;
    }
    const values = Object.fromEntries(fields.map(field => [field.dataset.field,readField(field)]));
    if(backfillSources.length||Object.keys(fieldSourceStates).length)values.prototypeFieldState=JSON.stringify(fieldSourceStates);
    collectionPanels.forEach(panel=>{values[panel.dataset.collection]=JSON.parse(JSON.stringify(collectionValues[panel.dataset.collection]));});
    if (attachmentRoot) values.__bipImages = attachmentRoot.bipAttachments.read();
    if(!production && !orderNo && fields.some(field=>field.hasAttribute('data-preview-sequence')) && store.get(values[recordKey])) {
      UI.dialog({title:'编号已存在',content:'请使用独立编号，当前输入已保留',actions:[{text:'关闭',primary:true}]});
      return;
    }
    const saved = commit(() => {
      if(production && orderNo && !copyMode && !Records.equal(store.get(orderNo),originalRecord))throw new Error('记录已被其他页面修改或删除，当前输入已保留，请重新打开');
      return store.save(values, production ? (copyMode?'':orderNo) : params.get('mode') === 'edit' ? orderNo : '');
    });
    const finish = saved => {
    UI.toast('保存成功','success');
    if (next) {
      orderNo='';copyMode=false;originalRecord=null;params.delete('orderNo');params.delete('copyFrom');params.set('mode','create');
      if(production)replaceDetailLocation(`${location.pathname}?mode=create`);else history.replaceState(null,'',`${location.pathname}?mode=create`);
      setReadOnly(false);
      fieldSourceStates={};
      fields.forEach(field => {updateField(field,fieldDefaults.get(field));initialControlValues.set(field,fieldDefaults.get(field));});
      paintFieldSources();
      fields.forEach(field => showValidation(field, false));
      refreshPreviewSequence();
      if (attachmentRoot) attachmentRoot.bipAttachments.load([]);
      else if (previewAttachments) previewAttachments.mobileAttachments.clear();
      else document.querySelectorAll('[data-upload-item]').forEach(item => item.remove());
      collectionPanels.forEach(panel=>{collectionValues[panel.dataset.collection]=JSON.parse(JSON.stringify(collectionDefaults[panel.dataset.collection]));paintCollection(panel);});
      if (requiredOnly) {
        requiredOnly.checked=requiredOnly.hasAttribute('checked');syncSwitch(requiredOnly);
        const more=document.querySelector('[data-action="record-more"]');
        if (more?.getAttribute('aria-expanded')==='false') UI.actions.get('record-more')(more);
        applyFieldVisibility();
      }
      refreshCurrentDateDefaults();
    } else {
      orderNo = saved[recordKey];
      if(production)originalRecord=JSON.parse(JSON.stringify(saved));
      if(production)replaceDetailLocation(`${location.pathname}?orderNo=${encodeURIComponent(orderNo)}`);else history.replaceState(null,'',`${location.pathname}?orderNo=${encodeURIComponent(orderNo)}`);
      copyMode = false;
      fields.forEach(field => {updateField(field,saved[field.dataset.field]??'');initialControlValues.set(field,saved[field.dataset.field]??fieldDefaults.get(field));});
      setReadOnly(true);
    }
    if(production)cleanSnapshot=inputSnapshot();
    };
    if (!lockedWrites) return finish(saved);
    saving = true; setReadOnly(true);
    return saved.then(value => { setReadOnly(false); finish(value); saving = false; if (pendingShell) respondShell('proceed'); else if (pendingLeave) { pendingLeave = false; back(); } }).catch(error => { if (saving) setReadOnly(false); saving = false; pendingLeave = false; respondShell('cancel'); throw error; });
  }
  UI.on('record-save', () => save(false));
  UI.on('record-save-next', () => save(true));
  form.addEventListener('submit', event => { event.preventDefault(); try { Promise.resolve(save(false)).catch(UI.error); } catch (error) { UI.error(error); } });
  UI.on('record-pick', node => {
    const row = node.closest('[data-field-row]'), field = row.querySelector('[data-field]');
    if (readOnly || field.disabled) return;
    const config=configs.get(field);
    if(config?.control==='reference'&&config.reference){
      if(!config.options.length){UI.toast('暂无参照数据','info');return;}
      UI.reference({title:config.label,options:config.options,reference:config.reference,value:readField(field),codeLabel:row.dataset.referenceCodeLabel,nameLabel:row.dataset.referenceNameLabel,onConfirm:value=>{
        if(readOnly||field.disabled)return;const previous=readField(field);updateField(field,value);applyBackfill(field,value,previous);markManual(field);showValidation(field);
      }});
      return;
    }
    const columns = Array.from(row.querySelector('template[data-options]').content.children).filter(option=>!option.hidden).map(option => ({value:option.dataset.optionValue,label:option.textContent,code:option.dataset.optionCode,alias:option.dataset.optionAlias}));
    if(row.hasAttribute('data-wheel-picker')){
      UI.wheelPicker({title:row.querySelector('label').textContent.replace('*',''),columns:[columns],value:field.value?[field.value]:[],onConfirm:values=>{
        if(readOnly||field.disabled)return;
        updateField(field,values[0]??'');markManual(field);showValidation(field);
      }});
      return;
    }
    if (!columns.length) { UI.toast('暂无参照数据', 'info'); return; }
    if (row.hasAttribute('data-reference-row')) {
      UI.reference({title:row.querySelector('label').textContent.replace('*',''),columns,value:field.hasAttribute('data-choice-reference')?JSON.parse(field.value || '[]'):field.value,multiple:field.hasAttribute('data-choice-reference'),codeLabel:row.dataset.referenceCodeLabel,nameLabel:row.dataset.referenceNameLabel,onConfirm:value=>{if(readOnly||field.disabled)return;const previous=readField(field);updateField(field,value);applyBackfill(field,value,previous);markManual(field);showValidation(field);}});
      return;
    }
    UI.picker({nativeRadio:true,allowClear:field.dataset.radioClearable==='true',title:row.querySelector('label').textContent.replace('*',''),value:field.value,columns,onConfirm:value => {if(readOnly||field.disabled)return;updateField(field,value);markManual(field);showValidation(field);}});
  });
  UI.on('record-date', node => {
    const field = node.closest('[data-field-row]').querySelector('[data-field]');
    if (readOnly || field.disabled) return;
    const config=configs.get(field),temporal=config?.temporal;
    UI.datePicker({title:field.dataset.pickerTitle||(temporal?undefined:field.dataset.dateMode==='day'?'日期选择':'日期时间选择'),temporal,value:readField(field),withTime:field.dataset.dateMode!=='day',onConfirm:value=>{if(readOnly||field.disabled)return;updateField(field,value);markManual(field);showValidation(field);}});
  });
  UI.on('record-use-default',node=>{
    const field=fields.find(item=>item.dataset.field===node.dataset.defaultField),state=field&&fieldSourceStates[field.dataset.field];
    if(!field||readOnly||field.disabled||state?.kind!=='manual'||!Object.prototype.hasOwnProperty.call(state,'suggestion'))return;
    updateField(field,state.suggestion);
    fieldSourceStates[field.dataset.field]={...state,kind:state.suggestionMissing?'missing':'auto'};
    delete fieldSourceStates[field.dataset.field].suggestion;delete fieldSourceStates[field.dataset.field].suggestionMissing;
    paintFieldSources();showValidation(field);
  });
})();
