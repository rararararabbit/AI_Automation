/* 单据浏览态只绑定展示交互；不加载记录写入、表单编辑或后台审批。 */
(function () {
  'use strict';
  const UI = window.MobileUI;
  document.addEventListener('mobile-browse-ready', event => {
    const record = event.detail;
    const display = (key, value) => {
      const dictionary = Array.from(document.querySelector(`template[data-label-options="${CSS.escape(key)}"]`)?.content.children || []);
      const label = item => dictionary.find(option => option.dataset.optionValue === String(item))?.textContent ?? item;
      if (value == null || value === '') return '--';
      if (typeof value === 'boolean') return value ? '是' : '否';
      return Array.isArray(value) ? value.map(label).join('、') : String(label(value));
    };
    document.querySelectorAll('[data-browse-field]').forEach(node => {
      const key = node.dataset.browseField;
      const value = Object.hasOwn(record, key) ? record[key] : null;
      const unit = node.dataset.browseUnit;
      node.textContent = display(key, value) + (unit && value != null && value !== '' ? ' '+unit : '');
    });
    const status = document.querySelector('[data-browse-status]');
    if (status) {
      const tone = ({已审核:'success',开立:'start',审批中:'warning',已驳回:'danger',已取消:'invalid'})[status.textContent];
      status.className = 'mt-tag mt-tag-fill-solid'+(tone ? ' mt-tag-color-'+tone : '');
    }
    document.querySelectorAll('[data-browse-collection]').forEach(collection => {
      const rows = record[collection.dataset.browseCollection] || [];
      const content = collection.querySelector('[data-browse-rows]');
      const prototype = collection.querySelector('template[data-browse-row]');
      content.replaceChildren();
      for (const row of rows) {
        const item = prototype.content.firstElementChild.cloneNode(true);
        const paint = root => root.querySelectorAll('[data-browse-line-field]').forEach(node => { const key = node.dataset.browseLineField; node.textContent = display(key, Object.hasOwn(row, key) ? row[key] : null); });
        paint(item); paint(item.querySelector('template').content);
        item.querySelector('button').setAttribute('aria-label', '查看'+item.querySelector('.browse-product-name').textContent+'明细');
        content.appendChild(item);
      }
      collection.querySelector('[data-browse-count]').textContent = String(rows.length);
      collection.querySelector('[data-browse-empty]').hidden = rows.length > 0;
      collection.querySelectorAll('[data-browse-sum]').forEach(node => { node.textContent = String(rows.reduce((sum, row) => typeof row[node.dataset.browseSum] === 'number' ? sum + row[node.dataset.browseSum] : sum, 0)); });
    });
  });
  window.MobileApp = window.MobileApp || {};
  window.MobileApp.start = function () {
    const app = document.querySelector('[data-template="MobileDetailBrowseTemplate"]');
    if (!app) return;
    UI.applyTheme('light');
    const scroll = app.querySelector('.browse-scroll');
    scroll.addEventListener('scroll', () => { app.dataset.scrolled = String(scroll.scrollTop > 20); });
    UI.on('browse-more', button => {
      const expanded = button.getAttribute('aria-expanded') !== 'true';
      button.setAttribute('aria-expanded', String(expanded));
      button.closest('.browse-info').querySelectorAll('[data-browse-more]').forEach(row => { row.hidden = !expanded; });
      button.querySelector('span').textContent = expanded ? '收起更多' : '查看更多';
      button.querySelector('use').setAttribute('href', expanded ? '#icon-arcchevron-up' : '#icon-arcchevron-down');
    });
    UI.on('browse-totals', button => {
      const expanded = button.getAttribute('aria-expanded') !== 'true';
      button.setAttribute('aria-expanded', String(expanded));
      button.querySelectorAll('[data-total-more]').forEach(row => { row.hidden = !expanded; });
      button.querySelector('use').setAttribute('href', expanded ? '#icon-arcchevron-up' : '#icon-arcchevron-down');
    });
    UI.on('browse-line', button => {
      const detail = button.closest('[data-browse-line-record]')?.querySelector('template[data-browse-line-detail]') || document.getElementById(button.getAttribute('aria-controls'));
      const popup = UI.popup({ body: detail.innerHTML });
      popup.node.classList.add('browse-line-popup');
      if (app.classList.contains('mobile-detail-flow-browse')) popup.node.classList.add('flow-line-popup');
      popup.node.setAttribute('role', 'dialog');
      popup.node.setAttribute('aria-modal', 'true');
      popup.node.setAttribute('aria-label', button.getAttribute('aria-label'));
      const close = popup.node.querySelector('[data-browse-close]');
      close.addEventListener('click', () => { popup.close(); button.focus(); });
      popup.node.addEventListener('keydown', event => { if (event.key === 'Escape') { popup.close(); button.focus(); } });
      close.focus();
    });
    UI.on('browse-copy', async () => {
      try { await navigator.clipboard.writeText(app.querySelector('[data-browse-number]').textContent); UI.toast('单据编号已复制'); }
      catch { UI.toast('复制未完成，请选择单据编号手动复制', 'warning'); }
    });
    UI.on('browse-print', () => window.print());
    UI.on('browse-joint-query', () => UI.dialog({ title: '联查', content: '当前为离线模板示例，未接入业务单据联查服务。', actions: [{ text: '关闭', primary: true }] }));
    UI.on('browse-unaudit', () => UI.dialog({ title: '弃审', content: '当前为浏览态模板示例，弃审需接入业务审批服务；示例单据保持已审核。', actions: [{ text: '关闭', primary: true }] }));
    UI.on('browse-back', () => {
      if (new URLSearchParams(location.search).get('lab-preview') === '1') {
        window.parent.postMessage({ type: 'mobile-preview-close' }, location.origin === 'null' ? '*' : location.origin);
      } else if (/^[A-Za-z0-9_-]+\.html$/.test(document.body.dataset.listPage || '')) location.href = document.body.dataset.listPage;
      else if (history.length > 1) history.back();
      else UI.toast('暂无上一页');
    });
  };
  window.addEventListener('message', event => {
    if (event.source === window.parent && event.data?.type === 'mobile-preview-theme' && ['light', 'dark'].includes(event.data.theme)) UI.applyTheme(event.data.theme);
  });
})();
