(function (UI) {
  UI.clearMessages = () => document.querySelector('[data-ui="message"]')?.remove();
  document.addEventListener('keydown',event=>{if(event.key==='Escape')UI.clearMessages();});
  UI.message = (text, type = 'success', duration = 1200) => {
    let stack=document.querySelector('[data-ui="message"]');
    if(!stack){stack=document.createElement('div');stack.dataset.ui='message';stack.className='bip-message-stack';document.body.append(stack);}
    const node=document.createElement('div');node.className=`bip-message-notice ${type==='warning'?'bip-message-warning':type==='info'?'bip-message-info':'bip-message-success'}`;node.setAttribute('role','status');
    const symbol=(type==='info'?'f99c':UI.iconGlyphs[type==='warning'?'confirm-warning':'success']);
    node.innerHTML=`<div class="bip-message-description"><div class="bip-message-icon"><i class="bip-glyph" aria-hidden="true">&#x${symbol};</i></div><div class="bip-message-content"></div></div><button class="bip-message-close" aria-label="关闭消息"><span><i class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs.close};</i></span></button>`;
    node.querySelector('.bip-message-content').textContent=text;
    const remove=()=>{node.remove();if(!stack.childElementCount)stack.remove();};
    node.querySelector('.bip-message-close').onclick=remove;stack.append(node);if(duration>0)setTimeout(remove,duration);
    return node;
  };
  // 跨文档跳转（saveNavigation=list／detail、工作台壳内切页）会连着销毁本页刚弹的提示，
  // 用户在新页面上什么都看不到。成功反馈要落在"提示该出现时用户所在的那一页"，
  // 所以允许把它寄存一次：只有目标文件自己的加载会取走，取走即清除，超过 8 秒不再显示；
  // 存储写不进去（隐私模式等）时退回本页直接提示，绝不静默吞掉反馈。
  // 寄存的只是文案与语气，不写任何业务字段值。
  const PENDING = 'pending-message';
  const MAX_AGE_MS = 8000;
  // 取用/过期后把键本身删掉：写 null 会在存储里留一条永远读作"空"的残键。
  const clearPending = () => { try { localStorage.removeItem(`${UI.namespace}:${PENDING}`); } catch { UI.write(PENDING, null); } };
  UI.clearPendingMessage = clearPending;
  UI.carryMessage = (text, file = '', type = 'success', duration = 1200) => {
    if (!UI.write(PENDING, { text, type, duration, file, at: Date.now() })) return UI.message(text, type, duration);
    return null;
  };
  UI.drainCarriedMessage = (options) => {
    const force = Boolean(options && options.force);
    const pending = UI.read(PENDING, null);
    if (!pending || typeof pending.text !== 'string' || !pending.text.trim()) return null;
    if (!Number.isFinite(pending.at) || Date.now() - pending.at > MAX_AGE_MS) { clearPending(); return null; }
    const here = decodeURIComponent(location.pathname);
    // 不是目标页就不许把这条提示吃掉；只有调用方确认"本文档并没有离开"时才允许就地取用。
    if (!force && pending.file && !here.endsWith('/' + pending.file)) return null;
    clearPending();
    return UI.message(pending.text, pending.type || 'success', pending.duration || 1200);
  };
  // 取用时机交给 boot：UI.namespace 要等 app.js 读到交付数据才有值，组件自己加载时读不到同一个键，
  // 所以这里只提供 API，由 app.js 在页面就绪处调用一次（见 src/js/app.js 启动收口）。
})(window.DeliveryUI);
