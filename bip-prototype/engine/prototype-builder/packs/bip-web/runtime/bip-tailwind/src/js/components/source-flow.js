(function(UI){
  UI.register('source-flow',root=>{
    root.querySelectorAll('#main-form > section').forEach((section,index)=>{section.classList.add('bip-flow-section');section.dataset.sectionKey=UI.model.groups[index].key;});
    const content=root.querySelector('.bip-flow-content'),header=root.querySelector('.bip-flow-stickyHeaderShell'),nav=root.querySelector('.bip-flow-nav');
    const measure=()=>root.style.setProperty('--flow-header-height',`${header.offsetHeight}px`);new ResizeObserver(measure).observe(header);measure();
    const releaseAnchor=()=>{delete root.dataset.pendingFlowAnchor;};
    for(const event of ['wheel','touchstart','pointerdown','keydown'])content.addEventListener(event,releaseAnchor,{passive:true});
    content.addEventListener('scrollend',releaseAnchor);
    content.addEventListener('scroll',()=>{const line=nav.getBoundingClientRect().bottom+8;const sections=[...root.querySelectorAll('[data-section-key]')];const current=sections.find(section=>section.dataset.sectionKey===root.dataset.pendingFlowAnchor)||sections.filter(section=>section.getBoundingClientRect().top<=line).at(-1)||sections[0];if(current)nav.querySelectorAll('button').forEach(button=>button.setAttribute('aria-current',String(button.dataset.key===current.dataset.sectionKey)));},{passive:true});
  });
  UI.on('flow-anchor',target=>{
    const root=target.closest('[data-ui="source-flow"]'),node=root.querySelector(`[data-section-key="${CSS.escape(target.dataset.key)}"]`),content=root.querySelector('.bip-flow-content');
    const toggle=node.querySelector('[data-action="collapse"]');if(toggle.getAttribute('aria-expanded')==='false')toggle.click();
    const top=node.getBoundingClientRect().top-content.getBoundingClientRect().top+content.scrollTop-root.querySelector('.bip-flow-stickyHeaderShell').offsetHeight-root.querySelector('.bip-flow-nav').offsetHeight-8;
    root.dataset.pendingFlowAnchor=target.dataset.key;
    content.scrollTo({top,behavior:'smooth'});root.querySelectorAll('.bip-flow-nav button').forEach(button=>button.setAttribute('aria-current',String(button.dataset.key===target.dataset.key)));target.closest('[data-menu]')?.hidePopover();
  });
})(window.DeliveryUI);
