(function (UI) {
  const e = UI.escape;
  // Formal standard-list sums use decimal coefficients, not binary additions.
  // A finite Number is first read as its stored decimal text; exact strings do
  // not pass through Number. Unknown/invalid cells remain distinguishable from 0.
  function productionColumnSum(rows,column){
    const values=rows.map(row=>row[column.key]).filter(value=>!UI.isEmptyValue(value));
    if(rows.length&&!values.length)return '空';
    try{
      const parts=values.map(value=>{
        if(typeof value!=='string'&&(typeof value!=='number'||!Number.isFinite(value)))throw new TypeError('非数值');
        const text=String(value).trim();
        const match=/^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:e([+-]?\d+))?$/i.exec(text);
        if(!match)throw new TypeError('非十进制数值');
        const integer=match[2]||'0',fraction=match[3]??match[4]??'',exponent=Number(match[5]||0);
        // Bound untrusted exponents before allocating powers or padded strings.
        if(integer.length+fraction.length>1000||!Number.isInteger(exponent)||Math.abs(exponent)>1000)throw new RangeError('数值过长');
        let scale=fraction.length-exponent,coefficient=BigInt(integer+fraction)*(match[1]==='-'?-1n:1n);
        if(scale<0){coefficient*=10n**BigInt(-scale);scale=0;}
        return {coefficient,scale};
      });
      const inputScale=parts.reduce((scale,part)=>Math.max(scale,part.scale),0);
      let total=parts.reduce((sum,part)=>sum+part.coefficient*10n**BigInt(inputScale-part.scale),0n);
      const percentage=column.percentage;
      if(percentage?.storage==='ratio')total*=100n;
      const declared=percentage?percentage.decimals??2:column.precision??(column.type==='money'?column.scale??2:undefined);
      const scale=declared??inputScale;
      if(!Number.isInteger(scale)||scale<0||(declared!=null&&scale>12))throw new RangeError('精度无效');
      const negative=total<0n;let absolute=negative?-total:total;
      if(inputScale>scale){const divisor=10n**BigInt(inputScale-scale);absolute=(absolute+divisor/2n)/divisor;}
      else absolute*=10n**BigInt(scale-inputScale);
      const digits=absolute.toString().padStart(scale+1,'0');
      let integer=scale?digits.slice(0,-scale):digits,fraction=scale?digits.slice(-scale):'';
      const money=column.type==='money'&&!percentage;
      if(money)integer=integer.replace(/\B(?=(\d{3})+(?!\d))/g,',');
      else fraction=fraction.replace(/0+$/,'');
      return (negative&&absolute!==0n?'-':'')+integer+(fraction?'.'+fraction:'')+(percentage?'%':'');
    }catch{return '—';}
  }
  // The generic datatable calls this hook with an HTML-escaped display value.
  // Its enabled tone is scoped to table cells so unrelated yd-tag styles survive.
  UI.declaredStatusTone = (column, raw, display, standard = false) => {
    if (display === '已启用') return standard ? 'success' : 'enabled';
    if (display === '已停用') return 'invalid';
    const colors = column.statusColors;
    if (colors) {
      if (Object.hasOwn(colors, raw)) return colors[raw];
      const label = standard ? display : Object.keys(colors).find(key => e(key) === display);
      if (label != null && Object.hasOwn(colors, label)) return colors[label];
    }
    if ((standard ? raw : e(raw)) !== display) return 'info';
    if (standard) {
      if (['待发货','待确认','草稿'].includes(raw)) return 'warning';
      if (['完成','已完成','冻结完成','有效','生效','已生效','内部','内部可见'].includes(raw)) return 'success';
      if (['审批中','执行中'].includes(raw)) return 'blue';
    } else {
      if (['完成','已完成','冻结完成','通过','已通过','审核通过','审批通过','启用'].includes(raw)) return 'success';
      if (['待发货','待确认','待执行','待审核','待审批','待处理','提醒'].includes(raw)) return 'warning';
      if (['停用','拒绝','已拒绝','审核拒绝','审批拒绝'].includes(raw)) return 'danger';
    }
    return 'info';
  };
  // The published StandardList template fixes these native columns at 40/56px.
  // Keep the rendered table, frozen offsets and column-resize layer on one value.
  const STANDARD_LIST_SEQUENCE_WIDTH = 56;
  UI.standardListSequenceWidth = STANDARD_LIST_SEQUENCE_WIDTH;
  const icon = name => name==='sort' ? `<span class="bip-sort-arrows"><i class="bip-glyph">&#xe638;</i><i class="bip-glyph">&#xe639;</i></span>` : UI.iconGlyphs[name] ? `<span class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs[name]};</span>` : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="#icon-${name}"></use></svg>`;
  function initToolbarOverflow(toolbar){
    const actions=toolbar.querySelector(':scope > .bip-toolbar-actions'),business=actions?.querySelector(':scope > .bip-toolbar-business');
    if(!business||business.querySelector('.bip-list-toolbar-overflow'))return;
    const more=document.createElement('div');more.className='bip-dropdown bip-list-toolbar-overflow';more.dataset.ui='dropdown';more.hidden=true;
    more.innerHTML=`<button type="button" class="bip-button" data-action="dropdown" aria-label="更多列表操作" aria-expanded="false" aria-controls="list-toolbar-more">更多<span class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs['chevron-down']};</span></button><div popover="auto" id="list-toolbar-more" data-menu class="bip-menu bip-list-toolbar-overflow-menu"></div>`;
    business.append(more);UI.mount(more);
    const panel=more.querySelector(':scope > [data-menu]');
    const entries=[...business.children].filter(node=>node!==more).flatMap(node=>node.matches('.bip-button-group')?[...node.children]:[node]).map(node=>({node,parent:node.parentNode,next:node.nextSibling}));
    const create=entries.find(({node})=>node.matches('.bip-create-split'));
    const createAction=create?.node.querySelector(':scope > button')?.cloneNode(true);
    if(createAction){createAction.className='bip-button';createAction.removeAttribute('data-page-node-id');}
    const stash=document.createDocumentFragment();
    const restore=()=>{
      if(panel.matches(':popover-open'))panel.hidePopover();createAction?.remove();
      for(const {node,parent,next} of [...entries].reverse()){
        if(node.parentNode!==parent)parent.insertBefore(node,next?.parentNode===parent?next:null);
        node.querySelector(':scope > .bip-dropdown > [data-submenu-trigger]')?.removeAttribute('data-submenu-trigger');
      }
    };
    const overflow=()=>{
      const visible=[...business.children].filter(node=>!node.hidden&&getComputedStyle(node).display!=='none');
      const gap=parseFloat(getComputedStyle(business).columnGap)||0;
      const needed=visible.reduce((width,node)=>width+node.getBoundingClientRect().width,Math.max(0,visible.length-1)*gap);
      return needed>business.clientWidth+1||toolbar.scrollWidth>toolbar.clientWidth+1||actions.scrollWidth>actions.clientWidth+1;
    };
    const reflow=()=>{
      restore();more.hidden=true;if(!overflow())return;
      more.hidden=false;
      for(const {node} of [...entries].reverse()){
        if(!overflow())break;
        if(node===create?.node&&createAction){node.querySelector('[data-menu]:popover-open')?.hidePopover();stash.append(node);panel.append(createAction);}
        else{node.querySelector(':scope > .bip-dropdown > [data-action="dropdown"]')?.setAttribute('data-submenu-trigger','');panel.append(node);}
      }
      for(const {node} of entries){if(node===create?.node&&createAction?.parentNode===panel)panel.append(createAction);else if(node.parentNode===panel)panel.append(node);}
    };
    let queued=false;const schedule=()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;reflow();});};
    let width=toolbar.clientWidth;new ResizeObserver(()=>{if(toolbar.clientWidth!==width){width=toolbar.clientWidth;schedule();}}).observe(toolbar);
    document.fonts.ready.then(schedule);schedule();
  }
  function initApiToolbarOverflow(toolbar){
    const utility=toolbar.querySelector(':scope > [aria-label="刷新列表"]');
    if(toolbar.querySelector(':scope > .bip-list-toolbar-overflow'))return;
    const more=document.createElement('div');more.className='bip-dropdown bip-list-toolbar-overflow';more.dataset.ui='dropdown';more.hidden=true;
    more.innerHTML=`<button type="button" class="bip-button" data-action="dropdown" aria-label="更多列表操作" aria-expanded="false" aria-controls="list-toolbar-more">更多<span class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs['chevron-down']};</span></button><div popover="auto" id="list-toolbar-more" data-menu class="bip-menu bip-list-toolbar-overflow-menu"></div>`;
    toolbar.insertBefore(more,utility);UI.mount(more);
    const panel=more.querySelector(':scope > [data-menu]');
    const entries=[...toolbar.children].filter(node=>node!==more&&node!==utility).flatMap(node=>node.matches('.bip-button-group')?[...node.children]:[node]).map(node=>({node,parent:node.parentNode,next:node.nextSibling}));
    const restore=()=>{
      if(panel.matches(':popover-open'))panel.hidePopover();
      for(const {node,parent,next} of [...entries].reverse()){
        if(node.parentNode!==parent)parent.insertBefore(node,next?.parentNode===parent?next:null);
        node.querySelector(':scope > .bip-dropdown > [data-submenu-trigger]')?.removeAttribute('data-submenu-trigger');
      }
    };
    const overflow=()=>toolbar.clientWidth<560||toolbar.scrollWidth>toolbar.clientWidth+1;
    const reflow=()=>{
      restore();more.hidden=true;if(!overflow())return;
      more.hidden=false;
      for(const {node} of [...entries].reverse()){
        if(!overflow())break;
        node.querySelector(':scope > .bip-dropdown > [data-action="dropdown"]')?.setAttribute('data-submenu-trigger','');panel.append(node);
      }
      for(const {node} of entries)if(node.parentNode===panel)panel.append(node);
    };
    let queued=false;const schedule=()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;reflow();});};
    let width=toolbar.clientWidth;new ResizeObserver(()=>{if(toolbar.clientWidth!==width){width=toolbar.clientWidth;schedule();}}).observe(toolbar);
    document.fonts.ready.then(schedule);schedule();
  }
  UI.register('api-toolbar',initApiToolbarOverflow);
  UI.register('source-toolbar',toolbar=>{
    initToolbarOverflow(toolbar);
    const root=document.querySelector('[data-search-region]');
    root?.querySelectorAll('.bip-query-options').forEach((options,index)=>{
      const labels=[...options.querySelectorAll('label')];
      let dropdown=options.querySelector('.bip-dropdown'),menu=dropdown?.querySelector('[data-menu]');
      const overflowMenu=()=>{
        if(menu)return menu;
        const key=labels[0]?.querySelector('input[name]')?.name,field=(UI.model.queryFields||[]).find(field=>field.key===key),id=`query-options-${UI.model.key}-${index}`;
        dropdown=document.createElement('div');dropdown.className='bip-dropdown';dropdown.dataset.ui='dropdown';
        dropdown.innerHTML=`<button type="button" class="bip-button bip-icon bip-status-more" data-action="dropdown" aria-label="更多${e(field?.label||'查询选项')}" aria-expanded="false" aria-controls="${e(id)}">${icon('chevron-down')}</button><div popover="auto" id="${e(id)}" data-menu class="bip-menu"></div>`;
        options.append(dropdown);menu=dropdown.querySelector('[data-menu]');UI.mount(dropdown);return menu;
      };
      const arrange=()=>{
        labels.forEach(label=>options.insertBefore(label,dropdown));let used=0,count=labels.length;
        for(let i=0;i<labels.length;i++){const width=labels[i].offsetWidth+(i?4:0);if(used+width+(i<labels.length-1?32:0)>options.clientWidth){count=i;break;}used+=width;}
        if(count<labels.length){const target=overflowMenu();labels.slice(count).forEach(label=>target.append(label));}
        options.dataset.overflow=String(count<labels.length);
      };
      const observer=new ResizeObserver(arrange);observer.observe(options);document.fonts.ready.then(arrange);arrange();
    });
    UI.renderSchemes();
  });
  function mountSourceColumnResize(table,columns,selectable,sequence,definition,operationWidth,sequenceWidth){
    const root=table.root,scroll=root.querySelector('[data-table-scroll]'),summary=root.querySelector('[data-table-summary]');
    const offset=Number(selectable)+Number(sequence);
    root.sourceResizeContext={columns,selectable,sequence,definition,operationWidth,sequenceWidth};
    scroll.querySelectorAll('thead th').forEach((header,index)=>{
      const column=columns[index-offset];if(!column)return;
      const grip=document.createElement('span');grip.className='bip-column-resize-grip';grip.dataset.columnResize=column.key;grip.setAttribute('aria-label',`拖动调整${column.label}列宽`);header.append(grip);
    });
    if(root.dataset.sourceResizeBound)return;root.dataset.sourceResizeBound='true';
    let active=null;
    const move=event=>{
      if(!active)return;
      const width=Math.max(active.minimum,active.width+event.clientX-active.x);
      active.column.width=width;active.column.resized=true;
      for(const region of [scroll,summary]){
        const col=region.querySelector(`colgroup col:nth-child(${active.index})`);if(col)col.style.width=UI.model.businessProduction&&UI.model.kind==='tree-list'&&active.column===root.sourceResizeContext.columns.at(-1)?'':`${width}px`;
      }
      const {columns,selectable,sequence,definition,operationWidth,sequenceWidth}=root.sourceResizeContext;
      const total=(selectable?40:0)+(sequence?sequenceWidth:0)+columns.reduce((sum,column)=>sum+Number(column.width||0),0)+operationWidth;
      for(const region of [scroll,summary])region.querySelector('table').style.minWidth=`${Math.max(Number(definition.scrollWidth)||0,region.clientWidth||0,total)}px`;
      event.preventDefault();
    };
    const up=()=>{
      if(!active)return;active=null;root.style.userSelect='';
      document.removeEventListener('pointermove',move);document.removeEventListener('pointerup',up);document.removeEventListener('pointercancel',up);
      table.render();
    };
    root.addEventListener('pointerdown',event=>{
      const grip=event.target.closest('[data-column-resize]');if(!grip||!root.contains(grip)||event.button!=null&&event.button!==0)return;
      const visible=table.columns.filter(column=>column.visible!==false&&UI.detailColumnVisible(column)),index=visible.findIndex(column=>column.key===grip.dataset.columnResize);
      if(index<0)return;
      const {selectable,sequence,definition}=root.sourceResizeContext;
      active={column:visible[index],index:index+Number(selectable)+Number(sequence)+1,width:grip.closest('th').getBoundingClientRect().width||Number(visible[index].width),x:event.clientX,minimum:Number(visible[index].minWidth||definition.minColumnWidth||80)};
      root.style.userSelect='none';document.addEventListener('pointermove',move);document.addEventListener('pointerup',up);document.addEventListener('pointercancel',up);event.preventDefault();
    });
  }
  UI.renderStandardTable = (table,{preserveSelectionWidth=false}={}) => {
    const referenceIndexes=new Map();
    const root = table.root;
    const nativeList=(UI.model.templateKey||UI.model.key)==='StandardListTinperTemplate';
    const nativeDetail=(UI.model.templateKey||UI.model.key)==='DetailPageTinperTemplate';
    if(nativeList&&!preserveSelectionWidth)table.nativeSelectionWidth=undefined;
    const selectionWidth=nativeList?(table.nativeSelectionWidth??40):40;
    const detail=(UI.model.sourceDetail||UI.model.sourceTables)&&!(UI.model.businessProduction&&UI.model.kind==='tree-list'),definition=UI.model.tables[root.id],editable=detail && UI.editing;
    const selectable=definition.selectable!==false,sequence=definition.sequence!==false;
    const numeric=c=>c.type==='money'||c.type==='number'||c.type==='percent'||c.align==='right'||/(金额|单价|税费|税额|数量|税率|占比|百分比|比例)/.test(c.label||'');
    const selectionRows=UI.tableScopeRows(table).filter(row=>table.selected.has(row.id));
    if(!selectionRows.length)table.onlySelected=false;
    const nativeState=UI.nativeListData?.(table);
    const filtered = nativeState?nativeState.outerRows:UI.filterRows(UI.tableScopeRows(table), table.filters).filter(row => !table.onlySelected || table.selected.has(row.id));
    const ordered = UI.sortRows(filtered, table.sort);
    const paged = nativeState?{current:table.page,rows:nativeState.visible,totalPages:nativeState.totalPages}:(detail && definition.pagination===false)||((UI.model.sourceApi||UI.model.sourceTreeList) && table.onlySelected) ? {current:1,rows:ordered,totalPages:1} : UI.page(ordered, table.page, table.size); table.page = paged.current; table.visible = paged.rows;
    const sequenceWidth=STANDARD_LIST_SEQUENCE_WIDTH;
    root.style.setProperty('--bip-fixed-select-width',`${selectable?selectionWidth:0}px`);
    root.style.setProperty('--bip-fixed-sequence-width',`${sequence?sequenceWidth:0}px`);
    let columns = table.columns.filter(column => column.visible !== false && UI.detailColumnVisible(column));
    if(nativeList)columns=[...columns.filter(c=>c.fixed===true||c.fixed==='left'),...columns.filter(c=>!c.fixed),...columns.filter(c=>c.fixed==='right')];
    const rowLabel = row => UI.model.businessProduction ? UI.recordLabel(row, {table, fields: columns}) : row.id;
    const fixedAttrs=c=>nativeList?`data-column-key="${e(c.key)}"${c.fixed?' class="bip-native-fixed" data-fixed="'+(c.fixed==='right'?'right':'left')+'"':''}`:table.locked===c.key?'data-locked="true"':'';
    const prefixAttrs=kind=>nativeList||nativeDetail?`class="bip-native-fixed" data-fixed="left" data-column-key="_${kind}"${nativeDetail?` style="left:${kind==='sequence'&&selectable?selectionWidth:0}px"`:''}`:'';
    const productionTree = UI.model.businessProduction && UI.model.kind === 'tree-list';
    if(productionTree)root.dataset.businessProduction='true';
    const rowActions = row => {
      const id=e(row.id), label=e(UI.model.businessProduction ? rowLabel(row) : row.billNo || row.code || row.name || row.id);
      const actions=Array.isArray(definition.rowActions)?[...definition.rowActions]:[];
      // A row only offers the transitions its own status can take, so the state
      // machine never produces a command that would be refused for that record.
      const moves=(UI.model.lifecycle?.transitions||[]).map((move,index)=>({move,index})).filter(({move})=>move.from.map(String).includes(String(row?.[UI.model.lifecycle.statusField]??'')));
      actions.push(...moves.map(({move,index})=>({key:`transition-${index}`,text:move.label})));
      const handlers={edit:'record-edit',copy:'record-copy',detail:'record-open',trace:'source-row-trace',delete:'source-row-delete'};
      const buttons=(items,menu)=>items.map(item=>{const transition=/^transition-(\d+)$/.exec(item.key);const name=transition?'record-transition':handlers[item.key];const extra=transition?` data-transition="${transition[1]}"`:'';return `<button type="button" ${menu?'role="menuitem"':'class="bip-row-link"'} data-action="${name}" data-row-action="${e(item.key)}" data-id="${id}" data-label="${label}"${extra} aria-label="${e(item.text)} ${label}">${e(item.text)}</button>`;}).join('');
      const effective=UI.orderedRowActions(actions);
      if(!effective.length)return '';
      const {inline,menu}=UI.rowActionLayout(effective,productionTree?'text':false);
      return `<span class="bip-row-actions"${productionTree?' data-row-action-style="text"':''}>${buttons(inline,false)}${menu.length?`<span data-ui="dropdown" class="bip-dropdown bip-row-more"><button type="button" class="bip-row-more-trigger" data-action="dropdown" aria-label="更多操作 ${label}" aria-expanded="false" aria-controls="row-actions-${id}">更多<span class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs['chevron-down']};</span></button><span popover="auto" id="row-actions-${id}" data-menu class="bip-menu bip-row-action-menu" role="menu">${buttons(menu,true)}</span></span>`:''}</span>`;
    };
    const standardList = (nativeList || Array.isArray(definition.rowActions) || productionTree) && !detail;
    // Formal native lists keep their existing persistent text presentation.
    // Tree production lists use the same count and width rules.
    const textNativeActions=nativeList&&UI.orderedRowActions(definition.rowActions).length>0;
    const operationMode=textNativeActions||productionTree?'text':'folded';
    const operationHTML=new Map((table.visible.length?table.visible:[{id:''}]).map(row=>[row.id,nativeList?UI.nativeRowActionsHTML(table,row,textNativeActions?'text':true):rowActions(row)]));
    const operationColumn=standardList&&[...operationHTML.values()].some(Boolean);
    const operationMetrics=operationColumn?UI.rowActionColumnMetrics(table,[...operationHTML.values()]):{width:0,minWidth:0};
    const operationWidth=operationMetrics.width;
    table.nativeOperationColumn=operationColumn?{key:'_operation',width:operationWidth,minWidth:operationMetrics.minWidth,fixed:'right'}:null;
    root.style.setProperty('--bip-operation-width',operationWidth+'px');
    const reserveSettings=(nativeList||detail)&&UI.model.businessProduction&&!operationColumn, settingsWidth=reserveSettings?40:0;
    if(detail)root.style.setProperty('--detail-table-width',`${Math.max(definition.scrollWidth||0,(selectable?40:0)+(sequence?sequenceWidth:0)+settingsWidth+columns.reduce((sum,c)=>sum+c.width,0))}px`);
    let tableWidth = definition.scrollWidth ? ` style="min-width:${definition.scrollWidth}px"` : '';
    const renderedWidths=new Map(columns.map(c=>[c.key,parseInt(c.width)]));

    if(productionTree){
      const naturalWidth=(selectable?selectionWidth:0)+(sequence?sequenceWidth:0)+operationWidth+[...renderedWidths.values()].reduce((sum,width)=>sum+width,0);
      tableWidth=` style="width:100%;min-width:${Math.max(naturalWidth,definition.scrollWidth||0)}px"`;
    }
    let spacerWidth = 0;
    const businessSpacer = nativeList && UI.model.businessProduction;
    if(nativeList){
      const naturalWidth=(selectable?selectionWidth:0)+(sequence?sequenceWidth:0)+operationWidth+settingsWidth+[...renderedWidths.values()].reduce((sum,width)=>sum+width,0);
      const lastFree=columns.filter(c=>!c.fixed).at(-1),width=businessSpacer||lastFree?Math.max(naturalWidth,definition.scrollWidth||0,root.querySelector('[data-table-scroll]').clientWidth||0):naturalWidth;
      if(businessSpacer)spacerWidth=width-naturalWidth;
      else if(lastFree)renderedWidths.set(lastFree.key,renderedWidths.get(lastFree.key)+width-naturalWidth);
      tableWidth=` style="width:${width}px;min-width:${width}px"`;
    }
    const spacerCol = businessSpacer ? `<col data-layout-spacer style="width:${spacerWidth}px">` : '';
    const spacerCell = businessSpacer ? '<td data-layout-spacer aria-hidden="true"></td>' : '';
    const spacerHead = businessSpacer ? '<th data-layout-spacer aria-hidden="true"></th>' : '';
    const rightFixedIndex = columns.findIndex(column=>column.fixed==='right');
    const spacerIndex = businessSpacer ? (rightFixedIndex < 0 ? columns.length : rightFixedIndex) : -1;
    const baseColgroup = `${selectable?`<col style="width:${selectionWidth}px">`:''}${sequence?`<col style="width:${sequenceWidth}px">`:''}${columns.map((c,i)=>`${businessSpacer&&i===spacerIndex?spacerCol:''}<col${((detail && !definition.elasticLast && !UI.model.sourceGroup) || i < columns.length-1 || (standardList&&!productionTree) || (c.resized&&!productionTree)) ? ` style="width:${nativeList?renderedWidths.get(c.key):c.width}px"` : ''}>` ).join('')}${spacerIndex===columns.length?spacerCol:''}`;
    const colgroup = `<colgroup>${baseColgroup}${operationColumn?`<col style="width:${operationWidth}px">`:''}${reserveSettings?`<col style="width:${settingsWidth}px">`:''}</colgroup>`;
    const summaryColgroup = `<colgroup>${baseColgroup}${operationColumn?`<col style="width:${operationWidth}px">`:''}${reserveSettings?`<col style="width:${settingsWidth}px">`:''}</colgroup>`;
    const productionSummary=UI.model.businessProduction&&nativeList&&!detail;
    const formulaSum = (rows,scale=2) => {try{return e(UI.experimentalFormatAmount(UI.experimentalSumAmount(rows,scale),scale));}catch{return '—';}};
    const amount = n => { if (UI.model.businessProduction) return e(UI.amountText(n)); const value = Number(n ?? 0); return Number.isFinite(value) ? value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: Boolean(detail) }) : '--'; };
    const cells = (row,c) => {
      if(!UI.detailColumnVisible(c,row))return '<span data-condition-inactive aria-label="当前行不适用">—</span>';
      // A detail page is read-only even when its projected column has no editable flag.
      const displayField=UI.model.businessProduction&&detail&&UI.model.kind==='detail'?{...c,readonly:true}:c;
      const display=UI.documentFields?.rich(c)?UI.documentFields.display(displayField,row[c.key],row,UI.model.tables[root.id]?.columns||columns,referenceIndexes):UI.model.businessProduction&&c.options?UI.optionLabel(c.options.find(option=>UI.optionValue(option)===String(row[c.key]))??row[c.key]):row[c.key];
      if(editable && UI.detailColumnEditable(c,row)){
        const documentControl=UI.documentFields?.control(c,row[c.key],root.id+'-'+row.id+'-'+c.key,row,{tableId:root.id,rowId:row.id});
        if(documentControl!=null)return '<span class="bip-detail-cell-editor">'+documentControl+'</span>';
        const invalid=UI.model.businessProduction&&!!UI.validateFields([{...c,type:c.type==='money'?'number':c.type}],row)[c.key];
        const attrs=`${UI.standardEdit?.native()||UI.model.businessProduction?'data-input="cell-edit"':''} data-change="cell-edit" data-row="${e(row.id)}" data-key="${e(c.key)}" aria-label="${e(c.label)} ${e(rowLabel(row))}"${UI.model.businessProduction?` aria-invalid="${invalid}"`:''}`;
        const control=c.options?UI.selectMarkup({...c,key:undefined,label:c.label+' '+rowLabel(row)},row[c.key]??'',root.id+'-'+row.id+'-'+c.key,attrs):c.type==='textarea'?`<textarea class="bip-detail-cell-input" rows="2" style="height:56px;resize:vertical;white-space:pre-wrap" ${attrs}>\n${e(row[c.key])}</textarea>`:`<input class="bip-detail-cell-input" type="text" ${attrs} value="${e(row[c.key])}">`;
        return `<span class="bip-detail-cell-editor">${control}${UI.documentFields?.hint(c,row,{tableId:root.id,rowId:row.id})||''}</span>`;
      }
      if(c.protectedDisplay)return UI.protectedDisplayMarkup(c,row[c.key],row.id);
      if(UI.model.businessProduction&&!c.formula&&UI.isEmptyValue(row[c.key]))return '<span>空</span>';
      if(c.type==='checkbox')return `<span>${e(row[c.key]===true?'是':row[c.key]===false?'否':row[c.key]??'')}</span>`;
      // The v1 demonstration keeps its decorative cells. Formal list links are
      // actionable only when browsing and a detail route are both declared.
      if (c.type === 'link' && !detail && UI.model.businessProduction && (!UI.canOpenListLink?.(c,row))) return `<span>${e(display)}</span>`;
      if (c.type === 'link' && nativeList && !UI.model.businessProduction && c.key !== UI.model.identity) return `<span class="bip-cell-link">${e(display)}</span>`;
      if (c.type === 'link') return `<button type="button" class="bip-cell-link" data-action="${detail?(UI.model.tabs?.find(tab=>'detail-'+tab.key===root.id)?.relatedRecords?'related-record-open':'detail-cell'):'record-open'}" data-id="${e(row.id)}" data-key="${e(c.key)}" data-label="${e(c.label)}" title="${e(display)}">${e(display)}</button>`;
      if (c.type === 'neutral')return `<span class="yd-tag">${e(row[c.key])}</span>`;
      if (c.type === 'status') return `<span class="bip-state-tag" data-tone="${e(UI.declaredStatusTone(c,row[c.key],display,true))}">${e(display)}</span>`;
      if (c.formula) return `<span data-computed-row="${e(row.id)}" data-computed-key="${e(c.key)}">${row[c.key]==null||row[c.key]===''?(UI.model.businessProduction?'空':'—'):typeof row[c.key]==='boolean'?e(row[c.key]):e(UI.experimentalFormatAmount(String(row[c.key]),c.formula.scale))}</span>`;
      if (c.type === 'textarea') return `<span style="white-space:pre-wrap;overflow-wrap:anywhere">${e(display)}</span>`;
      if (c.type === 'money') return UI.documentFields?.rich(c)||UI.model.businessProduction&&c.options?e(display):amount(row[c.key]);
      if (c.type === 'attachment' || c.type === 'image') return `<button class="bip-cell-link" data-action="source-asset" data-id="${e(row.id)}" data-kind="${c.type}"><span class="bip-asset-wrap">${c.type === 'attachment' ? `<span class="bip-attachment-icon">${icon('attachment')}</span>` : ''}<span>(${e(row[c.key])})</span></span></button>`;
      return e(display);
    };
    const readonlyDetails = row => {
      if(detail || !UI.model.businessProduction || root.id!=='main-table' || root.dataset.dimension!=='detail')return '';
      const sources=UI.model.listDetails||[],span=(selectable?1:0)+(sequence?1:0)+columns.length+(businessSpacer?1:0)+(operationColumn?1:0)+(reserveSettings?1:0);
      const sections=sources.map(source=>{
        const lines=Array.isArray(row.details?.[source.source])?row.details[source.source]:[];
        const visibleColumns=source.columns.filter(column=>UI.detailColumnVisible(column,undefined,row));
        const heading=rowLabel(row)+' · '+source.label;
        const display=(column,line)=>{
          if(!UI.detailColumnVisible(column,line,row))return '—';
          const value=line[column.key];
          // Use the same field formatter as document detail views. In
          // particular, zero is a value, absent values stay absent, and ratio
          // percentages, precision and declared option labels retain meaning.
          if(column.formula&&!UI.isEmptyValue(value)&&typeof value!=='boolean')return UI.experimentalFormatAmount(String(value),column.formula.scale);
          if(UI.documentFields?.rich(column))return UI.documentFields.display(column,value,line,source.columns,referenceIndexes);
          if(UI.isEmptyValue(value))return '空';
          if(column.options)return UI.optionLabel(column.options.find(option=>UI.optionValue(option)===String(value))??value);
          if(column.formula&&typeof value!=='boolean')return UI.experimentalFormatAmount(String(value),column.formula.scale);
          if(column.type==='money')return UI.amountText(value);
          return value;
        };
        return `<section data-list-detail-source="${e(source.source)}" data-list-detail-page="${e(source.sourcePage)}" aria-label="${e(heading)}" style="padding:8px 16px"><table class="bip-table" aria-label="${e(heading)}" style="width:100%;table-layout:fixed"><caption style="padding:0 0 8px;text-align:left">${e(heading)}</caption><colgroup>${visibleColumns.map(column=>`<col style="width:${Number(column.width)}px">`).join('')}</colgroup><thead><tr>${visibleColumns.map(column=>`<th scope="col" ${numeric(column)?'data-number data-align="right"':'data-align="left"'}>${e(column.label)}</th>`).join('')}</tr></thead><tbody>${lines.length?lines.map((line,index)=>`<tr data-list-detail-index="${index}">${visibleColumns.map(column=>`<td ${numeric(column)?'data-number data-align="right"':'data-align="left"'}><span style="white-space:pre-wrap;overflow-wrap:anywhere">${e(display(column,line))}</span></td>`).join('')}</tr>`).join(''):`<tr><td colspan="${visibleColumns.length}"><span role="status">暂无明细</span></td></tr>`}</tbody></table></section>`;
      }).join('')||'<p role="status" style="padding:8px 16px">当前列表未配置明细字段</p>';
      // Child rows never receive data-row/data-id or action handlers. Selection,
      // paging, sorting, summaries and CRUD remain attached to the parent row.
      return `<tr data-list-detail-parent="${e(row.id)}"><td colspan="${span}" style="padding:0">${sections}</td></tr>`;
    };
    root.querySelector('[data-table-scroll]').innerHTML = `<table class="bip-table"${tableWidth}>${colgroup}<thead><tr>${selectable?`<th data-select ${prefixAttrs('select')}><input type="checkbox" class="bip-check" data-change="select-page" aria-label="选择当前页" ${table.visible.length && table.visible.every(row=>table.selected.has(row.id))?'checked':''}></th>`:''}${sequence?`<th data-sequence ${prefixAttrs('sequence')}>序号</th>`:''}${columns.map((c,i)=>`${businessSpacer&&i===spacerIndex?spacerHead:''}<th ${numeric(c)?'data-number data-align="right"':'data-align="left"'} ${fixedAttrs(c)} aria-sort="${table.sort?.key===c.key?(table.sort.direction===1?'ascending':'descending'):'none'}"><div class="bip-header-content"><span>${editable&&c.required?'<b class="bip-required">* </b>':''}${e(c.label)}</span><span class="bip-column-tools">${[['sort','排序'],['filter','筛选'],['search','定位'],['lock','锁定']].map(([kind,label])=>`<button data-action="${kind==='sort'?'sort':kind==='search'?'column-find':`column-${kind}`}" data-key="${e(c.key)}" aria-label="${kind==='lock'&&nativeList&&c.fixed?'解锁':label} ${e(c.label)}" ${kind==='lock'&&nativeList?`aria-pressed="${!!c.fixed}"`:""}>${icon(kind==='search'?'find':kind==='lock'&&nativeList&&c.fixed?'locked':kind)}</button>`).join('')}</span></div></th>`).join('')}${spacerIndex===columns.length?spacerHead:''}${operationColumn?`<th data-operation ${(nativeList||productionTree)?`data-native-operation="${operationMode}"`:''} aria-label="操作"></th>`:''}${reserveSettings?'<th data-settings-gutter aria-label="列设置"></th>':''}</tr></thead><tbody>${table.visible.length?table.visible.map((row,index)=>`<tr data-row="${e(row.id)}" aria-selected="${table.selected.has(row.id)}">${selectable?`<td data-select ${prefixAttrs('select')}><input type="checkbox" class="bip-check" data-change="select-row" data-id="${e(row.id)}" aria-label="选择 ${e(rowLabel(row))}" ${table.selected.has(row.id)?'checked':''}></td>`:''}${sequence?`<td data-sequence ${prefixAttrs('sequence')}>${(table.page-1)*table.size+index+1}</td>`:''}${columns.map((c,i)=>`${businessSpacer&&i===spacerIndex?spacerCell:''}<td ${numeric(c)?'data-number data-align="right"':'data-align="left"'} ${fixedAttrs(c)}>${cells(row,c)}</td>`).join('')}${spacerIndex===columns.length?spacerCell:''}${operationColumn?`<td data-operation ${(nativeList||productionTree)?`data-native-operation="${operationMode}"`:''}>${operationHTML.get(row.id)||''}</td>`:''}${reserveSettings?'<td data-settings-gutter></td>':''}</tr>${readonlyDetails(row)}`).join(''):`<tr><td colspan="${columns.length+(selectable?1:0)+(sequence?1:0)+(businessSpacer?1:0)+(operationColumn?1:0)+(reserveSettings?1:0)}"><div class="bip-table-empty" data-ui="empty" role="status"><img src="assets/workbench/shared/noData.png" alt=""><span>暂无数据</span></div></td></tr>`}</tbody></table>`;
    if(editable)UI.syncCellValidation?.(table);
    if(selectable)root.querySelector('[data-change="select-page"]').indeterminate = table.visible.some(row=>table.selected.has(row.id))&&!table.visible.every(row=>table.selected.has(row.id));
    root.querySelector('.bip-native-column-settings')?.remove();root.querySelector('.bip-column-setting')?.remove();
    const settings = document.createElement('button');settings.className='bip-column-setting';settings.dataset.action='source-columns';settings.setAttribute('aria-label','列设置');settings.innerHTML=icon('column-settings');
    if(reserveSettings)root.querySelector('[data-settings-gutter]').append(settings);else if(nativeList)root.querySelector('[data-table-scroll]').after(settings);else root.append(settings);
    root.querySelector('[data-table-summary]').innerHTML = `<table class="bip-table"${tableWidth}>${summaryColgroup}<tbody>${(detail?[['合计',filtered]]:[['小计',table.visible],['合计',filtered]]).map(([label,rows])=>`<tr>${standardList&&selectable&&sequence?`<td colspan="2" data-summary-label ${prefixAttrs('select')}>${label}</td>`:`<td ${prefixAttrs('select')}>${label}</td><td ${nativeList||nativeDetail?'data-sequence':''} ${prefixAttrs('sequence')}></td>`}${columns.map((c,i)=>`${businessSpacer&&i===spacerIndex?spacerCell:''}<td ${fixedAttrs(c)} ${numeric(c)?'data-number data-align="right"':'data-align="left"'}>${(productionSummary?c.sum===true:c.sum)?(productionSummary?e(productionColumnSum(rows,c)):c.formula?formulaSum(rows.map(row=>row[c.key]),c.formula.scale):amount(rows.reduce((sum,row)=>sum+Number(row[c.key]??0),0))):''}</td>`).join('')}${spacerIndex===columns.length?spacerCell:''}${operationColumn?`<td data-operation ${(nativeList||productionTree)?`data-native-operation="${operationMode}"`:''}></td>`:''}${reserveSettings?'<td data-settings-gutter></td>':''}</tr>`).join('')}</tbody></table>`;
    if(nativeList){
      UI.paintNativeFind?.(table);
      root.querySelector('[data-table-summary]').hidden=!table.visible.length || (UI.model.businessProduction && !columns.some(column=>productionSummary?column.sum===true:column.sum));
      const headers=[...root.querySelectorAll('[data-table-scroll] th')];
      for(const side of ['left','right']){
        let offset=side==='right'?settingsWidth:0;const orderedHeaders=side==='left'?headers:[...headers].reverse();
        for(const header of orderedHeaders){
          const key=header.dataset.columnKey,fixed=header.dataset.fixed===side||side==='right'&&header.hasAttribute('data-operation');
          if(!fixed)continue;
          if(key)root.querySelectorAll(`[data-column-key="${CSS.escape(key)}"]`).forEach(cell=>{cell.style[side]=offset+'px';});
          offset+=header.getBoundingClientRect().width|| (key==='_select'?selectionWidth:key==='_sequence'?sequenceWidth:header.hasAttribute('data-operation')?operationWidth:columns.find(c=>c.key===key).width);
        }
      }
    }
    const scroll=root.querySelector('[data-table-scroll]');
    scroll.onscroll=()=>{root.querySelector('[data-table-summary]').scrollLeft=scroll.scrollLeft;if(nativeList)UI.nativeRowScroll?.(table);};
    if(detail){
      root.querySelector('[data-table-summary]').hidden=definition.summary===false || editable || !columns.some(c=>c.sum) || !filtered.length;
      root.style.setProperty('--embedded-table-height',`${Math.max(1,filtered.length)*39+32+(columns.some(c=>c.sum)?26:0)}px`);
      if(UI.model.sourceGroup)UI.updateGroupLabels?.();
      if(UI.model.sourceApi||UI.model.sourceTreeList)UI.renderApiFooter(table,filtered,paged);
      mountSourceColumnResize(table,columns,selectable,sequence,definition,operationWidth,sequenceWidth);UI.mount(root);table.cardsDidRender?.();return;
    }
    const moneyColumns=UI.model.businessProduction ? definition.columns.filter(column=>column.sum===true) : [{key:'amount',label:'金额'}];
    const selectedAmounts=moneyColumns.filter(column=>UI.detailColumnVisible(column)).map(column=>`<span>已选${e(column.label)} ${productionSummary?e(productionColumnSum(selectionRows,column)):column.formula?formulaSum(selectionRows.map(row=>row[column.key]),column.formula.scale):amount(selectionRows.reduce((sum,row)=>sum+Number(row[column.key]||0),0))}</span>`).join('');
    root.querySelector('[data-pagination]').innerHTML = `<div class="bip-selection"><button class="yd-switch" role="switch" aria-label="只看已选" aria-checked="${table.onlySelected}" data-action="switch" data-table-selected ${selectionRows.length?'':'disabled'}></button><span>已选 ${selectionRows.length} 行</span>${selectedAmounts}${!nativeList||selectionRows.length?'<span style="height:12px;border-left:1px solid #d1d5db"></span><button class="bip-cell-link" data-action="clear-selection">清空</button>':''}</div><div class="bip-pager"><span data-total>共<span class="bip-total-count">${filtered.length}</span>条</span><div class="bip-page-buttons"><button data-action="source-page" data-page="1" aria-label="首页" ${table.page===1?'disabled':''}>${icon('double-left')}</button><button data-action="page" data-step="-1" aria-label="上一页" ${table.page===1?'disabled':''}>${icon('arrow-left')}</button>${Array.from({length:paged.totalPages},(_,i)=>`<button data-action="source-page" data-page="${i+1}" aria-current="${table.page===i+1?'page':'false'}">${i+1}</button>`).join('')}<button data-action="page" data-step="1" aria-label="下一页" ${table.page===paged.totalPages?'disabled':''}>${icon('arrow-right')}</button><button data-action="source-page" data-page="${paged.totalPages}" aria-label="尾页" ${table.page===paged.totalPages?'disabled':''}>${icon('double-right')}</button></div><div class="bip-page-size" data-ui="dropdown"><button type="button" class="bip-select-control" role="combobox" aria-label="每页条数" aria-haspopup="listbox" aria-expanded="false" aria-controls="page-size-options" data-action="dropdown" data-keydown="source-size-key"><span class="bip-select-value">${table.size}</span>${icon('chevron-down')}</button><div id="page-size-options" popover="auto" data-menu class="bip-size-options" role="listbox">${[10,20,50].map(size=>`<button role="option" aria-selected="${table.size===size}" data-action="source-size" data-size="${size}">${size}</button>`).join('')}</div></div><span>条</span><span>跳至</span><input aria-label="跳转页码" type="number" min="1" max="${paged.totalPages}" data-change="source-jump"><span>页</span></div>`;
    root.querySelector('[data-pagination]').hidden = definition.pagination === false || !filtered.length;
    if(nativeList&&UI.renderNativeCards)UI.renderNativeCards(table);else root.querySelector('[data-cards]').innerHTML=(nativeState?nativeState.pageRows:table.visible).map(row=>`<article class="rounded-sm border border-line p-4">${nativeList?`<span class="bip-cell-link">${e(row.billNo)}</span>`:`<button class="bip-cell-link" data-action="record-open" data-id="${e(row.id)}">${e(row.billNo)}</button>`}<p class="mt-2">${e(row.customer)}</p><p class="mt-2">${e(row.billStatus)} · ${e(row.billDate)}</p><p class="mt-2">${amount(row.amount)}</p></article>`).join('') || '<div class="bip-card-empty" role="status"><img src="assets/workbench/shared/noData.png" alt=""><span>暂无数据</span></div>';
    if(document.body.dataset.compositionContent&&root.id==='main-table'){const current=Object.hasOwn(UI,'compositionCurrent')?UI.compositionCurrent:UI.current;root.querySelectorAll('tr[data-row]').forEach(row=>row.dataset.currentRecord=String(row.dataset.row===current?.id));}
    UI.mount(root);if(!nativeList)mountSourceColumnResize(table,columns,selectable,sequence,definition,operationWidth,sequenceWidth);if(nativeList){UI.mountNativeRowActions?.(table);UI.mountNativeColumnResize?.(table);
      table.nativeLayoutWidth=scroll.clientWidth;
      if(!table.nativeLayoutObserver){table.nativeLayoutObserver=new ResizeObserver(()=>{if(scroll.clientWidth!==table.nativeLayoutWidth)table.render({preserveSelectionWidth:true});});table.nativeLayoutObserver.observe(scroll);}
    }
    table.cardsDidRender?.();
  };
  UI.on('source-size',target=>{const table=UI.tables.get('main-table');table.size=Number(target.dataset.size);table.page=1;table.render();document.querySelector('.bip-select-control').focus();});
  UI.on('source-size-key',(target,event)=>{if(event.key==='ArrowDown'){event.preventDefault();target.click();document.querySelector('#page-size-options [aria-selected="true"]').focus();}});
  UI.on('source-page',target=>{const table=UI.tables.get('main-table');table.page=Number(target.dataset.page);table.render();});
  UI.on('source-columns',target=>UI.openColumnSettings(target,UI.tables.get(target.closest('[data-ui="datatable"]').id)));
  UI.on('source-jump',target=>{const table=UI.tables.get('main-table');table.page=Number(target.value)||1;table.render();});
  UI.on('source-query-more',()=>UI.message('更多查询操作'));
  UI.on('source-clear',()=>{const owned=document.querySelector('[data-ui="searchform"]');if(UI.businessQuery?.owns(owned))return UI.businessQuery.reset(owned,{});const form=document.querySelector('[data-ui="searchform"]');UI.resetAdvanced?.();UI.search.setValues(form,{});UI.search.apply(form);if(UI.templateActions?.phase()==='list')UI.message('已清空查询条件');});
  UI.on('source-query',(_target,event)=>{if(UI.model.businessProduction)event?.preventDefault();return UI.search.apply(document.querySelector('[data-ui="searchform"]'));});
  UI.on('source-reset',()=>{const owned=document.querySelector('[data-ui="searchform"]');if(UI.businessQuery?.owns(owned))return UI.businessQuery.resetScheme(owned);UI.resetAdvanced?.();const form=document.querySelector('[data-ui="searchform"]');UI.search.setValues(form,UI.model.defaults);UI.search.apply(form);if(UI.templateActions?.phase()==='list')UI.message('已重置查询条件');});
  UI.on('source-instant',target=>{
    if (UI.model.businessProduction) return;
    const scheme=UI.model.businessProduction?UI.getSchemes?.().find(item=>item.id===(UI.activeScheme||'default')):null;
    if(scheme?.autoQuery===false)return;
    UI.search.apply(target.closest('form'));
  });
  UI.on('source-scheme',target=>{
    if(UI.model.sourceRecords)return UI.applyRecordScheme(target.dataset.id);
    const scheme=UI.getSchemes().find(s=>s.id===target.dataset.id);
    if(!scheme)return;
    const root=target.closest('[data-search-region]'), form=root.querySelector('form');
    if(UI.model.businessProduction){
      if(UI.setAdvancedConditions?.(scheme.advancedConditions ?? [],{apply:false,scheme})===false)return;
      if (!UI.businessQuery?.owns(form)) UI.search.setValues(form,scheme.values);
      UI.activeScheme=scheme.id;
      UI.write(`active-scheme:${UI.model.key}`,scheme.id);
      if(scheme.autoQuery===true)UI.search.apply(form);
    }else{UI.search.setValues(form,scheme.values);if(UI.search.apply(form)===false)return;}
    UI.activeScheme=scheme.id;UI.renderSchemes();UI.message('已切换到'+scheme.name);
  });
  UI.on('source-view',target=>{
    const root=document.getElementById('main-table'),table=UI.tables.get('main-table');
    if(UI.templateActions?.phase()==='list'){if((root.dataset.view||'table')===target.dataset.view)return;document.querySelectorAll('[data-ui="popover"]').forEach(pop=>{if(pop.table===table||pop.filterTable===table||pop.nativeFind&&pop.nativeFind===table.nativeFindState)pop.close();});table.nativeFindState=null;table.nativeColumnSettings=null;table.nativeActionsFolded=false;UI.resetNativeList?.(table);}
    root.dataset.view=target.dataset.view;if(UI.templateActions?.phase()==='list')table.render();
    document.querySelectorAll('[data-action="source-view"]').forEach(button=>{button.setAttribute('aria-pressed',String(button===target));button.classList.toggle('bip-view-active',button===target);});
  });
  UI.on('source-dimension',target=>{const table=UI.tables.get('main-table');if(UI.templateActions?.phase()==='list'&&(table.root.dataset.dimension||'header')===target.value)return;table.root.dataset.dimension=target.value;if(UI.templateActions?.phase()==='list')UI.refreshNativeList?.();else if(UI.model.businessProduction)table.render();UI.message('已切换到'+(target.value==='detail'?'表头+明细':'表头'));});
  UI.on('source-date',target=>UI.openDateRange(target.closest('[data-ui="date-range"]')));
  const selected=()=>UI.tables.get('main-table')?.selected.size;
  const requireSelection=()=>{if(selected())return true;UI.message('请至少选择一条数据','warning');return false;};
  UI.on('source-review',()=>{if(requireSelection())UI.message('已触发 审核');});
  UI.on('source-receive',()=>{if(requireSelection())UI.message('已触发 收款');});
  UI.on('source-push',()=>{if(requireSelection())UI.message('已触发 下推');});
  UI.on('source-batch',target=>{if(!target.textContent.includes('当前页')&&!requireSelection())return;const label=target.textContent.trim();if(UI.templateActions?.phase()==='list')return UI.templateActions.toolbar(label);UI.message(`已触发 ${label}`);});
  UI.on('purchase-demo',target=>UI.message(`已触发 ${target.dataset.label || target.textContent.trim()}`));
  UI.on('source-asset',target=>{const row=UI.records.find(r=>r.id===target.dataset.id);UI.message(target.dataset.kind==='image'?`查看图片 ${row.imageCount} 张`:`查看附件 ${row.attachmentCount} 个`);});
  UI.on('source-row-trace',()=>{}); // Original standard-list trace action is quiet.
  UI.on('source-row-delete',target=>{
    const id=target.dataset.id,label=target.dataset.label||id;
    const row=UI.records.find(item=>item.id===id),table=UI.tables.get(target.closest('[data-ui="datatable"]')?.id||'main-table');
    const returnFocus=UI.rowActionReturnFocus(table,id,'delete',target);
    if(UI.model.businessProduction){if(!row)return UI.message('该记录已不存在，请刷新后重试','warning');if(!UI.templateActions?.row)return UI.message('删除操作不可用','warning');return UI.templateActions.row(row,'delete',label,undefined,returnFocus);}
    UI.confirm('确认删除',`确定删除 ${label}？`,()=>{
      UI.records=UI.records.filter(row=>row.id!==id);UI.persist();
      const table=UI.tables.get('main-table');table.selected.delete(id);table.render();
      UI.message(`已删除 ${label}`);
    },returnFocus);
  });
})(window.DeliveryUI);
