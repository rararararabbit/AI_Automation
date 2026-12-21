/* 标准列表卡片页逻辑（mobile-list-card）
   对应上游 src/pages/standard-list-card，DOM 结构/类名/交互逐项对齐 */
(function () {
  'use strict';
  const UI = window.MobileUI;

  function statusClass(ctx, item) {
    const TONE = { warning: 'mt-tag-color-warning', success: 'mt-tag-color-success', danger: 'mt-tag-color-danger', info: 'mt-tag-color-info', invalid: 'mt-tag-color-invalid' };
    return `mt-tag ${TONE[item.statusTone] || TONE.warning} mt-tag-fill-none`;
  }
  const textOf = (list, value) => (list.find(x => x.value === value) || {}).text || value;

  const TONE = { warning: 'mt-tag-color-warning', success: 'mt-tag-color-success', danger: 'mt-tag-color-danger', info: 'mt-tag-color-info', invalid: 'mt-tag-color-invalid' };
  const tagOut = (cls, text) => `<span class="mt-tag-out"><span class="mt-tag ${cls}" style="text-align: left;"><span class="mt-tag-text mt-tag-clamp" style="white-space: nowrap;">${text}</span></span></span>`;

  function cardHtml(ctx, item) {
    const statusTag = tagOut(`mt-tag-fill-text ${TONE[item.statusTone] || TONE.warning}`, UI.escape(item.status));
    const sceneTags = (item.sceneTags || []).map(t => `<div class="mt-space-item">${tagOut('mt-tag-fill-solid mt-tag-color-default', UI.escape(t))}</div>`).join('');
    const field = (label, value) => `<div class="standard-list-card__field"><span class="standard-list-card__label">${label}</span><span class="standard-list-card__value">${UI.escape(value)}</span></div>`;
    return `
    <div class="mt-list-item" data-order-no="${UI.escape(item.OrderNo)}">
      <div class="mt-list-item-content">
        <div class="mt-list-item-content-main">
          <div class="mt-card">
            <div class="mt-card-header standard-list-card__header">
              <div class="mt-card-header-title">${UI.escape(item.OrderNo)}</div>
              ${statusTag}
            </div>
            <div class="mt-card-body standard-list-card__body" data-action="open-detail">
              <div class="standard-list-card__summary">
                <div class="mt-space mt-space-horizontal">${sceneTags}</div>
                ${field('供应商', textOf(ctx.orgs, item.VenderName))}
                ${field('仓库', textOf(ctx.stores, item.PurchaserGroup))}
                ${field('负责人', textOf(ctx.names, item.PurchaserName))}
                ${field('单据时间', UI.formatDateTime(item.CreateTime))}
              </div>
              <div class="standard-list-card__actions" data-stop-propagation>
                <div class="mt-toolbar mt-toolbar-wrapper" placement="bottom" mode="popover" clsprefix="mt" style="text-align: right;">
                  <div class="mt-toolbar-item"><button type="button" class="mt-button mt-button-small mt-button-default" data-action="edit"><span>编辑</span></button></div>
                  <div class="mt-toolbar-item"><button type="button" class="mt-button mt-button-small mt-button-default" data-action="copy"><span>复制</span></button></div>
                  <div class="mt-toolbar-item"><button type="button" class="mt-button mt-button-small mt-button-default" data-action="delete"><span>删除</span></button></div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>`;
  }

  const emptyHtml = ctx => `
    <div class="mt-list-item" data-empty>
      <div class="standard-list-card__empty">
        <div class="mt-empty">
          <div class="mt-empty-image-container"><div class="mt-empty-image"></div></div>
          <div class="mt-empty-description">${UI.escape(ctx.emptyText || '暂无数据~')}</div>
        </div>
      </div>
    </div>`;

  window.MobileApp = window.MobileApp || {};
  window.MobileApp.start = function () {
    const ctx = UI.dataset('list-card');
    if (!ctx) return UI.error(new Error('缺少 list-card 数据源'));
    const root = UI.$('[data-list-root]');
    const titleNode = UI.$('.mt-navbar-title-text');
    const input = UI.$('.mt-input-box');
    if (titleNode) titleNode.textContent = ctx.title;
    if (input && ctx.placeholder) input.placeholder = ctx.placeholder;

    let keyword = '';
    let items = ctx.items.slice();

    const render = () => {
      const kw = keyword.trim().toLowerCase();
      const list = kw ? items.filter(it => [it.OrderNo, it.status, ...(it.sceneTags || []), textOf(ctx.names, it.PurchaserName)].join(' ').toLowerCase().includes(kw)) : items;
      root.innerHTML = list.length ? list.map(it => cardHtml(ctx, it)).join('') : emptyHtml(ctx);
    };

    // 搜索联动
    const searchRoot = UI.$('[data-ui="search"]');
    searchRoot.addEventListener('search-input', e => { keyword = e.detail.value; render(); });
    searchRoot.addEventListener('search-submit', e => { keyword = e.detail.value; render(); UI.toast('已按关键词筛选'); });
    searchRoot.addEventListener('search-clear', () => { keyword = ''; render(); });
    searchRoot.addEventListener('search-cancel', () => { keyword = ''; render(); });

    // 列表动作
    UI.on('open-detail', node => {
      const card = node.closest('[data-order-no]');
      UI.toast(`打开单据 ${card ? card.getAttribute('data-order-no') : ''}`);
    });
    UI.on('edit', node => {
      const card = node.closest('[data-order-no]');
      UI.toast(`编辑 ${card ? card.getAttribute('data-order-no') : ''}`);
    });
    UI.on('copy', node => {
      const card = node.closest('[data-order-no]');
      UI.confirm('确定复制这条标准示例单据吗？', () => {
        const orderNo = card ? card.getAttribute('data-order-no') : '';
        const src = items.find(x => x.OrderNo === orderNo);
        if (!src) return;
        const copy = Object.assign({}, src, { OrderNo: orderNo.replace(/-(\d+)$/, (m, n) => `-${String(Number(n) + 100)}`), status: '待提交', statusTone: 'warning' });
        items = [copy].concat(items);
        render();
        UI.toast('复制成功', 'success');
      });
    });
    UI.on('delete', node => {
      const card = node.closest('[data-order-no]');
      const orderNo = card ? card.getAttribute('data-order-no') : '';
      UI.confirm('确定删除这条标准示例单据吗？', () => {
        items = items.filter(x => x.OrderNo !== orderNo);
        render();
        UI.toast('已删除', 'success');
      }, { confirmText: '删除', danger: true });
    });
    UI.on('create', () => UI.toast('新建单据（示例）'));
    UI.on('nav-back', () => { UI.toast('返回上一页（示例）'); });

    render();
  };
})();
