/* ============================================================
   mobile-tailwind 运行时基础层（core/delegate）
   职责：rem 基准、主题、事件委托、组件挂载、存储、通用工具
   约束：纯 vanilla，0 依赖，0 远程请求
   ============================================================ */
(function () {
  'use strict';

  const actions = new Map();
  const components = new Map();
  const nativeViewport = document.querySelector('meta[data-native-viewport]');
  let fontRate = 1;
  if (nativeViewport) {
    const ua = navigator.userAgent, android = ua.match(/Android[\S\s]+AppleWebkit\/(\d{3})/i), uc = ua.match(/U3\/((\d+|\.){5,})/i);
    const ios = navigator.appVersion.match(/(iphone|ipad|ipod)/gi);
    let scale = 1 / (window.devicePixelRatio || 1);
    if (!ios && ((android && android[1] > 534) || (uc && parseInt(uc[1].split('.').join(''), 10) >= 80))) {
      document.documentElement.style.fontSize = '100px';
      const probe = document.createElement('div');probe.setAttribute('style', 'width: 1rem;display:none');document.documentElement.appendChild(probe);
      const width = window.getComputedStyle(probe).width;probe.remove();
      if (width !== document.documentElement.style.fontSize) { fontRate = 100 / parseInt(width, 10); scale *= fontRate; }
    } else if (!ios) scale = 1;
    nativeViewport.content = `width=device-width,user-scalable=no,initial-scale=${scale},maximum-scale=${scale},minimum-scale=${scale},viewport-fit=cover`;
  }

  const UI = (window.MobileUI = {
    actions,
    components,
    namespace: 'mobile-delivery',
    /* 与上游 tinper-m flexible 一致：fontSize = 100 / 750 * clientWidth，
       即 root rem = clientWidth / 7.5（500px 视口下 = 66.6667px）。无上限截断。 */
    rem_base: 7.5,

    /* ---------- rem 基准：与上游 tinper-m flexible 一致 ---------- */
    setRootFontSize() {
      const width = document.documentElement.clientWidth || 375;
      const size = width / UI.rem_base * fontRate;
      document.documentElement.style.fontSize = size + 'px';
      document.documentElement.setAttribute('data-mobile-rem', String(Math.round(size * 100) / 100));
    },

    /* ---------- 主题：预置亮/暗，跟随系统或本地存储 ---------- */
    applyTheme(mode) {
      const preview = document.body?.dataset.mobilePreviewTheme || (new URLSearchParams(location.search).get('lab-preview') === '1' ? 'light' : null);
      const saved = mode || preview || UI.read('theme', null);
      const scheme = saved || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      document.documentElement.setAttribute('data-prefers-color-scheme', scheme);
      return scheme;
    },
    toggleTheme() {
      const next = document.documentElement.getAttribute('data-prefers-color-scheme') === 'dark' ? 'light' : 'dark';
      UI.write('theme', next);
      UI.applyTheme(next);
      return next;
    },

    /* ---------- 工具 ---------- */
    escape(value) {
      return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },
    $(sel, root) { return (root || document).querySelector(sel); },
    $$(sel, root) { return Array.from((root || document).querySelectorAll(sel)); },
    money(value) {
      const num = Number(value || 0);
      return num.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    },
    today(offsetDays) {
      const d = new Date();
      if (offsetDays) d.setDate(d.getDate() + offsetDays);
      const pad = n => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    },
    formatDateTime(input) {
      if (!input) return '--';
      const d = new Date(input);
      if (Number.isNaN(d.getTime())) return String(input);
      const pad = n => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    },

    /* ---------- 事件总线 ---------- */
    on(action, handler) {
      if (actions.has(action)) throw new Error('Duplicate action: ' + action);
      actions.set(action, handler);
    },
    emit(node, type, detail) {
      (node || document).dispatchEvent(new CustomEvent(type, { detail, bubbles: true }));
    },

    /* ---------- 组件挂载 ---------- */
    register(name, mount) {
      components.set(name, { mount, mounted: new WeakSet() });
    },
    mount(root) {
      const scope = root || document;
      for (const [name, component] of components) {
        const nodes = Array.from(scope.querySelectorAll(`[data-ui="${name}"]`));
        if (scope.matches && scope.matches(`[data-ui="${name}"]`)) nodes.unshift(scope);
        for (const node of nodes) {
          if (component.mounted.has(node)) continue;
          component.mounted.add(node);
          try { component.mount(node); } catch (error) { UI.error(error); }
        }
      }
    },
    remount(root) { UI.mount(root); },

    /* ---------- 存储 ---------- */
    read(key, fallback) {
      try { return JSON.parse(localStorage.getItem(`${UI.namespace}:${key}`)) ?? fallback; }
      catch { return fallback; }
    },
    write(key, value) {
      try { localStorage.setItem(`${UI.namespace}:${key}`, JSON.stringify(value)); return true; }
      catch { return false; }
    },

    /* ---------- 数据源：内嵌 JSON / 兜底空集 ---------- */
    dataset(name) {
      const holder = document.querySelector(`[data-dataset="${name}"]`);
      if (!holder) return null;
      try { return JSON.parse(holder.textContent); } catch { return null; }
    },

    /* ---------- 错误可视 ---------- */
    error(error) {
      console.error(error);
      if (UI.toast) UI.toast(`操作未完成：${error.message}`, 'warning');
      const startup = document.querySelector('[data-startup]');
      if (startup) startup.textContent = `页面加载失败：${error.message}`;
    },
  });

  /* ---------- 全局事件委托（click / change / input / submit / keydown） ---------- */
  for (const type of ['click', 'change', 'input', 'submit', 'keydown']) {
    document.addEventListener(type, event => {
      const target = event.target.closest(`[data-${type}]${type === 'click' ? ',[data-action]' : ''}`);
      if (!target) return;
      if (target.disabled || target.getAttribute('aria-disabled') === 'true') return;
      const name = target.getAttribute(`data-${type}`) || target.dataset.action;
      const handler = actions.get(name);
      if (!handler) return;
      if (type === 'submit' || (type === 'click' && target.tagName === 'A')) event.preventDefault();
      try { Promise.resolve(handler(target, event)).catch(UI.error); }
      catch (error) { UI.error(error); }
    }, false);
  }

  /* ---------- 视口变化：重算 rem ---------- */
  if (nativeViewport) UI.setRootFontSize();
  const onResize = () => UI.setRootFontSize();
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);

  document.addEventListener('DOMContentLoaded', () => {
    UI.setRootFontSize();
    UI.applyTheme();
    UI.mount(document);
  });

  window.addEventListener('load', () => {
    UI.setRootFontSize();
    if (window.MobileApp && window.MobileApp.start) window.MobileApp.start();
  });
})();
