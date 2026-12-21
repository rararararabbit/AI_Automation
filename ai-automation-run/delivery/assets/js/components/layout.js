(function (UI) {
  UI.on('assistant-toggle', target => {
    const root = target.closest('[data-ui="assistant"]'); root.dataset.collapsed = String(root.dataset.collapsed !== 'true');
    const collapsed = root.dataset.collapsed === 'true'; target.setAttribute('aria-expanded', String(!collapsed));
    if(root.hasAttribute('data-standard-assistant')){const title=collapsed?'展开业务辅助区':'收起业务辅助区';target.title=title;target.setAttribute('aria-label',title);root.querySelector('[data-assistant-rail]').setAttribute('aria-hidden',String(!collapsed));const icon=target.querySelector('.bip-glyph');if(icon)icon.innerHTML=`&#x${UI.iconGlyphs[collapsed?'arrow-left':'arrow-right']};`;}
  });
  document.addEventListener('DOMContentLoaded', () => {
    if(document.body.dataset.compositionContent==='true')return;
    const helper=document.querySelector('.bip-detail-page [data-standard-assistant]');if(!helper)return;
    const toggle=helper.querySelector('[data-action="assistant-toggle"]');if(!toggle)return;
    let manual=false,automatic=false;
    toggle.addEventListener('click',()=>{if(!automatic)manual=true;});
    const fit=()=>{if(manual)return;const collapsed=innerWidth<1100;if((helper.dataset.collapsed==='true')!==collapsed){automatic=true;toggle.click();automatic=false;}};
    window.addEventListener('resize',fit);fit();
  });
  UI.on('layout-mode', target => {
    const root = document.querySelector('[data-ui="detail-layout"]');
    root.dataset.mode = root.dataset.mode === 'flow' ? 'master-detail' : 'flow';
    UI.write(`layout:${UI.model.key}`, root.dataset.mode); target.setAttribute('aria-pressed', String(root.dataset.mode === 'flow'));
  });
  UI.register('detail-layout', root => {
    if(UI.model.sourceSwitch)return;
    const saved = UI.read(`layout:${UI.model.key}`, null);
    if (saved && UI.model.kind === 'switch') root.dataset.mode = saved;
    if (UI.model.kind !== 'switch') return;
    const observer = new ResizeObserver(() => {
      if (UI.read(`layout:${UI.model.key}`, null)) return;
      const table = root.querySelector('[data-table-scroll]');
      if (table && innerHeight - table.getBoundingClientRect().top < 3 * 34 + 72) root.dataset.mode = 'flow';
    }); observer.observe(root);
  });
  UI.on('group-direction', target => {
    const group = document.querySelector('[data-ui="tablegroup"]'); group.dataset.direction = group.dataset.direction === 'vertical' ? 'horizontal' : 'vertical';
  });
  UI.on('maximize', target => {
    const node = document.getElementById(target.dataset.target);
    if (document.fullscreenElement) document.exitFullscreen(); else node.requestFullscreen();
  });
  UI.on('anchor', target => {
    const node = document.getElementById(target.dataset.target);
    node.hidden = false; node.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  UI.on('group-relation', target => {
    UI.groupRelation = target.value;
    UI.tables.forEach(table => { table.selected.clear(); table.query = {}; table.render(); });
  });
})(window.DeliveryUI);
