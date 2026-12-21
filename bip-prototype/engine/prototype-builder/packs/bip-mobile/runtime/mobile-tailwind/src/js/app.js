/* ============================================================
   mobile-tailwind UI 运行库（app）
   覆盖：mask/popup/toast/dialog/action-sheet/picker/表单控件/搜索
         /筛选下拉/工具栏更多/悬浮球/下拉刷新/图片上传/标签选择
   约束：纯 vanilla，0 依赖，0 远程请求；类名全部对位 mt-* 组件层
   ============================================================ */
(function () {
  'use strict';
  const UI = window.MobileUI;
  if (!UI) throw new Error('MobileUI 未加载：请先引入 core/delegate.js');
  // 动态弹层与静态构建使用相同的内联路径，避免 use 实例的额外栅格化。
  UI.inlineIcons = function (root) {
    root.querySelectorAll('svg use[href^="#icon-"]').forEach(use => {
      const glyph = document.getElementById(use.getAttribute('href').slice(1));
      if (glyph) use.replaceWith(...Array.from(glyph.childNodes, node => node.cloneNode(true)));
    });
  };

  /* ================= 1. 遮罩与弹层基础设施 ================= */
  const Layer = {
    mask(owner = Layer.stack[Layer.stack.length-1]) {
      if (!owner) return null;
      let node = owner.querySelector(':scope > [data-layer-mask]');
      if (!node) {
        node=document.createElement('div');
        node.className='mt-mask '+(owner.classList.contains('mt-center-popup')?'mt-center-popup-mask':'mt-popup-mask');
        node.dataset.layerMask=''; node.setAttribute('aria-hidden','true');
        node.style.background='rgba(17,17,17,0.5)'; node.style.opacity='1';
        node.innerHTML='<div class="mt-mask-aria-button" role="button" aria-label="背景蒙层"></div><div class="mt-mask-content"></div>';
        owner.prepend(node);
      }
      return node;
    },
    stack: [],
    push(node) {
      UI.inlineIcons(node);
      if (!Layer.stack.length) Layer.previousOverflow = document.documentElement.style.overflow;
      if (!node.isConnected) document.body.appendChild(node);
      node.removeAttribute('data-layer-closing'); node.style.pointerEvents = '';
      Layer.stack.push(node);
      const mask = Layer.mask(node);
      mask.hidden = false;
      mask.onclick = () => { const current = Layer.stack[Layer.stack.length-1]; if (current && current.dataset.closeOnMask !== 'false') { if (current.onMaskClose) current.onMaskClose(); Layer.close(current); } };
      node.hidden = false;
      node.setAttribute('data-layer-open', '');
      document.documentElement.style.overflow = 'hidden';
      requestAnimationFrame(() => node.setAttribute('data-layer-visible', ''));
    },
    close(node) {
      if (!node || node.hasAttribute('data-layer-closing')) return;
      node.setAttribute('data-layer-closing',''); node.style.pointerEvents='none';
      node.removeAttribute('data-layer-visible');
      node.removeAttribute('data-layer-open');
      const done = () => {
        node.hidden = true; node.remove();
        Layer.stack = Layer.stack.filter(x => x !== node);
        if (!Layer.stack.length) {
          document.documentElement.style.overflow = Layer.previousOverflow || '';
        }
      };
      setTimeout(done, 180);
    },
    closeTop() { Layer.close(Layer.stack[Layer.stack.length - 1]); },
  };
  UI.Layer = Layer;
  UI.closeTopLayer = () => Layer.closeTop();

  /* ================= 2. Toast ================= */
  UI.toast = function (text,type,duration) {
    document.querySelectorAll('[data-toast-root]').forEach(node=>node.remove());
    const icons={success:'arccheckmark-circle',warning:'arcalert-circle',error:'arcclose-circle'};
    const glyph=icons[type]&&document.getElementById('icon-'+icons[type]);
    const node=document.createElement('div'); node.className='mt-mask mt-toast-mask'; node.dataset.toastRoot='';
    node.setAttribute('aria-hidden','true'); node.style.cssText='pointer-events:none;background:rgba(17,17,17,0);opacity:1';
    node.innerHTML=`<div class="mt-mask-content"><div class="mt-toast-wrap"><div class="mt-toast-main ${glyph?'mt-toast-main-icon':'mt-toast-main-text'}" style="top:50%">
      ${glyph?`<div class="mt-toast-icon"><svg id="${icons[type]}" style="width:0.8rem;height:0.8rem" fill="currentColor" viewBox="0 0 1024 1024" width="0.32rem" height="0.32rem">${glyph.innerHTML}</svg></div>`:''}
      <div class="mt-auto-center mt-toast-loading-title"><div class="mt-auto-center-content"></div></div></div></div></div>`;
    UI.$('.mt-auto-center-content',node).textContent=text;
    document.body.appendChild(node);
    if (duration !== 0) setTimeout(()=>{node.remove();},duration ?? 3000);
    return {node,close:()=>node.remove()};
  };

  /* ================= 3. Dialog ================= */
  UI.dialog = function (options) {
    const opts = Object.assign({title:'',content:'',actions:[{text:'知道了',primary:true}],closeOnMaskClick:false},options || {});
    const hasContent=!!(opts.content || opts.contentNode);
    const node=document.createElement('div');
    node.className='mt-center-popup mt-dialog'; node.addEventListener('click',event=>event.stopPropagation()); node.setAttribute('role','tooltip'); node.dataset.dialog='';
    const rows=opts.actions.map(action=>Array.isArray(action)?action:[action]);
    const buttons=rows.map((row,r)=>`<div class="mt-dialog-action-row">${row.map((action,c)=>`<button type="button" class="mt-button mt-button-block mt-button-middle mt-button-default mt-dialog-button${action.primary?' mt-dialog-button-primary':''}${action.bold?' mt-dialog-button-bold':''}${action.danger?' mt-dialog-button-danger':''}" data-dialog-action="${r}:${c}"${action.disabled?' disabled':''}><span>${UI.escape(action.text)}</span></button>`).join('')}</div>`).join('');
    node.innerHTML=`<div class="mt-center-popup-wrap" role="dialog"><div style="opacity:1;pointer-events:unset"><div class="mt-center-popup-body mt-dialog-body${hasContent?' mt-dialog-with-content':''}"><div>
      ${opts.title?`<div class="mt-dialog-title" title="${UI.escape(opts.title)}">${UI.escape(opts.title)}</div>`:''}
      <div class="mt-dialog-content${hasContent?'':' mt-dialog-content-empty'}"><div class="mt-dialog-content-center"><div class="mt-dialog-content-center-c">${UI.escape(opts.content)}</div></div></div>
      <div class="mt-dialog-footer"><div class="mt-dialog-footer-custom" style="display:none"></div>${buttons}</div></div></div></div></div>`;
    if (opts.contentNode) node.querySelector('.mt-dialog-content').replaceChildren(opts.contentNode);
    node.dataset.closeOnMask=String(opts.closeOnMaskClick);
    UI.$$('[data-dialog-action]',node).forEach(button=>{
      let busy=false;
      button.addEventListener('click',async()=>{
        if (busy || button.disabled || node.hasAttribute('data-layer-closing')) return;
        const [r,c]=button.dataset.dialogAction.split(':').map(Number), action=rows[r][c];
        busy=true; button.disabled=true;
        try {
          if (action.onClick) await action.onClick(); else Layer.close(node);
        } catch (error) { UI.error(error); }
        finally { busy=false; button.disabled=!!action.disabled; }
      });
    });
    document.body.appendChild(node); Layer.push(node);
    return {node,close:()=>Layer.close(node)};
  };
  UI.confirm = function (content,onConfirm,options) {
    const opts=options || {};
    return UI.dialog({title:opts.title || '',content,closeOnMaskClick:opts.closeOnMaskClick !== false,
      actions:[[{text:opts.cancelText || '取消'},
        {text:opts.confirmText || '确定',primary:true,danger:!!opts.danger,onClick(){Layer.closeTop();return onConfirm?.();}}]]});
  };

  /* ================= 4. 底部弹层 / ActionSheet ================= */
  UI.popup = function (options) {
    const opts = Object.assign({ title: '', body: '', position: 'bottom', buttons: [], closeOnMaskClick: true }, options || {});
    const node = document.createElement('div');
    node.className = `mt-popup mt-popup-position-${opts.position}`;
    node.setAttribute('data-popup', '');
    const buttons = opts.buttons.map(b => `<div class="mt-popup-button${b.bold ? ' mt-popup-button-bold' : ''}" data-popup-button="${UI.escape(b.key || b.text)}">${UI.escape(b.text)}</div>`).join('');
    node.innerHTML = `
      <div class="mt-popup-body mt-popup-body-position-${opts.position}">
        ${opts.title ? `<div class="mt-popup-title">${UI.escape(opts.title)}</div>` : ''}
        <div class="mt-popup-content">${opts.body}</div>
        ${buttons ? `<div class="mt-popup-button-group-h">${buttons}</div>` : ''}
      </div>`;
    document.body.appendChild(node);
    node.dataset.closeOnMask = String(opts.closeOnMaskClick !== false);
    UI.$$('[data-popup-button]', node).forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-popup-button');
        const conf = opts.buttons.find(b => String(b.key || b.text) === key);
        if (conf && conf.onClick) conf.onClick(); else Layer.close(node);
      });
    });
    Layer.push(node);
    return { node, close: () => Layer.close(node) };
  };

  UI.actionSheet = function (options) {
    const opts = Object.assign({ title: '', description: '', items: [], cancelText: '取消' }, options || {});
    const node = document.createElement('div');
    node.className = 'mt-action-sheet mt-action-sheet-popup';
    node.innerHTML = `
      <div class="mt-action-sheet-button-list">
        ${opts.items.map((it, i) => `<div class="mt-action-sheet-button-item-wrapper" data-sheet-index="${i}">
            <div class="mt-action-sheet-button-item${it.danger ? ' mt-action-sheet-button-item-danger' : ''}">
              <div class="mt-action-sheet-button-item-name">${UI.escape(it.text)}</div>
              ${it.description ? `<div class="mt-action-sheet-button-item-description">${UI.escape(it.description)}</div>` : ''}
            </div></div>`).join('')}
        <div class="mt-action-sheet-button-item-wrapper"><div class="mt-action-sheet-button-item mt-action-sheet-button-item-bold" data-sheet-cancel>${UI.escape(opts.cancelText)}</div></div>
      </div>`;
    document.body.appendChild(node);
    UI.$$('[data-sheet-index]', node).forEach(el => {
      el.addEventListener('click', () => {
        const item = opts.items[Number(el.getAttribute('data-sheet-index'))];
        Layer.close(node);
        if (item && item.onClick) setTimeout(() => item.onClick(), 200);
      });
    });
    UI.$('[data-sheet-cancel]', node).addEventListener('click', () => Layer.close(node));
    Layer.push(node);
    return { node, close: () => Layer.close(node) };
  };


  // Single-column string adapter for the supplied Tinper PickerFactory/PickerView/Wheel.
  // Column arrays are internal Picker values; the field bridge unwraps one string on confirm.
  // This is a vanilla adapter, not execution of the React/spring upstream component.
  UI.wheelPicker = function (options) {
    const opts=Object.assign({title:'',columns:[[]],value:[],showClear:false,mouseWheel:false},options||{});
    if(opts.disabled||opts.readonly||opts.readOnly)return null;
    if(!Array.isArray(opts.columns)||opts.columns.length!==1||!Array.isArray(opts.columns[0])||
      !Array.isArray(opts.value)||opts.value.length>1||opts.value.some(value=>value!==null&&typeof value!=='string'))
      throw Error('Single-column Picker requires one column and a string/null value array');
    const items=opts.columns[0].map(item=>typeof item==='string'?{value:item,label:item}:{...item});
    if(items.some(item=>typeof item.value!=='string'||typeof item.label!=='string'||item.disabled===true||item.children?.length)||
      new Set(items.map(item=>item.value)).size!==items.length)throw Error('Single-column Picker requires unique string candidates without disabled or nested options');
    const prior=opts.value[0],initial=items.findIndex(item=>item.value===prior);
    let index=initial>=0?initial:items.length?0:-1,closed=false,drag=null,suppressClick=false;
    const previous=document.activeElement,node=document.createElement('div'),e=UI.escape;
    node.className='mt-popup mt-picker-popup';node.dataset.wheelPickerPopup='';
    node.setAttribute('role','dialog');node.setAttribute('aria-modal','true');node.setAttribute('aria-label',opts.title||'选择');
    node.style.touchAction='none';node.dataset.closeOnMask='true';
    node.innerHTML='<div class="mt-popup-body mt-popup-body-position-bottom" style="transform:translate(0,0%);pointer-events:unset">'+
      '<a class="mt-popup-close-icon mt-plain-anchor" role="button" tabindex="0" data-wheel-close aria-label="关闭"><svg fill="currentColor" viewBox="0 0 1024 1024" width="0.44rem" height="0.44rem"><use href="#icon-arcclose"></use></svg></a>'+
      '<div class="mt-popup-title" style="display:none"></div><div class="mt-picker"><div class="mt-picker-header"><div class="mt-picker-header-title">'+e(opts.title)+'</div></div>'+
      '<div class="mt-picker-body"><div class="mt-picker-view" data-wheel-view><div class="mt-picker-view-column" role="listbox" tabindex="0" aria-label="'+e(opts.title||'列 1')+'">'+
      '<div class="mt-picker-view-item-height-measure"></div><div class="mt-picker-view-column-wheel">'+
      items.map(item=>'<div class="mt-picker-view-column-item" role="option" data-wheel-value="'+e(item.value)+'" aria-label="'+e(item.label)+'"><div class="mt-picker-view-column-item-label">'+e(item.label)+'</div></div>').join('')+
      '</div><div class="mt-picker-view-column-accessible" data-wheel-accessible></div></div>'+
      '<div class="mt-picker-view-mask"><div class="mt-picker-view-mask-top"></div><div class="mt-picker-view-mask-middle"></div><div class="mt-picker-view-mask-bottom"></div></div></div></div>'+
      '<div class="mt-picker-footer">'+(opts.showClear?'<button type="button" class="mt-button mt-button-middle mt-button-text clear-return-button" data-wheel-clear><span>清空并返回</span></button>':'')+
      '<div class="mt-picker-footer-buttons"><button type="button" class="mt-button mt-button-middle mt-button-default" data-wheel-cancel><span>取消</span></button><button type="button" class="mt-button mt-button-middle mt-button-primary" data-wheel-confirm><span>确定</span></button></div></div></div>'+
      '<div class="mt-safe-area mt-safe-area-position-bottom"></div><div class="mt-popup-footer"></div></div>';
    const column=node.querySelector('[role=listbox]'),wheel=column.querySelector('.mt-picker-view-column-wheel');
    const height=()=>parseFloat(getComputedStyle(column.querySelector('.mt-picker-view-item-height-measure')).height)||34;
    const value=()=>[items[index]?.value??null],extend=()=>({items:[items[index]?{...items[index]}:null]});
    function paint(){
      wheel.style.transform='translateY('+(-Math.max(0,index)*height())+'px)';
      for(const [i,item] of [...wheel.children].entries()){item.dataset.selected=String(i===index);item.setAttribute('aria-selected',String(i===index));}
      const current=items[index],before=items[index-1],after=items[index+1];
      column.querySelector('[data-wheel-accessible]').innerHTML=current?'<div class="mt-picker-view-column-accessible-current" role="button" aria-label="当前选择的是：'+e(current.label)+'">-</div>'+
        '<div>'+(before?'<div class="mt-picker-view-column-accessible-button" role="button" data-wheel-step="-1" aria-label="选择上一项：'+e(before.label)+'">-</div>':'')+'</div>'+
        '<div>'+(after?'<div class="mt-picker-view-column-accessible-button" role="button" data-wheel-step="1" aria-label="选择下一项：'+e(after.label)+'">-</div>':'')+'</div>':'';
    }
    function choose(next){
      if(closed||!items.length)return;
      index=Math.max(0,Math.min(items.length-1,next));paint();opts.onSelect?.(value(),extend());
    }
    function close(cancelled=false){
      if(closed)return;closed=true;drag=null;Layer.close(node);
      if(cancelled)opts.onCancel?.();opts.onClose?.();
      if(previous?.isConnected)previous.focus();
    }
    const cancel=()=>close(true);
    node.onMaskClose=cancel;
    node.querySelector('[data-wheel-close]').onclick=cancel;
    node.querySelector('[data-wheel-close]').onkeydown=event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();cancel();}};
    node.querySelector('[data-wheel-cancel]').onclick=cancel;
    node.querySelector('[data-wheel-confirm]').onclick=()=>{if(closed)return;opts.onConfirm?.(value(),extend());close();};
    const clear=node.querySelector('[data-wheel-clear]');if(clear)clear.onclick=()=>{if(closed)return;opts.onConfirm?.([],{items:[]});close();};
    column.addEventListener('click',event=>{
      if(suppressClick){suppressClick=false;return;}
      const step=event.target.closest('[data-wheel-step]');if(step){choose(index+Number(step.dataset.wheelStep));return;}
      const item=event.target.closest('[data-wheel-value]');if(item)choose(items.findIndex(candidate=>candidate.value===item.dataset.wheelValue));
    });
    column.addEventListener('keydown',event=>{
      if(!['ArrowUp','ArrowDown','Home','End'].includes(event.key)||!items.length)return;
      event.preventDefault();event.stopPropagation();
      choose(event.key==='Home'?0:event.key==='End'?items.length-1:index+(event.key==='ArrowUp'?-1:1));
    });
    node.addEventListener('keydown',event=>{
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();cancel();}
      if(event.key==='Tab'){
        const controls=[...node.querySelectorAll('[role=listbox][tabindex="0"],button:not(:disabled),[data-wheel-close]')].filter(item=>item.getClientRects().length);
        const active=controls.indexOf(document.activeElement);
        if(active<0||event.shiftKey&&active===0||!event.shiftKey&&active===controls.length-1){event.preventDefault();controls[event.shiftKey?controls.length-1:0]?.focus();}
      }
    });
    // Wheel's release rule: bounded(offset + signed velocity * 50), rounded by measured row height.
    const bound=position=>Math.max(-(items.length-1)*height(),Math.min(0,position));
    const rubber=position=>{
      const limited=bound(position),distance=Math.abs(position-limited),dimension=height()*50;
      return limited+Math.sign(position-limited)*distance*dimension*.2/(dimension+.2*distance);
    };
    column.addEventListener('touchstart',event=>{
      if(!items.length||event.touches.length!==1)return;
      const y=event.touches[0].clientY;drag={start:y,last:y,time:event.timeStamp,velocity:0,offset:-index*height(),moved:false};
      event.stopPropagation();
    },{passive:true});
    column.addEventListener('touchmove',event=>{
      if(!drag)return;const y=event.touches[0].clientY,elapsed=event.timeStamp-drag.time;
      drag.velocity=elapsed>0?(y-drag.last)/elapsed:0;drag.last=y;drag.time=event.timeStamp;drag.moved ||= Math.abs(y-drag.start)>3;
      wheel.style.transform='translateY('+rubber(drag.offset+y-drag.start)+'px)';event.preventDefault();event.stopPropagation();
    },{passive:false});
    column.addEventListener('touchend',event=>{
      if(!drag)return;const y=event.changedTouches[0].clientY,velocity=event.timeStamp-drag.time>100?0:drag.velocity;
      const next=-Math.round(bound(drag.offset+y-drag.start+velocity*50)/height());
      suppressClick=drag.moved;drag=null;choose(next);event.stopPropagation();
    });
    column.addEventListener('touchcancel',()=>{drag=null;paint();});
    if(opts.mouseWheel)column.addEventListener('wheel',event=>{event.preventDefault();event.stopPropagation();choose(index+Math.sign(event.deltaY));},{passive:false});
    node.addEventListener('click',event=>event.stopPropagation());
    Layer.push(node);paint();column.focus();
    if(initial<0)opts.onSelect?.(value(),extend());
    return {node,close:()=>close()};
  };

  /* ================= 5. 选择器（单选/多选列表型 Picker） ================= */
  UI.picker = function (options) {
    const opts = Object.assign({ title: '请选择', columns: [], value: null, multiple: false, confirmText: '确定' }, options || {});
    if (opts.nativeRadio) {
      const node = document.createElement('div');
      node.className = 'mt-popup radio-popup';
      node.setAttribute('role', 'tooltip');
      node.style.touchAction = 'none';
      const checked = '<svg width="19" height="19" viewBox="0 0 19 19" fill="none" xmlns="http://www.w3.org/2000/svg" class="mt-radio-control-icon mt-radio-control-icon-selected"><path fill="var(--color-bg-selector-selected)" d="M9 0C13.9705 0 18 4.02951 18 9C18 13.9705 13.9705 18 9 18C4.02951 18 0 13.9705 0 9C0 4.02951 4.02951 0 9 0ZM9 4.99998C7.93913 4.99998 6.92171 5.42141 6.17156 6.17156C5.42141 6.92171 4.99998 7.93913 4.99998 9C4.99998 10.0609 5.42141 11.0783 6.17156 11.8284C6.92171 12.5786 7.93913 13 9 13C10.0609 13 11.0783 12.5786 11.8284 11.8284C12.5786 11.0783 13 10.0609 13 9C13 7.93913 12.5786 6.92171 11.8284 6.17156C11.0783 5.42141 10.0609 4.99998 9 4.99998Z"></path></svg>';
      node.innerHTML = `<div class="mt-popup-body mt-popup-body-position-bottom" style="pointer-events:unset;transform:translate(0px,0%)"><a class="mt-popup-close-icon mt-plain-anchor" data-picker-close><svg width="0.44rem" height="0.44rem" viewBox="0 0 1024 1024" fill="currentColor"><use href="#icon-arcclose"></use></svg></a><div class="mt-popup-title" style="display:flex">${UI.escape(opts.title)}</div><div class="mt-radio-control-list"><div class="mt-radio-control-list-content">${opts.columns.map(c => `<div class="mt-form-item-wrapper-box"><div class="mt-form-item-wrapper mt-radio-control-list-content-item${String(c.value)===String(opts.value)?' mt-radio-control-list-checked':''} single-line mt-form-item-wrapper-split" data-picker-value="${UI.escape(c.value)}"><div class="mt-form-item-wrapper-content-no-label"><div class="mt-radio-control-item" style="display:inline-flex;align-items:center"><div class="mt-radio-control-icon-wrapper">${String(c.value)===String(opts.value)?checked:''}</div>${UI.escape(c.label)}</div></div></div><div class="mt-form-item-wrapper-error hidden">填写信息有误!请重新填写</div></div>`).join('')}</div></div><div class="mt-popup-footer"></div></div>`;
      node.querySelector('[data-picker-close]').onclick = () => Layer.close(node);
      node.querySelectorAll('[data-picker-value]').forEach(item => item.onclick = () => {
        opts.onConfirm?.(opts.allowClear && String(opts.value)===item.dataset.pickerValue ? '' : item.dataset.pickerValue);
        Layer.close(node);
      });
      Layer.push(node);
      return { node, close: () => Layer.close(node) };
    }
    let selected = opts.multiple ? (Array.isArray(opts.value) ? opts.value.slice() : []) : opts.value;
    const node = document.createElement('div');
    node.className = 'mt-popup mt-popup-position-bottom';
    node.innerHTML = `
      <div class="mt-popup-body mt-popup-body-position-bottom">
        <div class="mt-popup-title">${UI.escape(opts.title)}</div>
        <div class="mt-popup-content" style="max-height:9.6rem;overflow:auto">
          <div class="mt-radio-control-list" data-picker-list>
            ${opts.columns.map(c => `<div class="mt-radio-control-list-content-item" data-picker-value="${UI.escape(c.value)}">
                <div class="mt-radio-control-list-content">${UI.escape(c.label)}</div>
              </div>`).join('')}
          </div>
        </div>
        <div class="mt-popup-button-group-h">
          <div class="mt-popup-button" data-picker-cancel>取消</div>
          <div class="mt-popup-button mt-popup-button-primary" data-picker-confirm>${UI.escape(opts.confirmText)}</div>
        </div>
      </div>`;
    document.body.appendChild(node);
    const mark = () => UI.$$('[data-picker-value]', node).forEach(el => {
      const val = el.getAttribute('data-picker-value');
      const on = opts.multiple ? selected.includes(val) : String(selected) === val;
      el.classList.toggle('mt-radio-control-list-checked', on);
      const icon = UI.$('.mt-radio-control-icon', el);
      if (on && !icon) el.insertAdjacentHTML('beforeend', '<span class="mt-radio-control-icon mt-radio-icon"></span>');
      if (!on && icon) icon.remove();
    });
    UI.$$('[data-picker-value]', node).forEach(el => el.addEventListener('click', () => {
      const val = el.getAttribute('data-picker-value');
      if (opts.multiple) selected = selected.includes(val) ? selected.filter(v => v !== val) : selected.concat(val);
      else selected = val;
      mark();
    }));
    UI.$('[data-picker-cancel]', node).addEventListener('click', () => Layer.close(node));
    UI.$('[data-picker-confirm]', node).addEventListener('click', () => {
      Layer.close(node);
      if (opts.onConfirm) opts.onConfirm(selected);
    });
    mark();
    Layer.push(node);
    return { node, close: () => Layer.close(node) };
  };

  /* ================= 6. 日期时间选择 ================= */
  UI.datePicker = function (options) {
    const opts = Object.assign({withTime:false,showClear:true}, options || {});
    if(opts.disabled||opts.readonly||opts.readOnly)return null;
    if (!window.MobileDateTime) throw new Error('DateTime core was not loaded');
    const temporal=opts.temporal,explicit=!!temporal;
    opts.title=opts.title||(explicit?window.MobileDateTime.title(temporal):'日期时间选择');
    if(explicit&&opts.value!=null)window.MobileDateTime.validate(opts.value,temporal);
    const range=explicit?(temporal.range===true?(opts.value?.length?[...opts.value]:['','']):null):Array.isArray(opts.range)?[...opts.range]:null;
    let rangeIndex = 0;
    const dateState = () => window.MobileDateTime.create({...opts, value:range ? range[rangeIndex] : opts.value, now:opts.now || document.body.dataset.clock});
    let state = dateState();
    if(explicit&&range){range[0] ||= state.value();range[1] ||= state.value();}
    const node = document.createElement('div');
    node.setAttribute('aria-label',opts.title);
    node.className = 'mt-popup mt-picker-popup'; node.addEventListener('click',event=>event.stopPropagation()); node.setAttribute('role',explicit?'dialog':'tooltip');if(explicit)node.setAttribute('aria-modal','true'); node.style.touchAction='none';
    node.dataset.closeOnMask = 'true';
    node.onMaskClose = opts.onCancel;
    node.innerHTML = `<div class="mt-popup-body mt-popup-body-position-bottom" style="transform:translate(0,0%);pointer-events:unset">
      <a class="mt-popup-close-icon mt-plain-anchor" data-date-close aria-label="关闭"><svg fill="currentColor" viewBox="0 0 1024 1024" width="0.44rem" height="0.44rem"><use href="#icon-arcclose"></use></svg></a>
      <div class="mt-popup-title" style="display:none"></div>
      <div class="mt-picker"><div class="mt-picker-header"><div class="mt-picker-header-title">${UI.escape(opts.title)}</div></div>
      <div class="mt-picker-body"><div class="mt-datepicker"><div class="mt-picker-view" data-date-view style="--height:5rem"></div></div></div>
      <div class="mt-picker-footer">${opts.showClear ? '<button class="mt-button mt-button-middle mt-button-text clear-return-button" data-date-clear><span>清空并返回</span></button>' : ''}
      <div class="mt-picker-footer-buttons"><button class="mt-button mt-button-middle mt-button-default" data-date-cancel><span>取消</span></button><button class="mt-button mt-button-middle mt-button-primary" data-date-confirm><span>确定</span></button></div></div></div>
      <div class="mt-safe-area mt-safe-area-position-bottom"></div><div class="mt-popup-footer"></div></div>`;
    const view = UI.$('[data-date-view]',node);
    const choose = (name,value) => {
      state.select(name,value);
      if (range) {
        range[rangeIndex] = state.value();
        const time = value => new Date(value.length === 10 ? value+'T00:00:00' : value.replace(' ','T')).getTime();
        if (!explicit && range[0] && range[1] && time(range[0]) > time(range[1])) {
          range.reverse();
          state = dateState();
        }
      }
      paint();
    };
    const paint = () => {
      if (range) node.querySelectorAll('[data-range-index]').forEach(button=>{
        const index=Number(button.dataset.rangeIndex);
        button.classList.toggle('mt-datepicker-range-btn-active',index===rangeIndex);
        button.querySelector('input').value=explicit?String(range[index]||''):String(range[index]||'').slice(0,10);
      });
      view.innerHTML = state.columns().map(column => {
        const index = column.items.findIndex(item => item.value === column.value);
        const selected = column.items[index], previous = column.items[index-1], next = column.items[index+1];
        return `<div class="mt-picker-view-column" role="listbox" aria-label="Select ${column.name[0].toUpperCase()+column.name.slice(1)}" data-date-column="${column.name}">
          <div class="mt-picker-view-item-height-measure"></div><div class="mt-picker-view-column-wheel" style="transform:translateY(calc(-${index} * var(--item-height)))">
          ${column.items.map(item => `<div class="mt-picker-view-column-item" role="gridcell" aria-label="${item.label}" aria-selected="${item.value===column.value}" data-selected="${item.value===column.value}" data-date-value="${item.value}"><div class="mt-picker-view-column-item-label">${item.label}</div></div>`).join('')}</div>
          <div class="mt-picker-view-column-accessible"><div class="mt-picker-view-column-accessible-current" role="button" aria-label="当前选择的是：${selected.label}">-</div>
          <div>${previous ? `<div class="mt-picker-view-column-accessible-button" role="button" aria-label="选择上一项：${previous.label}" data-date-value="${previous.value}">-</div>` : ''}</div>
          <div>${next ? `<div class="mt-picker-view-column-accessible-button" role="button" aria-label="选择下一项：${next.label}" data-date-value="${next.value}">-</div>` : ''}</div></div></div>`;
      }).join('') + '<div class="mt-picker-view-mask"><div class="mt-picker-view-mask-top"></div><div class="mt-picker-view-mask-middle"></div><div class="mt-picker-view-mask-bottom"></div></div>';
      UI.$$('[data-date-column]',view).forEach(column => {
        const definition = state.columns().find(item => item.name === column.dataset.dateColumn);
        let drag = null;
        const itemHeight = () => {
          const measure = UI.$('.mt-picker-view-item-height-measure',column);
          const height = window.getComputedStyle(measure).getPropertyValue('height');
          return height.endsWith('rem') ? parseFloat(height)*parseFloat(window.getComputedStyle(document.documentElement).fontSize) : parseFloat(height) || 34;
        };
        column.addEventListener('touchstart',event => {
          const y=event.touches[0].clientY;
          drag={start:y,last:y,index:definition.items.findIndex(item=>item.value===definition.value),time:event.timeStamp,velocity:0};
          event.stopPropagation();
        },{passive:true});
        column.addEventListener('touchmove',event => {
          if (!drag) return;
          const y=event.touches[0].clientY, elapsed=event.timeStamp-drag.time;
          drag.velocity=elapsed>0 ? (y-drag.last)/elapsed : 0; drag.last=y; drag.time=event.timeStamp;
          UI.$('.mt-picker-view-column-wheel',column).style.transform=`translateY(calc(${y-drag.start}px - ${drag.index} * var(--item-height)))`;
          event.preventDefault(); event.stopPropagation();
        },{passive:false});
        column.addEventListener('touchend',event => {
          if (!drag) return;
          const delta=event.changedTouches[0].clientY-drag.start;
          const velocity=event.timeStamp-drag.time>100 ? 0 : drag.velocity;
          const index=Math.max(0,Math.min(definition.items.length-1,Math.round(drag.index-(delta+velocity*50)/itemHeight())));
          drag=null; choose(definition.name,definition.items[index].value); event.stopPropagation();
        });
        if (opts.mouseWheel) column.addEventListener('wheel',event => {
          event.preventDefault(); event.stopPropagation();
          const index=definition.items.findIndex(item=>item.value===definition.value);
          choose(definition.name,definition.items[Math.max(0,Math.min(definition.items.length-1,index+Math.sign(event.deltaY)))].value);
        },{passive:false});
      });
    };
    view.addEventListener('click',event => {
      const item=event.target.closest('[data-date-value]');
      if (item) choose(item.closest('[data-date-column]').dataset.dateColumn,Number(item.dataset.dateValue));
    });
    const close=() => Layer.close(node);
    const cancel=()=>{close();opts.onCancel?.();};
    UI.$('[data-date-close]',node).onclick=cancel;
    node.addEventListener('keydown',event=>{if(event.key==='Escape')cancel();});
    UI.$('[data-date-cancel]',node).onclick=cancel;
    const clear=UI.$('[data-date-clear]',node);
    if (clear) clear.onclick=() => { close();const value=explicit&&temporal.range?[]:'';if(opts.onClear)opts.onClear(value);else opts.onConfirm?.(value); };
    UI.$('[data-date-confirm]',node).onclick=() => {
      const value=range?[...range]:state.value();
      if(explicit){try{window.MobileDateTime.validate(value,temporal);}catch(error){UI.toast(error.message,'warning');return;}}
      close();opts.onConfirm?.(value);
    };
    if (range) {
      const buttons=document.createElement('div'); buttons.className='mt-datepicker-range';
      buttons.innerHTML=range.map((value,index)=>`${index?'<div>-</div>':''}<div><div class="mt-datepicker-range-btn mt-input mt-input-wrapper-readonly" data-range-index="${index}"><div class="mt-input-wrap-no-tips"><div class="mt-input-content"><input type="text" class="mt-input-box" placeholder="${(index?'结束':'开始')+(explicit?({month:'月份',time:'时间',datetime:'日期时间',date:'日期'}[temporal.kind]):'日期')}" readonly value="${UI.escape(explicit?String(value):String(value).slice(0,10))}"><div class="mt-input-clear-box" style="display:none"></div></div></div></div></div>`).join('');
      buttons.addEventListener('click',event=>{const target=event.target.closest('[data-range-index]');if(target){rangeIndex=Number(target.dataset.rangeIndex);state=dateState();paint();}});
      view.before(buttons);
    }
    paint(); (opts.container || document.body).appendChild(node); Layer.push(node);
    return {node,close};
  };

  /* ================= 7. 基础控件挂载 ================= */
  // 搜索框：聚焦态 / 清除 / 取消
  UI.register('search', root => {
    const input = UI.$('input.mt-input-box', root);
    if (!input) return;
    const area = UI.$('.mt-search-input-area', root);
    const showCancel = root.dataset.showCancelButton !== 'false';
    let cancel = UI.$('.mt-search-cancel-btn', root);
    if (!cancel && showCancel) { cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'mt-button mt-button-middle mt-button-text mt-search-cancel-btn'; cancel.innerHTML = '<span>取消</span>'; }
    let blurTimer;
    const focusState = focused => { root.classList.toggle('mt-search-active', focused);area?.classList.toggle('mt-search-input-area-focused', focused);if (focused && showCancel) root.appendChild(cancel);else cancel?.remove(); };
    focusState(false);
    cancel?.addEventListener('mousedown', event => event.preventDefault());
    input.addEventListener('focus', () => { clearTimeout(blurTimer);focusState(true);sync(); });
    input.addEventListener('blur', () => { blurTimer = setTimeout(() => {focusState(false);sync();}, 100); });
    const clear = UI.$('.mt-input-clear', root);
    const sync = () => { if (clear) { const visible=!!input.value && (root.dataset.clearWhenBlurred!=='false'||document.activeElement===input);clear.hidden = !visible; const box = clear.closest('.mt-input-clear-box'); if (box) box.style.display = visible ? '' : 'none'; } };
    input.addEventListener('input', () => { sync(); UI.emit(root, 'search-input', { value: input.value }); });
    if (clear) clear.addEventListener('click', () => { input.value = ''; sync(); UI.emit(root, 'search-clear', {}); input.focus(); });
    if (cancel) cancel.addEventListener('click', () => { input.value = ''; sync(); input.blur(); UI.emit(root, 'search-cancel', {}); });
    const form = UI.$('.mt-search-search-form', root);
    if (form) form.addEventListener('submit', e => { e.preventDefault(); UI.emit(root, 'search-submit', { value: input.value });focusState(false); });
    sync();
  });

  // 复选框
  UI.syncCheckbox = root => {
    const input = UI.$('input[type="checkbox"]', root);
    if (!input) return;
    root.classList.toggle('mt-checkbox-checked', !!input.checked);
    root.classList.toggle('mt-checkbox-disabled', !!input.disabled);
    const mark=root.querySelector('template[data-checkbox-mark]'),icon=root.querySelector('.mt-checkbox-icon');
    if (mark && icon) icon.replaceChildren(...(input.checked?Array.from(mark.content.childNodes,node=>node.cloneNode(true)):[]));
  };
  UI.register('checkbox', root => {
    const input = UI.$('input[type="checkbox"]', root);
    if (!input) return;
    input.addEventListener('change', () => UI.syncCheckbox(root));
    UI.syncCheckbox(root);
  });

  // 单选框
  UI.register('radio', root => {
    const input = UI.$('input[type="radio"]', root);
    if (!input) return;
    if (input.checked) root.classList.add('mt-radio-checked');
    input.addEventListener('change', () => {
      const name = input.getAttribute('name');
      if (name) UI.$$(`input[name="${name}"]`).forEach(other => other.closest('.mt-radio').classList.remove('mt-radio-checked'));
      root.classList.toggle('mt-radio-checked', input.checked);
    });
  });

  // 开关
  UI.register('switch', root => {
    const input = UI.$('input[type="checkbox"]', root);
    if (!input) return;
    const sync = () => {
      root.classList.toggle('mt-switch-checked', input.checked);
      root.classList.toggle('mt-switch-disabled', input.disabled);
      root.setAttribute('aria-checked', String(!!input.checked));
      root.setAttribute('aria-disabled', String(!!input.disabled));
    };
    input.addEventListener('change', () => { sync(); UI.emit(root, 'switch-change', { checked: input.checked }); });
    sync();
  });

  // 步进器
  UI.register('stepper', root => {
    const input = UI.$('.mt-stepper-input input', root) || UI.$('input', root);
    if (!input) return;
    UI.$$('[data-stepper]', root).forEach(btn => btn.addEventListener('click', () => {
      const dir = btn.getAttribute('data-stepper');
      const step = Number(root.getAttribute('data-step') || 1);
      const min = root.getAttribute('data-min'); const max = root.getAttribute('data-max');
      let val = Number(input.value || 0) + (dir === 'plus' ? step : -step);
      if (min !== null && min !== '' && val < Number(min)) val = Number(min);
      if (max !== null && max !== '' && val > Number(max)) val = Number(max);
      input.value = String(val);
      UI.emit(root, 'stepper-change', { value: val });
    }));
  });

  // 标签选择（selector）
  UI.syncSelector = root => {
    const mark=root.querySelector('template[data-selector-mark]');
    UI.$$('.mt-selector-item',root).forEach(item=>{
      const active=item.classList.contains('mt-selector-item-active');
      item.setAttribute('aria-selected',String(active));
      const old=item.querySelector('.mt-selector-check-mark-wrapper');
      if (mark && active && !old) item.appendChild(mark.content.firstElementChild.cloneNode(true));
      if (mark && !active && old) old.remove();
    });
  };
  UI.register('selector', root => {
    const multiple = root.hasAttribute('data-multiple');
    const items = UI.$$('.mt-selector-item', root);
    const active = () => items.filter(i => i.classList.contains('mt-selector-item-active')).map(i => i.getAttribute('data-value'));
    items.forEach(item => item.addEventListener('click', () => {
      if (root.dataset.selectorDisabled==='true' || item.classList.contains('mt-selector-item-disabled')) return;
      if (multiple) item.classList.toggle('mt-selector-item-active');
      else { const clear=root.hasAttribute('data-clearable') && item.classList.contains('mt-selector-item-active');items.forEach(i => i.classList.remove('mt-selector-item-active'));if (!clear) item.classList.add('mt-selector-item-active'); }
      UI.syncSelector(root);
      UI.emit(root, 'selector-change', { value: multiple || root.hasAttribute('data-value-array') ? active() : active()[0] || '', label: item.textContent.trim() });
    }));
    UI.syncSelector(root);
  });

  // 选项卡
  UI.register('tabs', root => {
    const tabs = UI.$$('.mt-tabs-tab', root);
    const panes = UI.$$('[data-tab-pane]', root);
    const updateLine = () => {
      const active = root.querySelector('.mt-tabs-tab-active');
      const line = root.querySelector('.mt-tabs-tab-line');
      if (active?.offsetWidth && line) line.style.transform = `translateX(${active.offsetLeft + (active.offsetWidth - line.offsetWidth) / 2}px)`;
    };
    tabs.forEach(tab => tab.addEventListener('click', () => {
      const key = tab.getAttribute('data-tab');
      tabs.forEach(t => t.classList.toggle('mt-tabs-tab-active', t === tab));
      panes.forEach(p => { p.hidden = p.getAttribute('data-tab-pane') !== key; });
      updateLine();
      UI.emit(root, 'tab-change', { key });
    }));
    updateLine();
    document.fonts?.ready.then(updateLine);
    window.addEventListener('resize', updateLine);
  });

  // 底部标签栏（TabBar）：mt-tab-bar / mt-tab-bar-item
  // 与 tabs 页签组件区分：无面板（data-tab-pane），切换由宿主（壳）监听 tab-change 决定
  UI.register('tab-bar', root => {
    const items = UI.$$('.mt-tab-bar-item', root);
    items.forEach(item => item.addEventListener('click', () => {
      const key = item.getAttribute('data-tab');
      if (!key) return;
      items.forEach(it => {
        const on = it === item;
        it.classList.toggle('mt-tab-bar-item-active', on);
        it.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      UI.emit(root, 'tab-change', { key });
    }));
  });

  // 筛选下拉（dropdown + 面板）
  UI.register('dropdown', root => {
    const nav = UI.$('.mt-dropdown-nav', root);
    if (!nav) return;
    nav.addEventListener('click', () => {
      nav.classList.toggle('mt-dropdown-nav-active');
      UI.emit(root, 'dropdown-toggle', { open: nav.classList.contains('mt-dropdown-nav-active') });
    });
  });

  // 底部工具栏“更多”
  UI.register('toolbar', root => {
    const more = UI.$('.mt-toolbar-item-more', root);
    if (!more) return;
    more.addEventListener('click', () => {
      const popover = UI.$('.mt-toolbar-item-more-popover', root);
      if (popover) popover.hidden = !popover.hidden;
    });
  });

  // 悬浮球：拖拽 + 边界吸附
  UI.register('floating-bubble', root => {
    const btn = UI.$('.mt-floating-bubble-button', root) || root;
    let moved = false; let startX = 0; let startY = 0; let originX = 0; let originY = 0;
    const onDown = e => {
      const touch = e.touches ? e.touches[0] : e;
      startX = touch.clientX; startY = touch.clientY; moved = false;
      const rect = root.getBoundingClientRect();
      originX = rect.left; originY = rect.top;
      const onMove = ev => {
        const t = ev.touches ? ev.touches[0] : ev;
        const dx = t.clientX - startX; const dy = t.clientY - startY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
        root.style.left = `${originX + dx}px`;
        root.style.top = `${originY + dy}px`;
        root.style.right = 'auto'; root.style.bottom = 'auto';
      };
      const onUp = () => {
        document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp);
        document.removeEventListener('touchmove', onMove); document.removeEventListener('touchend', onUp);
        const rect2 = root.getBoundingClientRect();
        const edge = Number(root.getAttribute('data-edge-distance') || 12);
        const snapLeft = rect2.left + rect2.width / 2 < window.innerWidth / 2;
        root.style.left = snapLeft ? `${edge}px` : 'auto';
        root.style.right = snapLeft ? 'auto' : `${edge}px`;
      };
      document.addEventListener('mousemove', onMove); document.addEventListener('mouseup', onUp);
      document.addEventListener('touchmove', onMove, { passive: true }); document.addEventListener('touchend', onUp);
    };
    btn.addEventListener('mousedown', onDown);
    btn.addEventListener('touchstart', onDown, { passive: true });
    btn.addEventListener('click', () => { if (moved) { moved = false; return; } UI.emit(root, 'bubble-click', {}); });
  });

  // 下拉刷新
  UI.register('pull-to-refresh', root => {
    const head = UI.$('.mt-pull-to-refresh-head', root);
    if (!head) return;
    let startY = null;
    root.addEventListener('touchstart', e => { if (window.scrollY <= 0) startY = e.touches[0].clientY; }, { passive: true });
    root.addEventListener('touchmove', e => {
      if (startY === null) return;
      const delta = e.touches[0].clientY - startY;
      if (delta > 0) head.style.height = `${Math.min(delta / 2, 60) / 10}rem`;
    }, { passive: true });
    root.addEventListener('touchend', () => {
      if (startY === null) return;
      startY = null;
      const h = parseFloat(head.style.height || '0');
      head.style.height = '';
      if (h > 2) UI.emit(root, 'refresh', {});
    });
  });

  // 图片上传；标准模板的本地上传延迟与参考 mockUpload 一致。
  UI.register('image-uploader', root => {
    if (root.hasAttribute('data-production-attachments')) {
      const input = UI.$('.mt-image-uploader-input', root);
      const grid = UI.$('.mt-image-uploader-grid', root) || UI.$('.mt-image-uploader-space', root);
      const add = input?.closest('.mt-space-item');
      if (!input || !grid || !add) throw new Error('图片附件控件不完整');
      let items = [], readOnly = false, invalidStored = false;
      const maxFileBytes = 1024 * 1024, maxRecordBytes = 2 * 1024 * 1024;
      const encodedBytes = data => { const body = data.slice(data.indexOf(',') + 1); return Math.floor(body.length * 3 / 4) - (body.endsWith('==') ? 2 : body.endsWith('=') ? 1 : 0); };
      const changed = () => UI.emit(root, 'upload-change', {});
      const paint = () => {
        grid.querySelectorAll('[data-bip-attachment]').forEach(node => node.remove());
        for (const item of items) {
          const wrapper = document.createElement('div');
          wrapper.className = 'mt-space-item'; wrapper.dataset.bipAttachment = '';
          const cell = document.createElement('div'); cell.className = 'mt-image-uploader-cell-wrapper';
          const inner = document.createElement('div'); inner.className = 'mt-image-uploader-cell';
          if (item.data && !item.error) { const image = document.createElement('img'); image.src = item.data; image.alt = item.name; image.style.cssText = 'width:100%;height:100%;object-fit:cover'; inner.appendChild(image); }
          else { inner.textContent = item.error ? '读取失败' : '读取中'; }
          cell.appendChild(inner);
          if (!readOnly) {
            const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'mt-image-uploader-cell-delete'; remove.setAttribute('aria-label', '移除图片 ' + item.name); remove.textContent = '×';
            remove.addEventListener('click', () => { items = items.filter(candidate => candidate !== item); paint(); changed(); }); cell.appendChild(remove);
          }
          wrapper.appendChild(cell); grid.insertBefore(wrapper, add);
        }
        add.hidden = readOnly; input.disabled = readOnly;
      };
      const validateImage = (item, data) => {
        if (!/^data:image\/[a-z0-9.+-]+;base64,/i.test(data)) { item.error = true; paint(); changed(); return; }
        const image = new Image();
        image.onload = () => { if (!items.includes(item)) return; item.error = !(image.naturalWidth > 0 && image.naturalHeight > 0); if (!item.error) { item.data = data; item.verified = true; } paint(); changed(); };
        image.onerror = () => { if (!items.includes(item)) return; item.error = true; paint(); changed(); };
        image.src = data;
      };
      root.bipAttachments = {
        load(value) {
          if (!Array.isArray(value) || value.some(item => !item || typeof item.name !== 'string' || typeof item.data !== 'string' || !/^data:image\/[a-z0-9.+-]+;base64,/i.test(item.data))) {
            invalidStored = true; items = []; paint(); UI.error(new Error('已保存图片附件格式无效，无法安全修改')); return;
          }
          invalidStored = false; items = value.map(item => ({name:item.name, data:item.data, size:encodedBytes(item.data), verified:false, error:false})); paint();
          items.forEach(item => validateImage(item, item.data));
        },
        read() {
          if (invalidStored) throw new Error('已保存图片附件格式无效，无法安全保存');
          if (items.some(item => !item.data || !item.verified || item.error)) throw new Error('图片仍在读取或读取失败，请等待或移除');
          return items.map(({name, data}) => ({name, data}));
        },
        snapshot() { return JSON.stringify({items:items.map(({name, data}) => ({name, data})), invalidStored}); },
        setReadOnly(value) { readOnly = value; paint(); },
      };
      input.addEventListener('change', () => {
        if (readOnly) return;
        for (const file of Array.from(input.files || [])) {
          if (file.size > maxFileBytes || items.reduce((total, item) => total + item.size, 0) + file.size > maxRecordBytes) { UI.error(new Error('图片单张不超过 1 MiB，每条记录合计不超过 2 MiB')); continue; }
          const item = {name:file.name, data:'', size:file.size, verified:false, error:false}; items.push(item); paint(); changed();
          if (!file.type.startsWith('image/')) { item.error = true; paint(); changed(); continue; }
          const reader = new FileReader();
          reader.onload = () => { if (!items.includes(item)) return; validateImage(item, String(reader.result || '')); };
          reader.onerror = reader.onabort = () => { if (!items.includes(item)) return; item.error = true; paint(); changed(); };
          try { reader.readAsDataURL(file); } catch { item.error = true; paint(); changed(); }
        }
        input.value = '';
      });
      paint(); return;
    }
    const input = UI.$('.mt-image-uploader-input', root);
    const grid = UI.$('.mt-image-uploader-grid', root) || UI.$('.mt-image-uploader-space', root) || input?.parentElement;
    if (!input || !grid) return;
    input.addEventListener('change', () => {
      Array.from(input.files || []).forEach(file => {
        const cell=document.createElement('div');cell.className='mt-image-uploader-cell-wrapper';
        const wrapper=document.createElement('div');wrapper.className='mt-space-item';wrapper.appendChild(cell);
        const delay=Number(root.dataset.uploadDelay || 0);
        let pending=delay>0,src='';
        wrapper.dataset[pending?'uploadPending':'uploadItem']='';
        const paint=()=>{
          const mask=pending?'<div class="mt-image-uploader-cell-mask"><span class="mt-image-uploader-cell-loading"><div class="mt-loading"><div class="mt-loading-spinloading"><div class="circle-loader" style="--size:0.56rem;--color:white"><svg width="0.32rem" height="0.32rem" viewBox="0 0 1024 1024" fill="currentColor" style="height:100%;width:100%"><use href="#icon-loading"></use></svg></div></div></div></span></div>':'';
          cell.innerHTML=`<div class="mt-image-uploader-cell"><div class="mt-image mt-image-uploader-cell-image mt-image-loaded"><div class="mt-image-placeholder" style="width:100%;height:100%;z-index:-1"></div>${src?`<img src="${src}" alt="${UI.escape(file.name)}" draggable="false" loading="eager" style="width:100%;height:100%;object-fit:cover">`:''}</div>${mask}</div>${pending?'':'<span class="mt-image-uploader-cell-delete" data-upload-delete><svg width="0.32rem" height="0.32rem" viewBox="0 0 1024 1024" fill="currentColor" class="mt-image-uploader-cell-delete-icon" style="width:0.36rem;height:0.36rem"><use href="#icon-arcclose-circle-Fill"></use></svg></span>'}`;
          UI.inlineIcons(cell);
          UI.$('[data-upload-delete]',cell)?.addEventListener('click',()=>{wrapper.remove();UI.emit(root,'upload-change',{});});
        };
        if(pending)window.setTimeout(()=>{
          pending=false;delete wrapper.dataset.uploadPending;wrapper.dataset.uploadItem='';paint();UI.emit(root,'upload-change',{});
        },delay);
        const reader=new FileReader();
        reader.onload=()=>{src=reader.result;paint();if(!delay)UI.emit(root,'upload-change',{});};
        reader.readAsDataURL(file);
        const button=UI.$('.mt-image-uploader-upload-button-wrap',grid),anchor=button?.closest('.mt-space-item')||button;
        grid.insertBefore(wrapper,anchor?.parentElement===grid?anchor:null);
      });
      input.value='';
    });
  });

  /* ================= 8. 图标 sprite 注入（离线内嵌） ================= */
  UI.injectSprite = function () {
    if (document.querySelector('svg[data-sprite-root]')) return;
    const glyphs = window.MobileIconGlyphs || {};
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('data-sprite-root', '');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
    for (const [name, path] of Object.entries(glyphs)) {
      const symbol = document.createElementNS(ns, 'symbol');
      symbol.setAttribute('id', `icon-${name}`);
      symbol.setAttribute('viewBox', '0 0 1024 1024');
      const p = document.createElementNS(ns, 'path');
      p.setAttribute('d', path);
      symbol.appendChild(p);
      svg.appendChild(symbol);
    }
    document.body.insertBefore(svg, document.body.firstChild);
  };

  /* ================= 9. 启动钩子 ================= */
  window.MobileApp = window.MobileApp || {};
  const originalStart = window.MobileApp.start;
  window.MobileApp.start = function () {
    UI.setRootFontSize();
    UI.applyTheme();
    UI.injectSprite();
    UI.mount(document);
    if (typeof originalStart === 'function') originalStart();
  };
  document.addEventListener('DOMContentLoaded', () => {
    UI.injectSprite();
    UI.mount(document);
  });
})();
