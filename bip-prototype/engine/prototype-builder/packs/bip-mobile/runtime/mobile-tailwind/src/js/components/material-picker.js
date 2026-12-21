(function () {
  'use strict';
  const UI=window.MobileUI;
  UI.materialPicker=function ({items,onConfirm}) {
    const quantities=new Map();
    const node=document.createElement('div');node.className='mt-popup mt-material-picker';node.setAttribute('role','dialog');node.setAttribute('aria-label','物料编码');node.setAttribute('aria-modal','true');
    const icon=name=>`<svg viewBox="0 0 1024 1024" fill="currentColor" aria-hidden="true"><use href="#icon-${name}"></use></svg>`;
    const close=()=>UI.Layer.close(node);
    node.innerHTML=`<div class="mt-popup-body mt-popup-body-position-bottom"><header class="mt-navbar mt-navbar-align-center"><div class="mt-navbar-content"><div class="mt-navbar-left"><button type="button" class="mt-navbar-back" data-material-back aria-label="返回">${icon('arcarrow-ios-left')}</button></div><div class="mt-navbar-title"><span class="mt-navbar-title-text">物料编码</span></div><div class="mt-navbar-right"></div></div></header><div class="mt-reference-tools"><div class="mt-search"><div class="mt-search-input-area"><div class="mt-search-left">${icon('arcsearch')}</div><form class="mt-search-search-form"><div class="mt-search-input mt-input"><div class="mt-input-wrap-no-tips"><div class="mt-input-content"><input type="search" class="mt-input-box" placeholder="物料名称" aria-label="物料名称"></div></div></div></form><button type="button" class="mt-reference-tool" data-material-settings aria-label="物料设置">${icon('reference-shezhi')}</button></div></div></div><button type="button" class="mt-material-category" data-material-category>分类${icon('material-jiantou-xia')}</button><div class="mt-list mt-material-list"></div><footer class="mt-toolbar mt-material-footer"><span class="mt-material-count">${icon('material-zhongleiheji')}种类 <strong data-material-count>0</strong></span><button type="button" class="mt-button mt-button-middle mt-button-primary" data-material-confirm>确定</button></footer></div>`;
    const list=node.querySelector('.mt-material-list'), search=node.querySelector('input[type="search"]');
    const updateCount=()=>{node.querySelector('[data-material-count]').textContent=String([...quantities.values()].filter(value=>value>0).length);};
    function paint() {
      const term=search.value.trim().toLowerCase();
      list.innerHTML=items.filter(item=>[item.name,item.code].some(value=>value.toLowerCase().includes(term))).map(item=>`<div class="mt-list-item mt-material-row" data-material-code="${UI.escape(item.code)}"><div class="mt-material-main"><div class="mt-image-wrapper mt-material-image">${item.image?`<img src="${UI.escape(item.image)}" alt="">`:icon('material-tupianqueshengtu')}</div><div class="mt-material-info"><strong>${UI.escape(item.name)}</strong><span>${UI.escape(item.code)}</span><span>规格说明 ${UI.escape(item.spec || '')}</span><span>型号 ${UI.escape(item.model || '')}</span></div></div><div class="mt-stepper" data-ui="stepper" data-min="0"><button type="button" class="mt-button mt-stepper-minus" data-stepper="minus" aria-label="减少 ${UI.escape(item.name)}">${icon('material-jian')}</button><div class="mt-stepper-middle mt-stepper-input mt-input"><div class="mt-input-content"><input type="number" min="0" class="mt-input-box" aria-label="${UI.escape(item.name)} 数量" value="${quantities.get(item.code) || 0}"></div></div><button type="button" class="mt-button mt-stepper-plus" data-stepper="plus" aria-label="增加 ${UI.escape(item.name)}">${icon('material-jiahao')}</button></div></div>`).join('');
      UI.inlineIcons(list);UI.mount(list);
    }
    function change(event) {
      const row=event.target.closest('[data-material-code]');if(!row)return;
      const input=row.querySelector('input');const value=Math.max(0,Number(input.value) || 0);input.value=String(value);quantities.set(row.dataset.materialCode,value);updateCount();
    }
    list.addEventListener('stepper-change',change);list.addEventListener('change',change);
    search.addEventListener('input',paint);node.querySelector('form').addEventListener('submit',event=>event.preventDefault());
    node.querySelector('[data-material-back]').addEventListener('click',close);
    node.querySelector('[data-material-confirm]').addEventListener('click',()=>{close();onConfirm(items.filter(item=>quantities.get(item.code)>0).map(item=>({...item,quantity:quantities.get(item.code)})));});
    node.querySelector('[data-material-category]').addEventListener('click',()=>{UI.emit(node,'material-category',{});UI.toast('分类筛选需接入物料分类数据','info');});
    node.querySelector('[data-material-settings]').addEventListener('click',()=>{UI.emit(node,'material-settings',{});UI.toast('物料设置由业务层接入','info');});
    node.addEventListener('keydown',event=>{if(event.key==='Escape')close();});
    paint();UI.Layer.push(node);return {node,close};
  };
})();
