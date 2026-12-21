(function () {
  'use strict';
  const actions = new Map();
  const components = new Map();
  const recordKey=key=>/^[A-Za-z][A-Za-z0-9_-]*$/.test(key)&&!['__proto__','constructor','prototype'].includes(key);
  const recordScalar=value=>value==null||typeof value==='string'||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value);
  const maskedFormats={
    phone:/^(?:\+86[- ]?)?\d{3}[*•]{4}\d{4}$/u, landline:/^(?:\d{2,4}[- ]?)?[*•]{3,}\d{0,4}$/u,
    email:/^[\p{L}\d._-]{0,2}[*•]{2,}@[\p{L}\d.-]+$/u, bankCard:/^\d{0,6}[*•]{3,}\d{0,4}$/u,
    text:/^[^*•\s]{0,2}[*•]+[^*•\s]{0,2}$/u, number:/^[+-]?\d{0,2}[*•]{2,}\d{0,2}$/u
  };
  const safeMaskedValue=(format,value)=>value==null||value===''||typeof value==='string'&&(/^\*{3,}$|^•{3,}$/u.test(value)||maskedFormats[format]?.test(value)===true);
  function validRecordValue(key,value,fields){
    const privacy=fields?.find(field=>field.key===key&&field.protectedDisplay)?.protectedDisplay;
    if(privacy)return safeMaskedValue(privacy.format,value);
    const declared=(fields||[]).filter(field=>field.key===key&&(field.control==='reference'&&field.reference?.multiple===true||field.control==='temporal'&&field.temporal?.range===true));
    if(!declared.length)return recordScalar(value);
    if(value==null)return true;
    return declared.every(field=>{
      const validate=field.control==='reference'?UI.documentReference?.validate:UI.documentTemporal?.validate;
      return typeof validate==='function'&&!validate(field,value,value);
    });
  }
  function validRecords(rows,details=true,schema={}){
    if(!Array.isArray(rows))return false;const ids=new Set();
    return rows.every(row=>{
      if(!row||typeof row!=='object'||Array.isArray(row)||typeof row.id!=='string'||!row.id.trim()||ids.has(row.id))return false;
      if(schema.declaredFields&&Object.keys(row).some(k=>k!=='id'&&k!=='details'&&!schema.declaredFields.includes(k)))return false;
      ids.add(row.id);
      return Object.entries(row).every(([key,value])=>recordKey(key)&&(key==='details'&&details?value&&typeof value==='object'&&!Array.isArray(value)&&Object.entries(value).every(([source,lines])=>recordKey(source)&&validRecords(lines,false,{fields:schema.details?.[source]})):validRecordValue(key,value,schema.fields)));
    });
  }
  const UI = window.DeliveryUI = {
    actions,safeMaskedValue,
    tables: new Map(),
    forms: new Map(),
    isEmptyValue: value => value == null || typeof value === 'string' && value.trim() === '' || Array.isArray(value) && value.length === 0,
    displayFieldValue(value) { return UI.model?.businessProduction && UI.isEmptyValue(value) ? '空' : value; },
    // Routing keys are display identities only when the reviewed page or table
    // actually exposes that field. Read model and visibility at call time.
    recordDisplayIdentity(record, {fields} = {}) {
      if (!UI.model?.businessProduction) return {label: '单据编码', value: record?.[UI.model?.identity]};
      const declared = fields ?? [...(UI.model.groups || []).flatMap(group => group.fields || []), ...(UI.model.tables?.['main-table']?.columns || [])];
      const field = declared.find(item => item.key === UI.model.identity && item.visible !== false && UI.detailColumnVisible?.(item, record) !== false);
      return field ? {label: field.label, value: record?.[field.key]} : null;
    },
    recordLabel(record, {table, fields} = {}) {
      if (!UI.model?.businessProduction) {
        const pick = key => { const value = record?.[key]; return typeof value === 'string' && value.trim() ? value.trim() : typeof value === 'number' && Number.isFinite(value) ? String(value) : null; };
        return pick(UI.model?.identity) || pick('billNo') || pick('code') || pick('name') || pick('id') || '';
      }
      const identity = UI.recordDisplayIdentity(record, {fields: fields ?? table?.columns});
      if (identity) return String(UI.displayFieldValue(identity.value));
      const owner = table || UI.tables.get('main-table'), same = item => item === record || record?.id != null && item?.id === record.id;
      const visibleIndex = (owner?.visible || []).findIndex(same);
      const index = visibleIndex >= 0 ? (Math.max(1, Number(owner.page) || 1) - 1) * (Number(owner.size) || 10) + visibleIndex : (UI.records || []).findIndex(same);
      const title = typeof UI.model.title === 'string' && UI.model.title.trim() ? UI.model.title.trim() : '记录';
      return index >= 0 ? title + ' 第 ' + (index + 1) + ' 行' : title;
    },
    escape: value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char])),
    standardIcon(name,label='') {
      const glyphs=UI.iconGlyphs||{},code=glyphs[name];
      if(!Object.hasOwn(glyphs,name)||typeof code!=='string'||!/^[a-f0-9]{4,6}$/i.test(code))throw new Error('STANDARD_ICON_UNKNOWN: '+name);
      return '<span class="bip-glyph bip-standard-icon" data-standard-icon="'+UI.escape(name)+'" '+(label?'role="img" aria-label="'+UI.escape(label)+'"':'aria-hidden="true"')+'>&#x'+code+';</span>';
    },
    on(action, handler) {
      if (actions.has(action)) throw new Error(`Duplicate action: ${action}`);
      actions.set(action, handler);
    },
    register(name, mount) { components.set(name, { mount, mounted: new WeakSet() }); },
    mount(root = document) {
      for (const [name, component] of components) {
        const nodes = [...root.querySelectorAll(`[data-ui="${name}"]`)];
        if (root.matches?.(`[data-ui="${name}"]`)) nodes.unshift(root);
        for (const node of nodes) {
          if (component.mounted.has(node)) continue;
          component.mounted.add(node);
          component.mount(node);
        }
      }
    },
    emit(node, type, detail) { node.dispatchEvent(new CustomEvent(type, { detail, bubbles: true })); },
    read(key, fallback) {
      try { return JSON.parse(localStorage.getItem(`${UI.namespace}:${key}`)) ?? fallback; }
      catch { return fallback; }
    },
    readRecords(key,fallback,{requireStored=false}={}){
      let raw;try{raw=localStorage.getItem(`${UI.namespace}:${key}`);}catch{throw new Error('无法读取本地业务数据');}
      if(raw===null){if(requireStored)throw new Error('本地业务数据已被移除');return {records:fallback,stored:false};}
      let records;try{records=JSON.parse(raw);}catch{throw new Error('本地业务数据损坏（JSON无效）');}
      const schema=key.startsWith('records:')?UI.recordSchemas?.[key.slice(8)]||{}:{};
      if(!validRecords(records,true,schema))throw new Error('本地业务记录格式无效');
      return {records,stored:true};
    },
    write(key, value) {
      if(key.startsWith('records:')){
        const schema=UI.recordSchemas?.[key.slice(8)];
        if(schema?.fields?.some(field=>field.protectedDisplay)&&!validRecords(value,true,schema))return false;
      }
      if(UI.model?.businessProduction&&UI.model.foreignTransaction&&key.startsWith('records:')&&!UI.businessLockHeld)return false;
      try { localStorage.setItem(`${UI.namespace}:${key}`, JSON.stringify(value)); return true; }
      catch { return false; }
    },
    download(name, value) {
      const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url; link.download = name; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    error(error) {
      console.error(error);
      const startup=document.querySelector('[data-startup]');if(startup)startup.textContent=`页面加载失败：${error.message}`;
      if (UI.message) UI.message(`操作未完成：${error.message}`, 'warning');
    },
  };
  for (const type of ['click', 'change', 'input', 'submit', 'keydown']) {
    document.addEventListener(type, event => {
      const target = event.target.closest(`[data-${type}]${type === 'click' ? ',[data-action]' : ''}`);
      if (!target || target.disabled || target.getAttribute('aria-disabled') === 'true') return;
      const name = target.getAttribute(`data-${type}`) || target.dataset.action;
      if(UI.businessStartupFailed&&name!=='record-back'){
        if(type==='click'&&/^record-/.test(name))UI.message(UI.businessStartupError||'当前记录不可用，请从列表重新打开','warning');
        return;
      }
      if(type==='click'&&UI.model?.businessProduction&&target.dataset.actionUnavailable){UI.message(target.dataset.actionUnavailable,'warning');return;}
      const handler = actions.get(name);
      if (!handler) return;
      if (type === 'submit' || (type === 'click' && target.tagName === 'A')) event.preventDefault();
      try { Promise.resolve(handler(target, event)).catch(UI.error); } catch (error) { UI.error(error); }
    });
  }
})();

// EXPERIMENTAL: disabled in the shipped product.
(function(UI){
// A standalone arithmetic primitive. The production plan contract remains closed
// to formulas until the complete generation and storage paths use this safely.
const MAX_INTEGER_DIGITS = 12;
const MAX_INPUT_SCALE = 12;
const MAX_RESULT_SCALE = 12;

function parseDecimal(value) {
  if (typeof value !== 'string' || !/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) {
    throw new TypeError('请输入有效的十进制数字');
  }
  const negative = value.startsWith('-');
  const [integer, fraction = ''] = (negative ? value.slice(1) : value).split('.');
  if (integer.length > MAX_INTEGER_DIGITS || fraction.length > MAX_INPUT_SCALE) {
    throw new RangeError('输入数值超出支持范围');
  }
  return { coefficient: BigInt(integer + fraction) * (negative ? -1n : 1n), scale: fraction.length };
}

// Returns a fixed-scale decimal string, or rejects when rounding would be needed.
// It never evaluates a formula expression or converts decimal data to Number.
function exactDecimalProduct(left, right, resultScale) {
  if (!Number.isInteger(resultScale) || resultScale < 0 || resultScale > MAX_RESULT_SCALE) {
    throw new RangeError('小数位数不受支持');
  }
  const a = parseDecimal(left), b = parseDecimal(right);
  let coefficient = a.coefficient * b.coefficient;
  const shift = resultScale - a.scale - b.scale;
  if (shift >= 0) coefficient *= 10n ** BigInt(shift);
  else {
    const divisor = 10n ** BigInt(-shift);
    if (coefficient % divisor !== 0n) throw new RangeError('结果超出精度要求');
    coefficient /= divisor;
  }
  const negative = coefficient < 0n;
  const digits = (negative ? -coefficient : coefficient).toString().padStart(resultScale + 1, '0');
  const integer = resultScale ? digits.slice(0, -resultScale) : digits;
  if (integer.length > MAX_INTEGER_DIGITS) throw new RangeError('计算结果超出支持范围');
  return `${negative ? '-' : ''}${integer}${resultScale ? '.' + digits.slice(-resultScale) : ''}`;
}

// Experimental nonnegative monetary product: decimal half-up to exactly 2 dp.
function roundedNonnegativeProduct(left, right) {
  const a = parseDecimal(left), b = parseDecimal(right);
  if (a.coefficient < 0n || b.coefficient < 0n) throw new RangeError('数量和单价不能为负数');
  let result = a.coefficient * b.coefficient;
  const shift = 2 - a.scale - b.scale;
  if (shift >= 0) result *= 10n ** BigInt(shift);
  else { const divisor = 10n ** BigInt(-shift); result = (result + divisor / 2n) / divisor; }
  const digits = result.toString().padStart(3, '0'), integer = digits.slice(0, -2);
  if (integer.length > MAX_INTEGER_DIGITS) throw new RangeError('计算结果超出支持范围');
  return integer + '.' + digits.slice(-2);
}

function roundedDecimalSum(values, resultScale) {
  if (!Array.isArray(values) || !Number.isInteger(resultScale) || resultScale < 0 || resultScale > MAX_RESULT_SCALE) throw new TypeError('求和需要十进制数组及 0–12 位精度');
  const parts = values.map(parseDecimal), scale = Math.max(resultScale, ...parts.map(part => part.scale));
  let total = parts.reduce((sum, part) => sum + part.coefficient * 10n ** BigInt(scale - part.scale), 0n);
  const sign = total < 0n ? -1n : 1n;
  total *= sign;
  if (scale > resultScale) { const divisor = 10n ** BigInt(scale - resultScale); total = (total + divisor / 2n) / divisor; }
  const digits = total.toString().padStart(resultScale + 1, '0'), integer = resultScale ? digits.slice(0, -resultScale) : digits;
  if (integer.length > MAX_INTEGER_DIGITS) throw new RangeError('计算结果超出支持范围');
  return `${sign < 0n && total !== 0n ? '-' : ''}${integer}${resultScale ? '.' + digits.slice(-resultScale) : ''}`;
}

  function text(value){if(typeof value==='number'&&Number.isSafeInteger(value))return String(value);if(typeof value==='string')return value;throw Error('公式数值必须是精确十进制字符串或安全整数');}
  const empty=value=>value==null||value==='';
  const conditionText=value=>{
    if(typeof value!=='string'&&!(typeof value==='number'&&Number.isFinite(value)))throw Error('条件值必须是有限十进制数');
    const text=String(value),small=typeof value==='number'&&/^(-?)(\d)(?:\.(\d+))?e-(\d+)$/u.exec(text);
    if(!small)return text;if(Number(small[4])>12)throw Error('条件值最多十二位小数');
    return small[1]+'0.'+'0'.repeat(Number(small[4])-1)+small[2]+(small[3]||'');
  };
  UI.detailRuleHeader=()=>UI.editing?(UI.forms.get('main-form')?.collect()||UI.current):UI.current;
  UI.detailRuleMatches=(condition,header,row)=>{
    if(!condition)return true;
    const value=(condition.scope==='header'?header:row)?.[condition.field];if(empty(value))return false;
    if(condition.valueType==='decimal'){try{return exactDecimalProduct(conditionText(value),'1',12)===exactDecimalProduct(conditionText(condition.value),'1',12);}catch{return false;}}
    return condition.operator==='in'?condition.values.includes(value):value===condition.value;
  };
  UI.detailColumnVisible=(column,row,header=UI.detailRuleHeader())=>!column.visibleWhen||(column.visibleWhen.scope==='row'&&row===undefined)||UI.detailRuleMatches(column.visibleWhen,header,row);
  UI.detailFormulaBranch=(formula,row)=>formula?.op==='case-sum'?formula.cases.find(branch=>branch.values.includes(row?.[formula.field])):null;
  UI.detailColumnEditable=(column,row)=>column.editable!==false&&!column.readonly&&(!column.formula||column.formula.op==='case-sum'&&column.formula.manualValues.includes(row?.[column.formula.field]));
  UI.detailFormulaController=(formula,key)=>formula?.op==='case-sum'?formula.field===key:formula?.when?.scope==='row'&&formula.when.field===key;
  UI.detailValidationField=column=>column.type==='money'&&!UI.documentFields?.fixedMoney(column)?{...column,type:'number'}:column;
  UI.detailValidationFields=(table,row)=>table.columns.filter(column=>UI.detailColumnVisible(column,row)&&(!column.formula?.when||UI.detailRuleMatches(column.formula.when,UI.detailRuleHeader(),row))).map(UI.detailValidationField);
  UI.detailRuleOperands=formula=>formula?.op==='case-sum'?[...new Set(formula.cases.flatMap(branch=>branch.terms))]:formula?.op==='sum'?formula.terms:formula?.factors||[];
  UI.detailConditionField=(scope,key,source)=>{
    const matches=condition=>condition?.scope===scope&&condition.field===key&&condition.valueType==='decimal';
    if((UI.model.experimentalFormulaRules||[]).some(rule=>(scope==='header'||rule.source===source)&&matches(rule.formula.when)))return true;
    return (UI.model.tabs||[]).some(tab=>(scope==='header'||(tab.source||tab.key)===source)&&(UI.model.tables['detail-'+tab.key]?.columns||[]).some(column=>matches(column.visibleWhen)));
  };
  // Import preserves the original decimal string, including its trailing zeroes.
  // Bound the scan before parsing, and compare the coefficient and source scale exactly.
  UI.validNonnegativeDecimalString = (value, scale) => {
    if (typeof value !== 'string' || !Number.isInteger(scale) || scale < 0 || scale > MAX_INPUT_SCALE) return false;
    const maxLength = 1 + MAX_INTEGER_DIGITS + (scale ? 1 + scale : 0);
    if (value.length > maxLength) return false;
    try {
      const decimal = parseDecimal(value);
      return decimal.coefficient >= 0n && decimal.scale <= scale;
    } catch {
      return false;
    }
  };
  UI.experimentalFormatAmount=(value,scale=2)=>{const parts=exactDecimalProduct(text(value),'1',scale).split('.');const sign=parts[0].startsWith('-')?'-':'';const digits=sign?parts[0].slice(1):parts[0];return sign+digits.replace(/\B(?=(\d{3})+(?!\d))/g,',')+(parts[1]?'.'+parts[1]:'');};
  UI.experimentalSumAmount=(values,scale=2)=>roundedDecimalSum(values.map(value=>exactDecimalProduct(text(value),'1',scale)),scale);
  UI.experimentalComputeFormula=(line,rule,header=UI.detailRuleHeader())=>{
    const formula=rule.formula;
    if(formula.op==='case-sum'){
      const branch=UI.detailFormulaBranch(formula,line);
      if(!branch)return formula.manualValues.includes(line[formula.field])&&!empty(line[rule.target])?exactDecimalProduct(text(line[rule.target]),'1',formula.scale):'';
      if(branch.terms.some(key=>empty(line[key])))return '';
      return roundedDecimalSum(branch.terms.map(key=>exactDecimalProduct(text(line[key]),'1',formula.scale)),formula.scale);
    }
    if(formula.op!=='sum')return roundedNonnegativeProduct(...formula.factors.map(key=>text(line[key])));
    if(!UI.detailRuleMatches(formula.when,header,line)||formula.terms.some(key=>empty(line[key])))return '';
    return roundedDecimalSum(formula.terms.map(key=>text(line[key])),formula.scale);
  };
  UI.refreshDetailRules=fieldKey=>{
    if(!UI.model.businessProduction||!UI.editing)return;
    for(const table of UI.tables.values()){
      const rules=(UI.model.experimentalFormulaRules||[]).filter(rule=>rule.source===table.root.dataset.source);
      if(!table.columns.some(column=>column.visibleWhen?.scope==='header'&&column.visibleWhen.field===fieldKey)&&!rules.some(rule=>rule.formula.when?.scope==='header'&&rule.formula.when.field===fieldKey))continue;
      for(const row of table.rows)for(const rule of rules){try{row[rule.target]=UI.experimentalComputeFormula(row,rule);}catch{row[rule.target]='';}}
      table.render();
    }
    UI.refreshDetailTotal();
  };
  UI.applyDetailTotal=(record,dataset=UI.model.dataset)=>{
    const rule=UI.model.detailTotals?.[dataset];if(rule)record[rule.target]=UI.experimentalSumAmount((record.details?.[rule.source]||[]).map(line=>line[rule.amount]));return record;
  };
  UI.refreshDetailTotal=()=>{
    const rule=UI.model.detailTotals?.[UI.model.dataset];if(!rule)return;
    try{UI.applyDetailTotal(UI.current);}catch{UI.current[rule.target]='';}
    const display=document.getElementById('field-'+rule.target),field=(UI.model.groups||[]).flatMap(group=>group.fields).find(field=>field.key===rule.target),value=UI.current[rule.target];if(display)display.textContent=UI.isEmptyValue(value)?(!UI.editing?'--':UI.displayFieldValue(value)||'—'):field?.type==='money'?UI.amountText(value):value;
  };
  UI.experimentalApplyFormulas=(record,verify=true)=>{
    for(const r of UI.model.experimentalFormulaRules||[]){
      const lines=record.details?.[r.source]||[];if(!Array.isArray(lines))throw Error('公式明细格式无效');
      for(const line of lines){
        const expected=UI.experimentalComputeFormula(line,r,record);
        if(verify){if(expected===''){if(!empty(line[r.target]))throw Error('未命中或缺项的公式结果必须为空');}else{const actual=exactDecimalProduct(text(line[r.target]),'1',r.formula.scale);if(actual!==expected)throw Error('公式结果与源字段不一致');}}
        else line[r.target]=expected;
      }
      // Overflow check only; visibility never changes the displayed aggregate scope.
      const declaredAggregate=(UI.model.tabs||[]).some(tab=>(tab.source||tab.key)===r.source&&(UI.model.tables?.['detail-'+tab.key]?.columns||[]).some(column=>column.key===r.target&&column.sum===true));
      if(r.formula.op!=='case-sum'||declaredAggregate)UI.experimentalSumAmount(lines.map(line=>line[r.target]).filter(value=>!['sum','case-sum'].includes(r.formula.op)||!empty(value)),r.formula.scale);
    }return UI.applyDetailTotal(record);
  };
})(window.DeliveryUI);
window.DeliveryUI.iconGlyphs={"search":"e603","chevron-down":"e609","attachment":"e6fe","grid":"e6a1","list":"e6be","arrow-left":"e612","arrow-right":"e611","double-left":"e664","double-right":"e60b","more":"e73c","close":"e76b","filter":"e80b","lock":"e789","locked":"e788","find":"e82a","find-active":"f656","checked-corner":"e699","angle-down":"e9cf","triangle-up":"e638","triangle-down":"e639","calendar":"e646","column-settings":"f641","confirm-warning":"e60a","find-previous":"e80a","find-next":"e809","drag":"e805","success":"f677","warning-message":"f643","search-light":"e627","plus":"e763","navmenu":"e614","date-year-prev":"f64c","date-year-next":"f66c","date-caret":"e637","date-clear":"e66b","maximize":"e7cc","columns-layout":"e618","arrow-up":"e8d2","master-detail":"e746","filter-solid":"e9d0","document":"f6a6","filter-clear":"e9d1","row-menu-down":"e609","row-fold":"f66c","row-unfold":"f64c","card-more":"f60a","card-attachment":"e6fe"};
window.DeliveryUI.iconGlyphs={"search":"e603","chevron-down":"e609","attachment":"e6fe","grid":"e6a1","list":"e6be","arrow-left":"e612","arrow-right":"e611","double-left":"e664","double-right":"e60b","more":"e73c","close":"e76b","question":"f64d","help":"f64d","alert-info":"f99c","alert-success":"f677","alert-warning":"e60a","alert-error":"e60a","alert-danger":"e60a","filter":"e80b","lock":"e789","locked":"e788","find":"e82a","find-active":"f656","checked-corner":"e699","angle-down":"e9cf","triangle-up":"e638","triangle-down":"e639","calendar":"e646","column-settings":"f641","confirm-warning":"e60a","find-previous":"e80a","find-next":"e809","drag":"e805","success":"f677","warning-message":"f643","search-light":"e627","plus":"e763","navmenu":"e614","date-year-prev":"f64c","date-year-next":"f66c","date-caret":"e637","date-clear":"e66b","maximize":"e7cc","columns-layout":"e618","arrow-up":"e8d2","master-detail":"e746","filter-solid":"e9d0","document":"f6a6","filter-clear":"e9d1","row-menu-down":"e609","row-fold":"f66c","row-unfold":"f64c","card-more":"f60a","card-attachment":"e6fe"};
