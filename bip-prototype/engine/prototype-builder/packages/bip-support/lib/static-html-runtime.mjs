// This function is serialized into the exported document. It has no imports and
// never fetches a file: native pages and assets come from the hash-verified input.
export function staticHtmlRuntime(bundle) {
  'use strict';
  const owner = window;
  let startupPhase = 'address';
  try {
  // A host may place the complete export in about:srcdoc. Its security origin
  // and inherited base can be valid even though location.href cannot resolve
  // relative URLs. These addresses only index sealed bundle members; no fetch
  // or permission override is introduced.
  const ownerAddress = new URL(owner.location.href);
  let documentAddress, virtualBase;
  for (const candidate of [owner.location.href, owner.document.baseURI, typeof owner.origin === 'string' && owner.origin !== 'null' ? owner.origin + '/' : null]) {
    if (!candidate) continue;
    try {
      const address = new URL(candidate), base = new URL('./', address);
      if (/^(?:about|data|blob|javascript):$/i.test(base.protocol)) continue;
      documentAddress = address; virtualBase = base; break;
    } catch {}
  }
  if (!virtualBase) throw Error('当前内嵌预览未提供可解析的页面地址');
  const addressable = !/^(?:about|data|blob|javascript):$/i.test(ownerAddress.protocol);
  const physicalOrigin = typeof owner.origin === 'string' ? owner.origin : documentAddress.origin;
  const scopeAddress = addressable ? ownerAddress : documentAddress;
  const documentScope = encodeURIComponent(scopeAddress.origin + scopeAddress.pathname);
  const prefix = 'prototype-static:' + bundle.sourceManifestSha256 + ':' + documentScope + ':';
  const dec = new TextDecoder();
  const texts = new Map(), urls = new Map(), windows = new Map();
  const bytes = id => Uint8Array.from(atob(bundle.contents[id]), c => c.charCodeAt(0));
  const fileText = file => {
    const item = bundle.files[file];
    if (!item) throw Error('原型资源不存在：' + file);
    if (!texts.has(item.id)) texts.set(item.id, dec.decode(bytes(item.id)));
    return texts.get(item.id);
  };
  const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const scriptJSON = value => JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  const decodeAttr = value => value.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  function resolve(value, base) {
    if (typeof value !== 'string' || !value || /^(?:data:|blob:|#|mailto:|tel:)/i.test(value)) return null;
    const url = new URL(decodeAttr(value), base);
    if (url.origin !== virtualBase.origin || !url.pathname.startsWith(virtualBase.pathname)) return null;
    let file;
    try { file = decodeURIComponent(url.pathname.slice(virtualBase.pathname.length)); } catch { return null; }
    return bundle.files[file] ? { file, url } : null;
  }
  function asset(value, base) {
    const target = resolve(value, base);
    if (!target) return value;
    if (/\.html?$/i.test(target.file)) return target.url.href;
    return resourceURL(target.file) + target.url.hash;
  }
  function rewriteCSS(text, base) {
    return text.replace(/url\(\s*(['"]?)([^)'"\s]+)\1\s*\)/gi, (all, quote, value) => {
      if (/^(?:data:|blob:|#)/i.test(value)) return all;
      const mapped = asset(value, base);
      if (mapped === value) throw Error('原型样式资源不存在：' + value);
      return 'url("' + mapped.replace(/"/g, '%22') + '")';
    });
  }
  function resourceURL(file) {
    const item = bundle.files[file];
    if (!item) throw Error('原型资源不存在：' + file);
    if (urls.has(file)) return urls.get(file);
    let data = bytes(item.id);
    if (/\.css$/i.test(file)) data = rewriteCSS(fileText(file), new URL(file, virtualBase));
    if (/\.js$/i.test(file)) {
      // Native scripts use a lexical location and storage; keep their original
      // closures and DOM while giving srcdoc pages a real virtual page address.
      data = '(function(location,localStorage,sessionStorage){\n' + fileText(file) +
        '\n}).call(window,window.__prototypeStaticContext.location,window.__prototypeStaticContext.localStorage,window.__prototypeStaticContext.sessionStorage);\n';
    }
    const url = URL.createObjectURL(new Blob([data], {type:item.mime}));
    urls.set(file, url);
    return url;
  }
  function rewriteMarkup(html, base) {
    // Retain native virtual hrefs on frames so source-workbench's routing and
    // unsaved-edit handshake continue comparing the same page/query addresses.
    html = html.replace(/<iframe\b[^>]*>/gi, tag => tag.replace(/\bsrc\s*=\s*(["'])(.*?)\1/i, (all, quote, value) => {
      const target = resolve(value, base);
      if (!target || !/\.html?$/i.test(target.file)) throw Error('不支持的原型内嵌页面：' + value);
      return 'data-prototype-static-src="' + escape(target.url.href) + '"';
    }));
    html = html.replace(/<(?:script|link|img|source|video|audio|input|image|use)\b[^>]*>/gi, tag => tag.replace(/\b(src|href|xlink:href|poster)\s*=\s*(["'])(.*?)\2/gi,
      (all, name, quote, value) => name + '=' + quote + escape(asset(value, base)) + quote));
    // Icon swap values are data attributes, so they must follow the same map.
    html = html.replace(/\b(data-(?:collapse|expand)-icon)\s*=\s*(["'])(.*?)\2/gi,
      (all, name, quote, value) => name + '=' + quote + escape(asset(value, base)) + quote);
    html = html.replace(/\bstyle\s*=\s*(["'])(.*?)\1/gi, (all, quote, value) => 'style=' + quote + escape(rewriteCSS(decodeAttr(value), base)) + quote);
    html = html.replace(/<style\b([^>]*)>([\s\S]*?)<\/style\s*>/gi, (all, attrs, value) => '<style' + attrs + '>' + rewriteCSS(value, base) + '</style>');
    return html;
  }
  function render(file, href) {
    const base = new URL(href || file, virtualBase);
    let html = fileText(file);
    html = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, (all, attrs, body) => {
      if (/\bsrc\s*=/.test(attrs) || /\btype\s*=\s*["']application\/json["']/i.test(attrs)) return all;
      if (!body.trim()) return all;
      return '<script' + attrs + '>(function(location,localStorage,sessionStorage){\n' + body +
        '\n}).call(window,window.__prototypeStaticContext.location,window.__prototypeStaticContext.localStorage,window.__prototypeStaticContext.sessionStorage);<\/script>';
    });
    html = rewriteMarkup(html, base);
    const boot = '<script>window.parent.__prototypeStaticRuntime.attach(window,' + scriptJSON(base.href) + ');<\/script>';
    return html.replace(/<head\b[^>]*>/i, match => match + boot);
  }
  function notifyStorage(kind, key, oldValue, newValue, source, url) {
    for (const [win, context] of windows) {
      try {
        if (win.closed || !win.frameElement?.isConnected) { windows.delete(win); continue; }
        if (win === source) continue;
        win.dispatchEvent(new win.StorageEvent('storage', {key, oldValue, newValue, url: url || context.location.href}));
      } catch { windows.delete(win); }
    }
  }
  function storageFor(win, kind, location) {
    const native = () => owner[kind];
    const names = () => {
      const store = native(), result = [];
      for (let i = 0; i < store.length; i++) { const key = store.key(i); if (key?.startsWith(prefix)) result.push(key.slice(prefix.length)); }
      return result;
    };
    return {
      get length() { return names().length; },
      key(index) { return names()[Number(index)] ?? null; },
      getItem(key) { return native().getItem(prefix + String(key)); },
      setItem(key, value) {
        key = String(key); value = String(value);
        const store = native(), oldValue = store.getItem(prefix + key);
        store.setItem(prefix + key, value);
        if (store.getItem(prefix + key) !== value) throw Error('无法保存本地原型数据');
        if (oldValue !== value) queueMicrotask(() => notifyStorage(kind, key, oldValue, value, win, location.href));
      },
      removeItem(key) {
        key = String(key); const store = native(), oldValue = store.getItem(prefix + key);
        store.removeItem(prefix + key);
        if (oldValue !== null) queueMicrotask(() => notifyStorage(kind, key, oldValue, null, win, location.href));
      },
      clear() { for (const key of names()) this.removeItem(key); },
    };
  }
  function pageLocation(win, initial) {
    let url = new URL(initial);
    function navigate(value, replace = false) {
      const target = resolve(String(value), url);
      if (!target || !/\.html?$/i.test(target.file)) throw Error('目标页面未包含在本原型中');
      const frame = win.frameElement;
      if (!frame) throw Error('原型页面容器不可用');
      if (frame === document.getElementById('prototype-root')) mount(target.url.href, {replace});
      else setFrame(frame, target.url.href, win.parent);
    }
    const value = {
      get href() { return url.href; }, set href(next) { navigate(next); },
      get origin() { return physicalOrigin; }, get protocol() { return documentAddress.protocol; },
      get host() { return url.host; }, get hostname() { return url.hostname; }, get port() { return url.port; },
      get pathname() { return url.pathname; }, get search() { return url.search; }, get hash() { return url.hash; },
      assign(next) { navigate(next); }, replace(next) { navigate(next, true); }, reload() { navigate(url.href, true); },
      toString() { return url.href; },
    };
    return value;
  }
  function setFrame(frame, value, host) {
    const base = host?.__prototypeStaticContext?.location.href || virtualBase;
    const target = resolve(String(value), base);
    if (!target || !/\.html?$/i.test(target.file)) throw Error('目标页面未包含在本原型中：' + value);
    const markup = render(target.file, target.url.href);
    const context = host?.__prototypeStaticContext;
    // srcdoc takes precedence over src. Set it first, so the virtual src remains
    // inspectable without ever requesting the original neighbouring file.
    frame.srcdoc = markup;
    if (context?.nativeFrameSrc) context.nativeFrameSrc.set.call(frame, target.url.href);
    else frame.setAttribute('src', target.url.href);
    frame.removeAttribute('data-prototype-static-src');
  }
  function installDOMBridge(win) {
    // A node first observed by a parent callback can retain that realm's DOM
    // prototype even inside a srcdoc document. Bridge both realms, and resolve
    // every write against the receiver's document rather than the hook's realm.
    const contextFor = node => node.ownerDocument?.defaultView?.__prototypeStaticContext;
    const htmlElement = (node, name) => node.namespaceURI === 'http://www.w3.org/1999/xhtml' && node.localName === name;
    const frameDescriptor = Object.getOwnPropertyDescriptor(win.HTMLIFrameElement.prototype, 'src');
    Object.defineProperty(win.HTMLIFrameElement.prototype, 'src', {
      configurable:true, enumerable:frameDescriptor.enumerable,
      get() { return this.getAttribute('data-prototype-static-src') || frameDescriptor.get.call(this); },
      set(value) {
        if (contextFor(this)) setFrame(this, value, this.ownerDocument.defaultView);
        else frameDescriptor.set.call(this, value);
      },
    });
    const attribute = win.Element.prototype.setAttribute;
    win.Element.prototype.setAttribute = function(name, value) {
      const context = contextFor(this);
      if (context) {
        if (htmlElement(this, 'iframe') && String(name).toLowerCase() === 'src') { setFrame(this, value, this.ownerDocument.defaultView); return; }
        if (/^(?:src|href|poster|xlink:href)$/i.test(name) && !htmlElement(this, 'a')) value = asset(String(value), context.location.href);
      }
      return attribute.call(this, name, value);
    };
    for (const [type, property] of [[win.HTMLImageElement,'src'],[win.HTMLScriptElement,'src'],[win.HTMLLinkElement,'href'],[win.HTMLSourceElement,'src'],[win.HTMLMediaElement,'src'],[win.HTMLVideoElement,'poster']]) {
      const descriptor = Object.getOwnPropertyDescriptor(type.prototype, property);
      if (!descriptor?.set) continue;
      Object.defineProperty(type.prototype, property, {...descriptor, set(value) {
        const context = contextFor(this);
        descriptor.set.call(this, context ? asset(String(value), context.location.href) : value);
      }});
    }
    const inner = Object.getOwnPropertyDescriptor(win.Element.prototype, 'innerHTML');
    Object.defineProperty(win.Element.prototype, 'innerHTML', {...inner, set(value) {
      const context = contextFor(this);
      inner.set.call(this, context ? rewriteMarkup(String(value), context.location.href) : value);
    }});
    const adjacent = win.Element.prototype.insertAdjacentHTML;
    win.Element.prototype.insertAdjacentHTML = function(position, text) {
      const context = contextFor(this);
      return adjacent.call(this, position, context ? rewriteMarkup(String(text), context.location.href) : text);
    };
    return frameDescriptor;
  }
  function attach(win, href) {
    const location = pageLocation(win, href);
    const context = {location, localStorage:storageFor(win, 'localStorage', location), sessionStorage:storageFor(win, 'sessionStorage', location)};
    win.__prototypeStaticRuntime = api;
    win.__prototypeStaticContext = context;
    windows.set(win, context);
    // Include explicit window/globalThis storage access in the shared bridge.
    for (const kind of ['localStorage', 'sessionStorage']) Object.defineProperty(win, kind, {configurable:true, get:() => context[kind]});
    context.nativeFrameSrc = installDOMBridge(win);
    const initialize = root => {
      // Parser-created frames must finish their initial insertion before navigation.
      // Keep their markers until DOMContentLoaded; dynamic frames still initialize immediately.
      if (win.document.readyState === 'loading') return;
      const frames = [];
      if (root.matches?.('iframe[data-prototype-static-src]')) frames.push(root);
      frames.push(...(root.querySelectorAll?.('iframe[data-prototype-static-src]') || []));
      for (const frame of frames) setFrame(frame, frame.getAttribute('data-prototype-static-src'), win);
    };
    const observer = new win.MutationObserver(records => { for (const record of records) for (const node of record.addedNodes) if (node.nodeType === 1) initialize(node); });
    observer.observe(win.document, {subtree:true, childList:true});
    win.addEventListener('DOMContentLoaded', () => initialize(win.document), {once:true});
    win.document.addEventListener('click', event => {
      const anchor = event.target.closest?.('a[href]');
      if (!anchor || event.defaultPrevented || anchor.hasAttribute('download') || anchor.hasAttribute('data-action')) return;
      const raw = anchor.getAttribute('href');
      if (raw?.startsWith('#')) return;
      const target = resolve(raw, location.href);
      if (!target) return;
      event.preventDefault();
      if (/\.html?$/i.test(target.file)) location.assign(target.url.href);
      else {
        const link = win.document.createElement('a'); link.href = resourceURL(target.file); link.download = target.file.split('/').pop(); link.click();
      }
    }, true);
    win.addEventListener('pagehide', () => { observer.disconnect(); windows.delete(win); }, {once:true});
  }
  function mount(value, {replace = false, record = true} = {}) {
    const target = resolve(value, virtualBase);
    if (!target || !/\.html?$/i.test(target.file)) throw Error('原型入口不存在');
    if (record && addressable) {
      const logical = target.file + target.url.search + target.url.hash;
      const address = new URL(owner.location.href); address.hash = 'prototype=' + encodeURIComponent(logical);
      owner.history[replace ? 'replaceState' : 'pushState']({prototypePage:logical}, '', address);
    }
    const frame = document.getElementById('prototype-root');
    frame.srcdoc = render(target.file, target.url.href);
    frame.setAttribute('src', target.url.href);
    frame.hidden = false;
    document.getElementById('prototype-status').hidden = true;
  }
  const api = {attach};
  owner.__prototypeStaticRuntime = api;
  installDOMBridge(owner);
  owner.addEventListener('storage', event => {
    if (event.key?.startsWith(prefix)) notifyStorage('localStorage', event.key.slice(prefix.length), event.oldValue, event.newValue, null, event.url);
  });
  owner.addEventListener('popstate', () => mountFromAddress(false));
  function mountFromAddress(record) {
    let selected = bundle.entry;
    if (owner.location.hash.startsWith('#prototype=')) {
      try { selected = decodeURIComponent(owner.location.hash.slice(11)); } catch { selected = bundle.entry; }
    }
    if (!resolve(selected, virtualBase)) selected = bundle.entry;
    mount(selected, {replace:true, record});
  }
    startupPhase = 'storage';
    // Document editors require persistent storage. A dashboard can still display
    // its embedded data and reports a failure at the point a preference is saved.
    if (!bundle.dashboardOnly) {
      for (const kind of ['localStorage','sessionStorage']) {
        const key = prefix + '__probe__', store = owner[kind];
        store.setItem(key, '1');
        if (store.getItem(key) !== '1') throw Error('无法使用本地存储');
        store.removeItem(key);
      }
    }
    startupPhase = 'mount';
    mountFromAddress(true);
  } catch (error) {
    const frame = document.getElementById('prototype-root'); frame.hidden = true;
    const status = document.getElementById('prototype-status'); status.hidden = false;
    status.dataset.prototypeError = startupPhase;
    status.textContent = startupPhase === 'storage'
      ? '当前预览环境不允许保存原型数据。请使用本次交付的独立预览地址，或下载 HTML 文件后在浏览器中打开。'
      : '原型暂时无法在此预览中打开。请使用本次交付的独立预览地址，或下载 HTML 文件后在浏览器中打开。';
    console.error(error);
  }
}
