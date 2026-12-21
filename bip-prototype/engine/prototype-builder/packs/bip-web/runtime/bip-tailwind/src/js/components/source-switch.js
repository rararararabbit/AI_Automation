(function(UI){
  const apply=(root,mode)=>{
    const layout=root.querySelector('[data-ui="detail-layout"]');layout.dataset.mode=mode;
    root.querySelectorAll('[data-action="source-layout-mode"]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.mode===mode)));
    root.querySelectorAll('#main-form > section').forEach((section,index)=>{const toggle=section.querySelector('[data-action="collapse"]'),expanded=mode==='flow'?index<2:index===0;toggle.setAttribute('aria-expanded',String(expanded));section.querySelector('.yd-form-grid').hidden=!expanded;});
    const active=root.querySelector('[data-tabs="detail"]')?.dataset.active;
    root.querySelectorAll('[data-tabs="detail"] > [role="tabpanel"]').forEach((panel,index)=>{panel.hidden=mode==='flow'?false:panel.dataset.panel!==active;const header=panel.querySelector('.bip-switch-flow-heading'),body=panel.querySelector('.bip-switch-flow-body');header.hidden=mode!=='flow';header.querySelector('button').setAttribute('aria-expanded',String(index===0));body.hidden=mode==='flow'&&index!==0;});
  };
  UI.on('source-layout-mode',target=>{const root=target.closest('[data-ui="source-switch"]'),mode=target.dataset.mode;UI.write(`layout:${UI.model.key}`,mode);apply(root,mode);UI.message(`已切换到${mode==='flow'?'流式布局':'主子表布局'}`);});
  UI.register('source-switch',root=>{
    apply(root,UI.read(`layout:${UI.model.key}`,'master-detail'));if(UI.model.businessProduction)UI.refreshSourceSwitch=()=>apply(root,root.querySelector('[data-ui="detail-layout"]').dataset.mode);const layout=root.querySelector('[data-ui="detail-layout"]'),form=root.querySelector('#main-form');
    const observer=new ResizeObserver(()=>{if(UI.read(`layout:${UI.model.key}`,null)||layout.dataset.mode!=='master-detail')return;if(layout.clientHeight-form.offsetHeight-40<117){apply(root,'flow');UI.message('表头区域过高，表体可见行数不足 3 行，已自动切换到流式布局。');}});observer.observe(form);observer.observe(layout);
  });
})(window.DeliveryUI);
