/* Local reference controls: stable IDs, draft selection and explicit list/tree/table views. */
(function () {
  'use strict';
  const UI=window.MobileUI;
  UI.createReferenceState=function({options=[],reference={},value,multiple=reference.multiple===true,legacy=false}) {
    const kind=reference.kind||'list',nodes=[],byKey=new Map(),roots=[],locked=new Set();
    function visit(items,parent=null,depth=0) {
      if(!Array.isArray(items)||depth>40)throw Error('Invalid reference tree');
      return items.map(raw=>{
        const option=typeof raw==='object'&&raw!==null?raw:{value:raw,label:raw},key=String(option.value??'');
        if(!key||byKey.has(key)||nodes.length>=10000)throw Error('Reference IDs must be unique');
        const node={key,label:String(option.label??option.text??key),option,parent,children:[],depth};
        nodes.push(node);byKey.set(key,node);
        if(option.children!=null){if(kind!=='tree')throw Error('Nested options need a tree reference');node.children=visit(option.children,node,depth+1);}
        return node;
      });
    }
    roots.push(...visit(options));
    if(value==null)value=multiple?[]:'';
    if(multiple?!Array.isArray(value):typeof value!=='string')throw Error('Reference value shape does not match selection mode');
    const initial=multiple?value:value===''?[]:[value];
    if(initial.some(key=>typeof key!=='string'||!legacy&&!byKey.has(key))||new Set(initial).size!==initial.length)throw Error('Reference value contains unknown or duplicate IDs');
    let selected=new Set(initial),half=new Set();
    for(const key of selected)if(byKey.get(key)?.option.disabled)locked.add(key);
    const linked=kind==='tree'&&multiple&&!reference.checkStrictly;
    const cascade=(node,on)=>{if(node.option.disabled)return;on?selected.add(node.key):selected.delete(node.key);node.children.forEach(child=>cascade(child,on));};
    function reconcile() {
      half=new Set();
      if(!linked)return;
      for(const node of [...nodes].reverse()){
        if(node.option.disabled)continue;
        const children=node.children.filter(child=>!child.option.disabled);
        if(!children.length)continue;
        const all=children.every(child=>selected.has(child.key)),some=children.some(child=>selected.has(child.key)||half.has(child.key));
        if(all)selected.add(node.key);else selected.delete(node.key);
        if(some&&!all)half.add(node.key);
      }
      for(const key of locked)selected.add(key);
    }
    if(linked){for(const key of initial)cascade(byKey.get(key),true);reconcile();}
    const canSelect=key=>byKey.has(key)&&!byKey.get(key).option.disabled&&(multiple||!locked.size);
    function keys() {
      if(legacy)return [...selected];
      const strategy=reference.checkedStrategy||'child';
      return nodes.filter(node=>{
        if(locked.has(node.key))return true;
        if(!selected.has(node.key))return false;
        if(!linked||strategy==='all')return true;
        if(strategy==='child')return !node.children.some(child=>!child.option.disabled);
        for(let parent=node.parent;parent;parent=parent.parent){if(parent.option.disabled)break;if(selected.has(parent.key))return false;}
        return true;
      }).map(node=>node.key);
    }
    return {nodes,roots,byKey,canSelect,isChecked:key=>selected.has(key),isHalf:key=>half.has(key),
      toggle(key){if(!canSelect(key))return false;const on=!selected.has(key);if(!multiple){selected=new Set([key]);half.clear();}
        else if(linked){cascade(byKey.get(key),on);reconcile();}else on?selected.add(key):selected.delete(key);return true;},
      clear(){selected=new Set(locked);reconcile();},
      keys,value(){const result=keys();return multiple?result:result[0]||'';},
      metadata(){const result=keys();return {keys:result,labels:result.map(key=>byKey.get(key)?.label??key),data:result.map(key=>byKey.get(key)?.option.data??{}),halfCheckedKeys:[...half]};}
    };
  };
  UI.reference=function(opts) {
    if(opts.disabled||opts.readonly||opts.readOnly)return null;
    const {title,codeLabel='编码',nameLabel='名称',onConfirm,onCancel}=opts;
    const explicit=!!opts.reference,reference=opts.reference||{kind:'list',multiple:opts.multiple===true},kind=reference.kind||'list',multiple=reference.multiple===true;
    const state=UI.createReferenceState({options:opts.options||opts.columns||[],reference,value:opts.value,multiple,legacy:!explicit});
    const cacheKey='reference:'+(document.body.dataset.mobileNamespace||'default')+':'+title;
    const cache=UI.read(cacheKey,{favorites:[],history:[]}),favorites=new Set(cache.favorites),history=cache.history;
    const remember=()=>UI.write(cacheKey,{favorites:[...favorites],history});
    const expanded=new Set(state.nodes.filter(node=>node.children.length).map(node=>node.key));
    const table = kind==='table'||kind==='tree-table';
    let tab='all',keyword='',page=0,category='',showSelected=false;
    const categories=reference.categories||[],parents=new Map(categories.map(item=>[item.value,item.parent]));
    function inCategory(item) {
      if (!category) return true;
      let key=item.option.data?.category;
      for (let depth=0;key && depth<=categories.length;depth++) {
        if(key===category)return true;
        key=parents.get(key);
      }
      return false;
    }
    const pageSize=reference.pageSize||10,tableColumns=reference.columns||[{key:'code',label:codeLabel},{key:'label',label:nameLabel}];
    const node=document.createElement('div');
    node.className='mt-popup mt-reference';node.dataset.referenceKind=kind;node.setAttribute('role','dialog');node.setAttribute('aria-label',title);node.setAttribute('aria-modal','true');
    const icon=(name,viewBox='0 0 1024 1024')=>'<svg fill="currentColor" viewBox="'+viewBox+'" aria-hidden="true"><use href="#icon-'+name+'"></use></svg>';
    const close=()=>UI.Layer.close(node),cancel=()=>{close();onCancel?.();};
    node.onMaskClose=onCancel;
    const tabs=!explicit?'<div class="mt-tabs"><div class="mt-tabs-tab-list" role="tablist" aria-label="参照范围">'+[['all','全部'],['favorites','我的收藏'],['history','常用历史']].map(([key,label])=>'<button type="button" role="tab" class="mt-tabs-tab'+(key==='all'?' mt-tabs-tab-active':'')+'" aria-selected="'+(key==='all')+'" data-reference-tab="'+key+'">'+label+'</button>').join('')+'</div></div>':'';
    node.innerHTML='<div class="mt-popup-body mt-popup-body-position-bottom"><header class="mt-navbar mt-navbar-align-center"><div class="mt-navbar-content"><div class="mt-navbar-left"><button type="button" class="mt-navbar-back" data-reference-close aria-label="关闭">'+icon('reference-shanchu1')+'</button></div><div class="mt-navbar-title"><span class="mt-navbar-title-text">'+UI.escape(title)+'</span></div><div class="mt-navbar-right"></div></div></header>'+tabs+
      '<div class="mt-reference-tools"><div class="mt-search"><div class="mt-search-input-area"><div class="mt-search-left">'+icon('arcsearch')+'</div><form class="mt-search-search-form"><div class="mt-search-input mt-input"><div class="mt-input-wrap-no-tips"><div class="mt-input-content"><input class="mt-input-box" type="search" placeholder="编码/名称" aria-label="编码/名称"></div></div></div></form>'+(!explicit?'<button type="button" class="mt-reference-tool" data-reference-settings aria-label="参照设置">'+icon('reference-shezhi')+'</button>':'')+'</div></div>'+(!explicit?'<button type="button" class="mt-reference-tool" data-reference-filter aria-label="筛选">'+icon('reference-gaojishaixuan_yixuan')+'</button>':'')+'</div>'+
      '<div class="mt-list mt-reference-list" aria-label="'+UI.escape(title)+'"></div>'+((multiple||explicit)?'<footer class="mt-toolbar mt-reference-footer"><button type="button" class="mt-button mt-button-middle mt-button-text" data-reference-clear>清空</button><button type="button" class="mt-button mt-button-middle mt-button-default" data-reference-cancel>取消</button>'+(!multiple&&table?'':'<button type="button" class="mt-button mt-button-middle mt-button-primary" data-reference-confirm>确定</button>')+'</footer>':'')+'</div>';
    const list=node.querySelector('.mt-reference-list');
    if (kind==='tree-table') {
      const layout=document.createElement('div'),tree=document.createElement('nav');
      layout.className='mt-reference-split';tree.setAttribute('role','tree');tree.setAttribute('aria-label','筛选分类');
      list.before(layout);layout.append(tree,list);
      const children=new Map(),openCategories=new Set();
      for(const item of categories){
        const parent=item.parent||'';if(!children.has(parent))children.set(parent,[]);
        children.get(parent).push(item);if(item.parent)openCategories.add(item.parent);
      }
      function categoryButton(key,label,depth,parent){
        const button=document.createElement('button');button.type='button';button.dataset.referenceCategory=key;
        button.setAttribute('role','treeitem');button.setAttribute('aria-level',String(depth));
        button.setAttribute('aria-selected',String(key===category));button.textContent=label;
        button.onclick=()=>{category=key;page=0;showSelected=false;drawCategories();paint();};
        parent.append(button);
      }
      function drawCategories(){
        tree.replaceChildren();categoryButton('','全部分类',1,tree);
        function branch(key,parent,depth){
          for(const item of children.get(key)||[]){
            const group=document.createElement('div');group.className='mt-reference-category';
            if(children.has(item.value)){
              const toggle=document.createElement('button');toggle.type='button';toggle.dataset.referenceBranch=item.value;
              toggle.setAttribute('aria-expanded',String(openCategories.has(item.value)));toggle.setAttribute('aria-label',(openCategories.has(item.value)?'收起':'展开')+item.label);
              toggle.textContent=openCategories.has(item.value)?'▾':'▸';group.append(toggle);
              toggle.onclick=()=>{openCategories.has(item.value)?openCategories.delete(item.value):openCategories.add(item.value);drawCategories();};
            }
            categoryButton(item.value,item.label,depth,group);parent.append(group);
            if(openCategories.has(item.value)){
              const nested=document.createElement('div');nested.setAttribute('role','group');parent.append(nested);
              branch(item.value,nested,depth+1);
            }
          }
        }
        branch('',tree,1);
      }
      drawCategories();
    }
    const manage=table&&multiple ? document.createElement('button') : null;
    let selectAll;
    if(manage){
      manage.type='button';manage.dataset.referenceSelected='';(list.closest('.mt-reference-split')||list).before(manage);
      selectAll=document.createElement('button');selectAll.type='button';selectAll.dataset.referenceAll='';
      manage.after(selectAll);
      manage.addEventListener('click',()=>{showSelected=!showSelected;page=0;paint();});
      selectAll.addEventListener('click',()=>{
        const rows=state.nodes.filter(item=>matches(item)&&inCategory(item)&&state.canSelect(item.key));
        const next=!rows.every(item=>state.isChecked(item.key));
        for(const item of rows)if(state.isChecked(item.key)!==next)state.toggle(item.key);
        paint();
      });
    }
    if(!multiple&&state.keys().some(key=>state.byKey.get(key)?.option.disabled)){const notice=document.createElement('p');notice.className='mobile-field-source-hint';notice.setAttribute('role','status');notice.textContent='原有禁选项已锁定，不能替换或清空';list.before(notice);}
    const cell=(item,key)=>key==='value'?item.key:key==='label'||key==='text'?item.label:own(item.option.data||{},key)?item.option.data[key]:item.option[key]??'—';
    function own(object,key){return Object.prototype.hasOwnProperty.call(object,key);}
    const matches=item=>(tab!=='favorites'||favorites.has(item.key))&&(tab!=='history'||history.includes(item.key))&&[item.label,item.key,item.option.code,item.option.alias,...(table?tableColumns.map(column=>cell(item,column.key)):[])].some(value=>String(value??'').toLowerCase().includes(keyword.toLowerCase()));
    const check=item=>'<span class="mt-reference-check'+(state.isChecked(item.key)?' is-selected':'')+'">'+(state.isHalf(item.key)?'<span class="mt-reference-half" aria-hidden="true">−</span>':icon(state.isChecked(item.key)?'arccheckmark-circle':'reference-fuxuankuang'))+'</span>';
    const fields=item=>'<span class="mt-reference-fields"><strong>'+UI.escape(item.option.alias||item.label)+'</strong>'+(item.option.code?'<span>'+UI.escape(codeLabel)+'：'+UI.escape(item.option.code)+'</span><span>'+UI.escape(nameLabel)+'：'+UI.escape(item.label)+'</span>':'')+'</span>';
    function choice(item,role='option') {
      return '<button type="button" class="mt-reference-choice" role="'+role+'" '+(role==='checkbox'?'aria-checked="'+(state.isHalf(item.key)?'mixed':state.isChecked(item.key))+'"':'aria-selected="'+state.isChecked(item.key)+'"')+' data-reference-value="'+UI.escape(item.key)+'" aria-disabled="'+!state.canSelect(item.key)+'"'+(!state.canSelect(item.key)?' disabled':'')+'>'+check(item)+fields(item)+'</button>';
    }
    function paint(){
      list.removeAttribute('role');list.removeAttribute('aria-multiselectable');
      if(kind==='tree'){
        const visible=new Set();state.nodes.filter(matches).forEach(item=>{for(let cursor=item;cursor;cursor=cursor.parent)visible.add(cursor.key);});
        const branch=items=>items.filter(item=>visible.has(item.key)).map(item=>{
          const open=keyword?true:expanded.has(item.key),hasChildren=item.children.length>0;
          return '<li role="treeitem" aria-selected="'+state.isChecked(item.key)+'"'+(multiple?' aria-checked="'+(state.isHalf(item.key)?'mixed':state.isChecked(item.key))+'"':'')+(hasChildren?' aria-expanded="'+open+'"':'')+' aria-disabled="'+!state.canSelect(item.key)+'" data-reference-node="'+UI.escape(item.key)+'"><div class="mt-reference-tree-row" style="--reference-depth:'+item.depth+'">'+(hasChildren?'<button type="button" class="mt-reference-expand" data-reference-expand="'+UI.escape(item.key)+'" aria-label="'+(open?'收起':'展开')+' '+UI.escape(item.label)+'">'+(open?'▾':'▸')+'</button>':'<span class="mt-reference-expand"></span>')+choice(item,multiple?'checkbox':'option')+'</div>'+(hasChildren&&open?'<ul role="group">'+branch(item.children)+'</ul>':'')+'</li>';
        }).join('');
        list.innerHTML=visible.size?'<ul class="mt-reference-tree" role="tree" aria-label="'+UI.escape(title)+'"'+(multiple?' aria-multiselectable="true"':'')+'>'+branch(state.roots)+'</ul>':'<div class="mt-empty-description">暂无数据</div>';
      }else if(table){
        const filtered=state.nodes.filter(item=>inCategory(item)&&matches(item));
        if(manage){
          manage.textContent=showSelected?'返回候选':'已选（'+state.keys().length+'）';
          manage.setAttribute('aria-pressed',String(showSelected));
          const available=filtered.filter(item=>state.canSelect(item.key));
          selectAll.hidden=showSelected;selectAll.disabled=!available.length;
          selectAll.textContent=available.length&&available.every(item=>state.isChecked(item.key))?'取消全选':'全选';
        }
        const rows=showSelected?state.nodes.filter(item=>state.isChecked(item.key)):filtered,pages=Math.max(1,Math.ceil(rows.length/pageSize));page=Math.min(page,pages-1);
        list.innerHTML='<div class="mt-reference-table-scroll"><table class="mt-reference-table"><caption>'+UI.escape(title)+'</caption><thead><tr><th scope="col">选择</th>'+tableColumns.map(column=>'<th scope="col"'+(column.width?' style="min-width:'+column.width+'px"':'')+'>'+UI.escape(column.label)+'</th>').join('')+'<th scope="col">详情</th></tr></thead><tbody>'+rows.slice(page*pageSize,(page+1)*pageSize).map(item=>'<tr data-reference-row-key="'+UI.escape(item.key)+'" aria-selected="'+state.isChecked(item.key)+'"><td><button type="button" class="mt-reference-choice" role="'+(multiple?'checkbox':'radio')+'" aria-checked="'+state.isChecked(item.key)+'" aria-label="'+UI.escape(item.label+' '+item.key)+'" data-reference-value="'+UI.escape(item.key)+'" aria-disabled="'+!state.canSelect(item.key)+'"'+(!state.canSelect(item.key)?' disabled':'')+'>'+check(item)+'</button></td>'+tableColumns.map(column=>'<td>'+UI.escape(cell(item,column.key))+'</td>').join('')+'<td><button type="button" data-reference-inspect="'+UI.escape(item.key)+'" aria-label="查看 '+UI.escape(item.label+' '+item.key)+' 详情">详情</button>'+(showSelected?'<button type="button" data-reference-remove="'+UI.escape(item.key)+'" aria-label="移除 '+UI.escape(item.label+' '+item.key)+'"'+(!state.canSelect(item.key)?' disabled':'')+'>移除</button>':'')+'</td></tr>').join('')+'</tbody></table></div>'+(rows.length?'':'<div class="mt-empty-description">暂无数据</div>')+'<nav class="mt-reference-pages" aria-label="参照分页"><button type="button" data-reference-page="-1"'+(!page?' disabled':'')+'>上一页</button><span>'+(page+1)+' / '+pages+' · '+rows.length+' 项</span><button type="button" data-reference-page="1"'+(page+1>=pages?' disabled':'')+'>下一页</button></nav>';
      }else{
        list.setAttribute('role','listbox');if(multiple)list.setAttribute('aria-multiselectable','true');
        const rows=state.nodes.filter(matches);
        list.innerHTML=rows.length?rows.map(item=>'<div class="mt-list-item mt-reference-row">'+choice(item)+(!explicit?'<div class="mt-reference-row-tools"><button type="button" class="mt-reference-tool'+(favorites.has(item.key)?' is-favorite':'')+'" data-reference-favorite="'+UI.escape(item.key)+'" aria-label="'+(favorites.has(item.key)?'取消收藏':'收藏')+' '+UI.escape(item.label)+'">'+icon('reference-weixuanzhong-quan')+'</button><button type="button" class="mt-reference-tool" data-reference-more="'+UI.escape(item.key)+'" aria-label="更多 '+UI.escape(item.label)+'">'+icon('reference-gengduo1')+'</button></div>':'')+'</div>').join(''):'<div class="mt-empty"><div class="mt-empty-description">暂无数据</div></div>';
      }
      UI.inlineIcons(list);
    }
    let committed=false;
    const confirm=()=>{if(committed)return;committed=true;const meta=state.metadata();for(const key of meta.keys)if(!history.includes(key))history.push(key);remember();close();onConfirm?.(state.value(),meta);};
    node.querySelector('[data-reference-close]').addEventListener('click',cancel);
    node.querySelector('form').addEventListener('submit',event=>event.preventDefault());
    node.querySelector('input').addEventListener('input',event=>{keyword=event.target.value;page=0;paint();});
    node.addEventListener('click',event=>{
      const tabButton=event.target.closest('[data-reference-tab]');
      if(tabButton){tab=tabButton.dataset.referenceTab;node.querySelectorAll('[data-reference-tab]').forEach(button=>{const active=button===tabButton;button.classList.toggle('mt-tabs-tab-active',active);button.setAttribute('aria-selected',String(active));});paint();return;}
      const favorite=event.target.closest('[data-reference-favorite]');
      if(favorite){const key=favorite.dataset.referenceFavorite;favorites.has(key)?favorites.delete(key):favorites.add(key);remember();paint();return;}
      const expand=event.target.closest('[data-reference-expand]');
      if(expand){const key=expand.dataset.referenceExpand;expanded.has(key)?expanded.delete(key):expanded.add(key);paint();return;}
      const paging=event.target.closest('[data-reference-page]');
      if(paging&&!paging.disabled){page+=Number(paging.dataset.referencePage);paint();return;}
      const remove=event.target.closest('[data-reference-remove]');
      if(remove){if(state.isChecked(remove.dataset.referenceRemove)&&state.toggle(remove.dataset.referenceRemove))paint();return;}
      const inspect=event.target.closest('[data-reference-inspect]');
      if(inspect){
        const item=state.byKey.get(inspect.dataset.referenceInspect),details=document.createElement('dl');
        for(const column of tableColumns){
          const term=document.createElement('dt'),value=document.createElement('dd');
          term.textContent=column.label;value.textContent=String(cell(item,column.key));details.append(term,value);
        }
        UI.dialog({title:item.label,contentNode:details,actions:[{text:'关闭'}]});return;
      }
      const choice=event.target.closest('[data-reference-value]');
      if(choice){if(state.toggle(choice.dataset.referenceValue)){if(!multiple&&(!explicit||table))confirm();else paint();}return;}
      const row=event.target.closest('[data-reference-row-key]');
      if(row&&state.toggle(row.dataset.referenceRowKey)){if(multiple)paint();else confirm();return;}
      const more=event.target.closest('[data-reference-more]');
      if(more){UI.emit(node,'reference-more',{value:more.dataset.referenceMore});UI.toast('此操作需接入参照业务','info');}
    });
    node.querySelector('[data-reference-settings]')?.addEventListener('click',()=>{UI.emit(node,'reference-settings',{title});UI.toast('参照设置由业务层接入','info');});
    node.querySelector('[data-reference-filter]')?.addEventListener('click',()=>{node.querySelector('input').focus();UI.toast('可按编码或名称筛选','info');});
    const clear=node.querySelector('[data-reference-clear]');
    if(clear){
      clear.disabled=!multiple&&state.keys().some(key=>!state.canSelect(key));
      clear.addEventListener('click',()=>{state.clear();if(table&&!multiple)confirm();else paint();});
    }
    node.querySelector('[data-reference-cancel]')?.addEventListener('click',cancel);
    node.querySelector('[data-reference-confirm]')?.addEventListener('click',confirm);
    node.addEventListener('keydown',event=>{if(event.key==='Escape')cancel();});
    paint();UI.Layer.push(node);return {node,close:cancel};
  };
})();
