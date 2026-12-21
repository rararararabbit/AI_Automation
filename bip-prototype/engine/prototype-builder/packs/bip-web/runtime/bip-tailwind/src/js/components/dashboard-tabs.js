(function(){
  'use strict';
  const React=window.React,ReactDOM=window.ReactDOM,TN=window.TinperNext;
  if(!React||!ReactDOM||!TN?.Tabs||!TN.Tabs.TabPane)throw new Error('Tinper Tabs runtime is unavailable');
  const e=React.createElement,Tabs=TN.Tabs,TabPane=Tabs.TabPane;

  window.DashboardTabs={mount({mountNode,initialView,onChange,hideNavigation=false}){
    if(!mountNode)throw new Error('Dashboard tabs mount node is missing');
    const views=[...mountNode.children].filter(node=>node.hasAttribute('data-dashboard-tab-seed')).map(node=>({
      key:node.getAttribute('data-dashboard-tab-seed'),
      label:node.getAttribute('data-tab-label')||'',
      html:node.innerHTML
    }));
    if(!views.length)throw new Error('Dashboard tabs require at least one view');
    const first=views.some(view=>view.key===initialView)?initialView:views[0].key;
    let active=first,setActive=null,readyResolve;
    const ready=new Promise(resolve=>{readyResolve=resolve;});
    const controller={
      ready,
      getActiveKey:()=>active,
      setActiveKey:key=>{if(views.some(view=>view.key===key))setActive?.(key);}
    };

    function DashboardTabView(){
      const [selected,setSelected]=React.useState(first);
      active=selected;setActive=setSelected;
      React.useEffect(()=>readyResolve(controller),[]);
      const className='db-tinper-tabs'+(hideNavigation||views.length<2?' db-tinper-tabs-single':'');
      return e(TN.ConfigProvider,{locale:'zh-cn'},e(Tabs,{
        className,type:'fade',tabPosition:'bottom',activeKey:selected,
        'aria-label':'看板页面',animated:false,
        onChange:key=>{active=key;setSelected(key);onChange?.(key);}
      },views.map(view=>e(TabPane,{key:view.key,tab:view.label,forceRender:true},e('div',{
        className:'db-grid','data-db-view':view.key,
        dangerouslySetInnerHTML:{__html:view.html}
      })))));
    }

    const root=ReactDOM.createRoot(mountNode);
    mountNode.replaceChildren();
    root.render(e(DashboardTabView));
    return controller;
  }};
})();
