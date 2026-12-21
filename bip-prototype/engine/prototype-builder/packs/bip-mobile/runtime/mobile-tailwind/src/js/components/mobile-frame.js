/* 移动端 frame 壳逻辑（layouts/mobile-frame.html / layouts/mobile-shell.html）
   顶部导航 + 底部 tabbar + 下拉刷新。两种承载方式：
   1) 页面型 frame（无 [data-shell-stage]）：内容区由 [data-slot-content] 就地渲染；
   2) 应用壳 mobile-shell（有 [data-shell-stage]）：内容区由 iframe 装载，
      点击 [data-shell-tabs] .mt-tab-bar-item 时把 iframe.src 指向 data-tab-page（包内页面）。 */
(function () {
  'use strict';
  const UI = window.MobileUI;

  window.MobileApp = window.MobileApp || {};
  window.MobileApp.start = function () {
    /* 应用壳（mobile-shell）/ 骨架（mobile-frame）/ 任何 data-shell="frame" 文档均适用 */
    const shell = UI.$('.mobile-frame') || UI.$('.mobile-shell') || UI.$('[data-shell="frame"]');
    if (!shell) return;

    const tabsEl = UI.$('[data-shell-tabs]') || UI.$('[data-ui="tab-bar"]') || UI.$('[data-ui="tabs"]');
    const titleEl = UI.$('.mt-navbar-title-text');
    const stage = UI.$('[data-shell-stage]');
    const items = tabsEl ? UI.$$('[data-tab]', tabsEl) : [];
    const returnTo = new URLSearchParams(location.search).get('returnTo');
    let requestStageLeave = proceed => proceed();
    if (returnTo && !UI.$('[data-diagram-return]')) {
      const button=document.createElement('button');button.type='button';button.className='mobile-diagramReturn';button.dataset.diagramReturn='';button.textContent='← 返回流程图';
      button.addEventListener('click',()=>requestStageLeave(()=>{if(window.parent!==window)window.parent.postMessage({type:'delivery:return-to-diagram'},'*');else location.href=new URL(returnTo,location.href).href;}));
      shell.prepend(button);
    }
    const itemOf = key => items.filter(it => it.getAttribute('data-tab') === key)[0] || null;
    const activeKey = () => {
      const active = items.filter(it => it.classList.contains('mt-tab-bar-item-active')
        || it.classList.contains('mt-tabs-tab-active'))[0];
      return active ? active.getAttribute('data-tab') : 'home';
    };

    /* ---------- 应用壳分支：iframe 装载包内页面 ---------- */
    if (stage) {
      let currentKey = activeKey(), guardSupported = stage.hasAttribute('data-shell-guard'), pending = null, sequence = 0;
      const syncPage = (key,title) => {
        const tab=itemOf(key);if(!tab)return;
        items.forEach(item=>{const active=item===tab;item.classList.toggle('mt-tab-bar-item-active',active);item.setAttribute('aria-selected',String(active));});
        const name=title||tab.getAttribute('data-tab-title');
        if(name){stage.setAttribute('title',name);if(titleEl)titleEl.textContent=name;}
        document.body.dataset.activePage=key;
      };
      window.addEventListener('message',event=>{
        if (event.source !== stage.contentWindow) return;
        if (event.data?.type === 'mobile-page-ready') {
          currentKey=event.data.key; guardSupported=stage.hasAttribute('data-shell-guard') && event.data.saveGuard!==false; syncPage(event.data.key,event.data.title);
          if (pending) {
            if (guardSupported) stage.contentWindow.postMessage({type:'mobile-shell-request-leave',requestId:pending.id},'*');
            else { const transition=pending; clearTimeout(pending.timer); pending=null; transition.proceed(); }
          }
        }
        else if (event.data?.type === 'mobile-shell-leave-ack' && pending && event.data.requestId === pending.id) { watchPending(pending.id); }
        else if (event.data?.type === 'mobile-shell-leave-response' && pending && event.data.requestId === pending.id) {
          const transition=pending; clearTimeout(pending.timer); pending=null;
          if (event.data.decision === 'proceed') transition.proceed();
          else syncPage(currentKey);
        }
      });
      const watchPending = id => {
        clearTimeout(pending.timer);
        pending.timer=setTimeout(()=>{if(pending?.id===id){stage.contentWindow.postMessage({type:'mobile-shell-cancel-leave',requestId:id},'*');pending=null;syncPage(currentKey);UI.toast('页面未响应，请稍后重试', 'info');}},5000);
      };
      requestStageLeave = proceed => {
        if (!guardSupported) { proceed(); return; }
        if (pending) { pending.proceed=proceed; return; }
        pending={id:++sequence,proceed};
        watchPending(pending.id);
        stage.contentWindow.postMessage({type:'mobile-shell-request-leave',requestId:pending.id},'*');
      };
      stage.addEventListener('load',()=>{ guardSupported=stage.hasAttribute('data-shell-guard'); stage.contentWindow?.postMessage({type:'mobile-shell-request-page'},'*'); });
      const load = key => {
        const tab = itemOf(key);
        const page = tab ? tab.getAttribute('data-tab-page') : '';
        const name = tab ? tab.getAttribute('data-tab-title') : '';
        if (page) {
          syncPage(currentKey);
          requestStageLeave(() => { guardSupported=false; currentKey=key; stage.setAttribute('src', page); syncPage(key,name); });
        } else if (name) UI.toast(`${name}：演示包未包含该频道页面`);
      };

      UI.on('nav-back', () => UI.toast('返回上一页（示例）'));
      UI.on('scan', () => UI.toast('扫一扫（示例）'));
      UI.on('refresh', () => requestStageLeave(() => {
        guardSupported=false;
        try { stage.contentWindow.location.reload(); }
        catch (error) { stage.setAttribute('src', stage.getAttribute('src')); }
        UI.toast('已刷新', 'success');
      }));

      if (tabsEl) tabsEl.addEventListener('tab-change', e => load(e.detail.key));  /* 1) active 态由 TabBar 组件维护 */
      const requestedPage=new URLSearchParams(location.search).get('deliveryPage');
      load(itemOf(requestedPage)?requestedPage:activeKey());
      return;
    }

    /* ---------- 页面型 frame 分支：行为与扩展前完全一致 ---------- */
    UI.on('nav-back', () => UI.toast('返回上一页（示例）'));
    UI.on('scan', () => UI.toast('扫一扫（示例）'));
    UI.on('refresh', () => UI.toast('已刷新', 'success'));

    const slotRoot = UI.$('[data-slot-content]');
    const PANES = {
      home: { title: '工作台', text: '内容区：由业务页面注入（对应 PC 端 frame 布局的 home 区）' },
      list: { title: '列表', text: '列表页（示例占位，对应 list-card.html）' },
      detail: { title: '详情', text: '详情页（示例占位，对应 detail-edit.html）' },
    };

    const renderPane = key => {
      const pane = PANES[key] || PANES.home;
      slotRoot.innerHTML = `
        <section class="standard-workbench-section">
          <div class="standard-workbench-section__title">${UI.escape(pane.title)}</div>
          <div style="font-size:.26rem;color:var(--mui-color-text-secondary)">${UI.escape(pane.text)}</div>
        </section>`;
      const title = UI.$('.mt-navbar-title-text');
      if (title) title.textContent = pane.title;
    };

    if (tabsEl) tabsEl.addEventListener('tab-change', e => renderPane(e.detail.key));
    const pull = UI.$('[data-ui="pull-to-refresh"]');
    if (pull) pull.addEventListener('refresh', () => {
      UI.toast('已刷新', 'success');
      renderPane(activeKey());
    });

    renderPane('home');
  };
})();
