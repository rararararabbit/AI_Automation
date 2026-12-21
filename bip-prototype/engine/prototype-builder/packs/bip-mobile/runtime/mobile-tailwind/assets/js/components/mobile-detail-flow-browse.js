/* 流式辅助区与单据共用滚动容器：底部 sticky、到末尾内嵌，主动展开时保留原占位。 */
(function () {
  'use strict';
  const UI = window.MobileUI;
  const start = window.MobileApp.start;
  window.MobileApp.start = function () {
    start();
    const app = document.querySelector('.mobile-detail-flow-browse');
    if (!app) return;
    UI.on('flow-toggle', button => {
      const expanded = button.getAttribute('aria-expanded') !== 'true';
      button.setAttribute('aria-expanded', String(expanded));
      document.getElementById(button.getAttribute('aria-controls')).hidden = !expanded;
      button.querySelector('use').setAttribute('href', '#icon-arcchevron-' + (expanded ? 'up' : 'down'));
    });
    UI.on('flow-approval-toggle', button => {
      const expanded = button.getAttribute('aria-expanded') !== 'true';
      button.setAttribute('aria-expanded', String(expanded));
      document.getElementById(button.getAttribute('aria-controls')).hidden = !expanded;
    });
    const slot = app.querySelector('[data-flow-assistant-slot]');
    if (!slot) return;
    const scroll = app.querySelector('.browse-scroll');
    const business = app.querySelector('.flow-business-content');
    const panel = slot.querySelector('.flow-assistant');
    const tabs = slot.querySelector('.flow-assistant-tabs');
    const body = slot.querySelector('.flow-assistant-body');
    const grip = slot.querySelector('.flow-grip');
    const mask = slot.querySelector('.flow-assistant-mask');
    const footer = app.querySelector('.browse-footer');
    let queued = false, content;
    const inline = () => {
      const threshold = scroll.getBoundingClientRect().bottom - tabs.offsetHeight;
      slot.dataset.inline = String(panel.dataset.expanded !== 'true' && Math.ceil(slot.getBoundingClientRect().top) < threshold);
    };
    const layout = () => {
      queued = false;
      app.style.setProperty('--flow-footer-height', footer.offsetHeight + 'px');
      const indicators = [...body.querySelectorAll('.mt-step-indicator')].filter(node => node.getBoundingClientRect().height > 0);
      indicators.forEach((node, index) => {
        const marker = node.querySelector('.mt-step-icon-container').getBoundingClientRect();
        const center = marker.top + marker.height / 2;
        const next = indicators[index + 1]?.querySelector('.mt-step-icon-container').getBoundingClientRect();
        node.style.setProperty('--flow-approval-line-top', (center - node.getBoundingClientRect().top) + 'px');
        node.style.setProperty('--flow-approval-line-height', (next ? next.top + next.height / 2 - center : 0) + 'px');
      });
      if (panel.dataset.expanded === 'true') return;
      const padding = parseFloat(getComputedStyle(scroll).paddingBottom);
      const margin = parseFloat(getComputedStyle(slot).marginTop);
      const normalTop = business.getBoundingClientRect().bottom - scroll.getBoundingClientRect().top + scroll.scrollTop + margin;
      const remaining = scroll.clientHeight - normalTop - padding;
      const height = remaining >= tabs.offsetHeight ? remaining : tabs.offsetHeight + content.offsetHeight;
      slot.style.setProperty('--flow-assistant-height', height + 'px');
      slot.style.setProperty('--flow-assistant-bottom', (tabs.offsetHeight - height - padding) + 'px');
      inline();
    };
    const schedule = () => {
      if (!queued) { queued = true; requestAnimationFrame(layout); }
    };
    const observer = new ResizeObserver(schedule);
    const expand = value => {
      panel.dataset.expanded = String(value);
      grip.setAttribute('aria-expanded', String(value));
      grip.setAttribute('aria-label', value ? '收起辅助信息' : '展开辅助信息');
      mask.hidden = !value;
      schedule();
    };
    const select = button => {
      tabs.querySelectorAll('[role="tab"]').forEach(tab => {
        tab.classList.toggle('mt-tabs-tab-active', tab === button);
        tab.setAttribute('aria-selected', String(tab === button));
      });
      if (content) observer.unobserve(content);
      content = document.getElementById(button.dataset.panel).content.querySelector('.flow-assistant-content').cloneNode(true);
      body.replaceChildren(content);
      body.scrollTop = 0;
      body.setAttribute('aria-label', button.textContent.trim());
      observer.observe(content);
      schedule();
    };
    UI.on('flow-assistant', button => {
      const isInline = slot.dataset.inline === 'true';
      select(button);
      if (!isInline) expand(true);
    });
    UI.on('flow-assistant-toggle', () => expand(panel.dataset.expanded !== 'true'));
    UI.on('flow-assistant-close', () => expand(false));
    app.addEventListener('keydown', event => {
      if (event.key === 'Escape' && panel.dataset.expanded === 'true') { expand(false); grip.focus(); }
    });
    scroll.addEventListener('scroll', inline, {passive:true});
    [scroll, business, tabs, footer].forEach(node => observer.observe(node));
    select(tabs.querySelector('[aria-selected="true"]'));
    for (const [action, title] of [['flow-pay','直接收款'],['flow-copy','复制'],['flow-edit','编辑'],['flow-more','更多操作'],['flow-diagram','查看流程图']]) {
      UI.on(action, () => UI.dialog({title, content:'当前为离线浏览模板演示；此操作需接入对应业务服务。', actions:[{text:'关闭',primary:true}]}));
    }
  };
})();
