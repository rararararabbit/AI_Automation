(function (UI) {
  const e = UI.escape;
  const root = () => document.querySelector('[data-ui="source-workbench"]');
  const state = () => UI.workbenchState;
  const formalWorkbench = () => !!(UI.model.businessProduction || UI.model.businessHost);
  const serviceWorkbench = () => formalWorkbench() || (UI.model.workbench.services || []).length > 0;
  const topMenuTarget = label => {
    const menus = UI.model.workbench.topMenus || [];
    const index = menus.indexOf(label);
    return UI.model.workbench.topMenuTargets?.[index] || state().homeKey;
  };
  const font = (code, cls = '') => `<i class="bip-glyph wb-font-icon ${cls}" aria-hidden="true">&#x${code};</i>`;
  const closeIcon = '<svg viewBox="0 0 35 35" class="wb-bipIcon wb-iconLine" aria-hidden="true"><use class="wb-iconLineGlyph" href="#wb-icon-close"></use></svg>';
  const DOMAIN_FAVORITES_KEY = 'standard-workbench-menu-favorites-v1';
  const DOMAIN_FAVORITES_DEFAULT = ['请购单', '请购单变更', '采购订单', '采购结算工作台'];
  const MODELING_NAV = ['我的企业', '参数设置', '组织管理', '权限管理', '工作流', '业务流', '报表平台', '电子签配置', '国际化设置', '多格式设置', '翻译工作台', '演示扩展应用(李克-勿动)', '产品验证应用(李克-勿动)', '商旅服务对接平台', '自定义单据', '数智化建模工作台'];
  const MODELING_SECTIONS = [
    { title: '企业设置', items: ['盘盈入库', '企业信息', '集成认证中心'] },
    { title: '参数设置', items: ['参数设置'] },
    { title: '组织管理', groups: [
      { title: '组织机构', items: ['业务单元', '部门', '组织形态', '组织树', '汇报关系', '职能共享设置', '职能注册', '组织层级'] },
      { title: '委托关系', items: ['采购委托关系', '销售委托关系', '生产领料委托关系', '生产入库委托关系', '核算委托关系', '计划委托关系', '质检委托关系', '资产管理委托关系'] },
    ] },
    { title: '权限管理', groups: [
      { title: '用户管理', items: ['用户管理', '用户组'] },
      { title: '角色管理', items: ['角色管理', '角色组', '角色标签'] },
    ] },
  ];
  const PROCUREMENT_NAV = ['物资需求', '采购管理', '库存管理', '条码管理', '库存计划', '采购供应工作台'];
  const PROCUREMENT_SECTIONS = [
    { title: '基础设置', items: ['需求平衡规则'] },
    { title: '需求汇总平衡', items: ['需求汇总平衡'] },
    { title: '采购管理', muted: true, items: ['采购管理概览'] },
    { title: '初始化引导', items: ['采购管理初始化'] },
    { title: '设置', items: ['采购参数', '物料限价表', '期初采购入库单', '期初采购发票', '消耗汇总规则', '期初货权转移单'] },
    { title: '采购业务', items: ['请购单', '请购单变更', '采购订单', '采购订单变更', '付款进度确认', '到货安排', '采购到货', '到货签收', '消耗汇总单', '价格结算', '税票匹配', '采购发票', '采购发票工作台', '手工结算', '费用折扣结算', '采购结算工作台', '采购结算单'], business: true },
    { title: '执行明细表', items: ['请购执行进度表', '采购执行进度表', '订单付款执行明细表', '订单执行进度表', '发票明细表', '发票到期日明细', '采购费用明细表', '付款执行进度表', '结算明细表', '价格结算明细表', '未完业务明细表', '供应商往来对账'] },
    { title: '统计表', items: ['请购统计', '采购订单执行统计表', '采购时效性统计表', '到货统计', '入库统计', '发票统计'] },
  ];
  const PROCUREMENT_NO_QUICK_ADD = new Set(['采购发票工作台', '采购结算工作台', '采购结算单', '手工结算', '手工结算单']);
  const STANDARD_TEMPLATE_NAV_KEYS = new Set(['StandardWorkbenchTinperTemplate', 'StandardListTinperTemplate', 'ApiSupportPublish']);
  const SHARED_HOME_HIDDEN_TILES = {
    '财务会计': ['.wb-leftColumn > .wb-chartCard:nth-child(3)', '.wb-leftColumn > .wb-chartCard:nth-child(4)', '.wb-collabService', '.wb-noticeCard'],
    '管理会计': ['.wb-focusCard', '.wb-financeService', '.wb-humanService', '.wb-assetService', '.wb-noticeCard'],
    '全球司库': ['.wb-leftColumn > .wb-chartCard:nth-child(3)', '.wb-leftColumn > .wb-chartCard:nth-child(4)', '.wb-collabService', '.wb-financeService', '.wb-noticeCard'],
    '企业绩效': ['.wb-leftColumn > .wb-chartCard:nth-child(3)', '.wb-leftColumn > .wb-chartCard:nth-child(4)', '.wb-financeService', '.wb-humanService', '.wb-assetService', '.wb-scheduleCard'],
    '费控服务': ['.wb-leftColumn > .wb-chartCard:nth-child(3)', '.wb-leftColumn > .wb-chartCard:nth-child(4)', '.wb-collabService', '.wb-humanService', '.wb-assetService', '.wb-scheduleCard'],
    '共享服务': ['.wb-focusCard', '.wb-leftColumn > .wb-chartCard:nth-child(3)', '.wb-leftColumn > .wb-chartCard:nth-child(4)', '.wb-humanService', '.wb-assetService', '.wb-scheduleCard', '.wb-noticeCard'],
  };

  function readDomainFavorites() {
    try {
      const stored = JSON.parse(localStorage.getItem(DOMAIN_FAVORITES_KEY));
      return new Set(Array.isArray(stored) && stored.every(item => typeof item === 'string') ? stored : DOMAIN_FAVORITES_DEFAULT);
    } catch {
      return new Set(DOMAIN_FAVORITES_DEFAULT);
    }
  }

  function domainMenuGrid(items) {
    return `<div class="wb-domainMenuGrid">${items.map(item => `<button type="button" data-action="wb-home-notify" data-message="${e(item)}：当前示例未配置业务页面">${e(item)}</button>`).join('')}</div>`;
  }

  function domainMenuSections(sections) {
    return sections.map(section => `<section class="wb-domainMenuSection">${section.muted ? `<h3>${e(section.title)}</h3>` : `<h2>${e(section.title)}</h2>`}${section.groups ? section.groups.map(group => `<h3>${e(group.title)}</h3>${domainMenuGrid(group.items)}`).join('') : domainMenuGrid(section.items)}</section>`).join('');
  }

  function procurementBusinessItems(items, favorites) {
    return `<div class="wb-domainMenuGrid wb-domainMenuProcurementGrid">${items.map(item => {
      const favorite = favorites.has(item);
      const quickAdd = PROCUREMENT_NO_QUICK_ADD.has(item) ? '' : `<button type="button" class="wb-domainMenuQuickAdd" data-action="wb-home-notify" data-message="${e(item)}：当前示例未配置新增页面" aria-label="新增${e(item)}">＋</button>`;
      return `<div class="wb-domainMenuBusinessItem"><button type="button" class="wb-domainMenuBusinessLabel" data-action="wb-home-notify" data-message="${e(item)}：当前示例未配置业务页面">${e(item)}</button><span class="wb-domainMenuBusinessActions">${quickAdd}<button type="button" class="wb-domainMenuFavorite ${favorite ? 'wb-domainMenuFavoriteActive' : ''}" data-domain-favorite="${e(item)}" aria-label="${favorite ? '取消收藏' : '收藏'}${e(item)}" aria-pressed="${favorite}">${favorite ? '★' : '☆'}</button></span></div>`;
    }).join('')}</div>`;
  }

  function renderDomainDetail(node, type) {
    const main = node.querySelector('.wb-appLauncherMain');
    const panels = main?.querySelector('.wb-appLauncherPanels');
    if (!main || !panels) return;
    main.querySelector('.wb-domainDetail')?.remove();
    panels.hidden = true;
    const empty = main.querySelector('[data-wb-app-empty]');
    if (empty) empty.hidden = true;
    const modeling = type === 'modeling';
    const nav = modeling ? MODELING_NAV : PROCUREMENT_NAV;
    const activeIndex = modeling ? 1 : 0;
    const sections = modeling ? MODELING_SECTIONS : PROCUREMENT_SECTIONS;
    const favorites = readDomainFavorites();
    const content = modeling
      ? domainMenuSections(sections)
      : sections.map(section => `<section class="wb-domainMenuSection">${section.muted ? `<h3>${e(section.title)}</h3>` : `<h2>${e(section.title)}</h2>`}${section.business ? procurementBusinessItems(section.items, favorites) : domainMenuGrid(section.items)}</section>`).join('');
    const detail = document.createElement('section');
    detail.className = 'wb-domainDetail';
    detail.setAttribute('aria-label', modeling ? '数字化建模导航' : '采购供应导航');
    detail.innerHTML = `<nav class="wb-domainMenuNav" aria-label="${modeling ? '数字化建模导航' : '采购供应导航'}">${nav.map((item, index) => `<button type="button" class="${index === activeIndex ? 'wb-domainMenuNavActive' : ''}" data-domain-nav="${e(item)}" aria-pressed="${index === activeIndex}">${e(item)}</button>`).join('')}</nav><div class="wb-domainMenuContent"><h1 data-domain-menu-title>${e(nav[activeIndex])}</h1>${content}</div>`;
    detail.addEventListener('click', event => {
      const navButton = event.target.closest('[data-domain-nav]');
      if (navButton) {
        detail.querySelectorAll('[data-domain-nav]').forEach(item => {
          const active = item === navButton;
          item.classList.toggle('wb-domainMenuNavActive', active);
          item.setAttribute('aria-pressed', String(active));
        });
        const title = detail.querySelector('[data-domain-menu-title]');
        if (title) title.textContent = navButton.dataset.domainNav;
        return;
      }
      const favoriteButton = event.target.closest('[data-domain-favorite]');
      if (!favoriteButton) return;
      const item = favoriteButton.dataset.domainFavorite;
      const nextFavorites = readDomainFavorites();
      const favorite = !nextFavorites.has(item);
      favorite ? nextFavorites.add(item) : nextFavorites.delete(item);
      try { localStorage.setItem(DOMAIN_FAVORITES_KEY, JSON.stringify([...nextFavorites])); } catch {}
      favoriteButton.classList.toggle('wb-domainMenuFavoriteActive', favorite);
      favoriteButton.setAttribute('aria-pressed', String(favorite));
      favoriteButton.setAttribute('aria-label', `${favorite ? '取消收藏' : '收藏'}${item}`);
      favoriteButton.textContent = favorite ? '★' : '☆';
    });
    main.append(detail);
  }

  function closeDomainDetail(node) {
    const main = node?.querySelector('.wb-appLauncherMain');
    main?.querySelector('.wb-domainDetail')?.remove();
    const panels = main?.querySelector('.wb-appLauncherPanels');
    if (panels) panels.hidden = false;
  }

  function closePopup() {
    const current = state()?.popup;
    if (!current) return;
    current.node.remove();
    current.trigger?.setAttribute('aria-expanded', 'false');
    if (current.kind === 'rail-apps') state().railAppsPinned = false;
    state().popup = null;
  }

  function popup(kind, trigger, body) {
    if (state().popup?.kind === kind) {
      closePopup();
      return null;
    }
    closePopup();
    const node = document.createElement('div');
    node.className = `wb-popup wb-popup-${kind}`;
    node.innerHTML = body;
    document.body.append(node);
    const bounds = trigger.getBoundingClientRect();
    const width = node.offsetWidth || (kind === 'apps' ? 560 : kind === 'tabs' ? 240 : 280);
    const height = node.offsetHeight || 240;
    const viewportWidth = window.innerWidth || document.documentElement.clientWidth || 1280;
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 768;
    if (kind === 'apps') {
      node.style.left = '0px';
      node.style.top = '40px';
    } else if (kind === 'profile') {
      node.style.left = '0px';
      node.style.top = '68px';
    } else if (kind === 'rail-apps' || kind === 'rail-category') {
      const railRight = trigger.closest('.wb-rail')?.getBoundingClientRect().right || bounds.right;
      const width = Math.min(kind === 'rail-apps' ? 222 : 236, viewportWidth - 16);
      const left = Math.max(8, Math.min(railRight, viewportWidth - width - 8));
      node.style.left = `${left}px`;
      node.style.top = kind === 'rail-apps' ? '100px' : `${Math.max(8, Math.min(bounds.top, viewportHeight - height - 8))}px`;
      node.style.bottom = 'auto';
      node.style.width = `${width}px`;
      node.style.maxHeight = `${Math.max(0, viewportHeight - 68)}px`;
    } else {
      node.style.left = `${Math.max(8, Math.min(bounds.right - width, viewportWidth - width - 8))}px`;
      node.style.top = `${Math.max(8, Math.min(bounds.bottom + 4, viewportHeight - height - 8))}px`;
    }
    state().popup = { kind, node, trigger };
    trigger.setAttribute('aria-expanded', 'true');
    node.addEventListener('keydown', event => {
      if (kind === 'profile') return;
      const items = [...node.querySelectorAll('input,button:not(:disabled)')].filter(item => !item.hidden && !item.closest('[hidden]'));
      let index = items.indexOf(document.activeElement);
      if (event.key === 'ArrowDown') index = (index + 1) % items.length;
      else if (event.key === 'ArrowUp') index = (index + items.length - 1) % items.length;
      else if (event.key === 'Home') index = 0;
      else if (event.key === 'End') index = items.length - 1;
      else return;
      event.preventDefault();
      items[index]?.focus();
    });
    return node;
  }

  function businessTabTitle(page, context = {}) {
    if (!page?.serviceTitle) return page?.title || '';
    if (['list', 'tree-list'].includes(page.kind) || ['list', 'service', 'main-list'].includes(page.entryRole)) return page.serviceTitle;
    const code = context.documentCode == null ? '' : String(context.documentCode).trim();
    if (code) return code;
    return context.creating || ['create', 'copy'].includes(context.mode) ? `新增${page.serviceTitle}` : page.serviceTitle;
  }

  // Global navigation and the service rail describe the current workspace.
  // Activating a content tab must not rewrite either navigation selection.
  function renderNavigation() {
    const s = state(), r = root(), home = r.querySelector('.wb-homeButton');
    if (home) {
      const active = s.homeSelected !== false;
      home.classList.toggle('wb-railMenuItemActive', active);
      if (active) home.setAttribute('aria-current', 'page');
      else home.removeAttribute('aria-current');
    }
    r.querySelectorAll('[data-nav-menu]').forEach(button => {
      const active = s.homeSelected === false && button.dataset.key === s.top;
      button.classList.toggle('wb-navActive', active);
      button.classList.toggle('wb-navSecondary', !active);
    });
    r.querySelectorAll('.wb-rail [data-action="wb-open"]:not(.wb-homeButton),.wb-rail [data-action="wb-home-open"]').forEach(button => {
      button.classList.toggle('wb-railMenuItemActive', button.dataset.key === s.navigationPage);
    });
    const hiddenTiles = UI.model.key === 'StandardWorkbenchTinperTemplate' && s.homeSelected === false && topMenuTarget(s.top) === s.homeKey
      ? SHARED_HOME_HIDDEN_TILES[s.top] || [] : [];
    r.querySelectorAll('[data-wb-home] .wb-layout > .wb-leftColumn > *, [data-wb-home] .wb-layout > .wb-rightColumn > *').forEach(tile => {
      const hidden = hiddenTiles.some(selector => tile.matches(selector));
      tile.hidden = hidden;
      tile.style.display = hidden ? 'none' : '';
    });
  }

  function standardTemplateNavEnabled() {
    const model = UI.model || {};
    if (formalWorkbench()) return false;
    return STANDARD_TEMPLATE_NAV_KEYS.has(model.key)
      || !!root()?.querySelector('[data-wb-section="common"] [data-key="StandardWorkbenchTinperTemplate"]');
  }

  function restrictStandardTemplateNavigation(node = root()) {
    if (!node) return;
    if (!standardTemplateNavEnabled()) return;
    const filter = button => {
      if (button.dataset.generatedRecent !== undefined) return;
      const key = button.dataset.key || button.dataset.launcherKey;
      if (!key && !button.closest('[data-wb-launcher-group-panel="common"] .wb-appLauncherSection:first-child')) return;
      button.hidden = !STANDARD_TEMPLATE_NAV_KEYS.has(key);
    };
    node.querySelectorAll('[data-wb-section="common"] [data-action="wb-home-open"], .wb-railHistoryPopup [data-action="wb-home-open"]')
      .forEach(filter);
    node.querySelectorAll('[data-wb-launcher-group-panel="common"] .wb-appLauncherSection:first-child [data-wb-launcher-item]')
      .forEach(filter);
  }

  function selectService(key) {
    const page = UI.model.workbench.pages.find(item => item.key === key);
    state().navigationPage = page?.serviceEntryKey || key;
    renderNavigation();
  }

  function renderTabs() {
    const s = state(), r = root();
    r.querySelector('[data-wb-tabs]').innerHTML = s.tabs.map(tab => `<div class="wb-tabItem ${tab.closable ? '' : 'wb-tabSingle'} ${tab.key === s.active ? 'wb-tabActive' : ''}"><button type="button" role="tab" aria-selected="${tab.key === s.active}" tabindex="${tab.key === s.active ? 0 : -1}" data-action="wb-tab" data-keydown="wb-tab-key" data-key="${e(tab.key)}">${e(tab.title)}</button>${tab.closable ? `<button type="button" class="wb-tabClose" data-action="wb-close" data-key="${e(tab.key)}" aria-label="关闭 ${e(tab.title)}">${closeIcon}</button>` : ''}</div>`).join('');
    // Keep the selected tab visible without scrolling ancestor documents (such as laboratory thumbnails).
    const tabs = r.querySelector('[data-wb-tabs]'), active = tabs.querySelector('[aria-selected="true"]');
    if (active && tabs.offsetWidth) {
      const viewport = tabs.getBoundingClientRect(), selected = active.getBoundingClientRect();
      const scale = viewport.width / tabs.offsetWidth;
      if (scale > 0 && selected.left < viewport.left) tabs.scrollLeft += (selected.left - viewport.left) / scale;
      else if (scale > 0 && selected.right > viewport.right) tabs.scrollLeft += (selected.right - viewport.right) / scale;
    }
    r.querySelector('[data-wb-home]').hidden = s.active !== s.homeKey;
    r.querySelector('[data-wb-content]').hidden = s.active === s.homeKey;
    s.frames.forEach((iframe, key) => { iframe.hidden = key !== s.active; });
    const documentCanvas = UI.model.workbenchMode === 'document' || s.active !== s.homeKey;
    r.classList.toggle('wb-documentFrame', documentCanvas);
    r.classList.toggle('wb-workbenchFrame', !documentCanvas);
    r.classList.toggle('wb-dashboardHost', UI.model.navigation?.some(page=>page.key===s.active && page.kind==='dashboard'));
    const edit = r.querySelector('.wb-editButton');
    if (edit) edit.hidden = s.active !== s.homeKey;
    // Navigation is deliberately independent of the active business tab.
    // Re-announced on every activation so a parent that installed its listener late still learns the shell
    // can answer leave questions; the flag on the other side is idempotent.
    if (window.parent !== window) window.parent.postMessage({ type: 'delivery:shell-ready' }, '*');
  }

  function tabListMarkup() {
    return `<div class="wb-tabList" role="menu" aria-label="已打开页面">${state().tabs.map(tab => `<button type="button" role="menuitemradio" aria-checked="${tab.key === state().active}" class="wb-tabListItem ${tab.key === state().active ? 'wb-tabListItemActive' : ''}" data-action="wb-tab" data-key="${e(tab.key)}"><span>${e(tab.title)}</span>${tab.key === state().active ? font('e658', 'wb-navMoreCheck') : ''}</button>`).join('')}</div>`;
  }

  function syncLauncherToggle(node) {
    const toggle = node.querySelector('[data-action="wb-launcher-toggle-all"]');
    const groups = [...node.querySelectorAll('.wb-appLauncherCategory[aria-controls]')];
    if (!toggle || !groups.length) return;
    const expanded = groups.every(group => group.getAttribute('aria-expanded') === 'true');
    toggle.setAttribute('aria-pressed', String(expanded));
    toggle.setAttribute('aria-label', expanded ? '全部收起一级菜单' : '全部展开一级菜单');
    toggle.dataset.tooltip = expanded ? '全部收起' : '全部展开';
    const icon = toggle.querySelector('img');
    if (icon) icon.src = expanded ? toggle.dataset.collapseIcon : toggle.dataset.expandIcon;
  }

  function restoreLauncherGroups(node) {
    const saved = UI.read(`workbench-launcher-expanded:${UI.model.key}`, {});
    node.querySelectorAll('.wb-appLauncherCategory[aria-controls]').forEach(category => {
      const expanded = saved?.[category.dataset.key];
      if (typeof expanded !== 'boolean') return;
      category.setAttribute('aria-expanded', String(expanded));
      const subcategories = category.closest('[data-wb-launcher-category-group]')?.querySelector('.wb-appLauncherSubcategories');
      if (subcategories) subcategories.hidden = !expanded;
    });
  }

  const launcherSettingsKey = () => `workbench-launcher-settings:${UI.model.key}`;

  function launcherEditRecords(node) {
    const records = [];
    const add = (element, control, id, list) => {
      if (!element || !control || !id) return;
      element.dataset.launcherSettingId = id;
      element.dataset.launcherSettingList = list;
      records.push({ element, control, id, list });
    };
    node.querySelectorAll('.wb-appLauncherCategories > [data-wb-launcher-category-group]').forEach(group => {
      const key = group.dataset.wbLauncherCategoryGroup;
      add(group, group.querySelector('.wb-appLauncherCategory'), `cloud:${key}`, 'clouds');
    });
    node.querySelectorAll('.wb-appLauncherSubcategories').forEach(list => {
      const key = list.closest('[data-wb-launcher-category-group]')?.dataset.wbLauncherCategoryGroup || 'cloud';
      list.querySelectorAll(':scope > [data-action="wb-launcher-domain"]').forEach(item => {
        const domain = item.dataset.domain || item.dataset.launcherLabel || item.textContent.trim();
        add(item, item, `domain:${key}:${domain}`, `domains:${key}`);
      });
    });
    node.querySelectorAll('.wb-launcherApp').forEach(item => {
      const label = item.dataset.launcherKey || item.dataset.launcherLabel || item.textContent.trim();
      const section = item.closest('.wb-appLauncherSection');
      const group = item.closest('[data-wb-launcher-group-panel]')?.dataset.wbLauncherGroupPanel || 'apps';
      const sectionName = section?.querySelector('.wb-appLauncherGroupHeading h2')?.textContent.trim() || '';
      add(item, item.querySelector('.wb-appMenuTitle') || item, `app:${group}:${sectionName}:${label}`, `apps:${group}:${sectionName}`);
    });
    node.querySelectorAll('.wb-domainMenuNav').forEach(list => list.querySelectorAll(':scope > button').forEach(item => {
      add(item, item, `menu-domain:${item.textContent.trim()}`, 'menu-domains');
    }));
    node.querySelectorAll('.wb-domainMenuContent').forEach(content => {
      content.querySelectorAll(':scope > .wb-domainMenuSection').forEach((section, index) => {
        const title = section.querySelector('h2')?.textContent.trim() || `分组${index + 1}`;
        add(section, section.querySelector('h2') || section, `menu-group:${title}:${index}`, 'menu-groups');
        section.querySelectorAll('.wb-domainMenuSubgroup').forEach((group, groupIndex) => {
          const groupTitle = group.querySelector('h3')?.textContent.trim() || `子分组${groupIndex + 1}`;
          add(group, group.querySelector('h3') || group, `menu-subgroup:${title}:${groupTitle}`, `menu-groups:${title}`);
        });
        section.querySelectorAll('.wb-domainMenuGrid').forEach((grid, gridIndex) => {
          const groupName = grid.closest('.wb-domainMenuSubgroup')?.querySelector('h3')?.textContent.trim() || title;
          grid.querySelectorAll(':scope > button, :scope > .wb-domainMenuEntry, :scope > .wb-domainMenuBusinessItem').forEach(item => {
            const label = item.dataset.domainFavorite || item.querySelector('.wb-domainMenuBusinessLabel')?.textContent.trim() || item.querySelector('.wb-domainMenuLaunch')?.textContent.trim() || item.textContent.trim();
            add(item, item.querySelector('.wb-domainMenuBusinessLabel, .wb-domainMenuLaunch') || item, `menu-app:${title}:${groupName}:${label}`, `menu-apps:${title}:${groupName}:${gridIndex}`);
          });
        });
      });
    });
    return records;
  }

  function applyLauncherSettings(node) {
    const settings = UI.read(launcherSettingsKey(), { visibility: {}, order: {} }) || { visibility: {}, order: {} };
    const records = launcherEditRecords(node);
    records.forEach(({ element, id }) => { element.dataset.userHidden = String(settings.visibility?.[id] === false); });
    const lists = new Map();
    records.forEach(record => {
      const parent = record.element.parentElement;
      const key = `${record.list}:${record.list.startsWith('domains:') || record.list.startsWith('apps:') || record.list.startsWith('menu-apps:') ? parent?.id || record.list : record.list}`;
      if (!lists.has(key)) lists.set(key, []);
      lists.get(key).push(record);
    });
    lists.forEach((items, key) => {
      const order = settings.order?.[key];
      if (!Array.isArray(order)) return;
      const map = new Map(items.map(item => [item.id, item.element]));
      order.forEach(id => { const element = map.get(id); if (element) element.parentElement.append(element); });
    });
  }

  function setLauncherMode(node, mode) {
    if (mode && !node.dataset.editMode) node._editMarkup = node.innerHTML;
    if (mode) node.dataset.lockedMode = mode;
    else delete node.dataset.lockedMode;
    if (!mode) delete node._editMarkup;
    node.dataset.editMode = mode || '';
    const launcher = node.querySelector('.wb-appLauncher');
    if (launcher) {
      launcher.dataset.editMode = mode || '';
      launcher.classList.toggle('wb-appLauncherEditing', Boolean(mode));
    }
    node.querySelectorAll('[data-launcher-mode]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.launcherMode === mode));
      button.disabled = Boolean(node.dataset.lockedMode && button.dataset.launcherMode !== node.dataset.lockedMode);
    });
    node.querySelector('.wb-appLauncherEditFooter')?.remove();
    if (mode) {
      const footer = document.createElement('footer');
      footer.className = 'wb-appLauncherEditFooter';
      const resetButton = mode === 'sort'
        ? '<button type="button" class="yd-button yd-secondary" data-launcher-edit-reset="sort">排序恢复默认</button>'
        : '<button type="button" class="yd-button yd-secondary" data-launcher-edit-reset="visibility">显隐恢复默认</button>';
      footer.innerHTML = `<button type="button" class="yd-button yd-secondary" data-launcher-edit-cancel>取消</button>${resetButton}<button type="button" class="yd-button yd-primary" data-launcher-edit-save>保存</button>`;
      node.querySelector('.wb-appLauncher')?.append(footer);
    }
    launcherEditRecords(node).forEach(({ element, control, id }) => {
      control.querySelectorAll(':scope > .wbLauncherEditControl').forEach(item => item.remove());
      element.draggable = mode === 'sort';
      element.classList.toggle('wbLauncherSortable', mode === 'sort');
      if (!mode) return;
      if (mode === 'sort') {
        const handle = document.createElement('span');
        handle.className = 'wbLauncherEditControl wbLauncherDragHandle';
        handle.setAttribute('aria-hidden', 'true'); handle.textContent = '⠿'; control.prepend(handle);
      } else {
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.className = 'bip-check wbLauncherEditControl wbLauncherVisibilityCheck';
        check.dataset.launcherVisibility = id;
        check.checked = element.dataset.userHidden !== 'true';
        check.setAttribute('aria-label', `${check.checked ? '隐藏' : '显示'}${control.textContent.trim()}`);
        control.prepend(check);
      }
    });
  }

  function saveLauncherSettings(node) {
    const saved = UI.read(launcherSettingsKey(), { visibility: {}, order: {} }) || {};
    const settings = { visibility: { ...(saved.visibility || {}) }, order: { ...(saved.order || {}) } };
    const records = launcherEditRecords(node);
    records.forEach(({ element, id }) => { settings.visibility[id] = element.dataset.userHidden !== 'true'; });
    const lists = new Map();
    records.forEach(record => {
      const parent = record.element.parentElement;
      const key = `${record.list}:${record.list.startsWith('domains:') || record.list.startsWith('apps:') || record.list.startsWith('menu-apps:') ? parent?.id || record.list : record.list}`;
      if (!lists.has(key)) lists.set(key, []);
      lists.get(key).push(record);
    });
    lists.forEach((items, key) => { settings.order[key] = items.map(item => item.id); });
    UI.write(launcherSettingsKey(), settings);
  }

  function restoreLauncherDefaults(node, resetMode = node.dataset.editMode) {
    const template = root().querySelector('[data-wb-app-launcher-template]');
    const mode = resetMode;
    if (!template || !mode) return;
    const keyOf = record => {
      const parent = record.element.parentElement;
      return `${record.list}:${record.list.startsWith('domains:') || record.list.startsWith('apps:') || record.list.startsWith('menu-apps:') ? parent?.id || record.list : record.list}`;
    };
    const current = launcherEditRecords(node);
    if (mode === 'visibility') {
      current.forEach(({ element }) => { element.dataset.userHidden = 'false'; });
    } else if (mode === 'sort') {
      const defaults = document.createElement('div');
      defaults.innerHTML = template.innerHTML;
      const defaultLists = new Map();
      launcherEditRecords(defaults).forEach(record => {
        const key = keyOf(record);
        if (!defaultLists.has(key)) defaultLists.set(key, []);
        defaultLists.get(key).push(record.id);
      });
      const currentLists = new Map();
      current.forEach(record => {
        const key = keyOf(record);
        if (!currentLists.has(key)) currentLists.set(key, []);
        currentLists.get(key).push(record);
      });
      currentLists.forEach((records, key) => {
        const map = new Map(records.map(record => [record.id, record.element]));
        (defaultLists.get(key) || []).forEach(id => map.get(id)?.parentElement.append(map.get(id)));
      });
    }
    setLauncherMode(node, node.dataset.editMode);
    applyLauncherFilter(node.querySelector('[data-input="wb-app-filter"]')?.value || '');
  }

  function launcherPopupNode() {
    const current = state().popup;
    return current && (current.kind === 'apps' || current.kind === 'rail-apps') ? current.node : null;
  }

  function runLauncherSearch(input) {
    if (!input) return;
    applyLauncherFilter(input.value);
    input.focus();
  }

  function launcherItemAllowed(item) {
    if (item.dataset.generatedRecent !== undefined) return true;
    const favorite = item.closest('[data-wb-launcher-group-panel="common"] .wb-appLauncherSection:first-child');
    if (favorite && standardTemplateNavEnabled()) return STANDARD_TEMPLATE_NAV_KEYS.has(item.dataset.key || item.dataset.launcherKey);
    return !standardTemplateNavEnabled()
      || item.dataset.action !== 'wb-home-open'
      || item.dataset.launcherGroup !== 'common'
      || !item.dataset.key
      || STANDARD_TEMPLATE_NAV_KEYS.has(item.dataset.key);
  }

  function generatedPages() {
    const registered = (UI.model.workbench.pages || []).filter(page => page.key !== state().homeKey);
    // Explicit services also belong to template-lab hosts. Their page roles stay
    // unchanged; only declared entries become common or recent service items.
    const declared = UI.model.workbench.services || [];
    if (declared.length) return declared.flatMap(service => {
      const entry = registered.find(page => page.key === service.entryKey);
      return entry ? [{ ...entry, title: service.title || entry.serviceTitle || entry.title }] : [];
    });
    const pages = registered.filter(page => page.pageRole === 'business-instance');
    if (!formalWorkbench()) return pages.slice().reverse();
    const groups = new Map();
    for (const page of pages) {
      const key = page.serviceKey || page.dataset || page.key;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(page);
    }
    return [...groups.values()].map(members => {
      const entry = members.find(page => members.some(member => member.serviceEntryKey === page.key))
        || members.find(page => ['service', 'main-list'].includes(page.entryRole))
        || members.find(page => ['list', 'tree-list'].includes(page.kind))
        || members.find(page => !['edit', 'create'].includes(page.kind)) || members[0];
      const title = members.find(page => page.serviceTitle)?.serviceTitle
        || entry.title.replace(/(?:列表|详情|编辑|新增)(?:页面|页)?$/, '').trim() || entry.title;
      return { ...entry, title };
    });
  }

  const recentStorageKey = () => 'workbench-recent-services-v1:' + UI.model.key;

  function serviceAppearance(page) {
    const workbench = UI.model.workbench || {};
    return (workbench.quickApps || []).find(app => (app.target || app.pageKey) === page.key)
      || workbench.serviceIcons?.[page.serviceEntryKey || page.key]
      || workbench.defaultServiceIcon
      || { iconSource: 'assets/workbench/ty/ty_a4.svg', iconAsset: 'assets/workbench/ty/ty_a4.svg', iconColor: '#2C8CF9' };
  }

  function serviceIconAttributes(page) {
    const icon = serviceAppearance(page);
    return `data-service-icon="${e(icon.iconSource)}" data-service-color="${e(icon.iconColor)}"`;
  }

  function serviceIconMarkup(page, quick = false) {
    const icon = serviceAppearance(page);
    return quick
      ? `<span class="wb-quickIcon" style="--quick-icon-bg:${e(icon.iconColor)}"><img src="${e(icon.iconAsset)}" class="wb-quickAssetIcon" alt="" aria-hidden="true"></span>`
      : `<i class="wb-appMenuIcon" style="--app-icon-color:${e(icon.iconColor)}"><img src="${e(icon.iconAsset)}" class="wb-appMenuIconAsset" alt="" aria-hidden="true"></i>`;
  }

  function serviceEntryForPage(key) {
    const page = (UI.model.workbench.pages || []).find(item => item.key === key);
    if (!page || key === state().homeKey) return null;
    const service = (UI.model.workbench.services || []).find(item => item.pageKeys?.includes(key));
    if (!service && page.pageRole !== 'business-instance') return null;
    const entryKey = service?.entryKey || page.serviceEntryKey || key;
    const group = page.serviceKey || page.dataset;
    return generatedPages().find(entry => entry.key === entryKey
      || (!service && !page.serviceEntryKey && group && (entry.serviceKey || entry.dataset) === group)) || null;
  }

  function recentServicePages() {
    if (!serviceWorkbench()) return generatedPages();
    const allowed = new Map((UI.model.workbench.quickApps || []).flatMap(app => {
      const entry = serviceEntryForPage(app.target);
      return entry ? [[entry.key, entry]] : [];
    }));
    const saved = state().recentServices ?? UI.read(recentStorageKey(), []);
    const keys = [...new Set((Array.isArray(saved) ? saved : []).flatMap(key => {
      const entry = typeof key === 'string' && serviceEntryForPage(key);
      return entry && allowed.has(entry.key) ? [entry.key] : [];
    }))];
    state().recentServices = keys;
    if (JSON.stringify(saved) !== JSON.stringify(keys)) UI.write(recentStorageKey(), keys);
    return keys.map(key => allowed.get(key));
  }

  function rememberServiceVisit(key) {
    const entry = serviceEntryForPage(key);
    if (!entry || !(UI.model.workbench.quickApps || []).some(app => serviceEntryForPage(app.target)?.key === entry.key)) return;
    const previous = recentServicePages().map(page => page.key);
    state().recentServices = [entry.key, ...previous.filter(item => item !== entry.key)];
    const serialized = JSON.stringify(state().recentServices);
    // Reopening the same ordered history is read-only; a changed persisted value still needs a write.
    if (JSON.stringify(previous) !== serialized || JSON.stringify(UI.read(recentStorageKey(), null)) !== serialized) {
      UI.write(recentStorageKey(), state().recentServices);
    }
    if (state().quickMode === '最近常用') renderRecent();
  }

  // Observe the real child document, not the requested tab alone. A cancelled
  // leave, stale load, closed frame or failed startup cannot create a visit.
  function observeServiceVisit(key, frame, href, navigating) {
    frame.recentVisitCleanup?.();
    if (!serviceWorkbench() || !serviceEntryForPage(key)) return () => {};
    let observer;
    if (navigating) {
      let previousDocument;
      try { previousDocument = frame.contentDocument; } catch {}
      frame.recentVisitNavigation = { href, previousDocument };
    }
    // Switching away and back while src is loading must retain the old-document
    // barrier. Replacing an observer does not complete the pending navigation.
    const navigation = frame.recentVisitNavigation;
    const previousDocument = navigation?.href === href ? navigation.previousDocument : null;
    const stop = () => {
      observer?.disconnect();
      frame.removeEventListener('load', check);
      if (frame.recentVisitCleanup === stop) delete frame.recentVisitCleanup;
    };
    const check = () => {
      if (state().frames.get(key) !== frame || frame.recentVisitCleanup !== stop || frame.src !== href || frame.recentVisitNavigation !== navigation) { stop(); return; }
      try {
        const doc = frame.contentDocument, child = frame.contentWindow?.DeliveryUI;
        // The single-HTML exporter uses srcdoc with a virtual frame.src, so the
        // child location is deliberately not compared with the virtual URL.
        if (!doc?.body || doc === previousDocument) return;
        if (doc.body.dataset.pageKey !== key && child?.model?.key !== key) return;
        if (child?.businessStartupFailed) { stop(); return; }
        if (doc.body.dataset.ready !== 'true') {
          observer?.disconnect();
          observer = new MutationObserver(check);
          observer.observe(doc.body, { attributes: true, attributeFilter: ['data-ready'] });
          return;
        }
        if (navigation) delete frame.recentVisitNavigation;
        stop();
        if (state().active === key) rememberServiceVisit(key);
      } catch { stop(); }
    };
    frame.recentVisitCleanup = stop;
    frame.addEventListener('load', check);
    return check;
  }

  function renderRailCommon() {
    const panel = root()?.querySelector('[data-wb-section="common"]');
    if (!panel) return;
    const staticApps = [...panel.querySelectorAll(':scope > .wb-railQuickItem:not(.wb-railAllHistory):not([data-rail-common-generated])')];
    const byKey = new Map(staticApps.map(button => [button.dataset.key, button]));
    const saved = UI.read(`workbench-menu-favorites:${UI.model.key}`, null);
    const keys = [...new Set(Array.isArray(saved) ? saved : [...byKey.keys()])]
      .filter(key => !standardTemplateNavEnabled() || STANDARD_TEMPLATE_NAV_KEYS.has(key));
    const allHistory = panel.querySelector(':scope > .wb-railAllHistory');
    const place = node => panel.insertBefore(node, allHistory);
    const pageButton = page => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'wb-railQuickItem';
      button.dataset.action = 'wb-home-open';
      button.dataset.key = page.key;
      button.dataset.railCommonGenerated = '';
      const icon = serviceAppearance(page);
      button.dataset.serviceIcon = icon.iconSource;
      button.dataset.serviceColor = icon.iconColor;
      button.innerHTML = `${serviceIconMarkup(page)}<span class="wb-appMenuTitle">${e(page.title)}</span>`;
      return button;
    };
    panel.querySelectorAll('[data-rail-common-generated]').forEach(node => node.remove());
    staticApps.forEach(button => { button.hidden = true; });
    if (serviceWorkbench()) {
      // Prefer the generated service button so its icon and accessible label
      // survive hydration. Old page-level favorite caches cannot add views.
      generatedPages().forEach(service => {
        const button = byKey.get(service.key) || pageButton(service);
        const label = button.querySelector('.wb-appMenuTitle');
        if (label) label.textContent = service.title;
        button.hidden = false;
        delete button.dataset.generatedRecent;
        place(button);
      });
      return;
    }
    const recent = generatedPages();
    const recentKeys = new Set(recent.map(page => page.key));
    const seen = new Set();
    const items = [...recent, ...keys.map(key => byKey.get(key) || (UI.model.workbench.pages || []).find(page => page.key === key))]
      .filter(item => {
        const key = item?.dataset?.key || item?.key;
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      }).slice(0, 10);
    items.forEach(item => {
      const button = item.tagName === 'BUTTON' ? item : pageButton(item);
      button.hidden = false;
      if (recentKeys.has(button.dataset.key)) button.dataset.generatedRecent = '';
      place(button);
    });
    if (standardTemplateNavEnabled()) {
      // Reuse the exact selection/order just rendered in the common menu.
      // Quick apps must not interpret the favorite cache independently.
      state().commonServiceKeys = items.map(item => item.dataset?.key || item.key);
      renderRecent();
    }
  }

  function renderGeneratedMenu(node) {
    const panel = node.querySelector('[data-wb-launcher-group-panel="common"]');
    if (!panel) return;
    let section = [...panel.querySelectorAll(':scope > .wb-appLauncherSection')]
      .find(item => item.querySelector('.wb-appLauncherGroupHeading h2')?.textContent.trim() === '最近使用');
    if (!section) {
      section = document.createElement('section');
      section.className = 'wb-appLauncherSection';
      panel.append(section);
    }
    const pages = recentServicePages();
    section.hidden = !pages.length;
    section.innerHTML = pages.length ? `<div class="wb-appLauncherGroupHeading"><h2>最近使用</h2></div><div class="wb-appLauncherGrid">${pages.map(page => `<button type="button" class="wb-launcherApp yd-button" data-action="wb-home-open" data-key="${e(page.key)}" ${serviceIconAttributes(page)} data-wb-launcher-item data-launcher-group="common" data-launcher-label="${e(page.title)}" data-generated-recent>${serviceIconMarkup(page)}<span class="wb-appMenuTitle">${e(page.title)}</span></button>`).join('')}</div>` : '';
  }

  function renderGeneratedRailHistory(node) {
    const popup = node.querySelector('.wb-railHistoryPopup');
    if (!popup) return;
    let section = [...popup.querySelectorAll(':scope > .wb-railHistorySection')]
      .find(item => item.querySelector('.wb-railHistoryTitle')?.textContent.trim() === '最近使用');
    if (!section) {
      section = document.createElement('section');
      section.className = 'wb-railHistorySection';
      popup.append(section);
    }
    const pages = recentServicePages();
    section.hidden = !pages.length;
    section.innerHTML = pages.length ? `<h2 class="wb-railHistoryTitle">最近使用</h2><div class="wb-railHistoryList">${pages.map(page => `<button type="button" class="wb-railHistoryEntry" data-action="wb-home-open" data-key="${e(page.key)}" ${serviceIconAttributes(page)} data-generated-recent role="menuitem">${serviceIconMarkup(page)}<span class="wb-railHistoryEntryTitle">${e(page.title)}</span></button>`).join('')}</div>` : '';
  }

  function applyLauncherFilter(query) {
    const node = launcherPopupNode();
    if (!node) return;
    const normalized = String(query || '').trim().toLocaleLowerCase();
    const main = node.querySelector('.wb-appLauncherMain');
    let results = main?.querySelector('[data-service-search-results]');
    if (normalized && main) {
      closeDomainDetail(node);
      if (!results) {
        results = document.createElement('section');
        results.dataset.serviceSearchResults = '';
        results.className = 'wb-domainMenuGrid';
        main.append(results);
      }
      const actual = [...(node._launcherAppSources?.values() || []), ...node.querySelectorAll('[data-wb-launcher-group-panel="common"] [data-wb-launcher-item][data-key]')]
        .filter((item, index, all) => item.dataset.key && launcherItemAllowed(item) && (item.dataset.launcherLabel || item.textContent).toLocaleLowerCase().includes(normalized) && all.findIndex(other => other.dataset.key === item.dataset.key) === index);
      const matches = (window.WORKBENCH_MENU_DATA || []).filter(row =>
        [row.service, row.application, row.domain, row.cloud].some(value => String(value || '').toLocaleLowerCase().includes(normalized)));
      results.innerHTML = actual.map(item => item.outerHTML).join('') + matches.map(serviceMarkup).join('') || '没有匹配的服务';
      const panels = main.querySelector('.wb-appLauncherPanels');
      if (panels) panels.hidden = true;
      const empty = main.querySelector('[data-wb-app-empty]');
      if (empty) empty.hidden = true;
      return;
    }
    results?.remove();
    const panelContainer = main?.querySelector('.wb-appLauncherPanels');
    if (panelContainer) panelContainer.hidden = false;
    if (!normalized) restoreLauncherGroups(node);
    let count = 0;
    const panels = [...node.querySelectorAll('[data-wb-launcher-group-panel]')];
    if (!panels.length) {
      node.querySelectorAll('[data-wb-launcher-item]').forEach(item => {
        const matches = launcherItemAllowed(item) && (!normalized || (item.dataset.launcherLabel || item.textContent).toLocaleLowerCase().includes(normalized));
        item.hidden = !matches;
        if (matches) count++;
      });
    } else {
      const active = node.dataset.activeLauncherGroup || 'common';
      const matchedGroups = [];
      for (const panel of panels) {
        const key = panel.dataset.wbLauncherGroupPanel;
        const title = (panel.dataset.wbLauncherGroupTitle || '').toLocaleLowerCase();
        const sectionTitles = [...panel.querySelectorAll('.wb-appLauncherGroupHeading h2')].map(heading => heading.textContent.toLocaleLowerCase());
        const groupMatches = !!normalized && (title.includes(normalized) || sectionTitles.some(sectionTitle => sectionTitle.includes(normalized)));
        let groupCount = 0;
        panel.querySelectorAll('[data-wb-launcher-item]').forEach(item => {
          const matches = launcherItemAllowed(item) && (!normalized || groupMatches || (item.dataset.launcherLabel || item.textContent).toLocaleLowerCase().includes(normalized));
          item.hidden = !matches;
          if (matches) groupCount++;
        });
        const visible = normalized ? groupCount > 0 : key === active;
        panel.hidden = !visible;
        const categoryGroup = node.querySelector(`[data-wb-launcher-category-group="${key}"]`);
        const category = categoryGroup?.querySelector('[data-action="wb-launcher-group"]');
        if (category) {
          categoryGroup.hidden = !!normalized && !visible;
          if (visible) matchedGroups.push(key);
          const subcategories = categoryGroup.querySelector('.wb-appLauncherSubcategories');
          if (subcategories) {
            subcategories.querySelectorAll('[data-action="wb-launcher-domain"]').forEach(item => {
              const matches = !normalized || groupMatches || (item.dataset.launcherLabel || item.textContent).toLocaleLowerCase().includes(normalized);
              item.hidden = !matches;
            });
            const hasMatchingDomain = !!normalized && [...subcategories.querySelectorAll('[data-action="wb-launcher-domain"]')].some(item => !item.hidden);
            subcategories.hidden = normalized ? !hasMatchingDomain : category.getAttribute('aria-expanded') !== 'true';
            if (normalized) category.setAttribute('aria-expanded', String(!subcategories.hidden));
          }
        }
        if (normalized && visible) count += groupCount;
      }
      if (normalized && matchedGroups.length) node.dataset.activeLauncherGroup = matchedGroups.includes(active) ? active : matchedGroups[0];
      const selected = node.dataset.activeLauncherGroup || active;
      node.querySelectorAll('[data-action="wb-launcher-group"]').forEach(category => {
        const activeCategory = category.dataset.key === selected;
        if (category.hasAttribute('aria-expanded')) {
          category.classList.remove('wb-appLauncherCategoryActive');
        } else {
          category.setAttribute('aria-pressed', String(activeCategory));
          category.classList.toggle('wb-appLauncherCategoryActive', activeCategory);
        }
      });
      if (!normalized) count = node.querySelector(`[data-wb-launcher-group-panel="${selected}"] [data-wb-launcher-item]:not([hidden])`) ? 1 : 0;
      syncLauncherToggle(node);
    }
    const empty = node.querySelector('[data-wb-app-empty]');
    if (empty) {
      empty.hidden = count > 0;
      empty.textContent = normalized ? '没有匹配的应用或页面' : '当前场景暂无可用入口';
    }
  }

  function openLauncher(trigger, query = '') {
    if (state().popup?.kind === 'apps') {
      applyLauncherFilter(query);
      const input = state().popup.node.querySelector('[data-input="wb-app-filter"]');
      if (input && input.value !== query) input.value = query;
      return state().popup.node;
    }
    const template = root().querySelector('[data-wb-app-launcher-template]');
    const node = popup('apps', trigger, template?.innerHTML || '<section class="wb-appLauncher"><p class="wb-appLauncherEmpty">当前交付包没有可用的应用</p></section>');
    if (!node) return null;
    renderGeneratedMenu(node);
    syncLauncherDomains(node);
    bindLauncher(node, query, true);
    restrictStandardTemplateNavigation(node);
    return node;
  }

  function bindLauncher(node, query, focus = false) {
    node.querySelectorAll('[data-wb-app-close]').forEach(button => button.addEventListener('click', closePopup));
    const input = node.querySelector('[data-input="wb-app-filter"]');
    if (input) input.value = query;
    bindLauncherFavorites(node);
    renderServiceFavorites(node);
    if (!node.dataset.serviceActionsBound) { bindServiceActions(node); node.dataset.serviceActionsBound = 'true'; }
    applyLauncherSettings(node);
    applyLauncherFilter(query);
    if (!node.dataset.settingsBound) {
      node.dataset.settingsBound = 'true';
      node.addEventListener('click', event => {
        const modeButton = event.target.closest('[data-launcher-mode]');
        if (modeButton) { if (node.dataset.editMode !== modeButton.dataset.launcherMode) setLauncherMode(node, modeButton.dataset.launcherMode); return; }
        const check = event.target.closest('[data-launcher-visibility]');
        if (check) {
          event.stopPropagation();
          const record = launcherEditRecords(node).find(item => item.id === check.dataset.launcherVisibility);
          if (record) record.element.dataset.userHidden = String(!check.checked);
          return;
        }
        if (event.target.closest('[data-launcher-edit-cancel]')) {
          const markup = node._editMarkup;
          const query = node.querySelector('[data-input="wb-app-filter"]')?.value || '';
          if (markup) node.innerHTML = markup;
          setLauncherMode(node, '');
          bindLauncher(node, query, false); return;
        }
        const reset = event.target.closest('[data-launcher-edit-reset]');
        if (reset) { restoreLauncherDefaults(node, reset.dataset.launcherEditReset); return; }
        if (event.target.closest('[data-launcher-edit-save]')) { saveLauncherSettings(node); setLauncherMode(node, ''); applyLauncherSettings(node); }
      });
      node.addEventListener('dragstart', event => {
        const record = event.target.closest('[data-launcher-setting-id]');
        if (node.dataset.editMode !== 'sort' || !record) { event.preventDefault(); return; }
        node._dragLauncherId = record.dataset.launcherSettingId;
        event.dataTransfer?.setData('text/plain', record.dataset.launcherSettingId);
        if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
        record.classList.add('wbLauncherDragging');
      });
      node.addEventListener('dragend', event => { event.target.closest('[data-launcher-setting-id]')?.classList.remove('wbLauncherDragging'); delete node._dragLauncherId; });
      node.addEventListener('dragover', event => {
        const target = event.target.closest('[data-launcher-setting-id]');
        const sourceId = node._dragLauncherId || event.dataTransfer?.getData('text/plain');
        const source = sourceId && [...node.querySelectorAll('[data-launcher-setting-id]')].find(item => item.dataset.launcherSettingId === sourceId);
        if (node.dataset.editMode !== 'sort' || !source || !target || source.parentElement !== target.parentElement || source === target) return;
        event.preventDefault(); const bounds = target.getBoundingClientRect();
        target.parentElement.insertBefore(source, event.clientY < bounds.top + bounds.height / 2 ? target : target.nextSibling);
      });
    }
    if (focus) input?.focus();
  }

  function syncLauncherDomains(node) {
    const cloudKeys = { '应用平台': 'platform', '财务云': 'finance', '供应链云': 'supplyChain', '人力云': 'hr', '协同云': 'collaboration', '采购云': 'procurement', '营销云': 'marketing', '资产云': 'asset', '项目云': 'project', '云平台': 'cloudPlatform', '企业自定义': 'custom' };
    const records = window.WORKBENCH_MENU_DATA || [];
    for (const [cloud, key] of Object.entries(cloudKeys)) {
      const group = node.querySelector(`[data-wb-launcher-category-group="${key}"]`);
      const list = group?.querySelector('.wb-appLauncherSubcategories');
      const domains = [...new Set(records.filter(row => row.cloud === cloud && row.domain).map(row => row.domain))];
      if (cloud === '供应链云' && !domains.includes('采购供应')) domains.push('采购供应');
      if (!list || !domains.length) continue;
      list.replaceChildren(...domains.map(domain => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'wb-appLauncherSubcategory';
        button.dataset.action = 'wb-launcher-domain';
        button.dataset.key = key;
        button.dataset.domain = domain;
        button.dataset.wbLauncherItem = '';
        button.dataset.launcherGroup = key;
        button.dataset.launcherLabel = domain;
        button.textContent = domain;
        return button;
      }));
    }
  }

  const serviceKey = row => JSON.stringify([row.cloud, row.domain, row.application, row.group, row.service, row.id]);
  const serviceFavoritesKey = 'workbench-lab-service-favorites-v1';
  const readServiceFavorites = () => new Set(UI.read(serviceFavoritesKey, []));

  function renderServiceFavorites(node) {
    if (formalWorkbench()) return;
    const panel = node.querySelector('[data-wb-launcher-group-panel="common"]');
    if (!panel) return;
    let section = panel.querySelector('[data-service-favorites]');
    if (!section) {
      section = document.createElement('section');
      section.className = 'wb-appLauncherSection';
      section.dataset.serviceFavorites = '';
      panel.append(section);
    }
    const favorites = readServiceFavorites();
    const rows = (window.WORKBENCH_MENU_DATA || []).filter(row => favorites.has(serviceKey(row)));
    section.innerHTML = rows.length ? `<div class="wb-appLauncherGroupHeading"><h2>收藏的服务</h2></div><div class="wb-domainMenuGrid">${rows.map(row => serviceMarkup(row)).join('')}</div>` : '';
  }

  function serviceMarkup(row) {
    const favorite = readServiceFavorites().has(serviceKey(row));
    if (formalWorkbench()) return `<div class="wb-domainMenuEntry"><button type="button" data-lab-service="${e(serviceKey(row))}" title="示例服务">${e(row.service)}</button></div>`;
    return `<div class="wb-domainMenuEntry"><button type="button" data-lab-service="${e(serviceKey(row))}">${e(row.service)}</button><button type="button" data-lab-service-favorite="${e(serviceKey(row))}" aria-label="${favorite ? '取消收藏' : '收藏'}${e(row.service)}" aria-pressed="${favorite}">${favorite ? '★' : '☆'}</button></div>`;
  }

  function bindServiceActions(node) {
    node.addEventListener('click', event => {
      const favorite = event.target.closest('[data-lab-service-favorite]');
      if (favorite) {
        const favorites = readServiceFavorites();
        const key = favorite.dataset.labServiceFavorite;
        if (favorites.has(key)) favorites.delete(key); else favorites.add(key);
        UI.write(serviceFavoritesKey, [...favorites]);
        node.querySelectorAll('[data-lab-service-favorite]').forEach(button => {
          const selected = favorites.has(button.dataset.labServiceFavorite);
          button.textContent = selected ? '★' : '☆';
          button.setAttribute('aria-pressed', String(selected));
          const service = JSON.parse(button.dataset.labServiceFavorite)[4];
          button.setAttribute('aria-label', `${selected ? '取消收藏' : '收藏'}${service}`);
        });
        renderServiceFavorites(node);
        return;
      }
      const service = event.target.closest('[data-lab-service]');
      if (service) UI.message('实验室示例服务，当前没有配置业务页面', 'info');
    });
  }

  function renderWorkbookDomainDetail(node, domain) {
    const main = node.querySelector('.wb-appLauncherMain');
    const panels = main?.querySelector('.wb-appLauncherPanels');
    if (!main || !panels) return;
    main.querySelector('.wb-domainDetail')?.remove();
    panels.hidden = true;
    const empty = main.querySelector('[data-wb-app-empty]');
    if (empty) empty.hidden = true;
    const applications = new Map();
    for (const row of window.WORKBENCH_MENU_DATA.filter(item => item.domain === domain)) {
      if (!applications.has(row.application)) applications.set(row.application, new Map());
      const groups = applications.get(row.application);
      const group = row.group || '';
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(row);
    }
    const detail = document.createElement('section');
    detail.className = 'wb-domainDetail';
    detail.setAttribute('aria-label', domain);
    const sections = [...applications];
    detail.innerHTML = `<nav class="wb-domainMenuNav">${sections.map(([title], index) => `<button type="button" data-workbook-nav="${index}" aria-pressed="${index === 0}">${e(title)}</button>`).join('')}</nav><div class="wb-domainMenuContent">${sections.map(([title, groups], index) => `<section class="wb-domainMenuSection" data-workbook-section="${index}"><h2>${e(title)}</h2>${[...groups].map(([group, rows]) => `<section>${group ? `<h3>${e(group)}</h3>` : ''}<div class="wb-domainMenuGrid">${rows.map(serviceMarkup).join('')}</div></section>`).join('')}</section>`).join('')}</div>`;
    detail.addEventListener('click', event => {
      const button = event.target.closest('[data-workbook-nav]');
      if (!button) return;
      detail.querySelectorAll('[data-workbook-nav]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
      detail.querySelector(`[data-workbook-section="${button.dataset.workbookNav}"]`)?.scrollIntoView({ block: 'start' });
    });
    main.append(detail);
  }

  function bindLauncherFavorites(node) {
    if (formalWorkbench()) return;
    const key = `workbench-menu-favorites:${UI.model.key}`;
    const apps = [...node.querySelectorAll('.wb-launcherApp')];
    const id = item => item.dataset.launcherKey || `${item.dataset.launcherGroup || ''}:${item.dataset.launcherLabel || ''}`;
    const sources = new Map(apps.map(item => [id(item), item.cloneNode(true)]));
    // Keep the service directory searchable after a favorite is removed.
    node._launcherAppSources = sources;
    const defaults = apps.filter(item => item.querySelector('.wb-launcherFavoriteActive')).map(id);
    const saved = UI.read(key, null);
    const favorites = new Set(Array.isArray(saved) ? saved : defaults);
    const grid = node.querySelector('[data-wb-launcher-group-panel="common"] .wb-appLauncherSection .wb-appLauncherGrid');
    if (!grid) return;
    const render = () => {
      grid.replaceChildren();
      for (const favoriteId of favorites) {
        const source = sources.get(favoriteId);
        if (!source) continue;
        const item = source.cloneNode(true);
        item.dataset.launcherFavoriteId = favoriteId;
        item.dataset.launcherGroup = 'common';
        grid.append(item);
      }
      [...node.querySelectorAll('.wb-launcherApp'), ...sources.values()].forEach(item => {
        const star = item.querySelector('.wb-launcherFavorite');
        if (!star) return;
        const active = favorites.has(item.dataset.launcherFavoriteId || id(item));
        star.classList.toggle('wb-launcherFavoriteActive', active);
        star.textContent = active ? '★' : '☆';
        star.setAttribute('aria-label', active ? '已收藏' : '收藏');
        star.setAttribute('aria-pressed', String(active));
        star.setAttribute('role', 'button');
        star.tabIndex = 0;
      });
      if (!grid.children.length) {
        const empty = document.createElement('p');
        empty.className = 'wb-appLauncherEmpty';
        empty.textContent = '暂无收藏应用';
        grid.append(empty);
      }
    };
    const toggle = event => {
      const star = event.target.closest('.wb-launcherFavorite');
      if (!star) return;
      if (event.type === 'keydown' && !['Enter', ' '].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      const item = star.closest('.wb-launcherApp');
      const favoriteId = item.dataset.launcherFavoriteId || id(item);
      if (favorites.has(favoriteId)) favorites.delete(favoriteId);
      else favorites.add(favoriteId);
      UI.write(key, [...favorites]);
      render();
      renderRailCommon();
      applyLauncherFilter(node.querySelector('[data-input="wb-app-filter"]')?.value || '');
    };
    if (node._favoriteToggle) { node.removeEventListener('click', node._favoriteToggle); node.removeEventListener('keydown', node._favoriteToggle); }
    node._favoriteToggle = toggle;
    node.addEventListener('click', toggle);
    node.addEventListener('keydown', toggle);
    render();
  }

  function openHostRailCategory(trigger) {
    const current = state().popup;
    if (current?.kind === 'rail-category' && current.trigger === trigger) return current.node;
    if (current?.kind === 'rail-category') closePopup();
    const section = trigger.closest('.wb-railMenuSection');
    const content = [...(section?.querySelectorAll('[data-wb-subsection]') || [])].find(node => node.dataset.wbSubsection === trigger.dataset.subsection);
    if (!content) return null;
    const title = trigger.getAttribute('aria-label') || '业务功能';
    const node = popup('rail-category', trigger, `<section class="wb-railCategoryPopup" role="menu" aria-label="${e(title)}"><h2 class="wb-railCategoryPopupTitle">${e(title)}</h2><div class="wb-railCategoryPopupItems">${content.innerHTML}</div></section>`);
    if (!node) return null;
    node.dataset.railTheme = root().dataset.railTheme || 'dark';
    const rail = trigger.closest('.wb-rail');
    node.addEventListener('mouseleave', event => { if (!rail?.contains(event.relatedTarget) && state().popup?.node === node) closePopup(); });
    return node;
  }

  function openRailApps(trigger, focus = false) {
    if (state().popup?.kind === 'rail-apps') return state().popup.node;
    const template = root().querySelector('[data-wb-rail-history-template]');
    const node = popup('rail-apps', trigger, template?.innerHTML || '<section class="wb-railHistoryPopup" role="menu" aria-label="全部收藏和历史"><div class="wb-railHistoryEmpty">暂无收藏和最近使用</div></section>');
    if (!node) return null;
    renderGeneratedRailHistory(node);
    restrictStandardTemplateNavigation(node);
    node.dataset.railTheme = root().dataset.railTheme || 'dark';
    if (focus) node.querySelector('[role="menuitem"]')?.focus();
    const rail = trigger.closest('.wb-rail');
    node.addEventListener('mouseleave', event => {
      if (!state().railAppsPinned && !rail?.contains(event.relatedTarget) && state().popup?.node === node) closePopup();
    });
    return node;
  }

  function openPersonalCenter(trigger) {
    const template = root().querySelector('[data-wb-profile-template]');
    const node = popup('profile', trigger, template?.innerHTML || '');
    if (!node) return null;
    node.querySelectorAll('[data-action="wb-personal-theme"]').forEach(button => button.setAttribute('aria-checked', String(button.dataset.themeColor === state().personalTheme)));
    node.querySelectorAll('[data-action="wb-theme"]').forEach(button => {
      const selected = button.dataset.theme === state().theme;
      button.setAttribute('aria-checked', String(selected));
      button.classList.toggle('wb-personalRailStyleActive', selected);
    });
    node.querySelector('[role="dialog"]')?.focus();
    return node;
  }

  function syncFullscreen() {
    const button = root().querySelector('[data-action="wb-fullscreen"]');
    if (!button) return;
    const active = document.fullscreenElement === root();
    button.setAttribute('aria-pressed', String(active));
    button.setAttribute('aria-label', active ? '退出全屏' : '全屏');
  }

  function leaveFrame(key, operation, url, proceed, onCancel) {
    const s = state(), frame = s.frames.get(key);
    if (s.pendingLeave) return;
    if (!frame?.businessEditor) {
      proceed();
      return;
    }
    s.active = key;
    renderTabs();
    const requestId = (s.leaveSequence || 0) + 1;
    s.leaveSequence = requestId;
    // Keep the refusal path addressable: callers that answer a parent (the diagram bridge) must be able to
    // report "cancel" instead of leaving the request unanswered.
    s.pendingLeave = { frame, requestId, proceed, onCancel };
    frame.contentWindow.postMessage({ type: 'delivery:request-leave', requestId, operation, url }, '*');
  }

  // Ported from this Pack's newer copy: the diagram handoff navigates pages with ?returnTo=...,
  // and a page inside the preview iframe must post back instead of navigating the top window.
  function installDiagramReturn() {
    const returnTo = new URLSearchParams(location.search).get('returnTo');
    if (!returnTo) return;
    const host = root().querySelector('.wb-topMain');
    if (!host || host.querySelector('[data-diagram-return]')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'wb-diagramReturn';
    button.dataset.diagramReturn = '';
    button.textContent = '← 返回流程图';
    button.addEventListener('click', () => {
      const leave = () => {
        if (window.parent !== window) window.parent.postMessage({ type: 'delivery:return-to-diagram' }, '*');
        else location.href = new URL(returnTo, location.href).href;
      };
      // Returning to the flow destroys this document, so a business editor still open on screen gets the
      // same leave question as a tab switch; a refusal leaves the workspace untouched.
      const active = state().active;
      if (active && active !== state().homeKey && state().frames.get(active)?.businessEditor) {
        leaveFrame(active, 'replace', new URL(returnTo, location.href).href, leave);
        return;
      }
      leave();
    });
    host.prepend(button);
  }

  function renderRecent() {
    const s = state(), grid = root().querySelector('[data-wb-quick-grid]');
    if (!grid) return;
    const recent = s.quickMode === '最近常用';
    grid.querySelectorAll('[data-generated-recent]').forEach(button => button.remove());
    const buttons = [...grid.querySelectorAll('.wb-quickApp')];
    const commonOrder = !formalWorkbench() && Array.isArray(s.commonServiceKeys)
      ? new Map(s.commonServiceKeys.map((key, index) => [key, index])) : null;
    buttons.sort((a, b) => (commonOrder ? (commonOrder.get(a.dataset.key) ?? Infinity) - (commonOrder.get(b.dataset.key) ?? Infinity) : 0)
      || Number(a.dataset.quickOrder) - Number(b.dataset.quickOrder));
    buttons.forEach(button => { button.hidden = recent || !!(commonOrder && !commonOrder.has(button.dataset.key)); grid.append(button); });
    grid.querySelector('[data-recent-empty]')?.remove();
    const generated = recentServicePages();
    if (recent) generated.forEach(page => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'wb-quickApp';
      button.dataset.action = 'wb-home-open';
      button.dataset.key = page.key;
      button.dataset.generatedRecent = '';
      button.title = page.title;
      const icon = serviceAppearance(page);
      button.dataset.serviceIcon = icon.iconSource;
      button.dataset.serviceColor = icon.iconColor;
      button.innerHTML = `${serviceIconMarkup(page, true)}<em>${e(page.title)}</em>`;
      grid.append(button);
    });
    const visibleCount = recent ? generated.length : buttons.filter(button => !button.hidden).length;
    const nativeEmpty = grid.querySelector(':scope > .wb-native-empty');
    if (nativeEmpty) nativeEmpty.style.display = visibleCount ? 'none' : '';
    const description = nativeEmpty?.querySelector('.wb-native-empty-description');
    const emptyLabel = recent ? '暂无最近使用' : '暂无快捷应用';
    if (!visibleCount && description) {
      description.textContent = emptyLabel;
      const image = nativeEmpty.querySelector('img');
      if (image) image.alt = emptyLabel;
    } else if (!visibleCount) {
      const empty = document.createElement('div');
      empty.dataset.recentEmpty = '';
      empty.className = 'wb-native-empty';
      empty.innerHTML = `<div class="wb-native-empty-image"><img src="assets/workbench/shared/noData.png" alt="${emptyLabel}"></div><div class="wb-native-empty-description">${emptyLabel}</div>`;
      grid.append(empty);
    }
  }

  function syncCopilotRobot(key) {
    const button = root().querySelector('.wb-rightRobot');
    const host = root();
    if (!button) return;
    const enabled = key === 'AIWorkflow';
    button.disabled = !enabled;
    button.title = enabled ? 'YonWork 副驾' : '当前页面未配置 YonWork 副驾';
    button.setAttribute('aria-label', button.title);
    host.classList.toggle('wb-copilotFlush', enabled);
    if (!enabled) {
      button.classList.remove('wb-rightToolActive');
      button.removeAttribute('aria-pressed');
      host.classList.remove('wb-copilotOpen');
    }
  }

  const RAIL_TOOL_PANELS = {
    notice: {
      title: '通知公告',
      kind: 'list',
      items: [
        { title: 'YonWork 副驾已接入 AI 自动化', meta: '今天 09:00' },
        { title: '智能工作台使用说明已更新', meta: '12-18' },
        { title: '系统将于本周日 02:00 维护', meta: '12-15' },
      ],
    },
    help: {
      title: '帮助中心',
      kind: 'list',
      items: [
        { title: 'AI 自动化使用指引' },
        { title: '智能工作台常见问题' },
        { title: 'YonWork 副驾快捷操作' },
      ],
    },
    attach: {
      title: '附件联查',
      kind: 'grid',
      items: [
        { title: '采购申请单' },
        { title: '审批记录' },
        { title: '合同附件' },
        { title: '运行记录' },
      ],
    },
  };

  function railToolAnchor() {
    const workspace = root().querySelector('.wb-workspace');
    if (!workspace) return null;
    let node = workspace.querySelector('.wb-railToolAnchor');
    if (node) return node;
    node = document.createElement('div');
    node.className = 'wb-railToolAnchor';
    node.hidden = true;
    node.innerHTML = '<section class="wb-railToolWindow" aria-label="右侧工具"><header><strong></strong><button type="button" data-wb-rail-tool-close aria-label="关闭"><svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.5 2.5 9.5 9.5M9.5 2.5 2.5 9.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg></button></header><div class="wb-railToolBody"></div></section>';
    workspace.append(node);
    node.querySelector('[data-wb-rail-tool-close]')?.addEventListener('click', () => closeRailTool());
    return node;
  }

  function closeRailTool() {
    const node = root().querySelector('.wb-railToolAnchor');
    if (node) node.hidden = true;
    root().querySelectorAll('.wb-rightNotice,.wb-rightHelp,.wb-rightAttach').forEach(button => {
      button.classList.remove('wb-rightToolActive');
      button.removeAttribute('aria-pressed');
    });
  }

  function openRailTool(id) {
    const panel = RAIL_TOOL_PANELS[id];
    const node = railToolAnchor();
    if (!panel || !node) return;
    const current = node.dataset.toolId;
    if (!node.hidden && current === id) { closeRailTool(); return; }
    const body = node.querySelector('.wb-railToolBody');
    const title = node.querySelector('header strong');
    if (title) title.textContent = panel.title;
    const cls = panel.kind === 'grid' ? 'wb-railToolGrid' : 'wb-railToolList';
    body.innerHTML = `<div class="${cls}">${panel.items.map(item => item.meta
      ? `<button type="button"><strong>${e(item.title)}</strong><span>${e(item.meta)}</span></button>`
      : `<button type="button">${e(item.title)}</button>`).join('')}</div>`;
    node.dataset.toolId = id;
    node.hidden = false;
    root().querySelectorAll('.wb-rightNotice,.wb-rightHelp,.wb-rightAttach').forEach(button => {
      const on = (id === 'notice' && button.classList.contains('wb-rightNotice'))
        || (id === 'help' && button.classList.contains('wb-rightHelp'))
        || (id === 'attach' && button.classList.contains('wb-rightAttach'));
      button.classList.toggle('wb-rightToolActive', on);
      if (on) button.setAttribute('aria-pressed', 'true');
      else button.removeAttribute('aria-pressed');
    });
  }

  function enableRightRailTools() {
    const map = [
      ['.wb-rightNotice', 'notice', '通知公告'],
      ['.wb-rightHelp', 'help', '帮助中心'],
      ['.wb-rightAttach', 'attach', '附件联查'],
    ];
    map.forEach(([sel, id, label]) => {
      const button = root().querySelector(sel);
      if (!button) return;
      button.disabled = false;
      button.removeAttribute('disabled');
      button.title = label;
      button.setAttribute('aria-label', label);
      button.addEventListener('click', () => openRailTool(id));
    });
  }
  function open(key, params = {}, tabTitle, leaveAsked = false, serviceSelection = null, topSelection = null) {
    const s = state();
    if (s.pendingLeave) return;
    const page = UI.model.workbench.pages.find(item => item.key === key);
    if (key !== s.homeKey && !page) {
      UI.message('该页面未包含在当前交付范围内', 'info');
      return;
    }
    // Home has no child-frame URL but must still ask the active editor before switching.
    if (!leaveAsked && s.active && s.active !== key && s.active !== s.homeKey) {
      const destination = key === s.homeKey ? location.href : new URL(page.file, location.href).href;
      leaveFrame(s.active, 'replace', destination, () => open(key, params, tabTitle, true, serviceSelection, topSelection));
      return;
    }
    if (key === s.homeKey) {
      s.homeSelected = topSelection === null;
      s.top = topSelection || '';
      s.active = key;
      document.body.dataset.activePage = key;
      syncCopilotRobot(key);
      closePopup();
      renderNavigation();
      renderTabs();
      return;
    }
    if (!s.tabs.some(tab => tab.key === key)) {
      const tab = { key, title: tabTitle || businessTabTitle(page, params), closable: true };
      const order = UI.model.workbench.lazyOpenPages ? UI.model.workbench.openPages : null;
      const position = Array.isArray(order) ? order.indexOf(key) : -1;
      if (position < 0) s.tabs.push(tab);
      else {
        const index = s.tabs.findIndex((item, i) => i > 0 && order.indexOf(item.key) > position);
        s.tabs.splice(index < 0 ? s.tabs.length : index, 0, tab);
      }
    }
    const url = new URL(page.file, location.href);
    url.searchParams.set('embedded', '1');
    if (key === 'DetailPageTinperTemplate') url.searchParams.set('flowchart', '18');
    for (const [name, value] of Object.entries(params)) if (value != null) url.searchParams.set(name, value);
    if (UI.read('workbench-personal-theme', null)) url.searchParams.set('theme', window.DeliveryTheme?.current() || document.body.dataset.theme || 'red');
    const tab = s.tabs.find(item => item.key === key);
    const activate = (iframe, navigating = false, append = false) => {
      if (tabTitle) { tab.title = tabTitle; iframe.title = tabTitle; }
      const href = navigating ? url.href : iframe.src;
      const checkVisit = observeServiceVisit(key, iframe, href, navigating);
      // Install the load observer before src/append; static exports also use it.
      if (navigating) { iframe.businessEditor = false; iframe.src = href; }
      if (append) root().querySelector('[data-wb-content]').append(iframe);
      if (serviceSelection !== null) selectService(serviceSelection);
      if (topSelection !== null) {
        s.homeSelected = false;
        s.top = topSelection;
        renderNavigation();
      }
      s.active = key;
      document.body.dataset.activePage = key;
      syncCopilotRobot(key);
      closePopup();
      renderTabs();
      if (!navigating) checkVisit();
    };
    if (!s.frames.has(key)) {
      const iframe = document.createElement('iframe');
      iframe.className = 'wb-frame-iframe';
      iframe.title = tab.title;
      s.frames.set(key, iframe);
      activate(iframe, true, true);
    } else if (Object.keys(params).length) {
      // This second guard protects a previously opened, possibly dirty target
      // editor. The new document and its visit are committed only after consent.
      leaveFrame(key, 'replace', url.href, () => activate(s.frames.get(key), true));
    } else activate(s.frames.get(key));
  }

  function rail() {
    const s = state(), r = root();
    const expanded = s.railMode === 'expanded' || (s.railMode === 'dynamic' && s.hover);
    r.dataset.railMode = s.railMode;
    r.classList.toggle('wb-railOpen', expanded);
    r.classList.toggle('wb-railClosed', !expanded);
    r.classList.toggle('wb-railDynamic', s.railMode === 'dynamic');
    r.querySelectorAll('[data-action="wb-rail-mode"]').forEach(button => {
      const on = button.dataset.mode === s.railMode;
      button.setAttribute('aria-checked', String(on));
      button.querySelector('.wb-font-icon')?.remove();
      if (on) button.insertAdjacentHTML('beforeend', font('e677'));
    });
  }

  function renderRailSection() {
    const s = state(), r = root();
    const buttons = [...r.querySelectorAll('[data-action="wb-section"]')];
    if (s.section && !buttons.some(button => button.dataset.key === s.section)) s.section = 'common';
    buttons.forEach(button => {
      const active = s.railMode !== 'collapsed' && button.dataset.key === s.section;
      button.setAttribute('aria-expanded', String(active));
      button.classList.toggle('wb-railCommonCollapsed', button.dataset.key === 'common' && !active);
      button.classList.toggle('wb-railCategoryOpen', button.dataset.key !== 'common' && active);
      button.classList.toggle('wb-railCategoryCollapsed', button.dataset.key !== 'common' && !active);
    });
    r.querySelectorAll('[data-wb-section]').forEach(node => { node.hidden = s.railMode === 'collapsed' || node.dataset.wbSection !== s.section; });
    r.querySelectorAll('[data-wb-subsection]').forEach(node => { node.hidden = true; });
    r.querySelectorAll('[data-action="wb-subsection"]').forEach(node => node.setAttribute('aria-expanded', 'false'));
  }

  function nav() {
    const r = root(), s = state(), node = r.querySelector('.wb-nav');
    const buttons = [...node.querySelectorAll('[data-nav-menu]')], more = node.querySelector('[data-nav-more]');
    buttons.forEach(button => button.classList.remove('wb-navMenuHidden'));
    more.style.display = '';
    const totalWidth = buttons.reduce((width, button, index) => width + button.getBoundingClientRect().width + (index ? 3 : 0), 0);
    if (totalWidth <= node.clientWidth) {
      s.hiddenMenus = [];
      more.style.display = 'none';
      return;
    }
    let width = more.getBoundingClientRect().width, count = 0;
    for (const button of buttons) {
      const next = width + 3 + button.getBoundingClientRect().width;
      if (next > node.clientWidth) break;
      width = next;
      count++;
    }
    s.hiddenMenus = buttons.slice(count).map(button => button.dataset.key);
    buttons.forEach((button, index) => button.classList.toggle('wb-navMenuHidden', index >= count));
  }

  UI.register('source-workbench', r => {
    // Resolve a registered deep-link target before staging any default tabs or
    // opening child frames. A requested detail/editor is the initial page, not
    // a second navigation after the model's default list has already loaded.
    const initialQuery = new URLSearchParams(location.search);
    const requestedKey = initialQuery.get('deliveryPage');
    const requestedPage = requestedKey ? UI.model.workbench.pages.find(page => page.key === requestedKey) : null;
    const requestedService = requestedPage && (UI.model.workbench.services || []).find(service => service.pageKeys?.includes(requestedPage.key));
    if (formalWorkbench()) r.querySelectorAll('[data-nav-demo="true"]').forEach(button => {
      button.disabled = true;
      button.setAttribute('aria-disabled', 'true');
    });
    const compactRail = window.matchMedia('(max-width: 720px)');
    const savedTheme = UI.read('workbench-personal-theme', null);
    const personalTheme = [...(r.querySelector('[data-wb-profile-template]')?.content.querySelectorAll('[data-theme-color]') || [])].some(button => button.dataset.themeColor === savedTheme) ? savedTheme : (document.body.dataset.theme === 'red' ? 'default-light' : null);
    UI.workbenchState = {
      homeKey: UI.model.workbench.homeKey,
      active: UI.model.workbench.homeKey,
      tabs: [{ key: UI.model.workbench.homeKey, title: (UI.model.businessProduction || UI.model.businessHost) && UI.model.workbenchMode !== 'document' ? '首页' : UI.model.workbench.homeTitle, closable: false }],
      frames: new Map(),
      top: UI.model.workbench.homeKey,
      homeSelected: true,
      navigationPage: requestedService?.entryKey || requestedPage?.serviceEntryKey || requestedPage?.key || UI.model.workbench.initialPage || '',
      railMode: UI.model.workbenchPreset === 'standard-home' ? 'dynamic' : UI.model.businessHost && compactRail.matches ? 'collapsed' : 'expanded',
      railManual: false,
      hover: false,
      theme: UI.read('workbench-rail-theme', 'dark'),
      personalTheme,
      hiddenMenus: [],
      popup: null,
      railAppsPinned: false,
      section: UI.read(`workbench-rail-section:${UI.model.key}`, 'common'),
      tabsCollapsed: false
    };
    // The home tab is already active before any child page is opened. Publish
    // that fact immediately so direct workbench entry, diagram navigation and
    // browser acceptance all observe the same initial target.
    document.body.dataset.activePage = state().active;
    state().quickMode = '快捷应用';
    if (formalWorkbench()) recentServicePages();
    r.querySelectorAll('.wb-quickApp').forEach((button, index) => { button.dataset.quickOrder = String(index); });
    if (UI.model.workbenchMode === 'business' && !requestedPage) state().tabs.push({ key: 'PurchaseOrderList', title: '采购订单', closable: true });
    if (savedTheme && personalTheme) window.DeliveryTheme?.apply(personalTheme);
    r.dataset.railTheme = state().theme;
    installDiagramReturn();
    renderTabs();
    renderNavigation();
    restrictStandardTemplateNavigation();
    renderRailCommon();
    rail();
    renderRailSection();
    nav();
    if (requestedPage) {
      const params = {};
      for (const key of ['id', 'mode', 'createSource', 'createSourceLabel']) if (initialQuery.has(key)) params[key] = initialQuery.get(key);
      open(requestedPage.key, params);
    } else {
      const openPages = Array.isArray(UI.model.workbench.openPages) ? UI.model.workbench.openPages : [];
      if (openPages.length && UI.model.workbench.lazyOpenPages) {
        openPages.forEach(key => {
          const page = UI.model.workbench.pages.find(item => item.key === key);
          if (page && !state().tabs.some(tab => tab.key === key)) state().tabs.push({ key, title: businessTabTitle(page), closable: true });
        });
        renderTabs();
        if (UI.model.workbench.initialPage && UI.model.workbench.initialPage !== state().homeKey) open(UI.model.workbench.initialPage);
      } else if (openPages.length) {
        openPages.forEach(key => open(key));
        if (UI.model.workbench.initialPage) open(UI.model.workbench.initialPage);
      } else if (UI.model.workbench.initialPage) {
        open(UI.model.workbench.initialPage);
      }
    }
    const navNode = r.querySelector('.wb-nav');
    if (navNode) new ResizeObserver(nav).observe(navNode);
    document.fonts?.ready?.then(nav);

    const railNode = r.querySelector('.wb-rail'), settings = r.querySelector('.wb-railSettingsTrigger');
    if (UI.model.businessHost) {
      compactRail.addEventListener('change', event => {
        if (state().railManual || UI.model.workbenchPreset === 'standard-home') return;
        if (state().popup?.kind === 'rail-category') closePopup();
        state().railMode = event.matches ? 'collapsed' : 'expanded';
        rail();
      });
    }
    if ((UI.model.businessHost || UI.model.businessProduction) && UI.model.workbenchMenuMode === 'flat') {
      railNode.querySelectorAll('.wb-railMenuFlat .wb-railMenuBranch').forEach(trigger => trigger.addEventListener('pointerenter', event => {
        if (state().railMode === 'collapsed' && (!event.pointerType || event.pointerType === 'mouse')) openHostRailCategory(trigger);
      }));
    }
    const railAppsTrigger = railNode.querySelector('.wb-railAllHistory');
    railNode.addEventListener('mouseenter', () => {
      if (state().railMode === 'dynamic') { state().hover = true; rail(); }
    });
    const leaveRail = event => {
      if (state().railMode === 'dynamic' && !railNode.contains(event.relatedTarget) && !settings.contains(event.relatedTarget)) {
        state().hover = false;
        rail();
      }
    };
    railNode.addEventListener('mouseleave', leaveRail);
    settings.addEventListener('mouseleave', leaveRail);
    railAppsTrigger?.addEventListener('pointerenter', event => {
      if (event.pointerType && event.pointerType !== 'mouse') return;
      openRailApps(railAppsTrigger);
    });
    railNode.addEventListener('mouseleave', event => {
      const current = state().popup;
      if (current?.kind === 'rail-apps' && !state().railAppsPinned && !current.node.contains(event.relatedTarget)) closePopup();
    });
    r.querySelector('[data-action="wb-nav-more"]')?.addEventListener('mouseenter', event => {
      if (state().hiddenMenus.length) UI.actions.get('wb-nav-more')(event.currentTarget);
    });
    document.addEventListener('pointerdown', event => {
      const current = state().popup;
      if (current && !current.node.contains(event.target) && !current.trigger.contains(event.target)) closePopup();
      if (!settings.contains(event.target)) {
        const menu = settings.querySelector('[role=menu]');
        if (menu) menu.hidden = true;
        settings.querySelector('button')?.setAttribute('aria-expanded', 'false');
      }
      const railPanel = root().querySelector('.wb-railToolAnchor');
      const tools = root().querySelector('.wb-rightTools');
      if (railPanel && !railPanel.hidden && !railPanel.contains(event.target) && !tools?.contains(event.target)) closeRailTool();
    });
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      const trigger = state().popup?.trigger;
      const settingsMenu = settings.querySelector('[role=menu]');
      const settingsWasOpen = settingsMenu && !settingsMenu.hidden;
      closePopup();
      trigger?.focus();
      if (settingsMenu) settingsMenu.hidden = true;
      settings.querySelector('button')?.setAttribute('aria-expanded', 'false');
      if (!trigger && settingsWasOpen) settings.querySelector('button')?.focus();
    });
    document.addEventListener('fullscreenchange', syncFullscreen);
    // The diagram parent cannot see which inner page this shell is showing, so it asks the shell instead of
    // guessing from the node's metadata; the answer travels back through the same decision vocabulary.
    if (window.parent !== window) {
      // renderTabs already announces delivery:shell-ready on every activation, including this first mount.
      window.addEventListener('message', event => {
        if (event.source !== window.parent || event.data?.type !== 'delivery:request-shell-leave') return;
        const request = event.data;
        const reply = decision => window.parent.postMessage({ type: 'delivery:shell-leave-response', requestId: request.requestId, decision }, '*');
        const active = state().active;
        if (!active || active === state().homeKey || !state().frames.get(active)?.businessEditor) { reply('proceed'); return; }
        leaveFrame(active, 'replace', new URL(request.url, location.href).href, () => reply('proceed'), () => reply('cancel'));
      });
    }
    enableRightRailTools();
    root().querySelector('.wb-rightRobot')?.addEventListener('click', () => {
      const s = state(), frame = s.active ? s.frames.get(s.active) : null;
      closeRailTool();
      if (frame?.contentWindow) frame.contentWindow.postMessage({ type: 'delivery:copilot-toggle' }, '*');
    });
    window.addEventListener('message', event => {
      const s = state(), frame = [...s.frames.values()].find(item => item.contentWindow === event.source);
      if (!frame) return;
      if (event.data?.type === 'delivery:edit-ready') { frame.businessEditor = true; return; }
      if (event.data?.type === 'delivery:go-home') { open(s.homeKey); return; }
      if (event.data?.type === 'delivery:copilot-state') {
        const robot = root().querySelector('.wb-rightRobot');
        const host = root();
        if (robot && s.active && s.frames.get(s.active) === frame) {
          robot.classList.toggle('wb-rightToolActive', !!event.data.open);
          robot.setAttribute('aria-pressed', event.data.open ? 'true' : 'false');
          host.classList.toggle('wb-copilotFlush', !!event.data.open);
          host.classList.toggle('wb-copilotOpen', !!event.data.open);
        }
        return;
      }
      if (event.data?.type === 'delivery:page-context') {
        const key = [...s.frames].find(([, item]) => item === frame)?.[0];
        const page = UI.model.workbench.pages.find(item => item.key === key);
        if (!page?.serviceTitle || event.data.page !== key) return;
        const tab = s.tabs.find(item => item.key === key);
        if (tab) { tab.title = businessTabTitle(page, event.data); frame.title = tab.title; renderTabs(); }
        return;
      }
      if (event.data?.type === 'delivery:leave-response') {
        const pending = s.pendingLeave;
        if (!pending || pending.frame !== frame || pending.requestId !== event.data.requestId) return;
        s.pendingLeave = null;
        if (event.data.decision === 'proceed') pending.proceed();
        else pending.onCancel?.();
        return;
      }
      if (event.data?.type !== 'delivery:navigate') return;
      const requested = new URL(event.data.file, frame.src);
      const page = UI.model.workbench.pages.find(item => {
        const url = new URL(item.file, location.href);
        return url.origin === requested.origin && url.pathname === requested.pathname;
      });
      if (page) {
        const params = { ...Object.fromEntries(requested.searchParams), ...(event.data.params || { id: event.data.id, mode: event.data.mode }) };
        const sourceKey = [...s.frames].find(([, item]) => item === frame)?.[0];
        const sourcePage = UI.model.workbench.pages.find(item => item.key === sourceKey);
        const rawName = String(params.documentName || new URL(frame.src).searchParams.get('documentName') || sourcePage?.title || page.title).split(' · ')[0].replace(/模板$/, '').trim();
        const documentName = /^(标准|流式|布局切换)/.test(rawName) ? rawName : rawName.replace(/(?:列表|详情|编辑|新增)(?:页面|页)?$/, '') || rawName;
        const action = event.data.tabAction;
        const code = String(event.data.documentCode || '');
        const tabTitle = page.serviceTitle ? businessTabTitle(page, { documentCode: ['create', 'copy'].includes(action) ? '' : code, mode: params.mode || action })
          : action === 'edit' ? `编辑${documentName}${code.slice(-4)}` : action === 'create' ? `新增${documentName}` : action === 'copy' ? `复制${documentName}` : undefined;
        if (tabTitle) params.documentName = page.serviceTitle || documentName;
        open(page.key, params, tabTitle);
        // 子页寄存给目标页的成功反馈由壳弹一次：此时用户看到的正是壳＋刚激活的目标页签。
        const relayed = event.data.notice;
        if (relayed && typeof relayed.text === 'string' && relayed.text.trim()) UI.message(relayed.text, relayed.type || 'success', relayed.duration || 1200);
      }
      else UI.message('该页面未包含在当前交付范围内', 'info');
    });
  });

  UI.on('wb-app-menu', target => {
    if (state().popup?.kind === 'apps' && state().popup.trigger === target) return closePopup();
    openLauncher(target);
  });
  UI.on('wb-rail-apps', target => {
    if (state().popup?.kind === 'rail-apps') {
      if (state().railAppsPinned) closePopup();
      else state().railAppsPinned = true;
      return;
    }
    state().railAppsPinned = true;
    openRailApps(target, true);
  });
  UI.on('wb-search-open', target => {
    const query = root().querySelector('[data-input="wb-global-search"]')?.value || '';
    openLauncher(target, query);
  });
  UI.on('wb-global-search', target => {
    const query = target.value || '';
    if (!query.trim()) return;
    const trigger = root().querySelector('[data-action="wb-app-menu"]');
    openLauncher(trigger, query);
  });
  UI.on('wb-app-filter', target => {
    const node = launcherPopupNode();
    if (target.value) closeDomainDetail(node);
    applyLauncherFilter(target.value);
  });
  UI.on('wb-app-search', target => runLauncherSearch(target.closest('.wb-appLauncherSearch')?.querySelector('[data-input="wb-app-filter"]')));
  UI.on('wb-app-search-enter', (target, event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    runLauncherSearch(target);
  });
  UI.on('wb-launcher-group', target => {
    const node = launcherPopupNode();
    if (!node) return;
    if (target.hasAttribute('aria-controls')) {
      const expanded = target.getAttribute('aria-expanded') === 'true';
      target.setAttribute('aria-expanded', String(!expanded));
      const subcategories = target.closest('[data-wb-launcher-category-group]')?.querySelector('.wb-appLauncherSubcategories');
      if (subcategories) subcategories.hidden = expanded;
      const key = `workbench-launcher-expanded:${UI.model.key}`;
      UI.write(key, { ...UI.read(key, {}), [target.dataset.key]: !expanded });
      syncLauncherToggle(node);
      return;
    }
    closeDomainDetail(node);
    node.dataset.activeLauncherGroup = target.dataset.key;
    applyLauncherFilter(node.querySelector('[data-input="wb-app-filter"]')?.value || '');
  });
  UI.on('wb-launcher-domain', target => {
    const node = launcherPopupNode();
    if (!node) return;
    node.dataset.activeLauncherGroup = target.dataset.key;
    node.querySelectorAll('[data-action="wb-launcher-domain"]').forEach(item => {
      const selected = item === target;
      item.classList.toggle('wb-appLauncherSubcategoryActive', selected);
      if (selected) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });
    closeDomainDetail(node);
    applyLauncherFilter(node.querySelector('[data-input="wb-app-filter"]')?.value || '');
    const selectedGroup = target.dataset.launcherGroup || target.closest('[data-wb-launcher-category-group]')?.dataset.wbLauncherCategoryGroup || target.dataset.key;
    const selectedDomain = target.dataset.domain || target.dataset.launcherLabel || target.textContent.trim();
    if (window.WORKBENCH_MENU_DATA?.some(row => row.domain === selectedDomain)) {
      renderWorkbookDomainDetail(node, selectedDomain);
      applyLauncherSettings(node);
      return;
    }
    if (selectedGroup === 'platform' && selectedDomain === '数字化建模') {
      renderDomainDetail(node, 'modeling');
      return;
    }
    if (selectedGroup === 'supplyChain' && selectedDomain === '采购供应') {
      ['platform', 'finance', 'supplyChain', 'hr'].forEach(key => {
        const category = node.querySelector(`[data-wb-launcher-category-group="${key}"] .wb-appLauncherCategory[aria-controls]`);
        const subcategories = category?.closest('[data-wb-launcher-category-group]')?.querySelector('.wb-appLauncherSubcategories');
        if (category) category.setAttribute('aria-expanded', 'true');
        if (subcategories) subcategories.hidden = false;
      });
      syncLauncherToggle(node);
      renderDomainDetail(node, 'procurement');
      return;
    }
    if (target.dataset.launcherKey) open(target.dataset.launcherKey);
    else UI.message(target.dataset.message || '该入口当前交付包未配置', 'info');
  });
  UI.on('wb-launcher-toggle-all', target => {
    const node = launcherPopupNode();
    if (!node) return;
    const groups = [...node.querySelectorAll('.wb-appLauncherCategory[aria-controls]')];
    const expand = !groups.every(group => group.getAttribute('aria-expanded') === 'true');
    const key = `workbench-launcher-expanded:${UI.model.key}`;
    const saved = { ...UI.read(key, {}) };
    groups.forEach(group => {
      group.setAttribute('aria-expanded', String(expand));
      const subcategories = group.closest('[data-wb-launcher-category-group]')?.querySelector('.wb-appLauncherSubcategories');
      if (subcategories) subcategories.hidden = !expand;
      saved[group.dataset.key] = expand;
    });
    UI.write(key, saved);
    syncLauncherToggle(node);
  });
  // The current renderer emits wb-avatar-menu; this registration is taken verbatim from the published
  // runtime that pairs with it (template-demos/detail-layout-switch), so the trigger is not inert.
  UI.on('wb-avatar-menu',target=>popup('avatar',target,`<div class="wb-avatarThemeMenu" role="menu" aria-label="左侧菜单风格设置"><span class="wb-avatarThemeMenuTitle">左侧菜单风格设置</span>${[['dark','深色模式'],['light','浅色模式']].map(([key,label])=>`<button type="button" class="wb-avatarThemeMenuItem ${state().theme===key?'wb-avatarThemeMenuItemActive':''}" role="menuitemradio" aria-checked="${state().theme===key}" data-action="wb-theme" data-theme="${key}"><span>${label}</span>${state().theme===key?font('e658','wb-avatarThemeMenuCheck'):''}</button>`).join('')}</div>`));
  UI.on('wb-avatar-profile', target => openPersonalCenter(target));
  UI.on('wb-profile-close', () => {
    const trigger = state().popup?.trigger;
    closePopup();
    trigger?.focus();
  });
  UI.on('wb-profile-action', target => UI.message(target.dataset.message || '该入口当前交付包未配置', 'info'));
  UI.on('wb-personal-theme-toggle', target => {
    const content = state().popup?.node.querySelector('.wb-personalThemeContent');
    if (!content) return;
    content.hidden = !content.hidden;
    target.setAttribute('aria-expanded', String(!content.hidden));
    target.querySelector('.wb-personalArrow')?.classList.toggle('wb-personalArrowOpen', !content.hidden);
  });
  UI.on('wb-personal-theme', target => {
    state().personalTheme = target.dataset.themeColor;
    UI.write('workbench-personal-theme', state().personalTheme);
    window.DeliveryTheme?.apply(state().personalTheme);
    state().popup?.node.querySelectorAll('[data-action="wb-personal-theme"]').forEach(button => button.setAttribute('aria-checked', String(button === target)));
  });
  UI.on('wb-help-menu', () => UI.message('帮助入口当前交付包未配置', 'info'));
  UI.on('wb-shell-tool', target => UI.message(target.dataset.message || '该入口当前交付包未配置', 'info'));
  UI.on('wb-open', target => {
    const key = target.dataset.key;
    if (target.closest('.wb-popup-business-apps')) closePopup();
    open(key, {}, undefined, false, key === state().homeKey ? null : key);
  });
  UI.on('wb-home-open', target => {
    const key = target.dataset.key;
    if (key) {
      if (target.closest('.wb-popup-apps, .wb-popup-rail-apps')) closePopup();
      const params = {};
      if (UI.model.businessProduction || UI.model.businessHost) {
        if (target.dataset.recordId) params.id = target.dataset.recordId;
        if (target.dataset.openMode) params.mode = target.dataset.openMode;
      }
      open(key, params, undefined, false, key);
    } else UI.message(target.dataset.message || '该入口暂未配置目标页面', 'info');
  });
  UI.on('wb-home-notify', target => UI.message(target.dataset.message || '该入口已保留为工作台信息入口', 'info'));
  UI.on('wb-tab', target => open(target.dataset.key));
  UI.on('wb-tab-key', (target, event) => {
    const keys = [...root().querySelectorAll('[data-wb-tabs] [role="tab"]')];
    const index = keys.indexOf(target);
    const nextIndex = event.key === 'ArrowRight' ? (index + 1) % keys.length
      : event.key === 'ArrowLeft' ? (index + keys.length - 1) % keys.length
        : event.key === 'Home' ? 0 : event.key === 'End' ? keys.length - 1 : -1;
    if (nextIndex < 0) return;
    event.preventDefault();
    const key = keys[nextIndex].dataset.key;
    open(key);
    [...root().querySelectorAll('[data-wb-tabs] [role="tab"]')].find(tab => tab.dataset.key === key)?.focus();
  });
  UI.on('wb-close', target => {
    const s = state(), key = target.dataset.key, index = s.tabs.findIndex(tab => tab.key === key);
    if (index < 0 || key === s.homeKey) return;
    leaveFrame(key, 'close', null, () => {
      s.frames.get(key)?.recentVisitCleanup?.();
      if (s.frames.get(key)) delete s.frames.get(key).recentVisitNavigation;
      s.frames.get(key)?.remove();
      s.frames.delete(key);
      s.tabs.splice(index, 1);
      // Registered delivery pages can be lazy (their tabs exist before their
      // iframes). A formal delivery therefore returns to its stable workbench
      // home, while a reference template keeps the original adjacent-tab rule.
      if (s.active === key) {
        const formalDelivery = UI.model.businessHost || UI.model.businessProduction;
        s.active = formalDelivery ? s.homeKey : (s.tabs[Math.min(index, s.tabs.length - 1)]?.key || s.homeKey);
      }
      document.body.dataset.activePage = s.active;
      renderTabs();
    });
  });
  UI.on('wb-tab-list', target => {
    const node = popup('tabs', target, tabListMarkup());
    (node?.querySelector('.wb-tabListItemActive') || node?.querySelector('.wb-tabListItem'))?.focus();
  });
  UI.on('wb-tabs-collapse', target => {
    const collapsed = !state().tabsCollapsed;
    state().tabsCollapsed = collapsed;
    root().classList.toggle('wb-tabsCollapsed', collapsed);
    target.setAttribute('aria-pressed', String(collapsed));
    target.setAttribute('aria-label', collapsed ? '展开页签' : '收起页签');
  });
  UI.on('wb-fullscreen', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen?.();
      else if (root().requestFullscreen) await root().requestFullscreen();
      else { UI.message('当前环境不支持全屏', 'info'); return; }
      syncFullscreen();
    } catch {
      UI.message('当前环境无法切换全屏', 'info');
    }
  });
  // Product navigation is demonstrative in formal deliveries. Content tabs
  // and service entries must never activate a different global workspace.
  UI.on('wb-top-menu', target => {
    if (formalWorkbench() || target.disabled || target.getAttribute('aria-disabled') === 'true') return;
    const navTarget = target.dataset.navTarget || topMenuTarget(target.dataset.key);
    closePopup();
    open(navTarget, {}, undefined, false, null, target.dataset.key);
  });
  UI.on('wb-nav-more', target => {
    if (!state().hiddenMenus.length) return;
    popup('nav', target, `<div class="wb-navMoreMenu" role="menu">${state().hiddenMenus.map(label => `<button type="button" role="menuitemradio" aria-checked="${state().top === label}" class="wb-navMoreMenuItem" ${formalWorkbench() ? 'disabled aria-disabled="true"' : ''} data-action="wb-top-menu" data-nav-target="${e(topMenuTarget(label))}" data-nav-demo="true" data-key="${e(label)}"><span>${e(label)}</span>${state().top === label ? font('e658', 'wb-navMoreCheck') : ''}</button>`).join('')}</div>`);
  });
  UI.on('wb-theme', target => {
    state().theme = target.dataset.theme;
    root().dataset.railTheme = state().theme;
    UI.write('workbench-rail-theme', state().theme);
    const profilePopup = state().popup?.kind === 'profile' ? state().popup.node : null;
    if (profilePopup) profilePopup.querySelectorAll('[data-action="wb-theme"]').forEach(button => {
      const selected = button.dataset.theme === state().theme;
      button.setAttribute('aria-checked', String(selected));
      button.classList.toggle('wb-personalRailStyleActive', selected);
    });
    else closePopup();
  });
  UI.on('wb-section', target => {
    const key = target.dataset.key;
    state().section = target.getAttribute('aria-expanded') === 'true' ? '' : key;
    UI.write(`workbench-rail-section:${UI.model.key}`, state().section);
    renderRailSection();
  });
  UI.on('wb-subsection', target => {
    if ((UI.model.businessHost || UI.model.businessProduction) && state().railMode === 'collapsed' && target.closest('.wb-railMenuFlat')) return openHostRailCategory(target);
    const key = target.dataset.subsection, current = target.getAttribute('aria-expanded') !== 'true';
    root().querySelectorAll('[data-wb-subsection]').forEach(node => { node.hidden = node.dataset.wbSubsection !== key || !current; });
    root().querySelectorAll('[data-action="wb-subsection"]').forEach(node => node.setAttribute('aria-expanded', String(node === target && current)));
  });
  UI.on('wb-rail-settings', target => {
    const menu = root().querySelector('.wb-railSettingsFlyout');
    menu.hidden = !menu.hidden;
    target.setAttribute('aria-expanded', String(!menu.hidden));
  });
  UI.on('wb-rail-mode', target => {
    if (UI.model.businessHost) state().railManual = true;
    if (state().popup?.kind === 'rail-category') closePopup();
    state().railMode = target.dataset.mode;
    state().hover = false;
    root().querySelector('.wb-railSettingsFlyout').hidden = true;
    root().querySelector('[data-action="wb-rail-settings"]').setAttribute('aria-expanded', 'false');
    rail();
    renderRailSection();
  });
  UI.on('wb-quick-tab', target => {
    const key = target.dataset.key;
    root().querySelectorAll('[data-action="wb-quick-tab"]').forEach(node => {
      const active = node === target;
      node.setAttribute('aria-selected', String(active));
      node.tabIndex = active ? 0 : -1;
      node.classList.toggle('wb-native-tabs-tab-active', active);
    });
    state().quickMode = key;
    renderRecent();
  });
  UI.on('wb-quick-key', (target, event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    const tabs = [...target.parentElement.querySelectorAll('[role=tab]')];
    const next = ['Enter', ' '].includes(event.key) ? target : tabs.find(tab => tab !== target);
    next.click();
    next.focus();
  });
  UI.on('wb-day', target => {
    root().querySelectorAll('[data-action="wb-day"]').forEach(button => {
      button.classList.toggle('wb-activeDay', button === target);
      button.setAttribute('aria-pressed', String(button === target));
    });
  });
  UI.on('wb-edit', () => UI.message('工作台编辑暂不可用', 'info'));
})(window.DeliveryUI);
