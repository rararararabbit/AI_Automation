(function(UI){
  // Keep the original query glyphs in the document so local and single-file previews can draw them.
  const queryIconPaths = {
    'xiangxia-copy': '<path d="M485.184 693.248c14.656 14.336 37.76 14.336 52.48 0l314.816-307.584a38.528 38.528 0 0 0 0.96-53.952 37.376 37.376 0 0 0-53.312-1.024l-288.64 281.984L224 330.752a37.376 37.376 0 0 0-48.192-3.648l-5.12 4.48a38.528 38.528 0 0 0 0.832 54.08l313.728 307.584z"></path>',
    'arrow-down': '<path d="M465.2443615 312.15735161c10.55772482-10.55772482 24.88606564-20.36132644 38.46028328-17.34483365 13.57421762-2.2623696 26.39431205 8.29535522 36.95203688 17.34483365L867.19202791 640.20094427c16.59071043 16.59071043 16.59071043 43.73914569 0 60.32985609s-43.73914569 16.59071043-60.32985612 0l-303.91165021-312.20700542L198.28474817 700.53080036c-16.59071043 16.59071043-43.73914569 16.59071043-60.32985611 0s-16.59071043-43.73914569 0-60.32985609l327.28946944-328.04359266z"></path>',
    'dingzhu_xiao': '<path d="M606.65 96.863c56.225 0 101.91 45.124 102.819 101.132l0.014 1.7-0.001 180.25 92.578 67.94a102.85 102.85 0 0 1 41.993 81.923v37.417c0 56.224-45.123 101.91-101.132 102.818l-1.7 0.014H600.044c-24.54 0-44.434-19.894-44.434-44.434 0-24.295 19.498-44.035 43.699-44.428l0.735-0.006H741.22c7.59 0 13.766-6.055 13.96-13.598l0.005-0.366v-36.436c0-4.303-1.984-8.357-5.36-10.999l-0.343-0.26-110.723-81.254a44.434 44.434 0 0 1-18.14-35.17l-0.005-0.653V199.695c0-7.59-6.055-13.766-13.598-13.96l-0.366-0.005H407.334c-7.59 0-13.766 6.056-13.96 13.6l-0.005 0.365v202.727a44.434 44.434 0 0 1-16.46 34.523l-0.515 0.41-103.373 81.252a13.965 13.965 0 0 0-5.329 10.552l-0.006 0.428v37.638c0 7.59 6.055 13.766 13.598 13.96l0.367 0.004h149.92c20.647 0 38.005 14.083 42.992 33.167a44.427 44.427 0 0 1 4.16 9.57l0.207 0.706 34.696 122.155 0.028-0.06c9.136-19.405 31.214-29.793 52.372-23.75l0.705 0.207c23.25 7.05 36.483 31.437 29.836 54.71l-0.208 0.706-41.837 137.976c-12.741 42.018-71.946 41.917-84.887 0.514l-0.378-1.267-69.807-245.767h-117.8c-56.224 0-101.91-45.123-102.818-101.13l-0.013-1.701v-37.638a102.832 102.832 0 0 1 38.545-80.26l0.74-0.588 86.397-67.91 0.001-181.134c0-56.224 45.123-101.91 101.132-102.818l1.7-0.014h199.317z"></path>',
    'budingzhu_xiao': '<path d="M909.013 260.688c42.815 42.815 43.243 111.966 1.284 155.308l-1.284 1.305-137.261 137.26 18.762 122.235a110.761 110.761 0 0 1-30.406 94.361l-28.493 28.493c-42.815 42.815-111.966 43.243-155.308 1.285l-1.305-1.285-107.507-107.506c-18.687-18.687-18.687-48.985 0-67.673 18.5-18.5 48.38-18.685 67.108-0.555l0.565 0.555 107.506 107.507c5.78 5.78 15.094 5.871 20.986 0.275l0.282-0.275 27.746-27.746a15.04 15.04 0 0 0 4.294-12.458l-0.063-0.458-22.44-146.19a47.852 47.852 0 0 1 12.968-40.596l0.493-0.5 154.4-154.4c5.78-5.78 5.872-15.095 0.276-20.987l-0.276-0.282-151.779-151.78c-5.78-5.78-15.094-5.871-20.986-0.275l-0.282 0.275-154.376 154.376a47.852 47.852 0 0 1-38.824 13.755l-0.705-0.08-140.592-16.845a15.04 15.04 0 0 0-12.093 3.978l-0.33 0.32-28.662 28.662c-5.78 5.78-5.871 15.094-0.275 20.986l0.275 0.282L406.875 496.18c15.723 15.723 18.217 39.664 7.484 57.994a47.864 47.864 0 0 1-4.121 10.458l-0.38 0.694-66.6 119.442 0.067-0.024c21.735-7.82 46.457 1.082 57.967 21.795l0.379 0.695c12.336 23.073 3.842 51.72-18.942 64.382l-0.695 0.379-136.928 73.21c-41.7 22.294-86.707-22.868-65.033-64.25l0.677-1.253 133.993-240.31-89.704-89.704c-42.815-42.815-43.243-111.965-1.285-155.307l1.285-1.306 28.661-28.66a110.742 110.742 0 0 1 90.47-31.767l1.012 0.117 117.504 14.078L600.62 108.909c42.815-42.815 111.966-43.243 155.308-1.284l1.305 1.284 151.78 151.78z"></path>',
    'zidingyitiaozheng': '<path d="M738.1 283.7c-18.8-19.9-38-39.4-58.1-58-15.9-14.8-35.2-22.7-56.9-23.6-22.7-0.9-42.1 6.8-58.3 23-119.6 119.8-239.4 239.6-359.1 359.3-1.9 1.9-3 3.9-3.7 6.4-11.2 41.1-22.4 82.2-33.7 123.4-6.2 22.9-12.7 45.7-18.6 68.7-4.5 17.4 11.2 33.3 28.7 29.5 3.8-0.8 7.5-1.9 11.2-2.9 57.6-15.7 115.1-31.4 172.7-47.2 3.6-1 7.2-2 10.8-2.9 1.9-0.5 3.7 0.5 5.6-1.5 119.9-120.1 239.9-240.2 359.9-360.2 14.9-14.9 22.3-32.9 22.3-44.7 0.1-31.3-8.5-54.2-22.8-69.3zM209 753l34.1-125.1 90.9 90.9c-41.7 11.4-83.4 22.8-125 34.2z m395-298c-76.3 76.3-152.6 152.7-229 229-0.8 0.8-1.5 1.5-2.3 2.2-1.2-0.1-1.7-1-2.4-1.7l-20.4-20.4c-23.6-23.6-47.1-47.2-70.7-70.7-2.2-2.1-2.1-3.2 0-5.3 76.4-76.3 152.7-152.7 228.9-229.2 2.3-2.3 3.4-2.1 5.6 0.1 30 30.2 60.1 60.4 90.3 90.4 2.4 2.3 2.2 3.4 0 5.6z m99.3-100.1c-1 1.4-2.1 2.6-3.3 3.8-17.3 17.4-34.7 34.7-52 52.2-2.1 2.1-3.2 2.6-5.6 0.2-30.1-30.3-60.3-60.5-90.6-90.7-1.9-1.9-2.2-2.9-0.1-5 17.7-17.5 35.3-35.2 52.9-52.9 5.8-5.8 12.7-8.4 20.8-8.5 8.8 0.2 16.6 3.1 22.9 9.2 17.3 17 34.5 33.9 51.3 51.4 11.2 11.7 12.4 28.6 3.7 40.3z" fill="#505766"></path><path d="M670.9 776.6h179.8c14.3 0 24.7 10.2 24.4 23.8-0.3 12.4-10.5 22.3-23.2 22.6-5.9 0.1-11.8 0-17.7 0H492.4c-11.5 0-20.2-5.5-23.7-14.9-5.8-15.3 5-31.4 21.5-31.4 60.1-0.2 120.4-0.1 180.7-0.1zM716.9 677.6h134.2c13.2 0 23.4 9.5 23.9 22.1 0.5 12.9-9.2 23.5-22.2 24.2H584.5c-12.9 0-21.9-7.1-24.4-19.2-2.7-13.4 7.9-26.9 21.6-27.1 14.7-0.2 29.4-0.1 44.1-0.1 30.3 0 60.7 0.1 91.1 0.1zM759.2 579.1h91.9c14.3 0 24.6 10.8 23.8 24.6-0.7 12.2-11.1 21.7-24 21.7H668.6c-11.9 0-20.7-6.5-23.8-17.3-3.9-13.7 6.2-28.4 20.4-28.9 15.3-0.5 30.6-0.2 45.9-0.2 16 0 32.1 0.1 48.1 0.1z" fill="#EE2223"></path>',
  };
  const queryIcon = name => `<svg aria-hidden="true" viewBox="0 0 1024 1024">${queryIconPaths[name]}</svg>`;
  const schemeMode = () => Boolean(UI.model?.businessProduction || UI.model?.referenceFidelity);
  const e=UI.escape;
  const icon=name=>`<i class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs[name]||({'scheme-settings':'e70c','scheme-delete':'e654','scheme-help':'f64d','scheme-eye':'e692'}[name])};</i>`;
  const caption=name=>`<span class="bip-scheme-wrap"><span class="bip-scheme-name">${e(name)}</span><span class="bip-scheme-caret">${icon('chevron-down')}</span></span>`;
  const standard=()=>UI.templateActions?.phase()==='list';
  const referenceSchemePage=()=>!UI.model?.businessProduction && ['StandardListTinperTemplate','ApiSupportPublish'].includes(UI.model?.key);
  UI.resolveBusinessScheme=(base,override)=>{const item={...base,...(override||{})};if(!Object.hasOwn(item,'autoQuery')){if(UI.model.businessProduction)item.autoQuery=false;else if(base.id==='default')item.autoQuery=Boolean(override);}return item;};
  UI.getSchemes=()=>{
    if(schemeMode()){const saved=UI.read(`schemes:${UI.model.key}`,[]);const valid=Array.isArray(saved)?saved.filter(s=>s&&typeof s.id==='string'&&typeof s.name==='string'&&s.values&&typeof s.values==='object'&&!Array.isArray(s.values)):[];return [...UI.model.schemes.map(base=>UI.resolveBusinessScheme(base,valid.find(item=>item.id===base.id))),...valid.filter(item=>!UI.model.schemes.some(base=>base.id===item.id))];}
    if(standard()&&!referenceSchemePage())return UI.model.schemes;
    const overrides=UI.read(`scheme-overrides:${UI.model.key}`,{});
    return [...UI.model.schemes.map(s=>({...s,...overrides[s.id]})),...UI.read(`schemes:${UI.model.key}`,[])];
  };
  UI.renderSchemes=()=>{
    if(UI.queryView)return UI.queryView.renderSchemes();
    const root=document.querySelector('[data-search-region]');if(!root)return;
    if(!root.querySelector('.bip-scheme')){
      const menu=root.querySelector('#list-query-more');if(!menu)return;
      menu.querySelectorAll('[data-saved-scheme]').forEach(button=>button.remove());
      UI.getSchemes().filter(s=>s.id!=='default').forEach(s=>{const button=document.createElement('button');button.type='button';button.className='bip-button';button.dataset.action='source-scheme';button.dataset.id=s.id;button.dataset.savedScheme='true';button.textContent=s.name;menu.append(button);});
      return;
    }
    const id=UI.activeScheme||'default',schemes=UI.getSchemes(),active=schemes.find(s=>s.id===id)||schemes[0],defaultId=schemeMode()?(UI.getDefaultBusinessScheme?.()?.id||'default'):'default';
    root.querySelector('.bip-scheme').innerHTML=caption(active.name);
    const panel=root.querySelector('#list-schemes');panel.className='bip-scheme-popover';
    panel.innerHTML=`<div class="bip-scheme-panel"><div class="bip-scheme-panel-title">查询方案列表</div><div class="bip-scheme-items">${schemes.map(s=>`<div class="bip-scheme-item ${s.id===active.id?'bip-scheme-item-active':''}"><button class="bip-scheme-item-body" data-action="source-scheme" data-id="${e(s.id)}"><span class="bip-scheme-check">${s.id===active.id?'✓':''}</span><span class="bip-scheme-item-name">${e(s.name)}</span>${s.id===defaultId?'<span class="bip-scheme-default">默认</span>':''}</button><span class="bip-scheme-item-actions">${schemeMode()?(s.id==='default'?'':`<button class="bip-scheme-action bip-scheme-action-danger" data-action="scheme-remove" data-id="${e(s.id)}">删除</button>`):`<button class="bip-scheme-action" data-action="scheme-settings" data-id="${e(s.id)}">设置</button><button class="bip-scheme-action bip-scheme-action-danger" data-action="scheme-remove" data-id="${e(s.id)}">删除</button>`}</span></div>`).join('')}</div><button class="bip-scheme-add" data-action="${schemeMode()?'scheme-save':'scheme-create'}">${icon('plus')}<span>${schemeMode()?'保存当前方案':'新增方案'}</span></button></div>`;
  };
  document.addEventListener('DOMContentLoaded',()=>{if(document.querySelector('#list-query-more')&&!document.querySelector('.bip-scheme'))UI.renderSchemes();},{once:true});
  const copyQuery = value => JSON.parse(JSON.stringify(value));
  const conditionCandidateKey = row => row.candidateKey || row.key;
  const projectQueryCandidates = (candidates,rows) => {
    const present=new Set(rows.map(conditionCandidateKey));
    return candidates.map(candidate=>{const next=[...candidate];next[2]=present.has(candidate[0]);return next;});
  };
  // Query field metadata is reusable; captured account-specific scheme names
  // are not page defaults. Bind reference scheme choices to the page model and
  // its existing locally saved schemes without overwriting that storage.
  UI.referenceQueryData=(source,schemes,preferred,defaults={})=>{
    const data=copyQuery(source),definition=data.ADVANCED_FILTER;
    const valid=schemes.filter(s=>s&&typeof s.id==='string'&&typeof s.name==='string'&&s.values&&typeof s.values==='object'&&!Array.isArray(s.values));
    if(!valid.length)return data;
    const original=definition.states,base=original[definition.activeScheme]||Object.values(original)[0],aliases=definition.queryKeys||{};
    // The reference runtime normalizes billStatus. Query choices and saved
    // selections must use the same spelling, without changing stored schemes.
    const normalizeApproval=row=>{
      if(UI.model?.businessProduction||UI.model?.key!=='StandardListTinperTemplate'||!definition.bindings?.[row.key]?.includes('billStatus'))return;
      const label=value=>value==='审批中'?'审核中':value,unique=values=>[...new Set(values.map(label))];
      for(const key of ['tags','moreTags','selectedTags','extraTags'])if(Array.isArray(row[key]))row[key]=unique(row[key]);
      if(Object.hasOwn(row,'value'))row.value=label(row.value);
      if(row.tags){
        const selected=unique([...(row.selectedTags||[]),...(row.extraTags||[])]);
        row.selectedTags=selected.filter(tag=>row.tags.includes(tag));
        row.extraTags=selected.filter(tag=>!row.tags.includes(tag));
        row.moreTags=unique([...(row.moreTags||[]),...row.extraTags]).filter(tag=>!row.tags.includes(tag));
      }
    };
    Object.values(data.FIELD_CONFIG||{}).forEach(normalizeApproval);
    definition.schemes=valid.map(s=>s.id);definition.schemeLabels=Object.fromEntries(valid.map(s=>[s.id,s.name]));definition.states={};
    for(const scheme of valid){
      const state=copyQuery(original[scheme.id]||original[scheme.name]||base),values=scheme.id==='default'?{...defaults,...scheme.values}:scheme.values;
      for(const [savedKey,value] of Object.entries(values)){
        const key=aliases[savedKey]||savedKey,field=data.FIELD_CONFIG?.[key];
        if(!field||!queryReference({...field,candidateKey:key})||value==null||value===''||Array.isArray(value)&&!value.length||state.CONDITION_ROWS.some(row=>(row.candidateKey||row.key)===key))continue;
        state.CONDITION_ROWS.push({...copyQuery(field),candidateKey:key});
        const candidate=state.CANDIDATE_FIELDS.find(item=>item[0]===key);if(candidate)candidate[2]=true;
      }
      for(const row of state.CONDITION_ROWS){
        Object.assign(row,{value:'',referenceValues:[],referenceUnresolved:'',dates:['',''],preset:'',selectedTags:[],extraTags:[]});
        const alias=Object.keys(aliases).find(key=>aliases[key]===row.key),value=values[row.key]??values[alias];
        if(row.tags){
          const selected=Array.isArray(value)?[...value]:value?[value]:[];
          row.selectedTags=selected.filter(tag=>row.tags.includes(tag));
          row.extraTags=selected.filter(tag=>!row.tags.includes(tag));
          row.moreTags=[...new Set([...(row.moreTags||[]),...row.extraTags])];
        }
        else if(row.type==='date-range'||row.type==='quick-date')row.dates=Array.isArray(value)?[...value]:[values[(alias||row.key)+':from']||'',values[(alias||row.key)+':to']||''];
        else if(queryReference(row))restoreQueryReference(row,value);
        else row.value=value??'';
        normalizeApproval(row);
      }
      definition.states[scheme.id]=state;
    }
    definition.activeScheme=valid.find(s=>s.id===preferred)?.id||valid.find(s=>s.defaultScheme)?.id||valid.find(s=>s.id==='default')?.id||valid[0].id;
    return data;
  };
  UI.createQueryState = data => {
    const definition=data.ADVANCED_FILTER;
    const state={scheme:definition.activeScheme,rows:[],candidates:[],expanded:false,pinned:false,applied:[]};
    const syncCandidates=()=>{state.candidates=projectQueryCandidates(state.candidates,state.rows);};
    state.select=name=>{const next=definition.states[name];state.scheme=name;state.rows=copyQuery(next.CONDITION_ROWS);state.candidates=copyQuery(next.CANDIDATE_FIELDS);syncCandidates();};
    state.update=(key,patch)=>Object.assign(state.rows.find(row=>row.key===key),copyQuery(patch));
    state.add=key=>{if(!data.FIELD_CONFIG[key]||state.rows.some(row=>conditionCandidateKey(row)===key))return null;const row=copyQuery(data.FIELD_CONFIG[key]);row.candidateKey=key;state.rows.push(row);syncCandidates();return row;};
    state.remove=key=>{state.rows=state.rows.filter(row=>row.key!==key);syncCandidates();};
    state.move=(key,target,after=false)=>{const row=state.rows.find(item=>item.key===key);state.rows=state.rows.filter(item=>item!==row);state.rows.splice(state.rows.findIndex(item=>item.key===target)+(after?1:0),0,row);};
    state.clear=key=>{for(const row of state.rows)if(!key||row.key===key)Object.assign(row,{value:'',referenceValues:[],referenceUnresolved:'',dates:['',''],preset:'',selectedTags:[],extraTags:[]});};
    state.commit=()=>{state.applied=copyQuery(state.rows);};
    state.select(state.scheme);return state;
  };
  const conditionOwner=(node,host)=>node.closest('[data-editor-row]')||host.querySelector(`[data-editor-row="${CSS.escape(node.closest('[data-editor-owner]')?.dataset.editorOwner||'')}"]`);
  const queryReference=row=>UI.model?.templateReferences?.query?.[row.candidateKey||row.key]||UI.model?.templateReferences?.query?.[row.key];
  const queryReferenceOptions=field=>(field?.options||[]).flatMap(function visit(option){return [option,...(option.children||[]).flatMap(visit)];});
  const queryReferenceValues=row=>Array.isArray(row.referenceValues)?row.referenceValues:[];
  const queryReferenceMultiple=row=>['在列表中','不在列表中'].includes(row.operator);
  const queryReferenceLabel=row=>{const field=queryReference(row),ids=queryReferenceValues(row),options=queryReferenceOptions(field);return row.referenceUnresolved?'未匹配：'+row.referenceUnresolved:ids.length?ids.map(id=>options.find(option=>option.value===id)?.label||'未知候选（请重新选择）').join('、'):row.value||'';};
  const queryReferenceStored=row=>row.referenceUnresolved|| (queryReferenceMultiple(row)||queryReferenceValues(row).length>1?[...queryReferenceValues(row)]:queryReferenceValues(row)[0]||'');
  function restoreQueryReference(row,value){
    row.referenceValues=[];row.referenceUnresolved='';row.value='';
    const options=queryReferenceOptions(queryReference(row));
    if(Array.isArray(value))row.referenceValues=[...new Set(value.map(String))];
    else if(value!=null&&String(value)!==''){
      const raw=String(value),byId=options.find(option=>option.value===raw);
      const matches=byId?[byId]:options.filter(option=>option.data?.queryValue===raw||option.label===raw);
      if(matches.length===1)row.referenceValues=[matches[0].value];else row.referenceUnresolved=raw;
    }
    row.value=queryReferenceLabel(row);
  }
  UI.templateQueryReference={restore:restoreQueryReference,stored:queryReferenceStored};
  function readCondition(node,row){
    const patch={operator:node.querySelector('.bip-editor-operatorSelect input')?.value||row.operator,visible:!node.classList.contains('bip-advanced-hidden')};
    if(row.tags){patch.selectedTags=[...node.querySelectorAll('[data-editor-tag][aria-pressed="true"]')].map(tag=>tag.textContent);patch.extraTags=(node.dataset.extraTags||'').split('|').filter(Boolean);}
    else if(row.type==='quick-date'){patch.preset=node.dataset.queryPreset||'';patch.dates=JSON.parse(node.dataset.advancedDates||'["",""]');}
    else if(row.type==='date'||row.type==='date-range')patch.dates=[...node.querySelectorAll('[data-ui="date-range"] input')].map(input=>input.value);
    else if(row.type==='radio')patch.value=node.querySelector('.bip-editor-conditionValue input:checked')?.value||'';
    else if(queryReference(row)){
      const control=node.querySelector('[data-query-reference-values]');
      try{patch.referenceValues=JSON.parse(control?.dataset.queryReferenceValues||'[]');}catch{patch.referenceValues=[];}
      patch.referenceUnresolved=control?.dataset.queryReferenceUnresolved||'';
      patch.value=node.querySelector('.bip-editor-conditionValue input')?.value||'';
    }
    else patch.value=node.querySelector('.bip-editor-conditionValue input')?.value||'';
    return patch;
  }
  function bindConditionValues(host,changed=()=>{}){
    const capture=event=>{const node=conditionOwner(event.target,host);if(node)changed(node);};
    host.addEventListener('input',capture);host.addEventListener('change',capture);
    host.addEventListener('focusin',event=>{const range=event.target.closest('[data-ui="date-range"]');if(range)range.onDraftChange||=()=>capture({target:range});});
    host.addEventListener('click',event=>{
      const button=event.target.closest('button');if(!button)return;
      const row=conditionOwner(button,host);if(!row)return;
      const notify=()=>changed(row);
      if(button.hasAttribute('data-editor-reference')){
        const key=row.dataset.editorCandidate||row.dataset.editorRow,source=UI.model?.templateReferences?.query?.[key];
        if(!source){UI.message('此条件尚未配置对应对象的参照候选','warning');return;}
        const input=row.querySelector('[data-query-reference-values]'),operator=row.querySelector('.bip-editor-operatorSelect input')?.value||UI.queryView?.state.rows.find(item=>item.key===row.dataset.editorRow)?.operator||'在列表中';
        const multiple=['在列表中','不在列表中'].includes(operator),field={...source,reference:{...source.reference,multiple}};
        let ids=[];try{ids=JSON.parse(input.dataset.queryReferenceValues||'[]');}catch{}
        if(!multiple&&ids.length>1)UI.message('当前运算符需要选择一个'+source.label,'warning');
        UI.documentReference.open(field,multiple?ids:ids.length===1?ids[0]:'',{anchor:button,required:false,onConfirm:value=>{
          const next=Array.isArray(value)?value:value?[value]:[];
          input.dataset.queryReferenceValues=JSON.stringify(next);
          input.dataset.queryReferenceUnresolved='';
          input.value=next.map(id=>queryReferenceOptions(field).find(option=>option.value===id)?.label||'').join('、');
          notify();
        }});return;
      }
      if(button.hasAttribute('data-editor-visibility')){const hidden=row.classList.toggle('bip-advanced-hidden');button.setAttribute('aria-pressed',String(hidden));button.querySelector('.bip-glyph').textContent=String.fromCodePoint(hidden?0xf695:0xe692);notify();}
      if(button.dataset.editorQuickDate){
        const key=button.dataset.editorQuickDate;row.dataset.queryPreset=key;
        row.querySelectorAll('[data-editor-quick-date]').forEach(item=>{item.classList.toggle('bip-editor-quickRangeActive',item===button);item.setAttribute('aria-pressed',String(item===button));});
        if(key!=='mdf'){const preset={'0':'today','-1':'yesterday','-7':'last7Days','-30':'last30Days','-90':'last90Days',start:'toPast',end:'toFuture'}[key]||key;row.dataset.advancedDates=JSON.stringify(UI.dates.preset(preset));notify();}
        else{
          const flat=!!host.closest('[data-synced-query]'),content=document.createElement('div');content.className='bip-advanced-more-date';content.dataset.editorOwner=row.dataset.editorRow;
          const hiddenPresets=flat?[...row.querySelectorAll('[data-editor-quick-date][hidden]')].map(item=>[({'0':'today','-1':'yesterday','-7':'last7Days','-30':'last30Days','-90':'last90Days',start:'toPast',end:'toFuture'}[item.dataset.editorQuickDate])||item.dataset.editorQuickDate,item.firstChild.textContent]):[];
          const presets=[...hiddenPresets,['thisMonth','本月'],['thisQuarter','本季'],['thisYear','本年']];
          const year=new Date().getFullYear(),dates=JSON.parse(row.dataset.advancedDates||JSON.stringify([`${year}/01/01`,`${year}/12/31`]));
          content.innerHTML=`<div class="bip-advanced-date-presets">${presets.map(([key,label])=>`<button type="button" class="bip-button" data-advanced-date-preset="${key}">${label}</button>`).join('')}</div>${value({key:row.dataset.editorRow,field:'自定义日期',type:'date-range',dates})}`;
          const pop=UI.popover(button,content,{width:flat?186:359,placement:'bottomRight',label:'更多日期'});UI.mount(content);
          const sync=()=>{row.dataset.advancedDates=JSON.stringify([...content.querySelectorAll('input')].map(input=>input.value));notify();};
          content.querySelector('[data-ui="date-range"]').onDraftChange=sync;
          pop.addEventListener('beforetoggle',event=>{if(event.newState==='closed')sync();});
          content.addEventListener('click',event=>{const item=event.target.closest('[data-advanced-date-preset]');if(!item)return;const dates=UI.dates.preset(item.dataset.advancedDatePreset);row.dataset.queryPreset=({'last30Days':'-30','last90Days':'-90','thisWeek':'thisWeek'}[item.dataset.advancedDatePreset])||'mdf';content.querySelectorAll('input').forEach((input,index)=>input.value=dates[index].replaceAll('-','/'));content.querySelectorAll('[data-advanced-date-preset]').forEach(tag=>tag.setAttribute('aria-pressed',String(tag===item)));sync();});
        }
      }
      if(button.hasAttribute('data-editor-tag-options')){
        const content=document.createElement('div');content.className='bip-advanced-tag-menu';content.setAttribute('role','menu');
        content.innerHTML=JSON.parse(button.dataset.editorTagOptions).map(label=>`<button type="button" class="bip-button" role="menuitemcheckbox" aria-checked="${(row.dataset.extraTags||'').split('|').includes(label)||[...row.querySelectorAll('[data-editor-tag][aria-pressed="true"]')].some(n=>n.textContent===label)}">${e(label)}<i class="bip-glyph" aria-hidden="true">&#xe658;</i></button>`).join('');
        UI.popover(button,content,{width:80,placement:'bottomRight',label:'更多状态'}).classList.add('bip-advanced-tag-popover');
        content.addEventListener('click',event=>{const item=event.target.closest('button');if(!item)return;const selected=item.getAttribute('aria-checked')!=='true';item.setAttribute('aria-checked',String(selected));const label=item.firstChild.textContent,inline=[...row.querySelectorAll('[data-editor-tag]')].find(n=>n.textContent===label);if(inline)inline.setAttribute('aria-pressed',String(selected));const extra=new Set((row.dataset.extraTags||'').split('|').filter(Boolean));if(!inline){if(selected)extra.add(label);else extra.delete(label);}row.dataset.extraTags=[...extra].join('|');notify();});
      }
      if(button.hasAttribute('data-editor-tag')){button.setAttribute('aria-pressed',String(button.getAttribute('aria-pressed')!=='true'));notify();}
      if(button.hasAttribute('data-editor-date-open'))UI.openDateRange(button.closest('[data-ui="date-range"]')||row.querySelector('[data-ui="date-range"]'));
    });
  }

  function value(row,advanced=false){
    if(row.type==='quick-date')return `<div class="bip-editor-quickRange" role="group" aria-label="${e(row.field)}快捷日期">${row.presets.map(item=>`<button type="button" class="bip-button bip-editor-quickRangeItem ${(row.preset?row.preset===item.key:item.selected)?'bip-editor-quickRangeActive':''}" data-editor-quick-date="${e(item.key)}" aria-pressed="${row.preset?row.preset===item.key:item.selected}">${e(item.label)}${item.key==='mdf'?icon('chevron-down'):''}</button>`).join('')}</div>`;
    if(row.type==='radio')return `<div class="bip-advanced-radio">${row.presets.map(item=>`<label><input type="radio" name="advanced-${e(row.key)}" value="${e(item.key)}" ${(row.value!=null?row.value===item.key:item.selected)?'checked':''}>${e(item.label)}</label>`).join('')}</div>`;
    const c=name=>`bip-editor-${name}`;
    const dates=row.dates||(row.type==='date'?(row.dateText||'2026/05/15~2026/08/12').split('~').map(value=>value.trim()):[]);
    if(row.type==='date'||row.type==='date-range')return `<div class="${c('dateValue')}">${row.type==='date'?`<div class="${c('quickRange')}" role="group" aria-label="${e(row.field)}快捷日期">${[['today','今天'],['yesterday','昨天'],['last7Days','近7天'],['last30Days','近30天'],['last90Days','近3月']].map(([key,label])=>`<button type="button" class="bip-button ${c('quickRangeItem')} ${row.preset===key?c('quickRangeActive'):''}" data-editor-preset="${key}">${label}</button>`).join('')}<button type="button" class="bip-button ${c('smallCaret')}" aria-label="更多快捷日期" data-editor-date-open>${icon('chevron-down')}</button></div>`:''}<div class="bip-date-range ${c('dateInput')}" data-ui="date-range" data-date-draft="true"><input class="bip-input" name="${e(row.key)}:from" aria-label="${e(row.field)}开始" placeholder="开始" value="${e(dates[0]||'')}"><span>~</span><input class="bip-input" name="${e(row.key)}:to" aria-label="${e(row.field)}结束" placeholder="结束" value="${e(dates[1]||'')}"><button type="button" class="bip-button bip-borderless" aria-label="选择${e(row.field)}" data-editor-date-open>${icon('calendar')}</button></div></div>`;
    if(row.type==='select')return UI.selectMarkup({label:row.field+'条件值',options:row.options||[],caption:row.value||row.placeholder||''},row.value||'','scheme-value-'+row.key);
    if(row.tags)return `<div class="${c('tagsValue')}">${row.tags.map(tag=>`<button type="button" class="bip-button" data-editor-tag aria-pressed="${row.selectedTags?.includes(tag)||false}">${e(tag)}</button>`).join('')}<button type="button" class="${c('tagCaret')}" aria-label="更多${e(row.field)}" ${advanced?`data-editor-tag-options="${e(JSON.stringify(row.moreTags||[]))}" ${row.moreTags?.length?'':'hidden'}`:''}>${icon('chevron-down')}</button></div>`;
    const reference=queryReference(row);
    return `<div class="${c('valueInput')}"><input class="bip-input" type="${row.type==='number'?'number':'text'}" aria-label="${e(row.field)}条件值" placeholder="${e(row.placeholder||'')}" value="${e(reference?queryReferenceLabel(row):row.value||'')}" ${reference?`readonly data-query-reference-values="${e(JSON.stringify(queryReferenceValues(row)))}" data-query-reference-unresolved="${e(row.referenceUnresolved||'')}"`:''}>${row.selector?`<button type="button" class="bip-button bip-borderless" aria-label="选择${e(row.field)}" data-editor-reference>${icon('list')}</button>`:''}</div>`;
  }
  function conditionRow(row,advanced=false){
    const operators=row.operator==='区间'?['区间']:(row.selector||row.tags||row.type==='select')?['在列表中','不在列表中','等于','不等于','非空','为空']:['非空','为空','包含','结束以','开始以','不等于','等于','大于等于','小于等于','大于','小于','多包含'];
    if(advanced)return `<div class="bip-editor-conditionRow ${row.visible===false?'bip-advanced-hidden':''}" data-query-preset="${e(row.preset||'')}" data-advanced-dates="${e(JSON.stringify(row.dates||['','']))}" data-extra-tags="${e((row.extraTags||[]).join('|'))}" data-editor-row="${e(row.key)}" data-editor-candidate="${e(row.candidateKey||row.key)}">${UI.advancedQueryRowContent({label:row.field,required:row.required,drag:icon('drag'),operator:UI.selectMarkup({label:row.field+'运算符',options:operators},row.operator,'scheme-operator-'+row.key),value:value(row,true),tools:`<button type="button" class="bip-button bip-borderless" aria-label="显示或隐藏${e(row.field)}条件" data-editor-visibility>${icon('scheme-eye')}</button><button type="button" class="bip-button bip-borderless" aria-label="删除${e(row.field)}条件" data-editor-remove>${icon('scheme-delete')}</button>`})}</div>`;
    return `<div class="bip-editor-conditionRow ${row.visible===false?'bip-advanced-hidden':''}" data-query-preset="${e(row.preset||'')}" data-advanced-dates="${e(JSON.stringify(row.dates||['','']))}" data-extra-tags="${e((row.extraTags||[]).join('|'))}" data-editor-row="${e(row.key)}" data-editor-candidate="${e(row.candidateKey||row.key)}"><span class="bip-editor-dragHandle" ${advanced?'draggable="true"':''} aria-label="拖动排序${e(row.field)}">${icon('drag')}</span>${advanced?`<div class="bip-advanced-caption">${row.required?'<span class="bip-advanced-required">*</span>':''}${e(row.field)}</div>`:`<div class="bip-editor-fieldSelect"><input class="bip-input" aria-label="${e(row.field)}条件名称" value="${e(row.field)}"><span>CN</span></div>`}<div class="bip-editor-operatorSelect">${UI.selectMarkup({label:row.field+'运算符',options:operators},row.operator,'scheme-operator-'+row.key)}</div><div class="bip-editor-conditionValue">${value(row,advanced)}</div><div class="bip-editor-conditionTools"><button type="button" class="bip-button bip-borderless" aria-label="${advanced?'显示或隐藏':'设置'}${e(row.field)}条件" ${advanced?'data-editor-visibility':'data-editor-settings'}>${icon(advanced?'scheme-eye':'scheme-settings')}</button><button type="button" class="bip-button bip-borderless" aria-label="删除${e(row.field)}条件" data-editor-remove>${icon('scheme-delete')}</button></div></div>`;
  }
  UI.openSchemeEditor=(scheme,mode='edit')=>{
    const data=UI.data.schemeEditor;if(!data)return UI.message('此数据集未配置方案编辑面板','warning');
    const advanced=mode==='advanced', advancedData=data.ADVANCED_FILTER;
    const initial=advanced?(UI.queryView?{CANDIDATE_FIELDS:UI.queryView.state.candidates,CONDITION_ROWS:UI.queryView.state.rows}:advancedData.states[advancedData.activeScheme]):data;
    let currentState=initial;
    const candidates=state=>projectQueryCandidates(state.CANDIDATE_FIELDS,state.CONDITION_ROWS).map(([key,label,checked])=>UI.advancedQueryCandidate({label,selected:checked,attributes:`data-candidate-key="${e(key)}" data-candidate-label="${e(label)}"`})).join('');
    if(standard())UI.refreshNativeList?.();
    const c=name=>`bip-editor-${name}`;
    const dialog = (advanced?UI.createAdvancedQueryShell:UI.createSchemeEditorShell)({
      title: advanced ? '高级查询' : mode === 'create' ? '新增方案' : '设置方案',
      dialogClass: 'bip-editor-source-scheme'+(advanced?' bip-editor-source-advanced':''), titleId: 'scheme-editor-title', closeAction: 'editor-cancel', closeLabel: '关闭方案编辑器', closeClass: 'yd-icon-button',
      side: `<div class="bip-editor-sideHeader"><span>候选条件</span><button type="button" class="bip-button bip-borderless bip-editor-search-icon" aria-label="搜索候选条件" data-editor-search-toggle>${icon('search')}</button></div><input class="bip-input bip-editor-candidateSearch" placeholder="请输入关键字" aria-label="候选条件关键字" hidden><div class="bip-editor-candidateList">${candidates(initial)}</div><button type="button" class="bip-editor-customFieldButton" ${advanced?'hidden':''}>${queryIcon('zidingyitiaozheng')}<span>自定义查询条件</span></button>`,
      main: `${advanced?`<div class="bip-advanced-schemes"><span>查询方案</span>${advancedData.schemes.map(name=>`<button type="button" class="bip-button" data-editor-scheme="${e(name)}" aria-pressed="${name===(UI.queryView?.state.scheme||advancedData.activeScheme)}">${e(advancedData.schemeLabels?.[name]||name)}</button>`).join('')}<button type="button" class="bip-button bip-advanced-schemes-more" aria-label="更多查询方案" data-editor-schemes-more>${icon('date-caret')}</button></div>`:`<div class="bip-editor-metaBar"><label><input class="bip-check" type="checkbox" name="autoQuery"><span>自动查询</span></label><label><input class="bip-check" type="checkbox" name="defaultScheme"><span>设为默认方案</span></label></div>`}<div class="bip-editor-conditionCanvas">${initial.CONDITION_ROWS.map(row=>conditionRow(row,advanced)).join('')}</div>`,
      footer: advanced?UI.advancedQueryFooter({queryAttributes:'data-editor-query'}):`<button type="button" class="bip-button bip-confirm-cancel" data-action="editor-cancel">取消</button><button type="button" class="bip-button bip-primary" data-action="editor-save">保存</button>`,
    });
    if(advanced)UI.bindAdvancedQueryReorder(dialog,{rowSelector:'[data-editor-row]',onMove:(dragged,target,after)=>UI.queryView?.move(dragged.dataset.editorRow,target.dataset.editorRow,after)});
    const switchAdvanced=name=>{
      currentState=UI.queryView?UI.queryView.select(name):advancedData.states[name];
      dialog.querySelector('.bip-editor-candidateList').innerHTML=candidates(currentState);
      dialog.querySelector('.bip-editor-conditionCanvas').innerHTML=currentState.CONDITION_ROWS.map(row=>conditionRow(row,true)).join('');
      dialog.querySelectorAll('[data-editor-scheme]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.editorScheme===name)));
      dialog.querySelector('.bip-editor-conditionCanvas').scrollTop=0;UI.mount(dialog);
    };
    UI.bindAdvancedQuerySearch(dialog);
    dialog.addEventListener('click',event=>{
      const button=event.target.closest('button');if(!button)return;
      const row=button.closest('[data-editor-row]');
      if(button.dataset.candidateKey){
        if([...dialog.querySelectorAll('[data-editor-row]')].some(node=>(node.dataset.editorCandidate||node.dataset.editorRow)===button.dataset.candidateKey))return;
        const field=advanced&&UI.queryView?UI.queryView.add(button.dataset.candidateKey):data.FIELD_CONFIG?.[button.dataset.candidateKey];if(!field)return;
        dialog.querySelector('.bip-editor-conditionCanvas').insertAdjacentHTML('beforeend',conditionRow({...field,candidateKey:button.dataset.candidateKey},advanced));
        button.disabled=true;button.classList.add('bip-editor-candidateItemMuted');button.insertAdjacentHTML('beforeend','<i class="bip-glyph" aria-hidden="true">&#xe658;</i>');UI.mount(dialog);
      }
      if(button.hasAttribute('data-editor-remove')){if(advanced&&UI.queryView)UI.queryView.remove(row.dataset.editorRow);const key=row.dataset.editorCandidate||row.dataset.editorRow;row.remove();const candidate=dialog.querySelector('[data-candidate-key="'+key+'"]');if(candidate){const present=[...dialog.querySelectorAll('[data-editor-row]')].some(node=>(node.dataset.editorCandidate||node.dataset.editorRow)===key);candidate.disabled=present;candidate.classList.toggle('bip-editor-candidateItemMuted',present);if(!present)candidate.querySelector('.bip-glyph')?.remove();}}
      if(button.dataset.editorScheme){switchAdvanced(button.dataset.editorScheme);return;}
      if(button.hasAttribute('data-editor-schemes-more')){
        const content=document.createElement('div');content.className='bip-advanced-scheme-menu';
        content.innerHTML=advancedData.schemes.map(name=>`<button type="button" class="bip-button" data-advanced-choice="${e(name)}">${e(name)}</button>`).join('');
        const pop=UI.popover(button,content,{width:180,placement:'bottomRight',label:'查询方案'});
        content.addEventListener('click',event=>{const item=event.target.closest('[data-advanced-choice]');if(item){switchAdvanced(item.dataset.advancedChoice);pop.close();}});return;
      }
      if(button.hasAttribute('data-editor-query')){if(UI.queryView)UI.queryView.apply();dialog.close();if(!UI.queryView)UI.message('已模拟高级查询');return;}
      if(button.hasAttribute('data-editor-settings')){
        const content=document.createElement('div');content.className='bip-scheme-condition-settings';
        content.innerHTML=[['autoQuery','查询方式',['值改变查询','手动查询'],['true','false'],'false'],['required','是否必填',['必填','非必填'],['true','false'],'false'],['editable','是否允许修改',['允许','不允许'],['true','false'],'true']].map(([key,label,labels,values,fallback])=>`<div><span>${label}${key==='autoQuery'?icon('scheme-help'):''}</span><div role="radiogroup" aria-label="${label}">${labels.map((text,index)=>`<label><input type="radio" name="${row.dataset.editorRow}-${key}" value="${values[index]}" data-editor-setting="${key}" ${(row.dataset[key]??fallback)===values[index]?'checked':''}><span>${text}</span></label>`).join('')}</div></div>`).join('');
        content.addEventListener('change',event=>row.dataset[event.target.dataset.editorSetting]=event.target.value);
        UI.popover(button,content,{width:321,placement:'bottomRight',label:'条件设置'}).classList.add('bip-scheme-editor-settings-popover');
      }
      if(button.dataset.editorPreset){const range=row.querySelector('[data-ui="date-range"]'),dates=UI.dates.preset(button.dataset.editorPreset);range.querySelectorAll('input').forEach((input,index)=>input.value=dates[index].replaceAll('-','/'));UI.refreshDateRange(range);row.querySelectorAll('[data-editor-preset]').forEach(item=>item.classList.toggle('bip-editor-quickRangeActive',item===button));}
    });
    if(UI.model.sourceRecords){UI.recordSchemeFlags ||= {};dialog.querySelectorAll('[name=autoQuery],[name=defaultScheme]').forEach(input=>{input.checked=Boolean(UI.recordSchemeFlags[input.name]);input.addEventListener('change',()=>UI.recordSchemeFlags[input.name]=input.checked);});}
    dialog.save=saveAs=>{
      if(advanced){dialog.close();UI.message(saveAs?'已模拟另存为新方案':'已模拟保存方案');return;}
      if(standard()||UI.model.sourceRecords){dialog.close();UI.message(saveAs?'已模拟另存为新方案':'已模拟保存方案');return;}
      const values=UI.search.values(document.querySelector('[data-ui="searchform"]'));
      const item={...scheme,values,autoQuery:dialog.querySelector('[name=autoQuery]').checked,defaultScheme:dialog.querySelector('[name=defaultScheme]').checked};
      if(mode==='create'||saveAs){const schemes=UI.read(`schemes:${UI.model.key}`,[]);item.id=`scheme-${Date.now()}`;item.name=`${scheme.name}副本${schemes.length+1}`;schemes.push(item);if(!UI.write(`schemes:${UI.model.key}`,schemes))return UI.message('方案保存失败，请允许本地存储','warning');}
      else{const overrides=UI.read(`scheme-overrides:${UI.model.key}`,{});overrides[item.id]=item;if(!UI.write(`scheme-overrides:${UI.model.key}`,overrides))return UI.message('方案保存失败，请允许本地存储','warning');}
      UI.activeScheme=item.id;UI.renderSchemes();dialog.close();UI.message(saveAs?'已另存为新方案':'方案已保存');
    };
    dialog.addEventListener('close',()=>{dialog.remove();if(standard())UI.refreshNativeList?.();document.querySelector('.bip-scheme')?.focus();});document.body.append(dialog);dialog.showModal();UI.placeDialog(dialog);dialog.style.top='var(--yd-scheme-editor-top)';UI.mount(dialog);bindConditionValues(dialog,advanced&&UI.queryView?node=>UI.queryView.capture(node,true):undefined);
  };
  function initSyncedQuery(){
    const source=UI.data?.schemeEditor,root=document.querySelector('[data-query-sync]');
    if(UI.model?.businessProduction||!source?.ADVANCED_FILTER||!root)return;
    const reference=referenceSchemePage(),data=reference?UI.referenceQueryData(source,UI.getSchemes(),UI.read(`active-scheme:${UI.model.key}`,UI.activeScheme),UI.model.defaults):source;
    if(reference){UI.data.schemeEditor=data;UI.activeScheme=data.ADVANCED_FILTER.activeScheme;}
    const state=UI.createQueryState(data),form=root.querySelector('form'),fields=root.querySelector('.bip-query-fields');
    form.id||=root.querySelector('.bip-query-submit').getAttribute('form')||'list-search';form.dataset.submit='synced-query-submit';
    const originalApply=UI.search.apply,originalSetValues=UI.search.setValues,originalValues=UI.search.values,scopeRows=UI.tableScopeRows;
    const table=()=>UI.tables.get(form.dataset.target);
    const legacy=originalValues(form),aliases=data.ADVANCED_FILTER.queryKeys||{};
    function setValues(values){
      state.clear();
      for(const row of state.rows){const alias=Object.keys(aliases).find(key=>aliases[key]===row.key),item=values[row.key]??values[alias];
        if(row.tags)row.selectedTags=Array.isArray(item)?[...item]:item?[item]:[];
        else if(row.type==='date-range'||row.type==='quick-date')row.dates=Array.isArray(item)?[...item]:[values[(alias||row.key)+':from']||'',values[(alias||row.key)+':to']||''];
        else if(queryReference(row))restoreQueryReference(row,item);
        else row.value=item??'';
      }
    }
    if(!reference)setValues(legacy);state.commit();
    root.classList.add('bip-synced-query','bip-editor-source-scheme');root.dataset.syncedQuery='true';
    const controls=document.createElement('div');controls.className='bip-query-expand-controls';root.append(controls);
    function renderSchemes(){
      root.querySelector('.bip-scheme').innerHTML=caption(data.ADVANCED_FILTER.schemeLabels?.[state.scheme]||state.scheme);
      root.querySelector('#list-schemes').className='bip-scheme-popover';
      root.querySelector('#list-schemes').innerHTML=`<div class="bip-scheme-panel"><div class="bip-scheme-panel-title">查询方案列表</div><div class="bip-scheme-items">${data.ADVANCED_FILTER.schemes.map(name=>`<button type="button" class="bip-scheme-item-body" data-action="synced-query-scheme" data-name="${e(name)}" aria-pressed="${name===state.scheme}">${e(data.ADVANCED_FILTER.schemeLabels?.[name]||name)}</button>`).join('')}</div><button type="button" class="bip-scheme-add" data-action="scheme-create">${icon('plus')}<span>新增方案</span></button></div>`;
    }
    function layout(){
      const tokens=getComputedStyle(root),inset=parseFloat(tokens.getPropertyValue('--yd-space-16')),gap=parseFloat(tokens.getPropertyValue('--yd-space-4')),caretSpace=parseFloat(tokens.getPropertyValue('--yd-space-20'))+gap,border=parseFloat(tokens.getPropertyValue('--yd-space-px'));
      const columns=getComputedStyle(fields).gridTemplateColumns.split(' ').length,rows=[...fields.children],overflow=rows.length>columns;
      if(!overflow){state.expanded=false;state.pinned=false;}
      rows.forEach((row,index)=>row.hidden=!state.expanded&&index>=columns);
      controls.hidden=!overflow;controls.innerHTML=overflow?`${state.pinned?'':`<button type="button" class="bip-button" data-action="synced-query-expand" aria-expanded="${state.expanded}" aria-label="${state.expanded?'收起查询条件':'展开查询条件'}" title="${state.expanded?'收起':'展开'}">${queryIcon(state.expanded?'arrow-down':'xiangxia-copy')}</button>`}${state.expanded?`<button type="button" class="bip-button" data-action="synced-query-pin" aria-pressed="${state.pinned}" aria-label="${state.pinned?'取消固定查询区':'固定查询区'}" title="${state.pinned?'取消固定':'固定'}">${queryIcon(state.pinned?'budingzhu_xiao':'dingzhu_xiao')}</button>`:''}`:'';
      for(const row of rows){
        if(row.hidden)continue;
        const quick=[...row.querySelectorAll('[data-editor-quick-date]')];
        if(quick.length){quick.forEach(button=>button.hidden=false);const width=row.querySelector('.bip-editor-conditionValue').clientWidth-inset,reserve=quick.at(-1).getBoundingClientRect().width;let used=0,overflow=false;for(const button of quick.slice(0,-1)){const next=button.getBoundingClientRect().width-border;overflow||=used+next+reserve>width;button.hidden=overflow;if(!overflow)used+=next;}}
        const tags=[...row.querySelectorAll('[data-editor-tag]')],caret=row.querySelector('.bip-editor-tagCaret');if(!tags.length)continue;
        tags.forEach(tag=>tag.hidden=false);
        const width=row.querySelector('.bip-editor-tagsValue').clientWidth-inset;let used=0;const hidden=[];
        for(const tag of tags){const next=tag.getBoundingClientRect().width+gap;if(used+next+caretSpace>width){tag.hidden=true;hidden.push(tag.textContent);}else used+=next;}
        const config=state.rows.find(item=>item.key===row.dataset.editorRow),options=[...hidden,...(config.moreTags||[])];
        if(caret){caret.hidden=!options.length;caret.dataset.editorTagOptions=JSON.stringify(options);}
      }
    }
    function render(){
      fields.innerHTML=state.rows.filter(row=>row.visible!==false).map(row=>`<div class="bip-query-field" data-editor-row="${e(row.key)}"><span>${row.required?'<b class="bip-advanced-required">*</b>':''}${e(row.field)}</span><div class="bip-editor-conditionValue">${value(row,true)}</div></div>`).join('');
      for(const node of fields.children){const row=state.rows.find(item=>item.key===node.dataset.editorRow);node.dataset.queryPreset=row.preset||'';node.dataset.advancedDates=JSON.stringify(row.dates||['','']);node.dataset.extraTags=(row.extraTags||[]).join('|');
        node.querySelectorAll('[data-editor-quick-date]').forEach(button=>{const active=button.dataset.editorQuickDate===row.preset||(button.dataset.editorQuickDate==='mdf'&&!!row.preset&&!['0','-1','-7'].includes(row.preset));button.setAttribute('aria-pressed',String(active));button.classList.toggle('bip-editor-quickRangeActive',active);});
      }
      UI.mount(fields);renderSchemes();layout();
    }
    function renderTags(){
      const box=form.querySelector('[data-selected-filters]');
      const tags=state.applied.flatMap(row=>{
        const selected=row.tags?[...(row.selectedTags||[]),...(row.extraTags||[])].join('、'):row.type==='date-range'||row.type==='quick-date'?(row.dates||[]).filter(Boolean).length?(row.dates||[]).join(' ~ '):'':row.value;
        return selected?[{key:row.key,text:row.field+': '+selected}]:[];
      });
      form.filterTags=tags;box.innerHTML=tags.length?tags.map(tag=>`<span class="yd-tag" data-tag-key="${e(tag.key)}"><span>${e(tag.text)}</span><button type="button" class="bip-tag-close" data-action="synced-query-clear" data-key="${e(tag.key)}" aria-label="清除${e(state.applied.find(row=>row.key===tag.key).field)}">${icon('close')}</button></span>`).join(''):'<span class="bip-selected-empty">空</span>';
      UI.arrangeSelectedFilters?.(form);
    }
    function apply(){state.commit();if(!UI.model.referenceFidelity&&Object.values(table().filters||{}).some(filter=>filter?.operator==='native-in')){table().filters={};table().nativeFilterDrafts={};}table().query={};table().page=1;UI.resetNativeList?.(table());table().render();renderTags();return true;}
    const capture=(node,fromDialog=false)=>{const row=state.rows.find(item=>item.key===node.dataset.editorRow);if(!row)return;state.update(row.key,readCondition(node,row));if(fromDialog)render();};
    UI.queryView={root,form,state,render,renderSchemes,capture,apply,move(key,target,after){state.move(key,target,after);render();},select(name){if(!data.ADVANCED_FILTER.states[name])return;state.select(name);if(reference){UI.activeScheme=name;UI.write(`active-scheme:${UI.model.key}`,name);}render();return {CANDIDATE_FIELDS:state.candidates,CONDITION_ROWS:state.rows};},add(key){const row=state.add(key);render();return row;},remove(key){state.remove(key);render();}};
    UI.tableScopeRows=target=>target===table()?scopeRows(target).filter(record=>UI.matchesQuery(record,state.applied,data.ADVANCED_FILTER.bindings)):scopeRows(target);
    UI.search.apply=target=>target===form?apply():originalApply(target);
    UI.search.setValues=(target,values)=>{if(target!==form)return originalSetValues(target,values);setValues(values);render();};
    UI.search.values=target=>target===form?Object.fromEntries(state.rows.map(row=>[row.key,row.tags?[...(row.selectedTags||[]),...(row.extraTags||[])]:row.type==='date-range'||row.type==='quick-date'?row.dates||['','']:queryReference(row)?queryReferenceStored(row):row.value||''])):originalValues(target);
    bindConditionValues(root,node=>capture(node));
    UI.on('synced-query-submit',apply);
    UI.on('synced-query-expand',()=>{state.expanded=!state.expanded;layout();});
    UI.on('synced-query-pin',()=>{state.pinned=!state.pinned;layout();});
    UI.on('synced-query-scheme',button=>{UI.queryView.select(button.dataset.name);apply();});
    UI.on('synced-query-clear',button=>{state.clear(button.dataset.key);render();apply();});
    new ResizeObserver(layout).observe(fields);render();apply();
  }
  UI.matchesQuery=(record,conditions,bindings={})=>conditions.every(row=>{
    const reference=queryReference(row),fields=(reference?.queryKeys||bindings[row.key]||[row.key]).map(key=>String(record[key]??'')),operator=row.operator;
    if(operator==='为空')return fields.every(value=>!value);if(operator==='非空')return fields.some(Boolean);
    if(row.tags){const selected=[...(row.selectedTags||[]),...(row.extraTags||[])];if(!selected.length)return true;const matched=fields.some(value=>selected.includes(value));return ['不在列表中','不等于'].includes(operator)?!matched:matched;}
    if(row.type==='date-range'||row.type==='quick-date'){const [from='',to='']=row.dates||[];return !from&&!to||fields.some(value=>value&&(!from||value.replaceAll('/','-')>=from.replaceAll('/','-'))&&(!to||value.replaceAll('/','-').slice(0,10)<=to.replaceAll('/','-')));}
    const ids=queryReferenceValues(row);
    if(reference&&row.referenceUnresolved)return false;
    if(reference&&ids.length){
      const options=queryReferenceOptions(reference),selected=ids.map(id=>options.find(option=>option.value===id));
      if(selected.some(option=>!option)||!['在列表中','不在列表中'].includes(operator)&&ids.length!==1)return false;
      const keys=reference.queryKeys||bindings[row.key]||[row.key];
      const matched=selected.some(option=>keys.some(key=>String(record[key]??'')===String(option.data?.queryValue??option.value)));
      return ['不在列表中','不等于'].includes(operator)?!matched:matched;
    }
    if(reference)return !row.value;
    const target=String(row.value??'');if(!target)return true;
    const compare=value=>operator==='等于'?value===target:operator==='不等于'?value!==target:operator==='开始以'?value.startsWith(target):operator==='结束以'?value.endsWith(target):['大于','大于等于','小于','小于等于'].includes(operator)?value!==''&&({'大于':Number(value)>Number(target),'大于等于':Number(value)>=Number(target),'小于':Number(value)<Number(target),'小于等于':Number(value)<=Number(target)}[operator]):operator==='多包含'?target.split(/[,，;；]/).some(part=>value.toLowerCase().includes(part.trim().toLowerCase())):value.toLowerCase().includes(target.toLowerCase());
    return fields.some(compare);
  });
  document.addEventListener('DOMContentLoaded',initSyncedQuery,{once:true});

  UI.on('scheme-settings',target=>UI.openSchemeEditor(UI.getSchemes().find(s=>s.id===target.dataset.id)));
  UI.on('scheme-create',()=>UI.openSchemeEditor(UI.getSchemes().find(s=>s.id===(UI.activeScheme||'default'))||UI.getSchemes()[0],'create'));
  UI.on('scheme-remove',target=>{
    const scheme=UI.getSchemes().find(s=>s.id===target.dataset.id);if(!scheme)return;
    if(standard()&&!schemeMode())return UI.message(`删除${scheme.name}`);
    if(UI.model.sourceRecords)return UI.message(`${scheme.name} - 删除`,'info');
    if(UI.model.schemes.some(s=>s.id===scheme.id))return UI.message('预设方案不能删除','warning');
    if(schemeMode())return UI.removeBusinessScheme(scheme);
    UI.confirm('删除查询方案',`确定删除${scheme.name}？`,()=>{const list=UI.read(`schemes:${UI.model.key}`,[]).filter(s=>s.id!==scheme.id);if(!UI.write(`schemes:${UI.model.key}`,list))return false;if(!schemeMode()||UI.activeScheme===scheme.id){UI.activeScheme='default';UI.write(`active-scheme:${UI.model.key}`,'default');UI.setAdvancedConditions?.([],{apply:false});UI.applyPendingAdvanced?.();const form=document.querySelector('[data-ui="searchform"]');UI.search.setValues(form,UI.model.defaults);UI.search.apply(form);}UI.renderSchemes();});
  });
  UI.on('editor-cancel',target=>target.closest('dialog').close());
  UI.on('editor-save',target=>target.closest('dialog').save(false));
  UI.on('editor-save-as',target=>target.closest('dialog').save(true));
  UI.queryPanelIcon = queryIcon;
})(window.DeliveryUI);
