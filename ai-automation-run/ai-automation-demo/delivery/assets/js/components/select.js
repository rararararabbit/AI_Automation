(function(UI){
  'use strict';
  UI.optionValue=option=>String((option&&typeof option==='object'?option.value:option)??'');
  UI.optionLabel=option=>String((option&&typeof option==='object'?option.label??option.text??option.value:option)??'');
  UI.declaredStatusTone=(column,...keys)=>{const map=column?.statusColors;if(!map)return null;for(const key of keys){if(key!=null&&map[String(key)])return map[String(key)];}return null};
  const multiple=field=>['list','table','tree-table'].includes(field.reference?.kind)&&field.reference.multiple===true;
  const listReference=field=>field.control==='reference'&&(!field.reference?.kind||field.reference.kind==='list');
  const frozen=field=>field.disabled===true||field.readonly===true||field.readOnly===true||field.editable===false;
  const copy=value=>Array.isArray(value)?[...value]:value;
  function normalize(value,multi){
    if(value==null||value==='')return multi?[]:'';
    if(multi){if(!Array.isArray(value))throw new TypeError('多选参照值必须为数组');return value.map(String);}
    if(Array.isArray(value))throw new TypeError('单选字段值不能为数组');
    return String(value);
  }
  // Used by the DOM control as well as the focused contract tests. Only initially
  // selected disabled reference IDs are locked; disabled candidates are never added.
  UI.selectState=(field,value,lockedKeys)=>{
    const multi=multiple(field),options=field.options||[],isReference=field.control==='reference'||!!field.reference;
    let current=normalize(value,multi);
    const initial=multi?current:current===''?[]:[current];
    const locked=new Set(lockedKeys??(isReference?initial.filter(key=>options.some(option=>UI.optionValue(option)===key&&option?.disabled===true)):[]));
    const result=(next,blocked)=>{const priorValue=copy(current);if(!blocked)current=next;return {changed:JSON.stringify(priorValue)!==JSON.stringify(current),priorValue,value:copy(current),...(blocked?{blocked}:{})};};
    return {
      multiple:multi,locked:[...locked],value:()=>copy(current),
      change(action,key){
        if(frozen(field))return result(current,'readonly');
        const keys=multi?current:current===''?[]:[current];key=String(key??'');
        if(action==='clear')return result(multi?keys.filter(item=>locked.has(item)):locked.has(current)?current:'',!multi&&locked.has(current)?'locked':null);
        if(action==='remove'){
          if(locked.has(key))return result(current,'locked');
          return result(multi?keys.filter(item=>item!==key):current===key?'':current);
        }
        const option=options.find(item=>UI.optionValue(item)===key);
        if(option===undefined||option?.disabled===true)return result(current,'disabled');
        if(!multi&&locked.size&&!locked.has(key))return result(current,'locked');
        if(multi&&locked.has(key))return result(current,'locked');
        return result(multi?(keys.includes(key)?keys.filter(item=>item!==key):[...keys,key]):key);
      }
    };
  };
  const label=(field,key)=>{
    const options=field.options||[],item=options.find(option=>UI.optionValue(option)===key),caption=item!==undefined?UI.optionLabel(item):field.reference?.selfLabel?UI.documentReference.display(field,key):key;
    // A business reference must let users distinguish equal names by the ID actually stored.
    return listReference(field)&&options.filter(option=>UI.optionLabel(option)===caption).length>1?caption+'（'+key+'）':caption;
  };
  function contents(field,value,locked,changed=false){
    const options=field.options||[],multi=multiple(field),keys=multi?value:value===''?[]:[value],blocked=frozen(field);
    if(multi)return keys.map(key=>'<span class="bip-form-select-tag" data-select-value="'+UI.escape(key)+'" title="'+UI.escape(label(field,key))+'"><span>'+UI.escape(label(field,key))+'</span>'+(!blocked&&!locked.includes(key)?'<button type="button" class="bip-form-select-tag-remove" data-action="select-remove" data-value="'+UI.escape(key)+'" data-keydown="select-remove-key" aria-label="移除'+UI.escape(label(field,key))+'"><span class="bip-glyph" aria-hidden="true">&#x'+UI.iconGlyphs.close+';</span></button>':'')+'</span>').join('')||'<span class="bip-form-select-placeholder">'+UI.escape(field.placeholder??'')+'</span>';
    return '<span class="'+(value===''?'bip-form-select-placeholder':'bip-form-select-label')+'">'+UI.escape(!changed&&field.caption!=null?field.caption:value===''?field.placeholder??'':label(field,value))+'</span>';
  }
  function markup(field,value,id,attributes='',referenceInput=false){
    if(field.reference?.selfLabel)field={...field,options:UI.documentReference.displayOptions(field)};
    const state=UI.selectState(field,value),current=state.value(),multi=state.multiple,readonly=frozen(field)&&!field.disabled;
    const config={label:field.label??'',reference:field.reference?{kind:field.reference.kind,multiple:multi,...(field.reference.selfLabel?{selfLabel:field.reference.selfLabel}:{})}:undefined,control:field.control,referenceInput,disabled:field.disabled===true,readonly,showSearch:!referenceInput&&(field.showSearch??listReference(field)),referenceSearchByIdentity:listReference(field)&&field.optionFilterProp==null,allowClear:field.allowClear===true,placeholder:field.placeholder,caption:field.caption,optionFilterProp:field.optionFilterProp??'value'};
    const hasValue=multi?current.length>0:current!=='';
    if(referenceInput&&multi)requestAutoLayout();
    return '<span class="bip-form-select" data-ui="select" data-options="'+UI.escape(JSON.stringify(field.options||[]))+'" data-select-config="'+UI.escape(JSON.stringify(config))+'" data-select-locked="'+UI.escape(JSON.stringify(state.locked))+'" data-multiple="'+multi+'" data-reference-auto="'+(referenceInput&&multi)+'" data-search="'+config.showSearch+'" data-has-value="'+hasValue+'" data-disabled="'+config.disabled+'" data-readonly="'+readonly+'">'
      +'<input type="hidden" '+(field.key?'name="'+UI.escape(field.key)+'" ':'')+'value="'+UI.escape(multi?JSON.stringify(current):current)+'" data-select-multiple="'+multi+'" '+(field.disabled?'disabled ':'')+attributes+'>'
      +'<span class="bip-form-select-trigger" id="'+UI.escape(id)+'" role="combobox" aria-label="'+UI.escape((referenceInput?'选择':'')+(field.label??''))+'" aria-expanded="false" aria-haspopup="'+(referenceInput?'dialog':'listbox')+'" aria-disabled="'+config.disabled+'" aria-readonly="'+readonly+'" tabindex="'+(frozen(field)?'-1':'0')+'" data-action="'+(referenceInput?'document-reference-open':'select-open')+'" data-keydown="'+(referenceInput?'document-reference-key':'select-key')+'" '+(field.required?'data-required="true" ':'')+(referenceInput?attributes:'')+'>'
      +'<span class="bip-form-select-values">'+contents(field,current,state.locked)+'</span>'
      +(config.showSearch&&!frozen(field)?'<input class="bip-form-select-search" type="text" hidden aria-label="搜索'+UI.escape(field.label??'')+'" autocomplete="off" tabindex="-1" data-action="select-search-open" data-input="select-search" data-keydown="select-key">':'')
      + '<span class="bip-form-select-arrow bip-glyph" aria-hidden="true">&#x'+UI.iconGlyphs[referenceInput?'list':'chevron-down']+';</span></span>'
      +(config.allowClear&&!frozen(field)?'<button type="button" class="bip-form-select-clear" data-action="select-clear" aria-label="清空'+UI.escape(field.label??'')+'"><span class="bip-glyph" aria-hidden="true">&#x'+UI.iconGlyphs['date-clear']+';</span></button>':'')+'</span>';
  };
  UI.selectMarkup=(field,value,id,attributes='')=>markup(field,value,id,attributes);
  UI.referenceInputMarkup=(field,value,id,attributes='')=>markup(field,value,id,attributes,true);
  const config=root=>({...JSON.parse(root.dataset.selectConfig),options:JSON.parse(root.dataset.options)});
  const inputOf=root=>root.querySelector('input[type="hidden"]');
  const triggerOf=root=>root.querySelector('.bip-form-select-trigger');
  const read=(root,field=config(root))=>{const value=inputOf(root).value;return normalize(multiple(field)?JSON.parse(value||'[]'):value,multiple(field));};
  const stateOf=root=>UI.selectState(config(root),read(root),JSON.parse(root.dataset.selectLocked));
  const autoRoots=new Set();let autoFrame=0,autoResize,autoMutation,autoFonts=false;
  function requestAutoLayout(){
    if(typeof document==='undefined'||typeof requestAnimationFrame!=='function')return;
    if(!autoMutation&&typeof MutationObserver!=='undefined'){
      autoMutation=new MutationObserver(records=>{
        if(records.some(record=>[...record.addedNodes,...record.removedNodes].some(node=>node.nodeType===1&&(node.matches('[data-reference-auto="true"]')||node.querySelector('[data-reference-auto="true"]')))))requestAutoLayout();
      });
      autoMutation.observe(document.documentElement,{childList:true,subtree:true});
    }
    if(!autoResize&&typeof ResizeObserver!=='undefined')autoResize=new ResizeObserver(entries=>{for(const {target} of entries)if(target.isConnected)layoutAuto(target);});
    if(!autoFonts&&document.fonts){autoFonts=true;document.fonts.ready.then(requestAutoLayout);}
    if(autoFrame)return;
    autoFrame=requestAnimationFrame(()=>{
      autoFrame=0;
      for(const root of autoRoots)if(!root.isConnected){autoResize?.unobserve(root);root.morePanel?.close();autoRoots.delete(root);}
      for(const root of document.querySelectorAll('[data-reference-auto="true"]')){
        if(!autoRoots.has(root)){autoRoots.add(root);autoResize?.observe(root);}
        layoutAuto(root);
      }
    });
  }
  function layoutAuto(root){
    if(!root.isConnected)return;
    const field=config(root),values=root.querySelector('.bip-form-select-values'),tags=[...values.querySelectorAll('.bip-form-select-tag')],width=values.getBoundingClientRect().width;
    if(width<=0)return;
    tags.forEach(tag=>{tag.hidden=false;});
    let more=values.querySelector('.bip-form-select-more');
    if(!more){more=document.createElement('button');more.type='button';more.className='bip-form-select-more';more.dataset.action='select-more';more.dataset.keydown='select-more-key';more.innerHTML='<span></span>';values.append(more);}
    more.hidden=true;more.disabled=field.disabled===true;
    const widths=tags.map(tag=>tag.getBoundingClientRect().width),gap=parseFloat(getComputedStyle(values).columnGap)||0;
    let keep=tags.length,total=widths.reduce((sum,value)=>sum+value,0)+gap*Math.max(0,tags.length-1);
    if(total>width){
      more.hidden=false;
      do{
        keep--;more.firstElementChild.textContent='+ '+(tags.length-keep);
        total=widths.slice(0,keep).reduce((sum,value)=>sum+value,0)+gap*keep+more.getBoundingClientRect().width;
      }while(keep>0&&total>width);
    }
    root.selectOmitted=tags.slice(keep).map(tag=>tag.dataset.selectValue);
    tags.forEach((tag,index)=>{tag.hidden=index>=keep;});
    more.title=root.selectOmitted.map(key=>label(field,key)).join('、');
    more.setAttribute('aria-label','显示其余'+root.selectOmitted.length+'项');
    more.setAttribute('aria-expanded',String(!!root.morePanel?.isConnected));
    if(!root.selectOmitted.length)root.morePanel?.close();else root.morePanel?.update();
  }
  function positionMore(root,panel){
    const box=triggerOf(root).getBoundingClientRect(),dialog=panel.closest('dialog[open]'),bounds=dialog&&getComputedStyle(dialog).transform!=='none'?dialog.getBoundingClientRect():null;
    const width=Math.min(Math.max(0,box.width-2),Math.max(0,innerWidth-16));panel.style.width=width+'px';
    const below=innerHeight-box.bottom-8,above=box.top-8,up=below<panel.scrollHeight&&above>below;
    panel.style.maxHeight=Math.max(20,(up?above:below))+'px';
    panel.dataset.placement=up?'top':'bottom';
    panel.style.left=(Math.max(8,Math.min(box.left+1,innerWidth-width-8))-(bounds?.left||0))+'px';
    panel.style.top=((up?Math.max(8,box.top-panel.offsetHeight-.5):box.bottom+.5)-(bounds?.top||0))+'px';
  }
  function openMore(target){
    const root=target.closest('[data-ui="select"]');if(!root||config(root).disabled)return;
    if(root.morePanel?.isConnected){root.morePanel.close();return;}
    layoutAuto(root);if(!root.selectOmitted?.length)return;
    const panel=document.createElement('div');panel.className='bip-form-select-overflow';panel.id=triggerOf(root).id+'-omitted';panel.setAttribute('role','tooltip');
    (triggerOf(root).closest('dialog[open]')||document.body).append(panel);root.morePanel=panel;
    panel.update=()=>{
      if(!root.isConnected||!root.selectOmitted?.length){panel.close();return;}
      panel.innerHTML=contents(config(root),root.selectOmitted,JSON.parse(root.dataset.selectLocked),true);
      panel.querySelectorAll('.bip-form-select-tag-remove').forEach(button=>{button.removeAttribute('data-action');button.removeAttribute('data-keydown');});
      const more=root.querySelector('.bip-form-select-more');more?.setAttribute('aria-expanded','true');more?.setAttribute('aria-controls',panel.id);
      positionMore(root,panel);
    };
    panel.addEventListener('click',event=>{
      const button=event.target.closest('.bip-form-select-tag-remove');if(!button)return;
      event.preventDefault();event.stopPropagation();commit(root,stateOf(root).change('remove',button.dataset.value));
    });
    const outside=event=>{if(!root.contains(event.target)&&!panel.contains(event.target))panel.close();};
    const escape=event=>{if(event.key==='Escape'){event.preventDefault();panel.close();(root.querySelector('.bip-form-select-more:not([hidden])')||triggerOf(root)).focus();}};
    const scroll=event=>{if(!panel.contains(event.target)&&!root.contains(event.target))panel.close();};
    const resize=()=>layoutAuto(root);
    const observer=new MutationObserver(()=>{if(!root.isConnected)panel.close();});
    panel.close=()=>{
      panel.remove();observer.disconnect();if(root.morePanel===panel)root.morePanel=null;
      const more=root.querySelector('.bip-form-select-more');more?.setAttribute('aria-expanded','false');more?.removeAttribute('aria-controls');
      document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',escape,true);window.removeEventListener('scroll',scroll,true);window.removeEventListener('resize',resize);
    };
    document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',escape,true);window.addEventListener('scroll',scroll,true);window.addEventListener('resize',resize);
    observer.observe(document.documentElement,{childList:true,subtree:true});panel.update();
  }
  function paint(root){
    const field=config(root),value=read(root,field),trigger=triggerOf(root);
    trigger.querySelector('.bip-form-select-values').innerHTML=contents(field,value,JSON.parse(root.dataset.selectLocked),root.dataset.selectChanged==='true');
    root.dataset.hasValue=String(multiple(field)?value.length>0:value!=='');
    if(root.dataset.referenceAuto==='true')layoutAuto(root);
  }
  function commit(root,result){
    if(result.blocked==='locked')UI.message?.('已选禁用项不能更改','warning');
    if(!result.changed)return false;
    const input=inputOf(root),field=config(root),value=result.value;
    input.dataset.selectPreviousValue=JSON.stringify(result.priorValue);
    input.value=multiple(field)?JSON.stringify(value):value;root.dataset.selectChanged='true';
    if(input.dataset.foreignDisplay&&!multiple(field)){
      const option=field.options.find(item=>UI.optionValue(item)===value),display=input.form?.elements.namedItem(input.dataset.foreignDisplay);
      if(display&&display!==input)display.value=option?.foreignLabel||'';
      document.querySelectorAll('[data-foreign-source-display]').forEach(node=>{if(node.dataset.foreignSourceDisplay===input.name)node.textContent=UI.model.businessProduction?UI.displayFieldValue(value):value||'—';});
    }
    paint(root);
    for(const type of ['input','change'])input.dispatchEvent(new CustomEvent(type,{bubbles:true,detail:{priorValue:copy(result.priorValue),value:copy(value),source:field.referenceInput?'reference-input':'select'}}));
    if(!root.isConnected){root.panel?.close();root.morePanel?.close();}
    return true;
  }
  function position(root,panel){
    const box=triggerOf(root).getBoundingClientRect(),dialog=panel.closest('dialog[open]'),bounds=dialog&&getComputedStyle(dialog).transform!=='none'?dialog.getBoundingClientRect():null;
    const width=Math.min(box.width,Math.max(0,innerWidth-16));panel.style.width=width+'px';panel.list.style.maxHeight='320px';
    const desired=panel.offsetHeight,below=innerHeight-box.bottom-10,above=box.top-10,up=below<desired&&above>below;
    panel.list.style.maxHeight=Math.min(320,Math.max(0,(up?above:below)-18))+'px';
    const left=Math.max(8,Math.min(Math.round(box.left)+1,innerWidth-width-8));
    const top=up?Math.max(8,box.top-panel.offsetHeight-2):box.bottom+2;
    panel.style.left=(left-(bounds?.left||0))+'px';panel.style.top=(top-(bounds?.top||0))+'px';
  }
  const isolatedSearchInputs=new WeakSet();
  function isolateSearchEvents(query){
    if(!query||isolatedSearchInputs.has(query))return;
    // Search edits filter the popup only. They are not business value changes
    // and must not reach parent form dirty/change listeners, including on blur.
    query.addEventListener('input',event=>{event.stopPropagation();open(query,false)?.update();});
    query.addEventListener('change',event=>event.stopPropagation());
    isolatedSearchInputs.add(query);
  }
  function open(target,toggle=true){
    const root=target.closest('[data-ui="select"]');if(!root||frozen(config(root))||config(root).referenceInput)return;
    if(root.panel?.isConnected){if(toggle)root.panel.close();return root.panel;}
    const input=inputOf(root),trigger=triggerOf(root);
    if(input.dataset.foreignDisplay){
      const binding=(UI.model.foreignEditBindings||[]).find(item=>item.displayKey===input.dataset.foreignDisplay);
      try{root.dataset.options=JSON.stringify(UI.foreignOptions(binding));}catch(error){UI.message?.(error.message+'；当前输入已保留','warning');return;}
    }
    const field=config(root),panel=document.createElement('div');
    panel.className='bip-form-select-options';panel.id=trigger.id+'-options';panel.setAttribute('role','listbox');panel.setAttribute('aria-label',field.label);
    if(multiple(field))panel.setAttribute('aria-multiselectable','true');
    panel.list=document.createElement('div');panel.list.className='bip-form-select-list';panel.append(panel.list);
    (trigger.closest('dialog[open]')||document.body).append(panel);root.panel=panel;root.dataset.selectOpen='true';
    trigger.setAttribute('aria-expanded','true');trigger.setAttribute('aria-controls',panel.id);
    const query=root.querySelector('.bip-form-select-search');
    if(query){isolateSearchEvents(query);query.hidden=false;}
    panel.activate=(button,scroll=false)=>{
      panel.list.querySelector('.is-active')?.classList.remove('is-active');
      panel.active=button;if(!button){trigger.removeAttribute('aria-activedescendant');query?.removeAttribute('aria-activedescendant');return;}
      button.classList.add('is-active');trigger.setAttribute('aria-activedescendant',button.id);query?.setAttribute('aria-activedescendant',button.id);
      if(scroll){const top=button.offsetTop-panel.list.offsetTop;if(top<panel.list.scrollTop)panel.list.scrollTop=top;else if(top+button.offsetHeight>panel.list.scrollTop+panel.list.clientHeight)panel.list.scrollTop=top+button.offsetHeight-panel.list.clientHeight;}
    };
    panel.update=()=>{
      const value=read(root),keys=multiple(field)?value:[value],needle=(query?.value||'').toLocaleLowerCase(),previous=panel.active?.dataset.value;
      const options=field.options.map((option,index)=>({option,index})).filter(({option})=>!needle||(field.referenceSearchByIdentity?[UI.optionValue(option),UI.optionLabel(option)].join(' '):String(option&&typeof option==='object'?option[field.optionFilterProp]??'':option)).toLocaleLowerCase().includes(needle));
      const empty = listReference(field)
        ? (field.options.length && needle ? '未找到匹配结果，请调整关键词' : '空')
        : '暂无数据';
      panel.list.innerHTML=options.length?options.map(({option,index})=>{const key=UI.optionValue(option),selected=keys.includes(key),disabled=option?.disabled===true;return '<button type="button" class="bip-form-select-option" id="'+UI.escape(panel.id+'-'+index)+'" role="option" tabindex="-1" data-value="'+UI.escape(key)+'" aria-selected="'+selected+'" aria-disabled="'+disabled+'" '+(disabled?'disabled':'')+'><span class="bip-form-select-option-label">'+UI.escape(label(field,key))+'</span>'+(multiple(field)?'<span class="bip-form-select-option-check" aria-hidden="true"></span>':'')+'</button>';}).join(''):'<div class="bip-form-select-empty" role="status">'+UI.escape(empty)+'</div>';
      const buttons=[...panel.list.querySelectorAll('[role="option"]:not(:disabled)')];
      panel.activate(buttons.find(button=>button.dataset.value===previous)||buttons.find(button=>button.getAttribute('aria-selected')==='true')||buttons[0]);position(root,panel);
    };
    panel.choose=button=>{
      if(!button||button.disabled)return;
      const result=stateOf(root).change('choose',button.dataset.value),multi=multiple(field);
      if(!multi)panel.close();
      commit(root,result);
      if(multi&&root.isConnected){if(query)query.value='';panel.update();query?.focus();}
      else (trigger.isConnected?trigger:document.getElementById(trigger.id))?.focus();
    };
    panel.addEventListener('pointerdown',event=>event.preventDefault());
    panel.addEventListener('click',event=>{const button=event.target.closest('[role="option"]');if(button)panel.choose(button);});
    panel.addEventListener('pointermove',event=>{const button=event.target.closest('[role="option"]');if(button&&!button.disabled)panel.activate(button);});
    panel.addEventListener('keydown',event=>key(root,event));
    const outside=event=>{if(!root.contains(event.target)&&!panel.contains(event.target))panel.close();};
    const escape=event=>{if(event.key==='Escape'){event.preventDefault();panel.close();trigger.focus();}};
    const scroll=event=>{if(!panel.contains(event.target)&&!root.contains(event.target))panel.close();};
    const resize=()=>position(root,panel);
    const observer=new MutationObserver(()=>{if(!root.isConnected)panel.close();});
    panel.close=()=>{
      panel.remove();observer.disconnect();if(root.panel===panel)root.panel=null;
      root.dataset.selectOpen='false';trigger.setAttribute('aria-expanded','false');trigger.removeAttribute('aria-activedescendant');
      if(query){query.value='';query.hidden=true;query.removeAttribute('aria-activedescendant');}
      document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',escape,true);window.removeEventListener('scroll',scroll,true);window.removeEventListener('resize',resize);
    };
    document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',escape,true);window.addEventListener('scroll',scroll,true);window.addEventListener('resize',resize);
    observer.observe(document.documentElement,{childList:true,subtree:true});panel.update();if(query)query.focus();return panel;
  }
  function key(root,event){
    if(!root||frozen(config(root)))return;
    const typing=event.target.classList.contains('bip-form-select-search'),wasOpen=!!root.panel;
    if(event.key==='Escape'){root.panel?.close();triggerOf(root).focus();return;}
    if(event.key==='Tab'){root.panel?.close();return;}
    if(['ArrowDown','ArrowUp','Enter'].includes(event.key)||event.key===' '&&!typing||['Home','End'].includes(event.key)&&!typing&&wasOpen){
      event.preventDefault();const panel=root.panel||open(triggerOf(root),false);if(!panel)return;
      if((event.key==='Enter'||event.key===' ')&&wasOpen){panel.choose(panel.active);return;}
      const buttons=[...panel.list.querySelectorAll('[role="option"]:not(:disabled)')];if(!buttons.length)return;
      let index=buttons.indexOf(panel.active);
      if(event.key==='Home')index=0;else if(event.key==='End')index=buttons.length-1;
      else if(wasOpen&&event.key==='ArrowDown')index=(index+1)%buttons.length;
      else if(wasOpen&&event.key==='ArrowUp')index=(index+buttons.length-1)%buttons.length;
      else if(!wasOpen&&event.key==='ArrowUp')index=buttons.length-1;
      panel.activate(buttons[Math.max(0,index)],true);
    }
  }
  UI.on('select-more',(target,event)=>{event.preventDefault();event.stopPropagation();openMore(target);});
  UI.on('select-more-key',(target,event)=>{event.stopPropagation();if(event.key==='Enter'||event.key===' '){event.preventDefault();openMore(target);}});
  UI.on('select-remove-key',(target,event)=>{event.stopPropagation();if(event.key==='Enter'||event.key===' '){event.preventDefault();target.click();}});
  UI.on('select-open',(target)=>open(target));
  UI.on('select-search-open',target=>open(target,false));
  UI.on('select-search',target=>{const root=target.closest('[data-ui="select"]');open(target,false)?.update();});
  UI.on('select-key',(target,event)=>key(target.closest('[data-ui="select"]'),event));
  UI.on('select-clear',(target,event)=>{event.preventDefault();event.stopPropagation();const root=target.closest('[data-ui="select"]');commit(root,stateOf(root).change('clear'));root.panel?.update();triggerOf(root).focus();});
  UI.on('select-remove',(target,event)=>{event.preventDefault();event.stopPropagation();const root=target.closest('[data-ui="select"]');commit(root,stateOf(root).change('remove',target.dataset.value));root.panel?.update();});
})(window.DeliveryUI);
