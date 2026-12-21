import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';

// Full-profile action sequences (D8). Every step is driven by what the page declares it can
// do, waits for the value it expects rather than a fixed delay, and reads values the way a
// person sees them (input.value, rendered cells) — the traps listed in design D10.
import { result, STATUS } from './judgements.mjs';
import { INTERACTION_PROBE as PROBE, TREE_NODE_ACTIONS } from './contract.mjs';
import {treeNodeActionSequences} from './tree-node-action-sequences.mjs';
import {requiredRuleSequences} from './required-rule-sequence.mjs';
import {dashboardSequences} from './dashboard-sequences.mjs';
import {businessDialogSequence} from './business-dialog-sequences.mjs';
import {inlineAlertSequences} from './inline-alert-sequences.mjs';

// After a click that may navigate, wait for whatever document arrives to settle — the mobile
// line never sets data-ready, and the destination is not known in advance.
const settledHere = () => {
  if (document.readyState === 'loading') return false;
  const settled = [...document.querySelectorAll('[data-startup]')].every(el => el.hidden || getComputedStyle(el).display === 'none');
  const identity = document.body.dataset.pageKey || document.body.dataset.mobileKey || document.body.dataset.composition || null;
  return settled && Boolean(identity);
};
const READY = page => page.waitForFunction(settledHere, null, { timeout: 12000 });
// Persistence is the promise a save makes, so wait on the stored value rather than on a delay
// or on a navigation that some templates do not perform.
const waitForStored = (page, needle, timeout = 8000) => page.waitForFunction(value => {
  try {
    const ui=window.DeliveryUI;
    const key = ui?.model?.businessProduction&&ui.model.dataset&&ui.namespace ? `${ui.namespace}:records:${ui.model.dataset}` : Object.keys(localStorage).find(name => /records/.test(name));
    return Boolean(key) && String(localStorage.getItem(key)).includes(value);
  } catch {
    return false;
  }
}, needle, { timeout }).then(() => true).catch(() => false);
const marker = () => '验收' + Math.random().toString(36).slice(2, 7);

const rowSnapshot = source => source.evaluate(selector => [...document.querySelectorAll(selector)]
  .map(tr => ({ id: tr.dataset.row, text: [...tr.querySelectorAll('td')].map(td => (td.innerText || '').replace(/\s+/g, ' ').trim()).join('¦') })), PROBE.rows);

const storeRecords = source => source.evaluate(() => {
  const ui=window.DeliveryUI;
  if(ui?.model?.businessProduction&&ui.model.dataset&&ui.namespace){
    const key=`${ui.namespace}:records:${ui.model.dataset}`,raw=localStorage.getItem(key);
    if(raw===null)return {key,value:Array.isArray(ui.records)?ui.records:null,stored:false};
    try{return {key,value:JSON.parse(raw),stored:true};}catch{return {key,value:null,stored:true};}
  }
  const key = Object.keys(localStorage).find(name => /records/.test(name));
  if (!key) return null;
  try {
    return { key, value: JSON.parse(localStorage.getItem(key)) };
  } catch {
    return { key, value: null };
  }
});

// 存储快照分两件事报：读不读得到（readable），以及里面有没有那个值（contains）。
// 空存储是"读得到且没有"，空白文档是"读不到"——把后者写成"没泄漏"就是拿没观测冒充结论。
const storageSnapshot = (source, needle) => source.evaluate(({ needle }) => {
  try {
    const keys = Object.keys(localStorage);
    return { readable: true, keys, contains: keys.some(key => String(localStorage.getItem(key) ?? '').includes(needle)) };
  } catch (error) {
    return { readable: false, keys: null, contains: null, error: String(error && error.message ? error.message : error) };
  }
}, { needle }).catch(() => ({ readable: false, keys: null, contains: null, error: 'evaluate 抛错' }));

// PC editors name their inputs field-<Key>; the mobile line uses id/data-field = <Key> and
// renders the edit form directly, so both conventions are read here.
export const editableFields = source => source.evaluate(() => [...document.querySelectorAll('input,textarea,select')]
  .filter(el => !el.readOnly && !el.disabled && el.type !== 'hidden' && (el.dataset.field || /^field-/.test(el.id)) && (el.id || el.dataset.field)
    && (!el.hasAttribute('data-temporal-input') || el.dataset.temporalInput === '0'))
  .map(el => {
    const root=el.closest('[data-ui="document-temporal"]');
    if(root && el.hasAttribute('data-temporal-input')) {
      let definition;try{definition=JSON.parse(root.dataset.temporalField);}catch{return {id:el.id,name:el.name,type:'unsupported-temporal'};}
      const stored=root.querySelector('[data-temporal-value]'),temporal=definition.temporal||{},raw=stored?.value||'';
      let value=raw;if(temporal.range){try{value=JSON.parse(raw);}catch{value=[];}}
      return {id:el.id,name:stored?.name||el.name,type:'temporal',temporal,value};
    }
    // Formatted amounts use a text control so the editor can display separators.
    const name=el.name||el.dataset.field;
    const definition=el.type==='text'&&el.inputMode==='decimal'
      ? window.DeliveryUI?.model?.groups?.flatMap(group=>group.fields||[]).find(field=>field.key===name)
      : null;
    const formattedNumber=definition?.type==='number'||definition?.type==='money';
    return {id:el.id||el.dataset.field,name,type:formattedNumber?'number':el.tagName==='SELECT'?'select':el.type,value:el.value};
  }));

// Use the declared temporal kind, bounds and steps. Visible text inputs are not
// arbitrary text fields, and a range is one stored value with two visible ends.
export function temporalWitness(field,{differentFrom}={}) {
  const t={kind:'date',range:false,precision:'minute',minuteStep:1,secondStep:1,...field.temporal};
  if(!['date','month','time','datetime'].includes(t.kind)||![t.minuteStep,t.secondStep].every(n=>Number.isInteger(n)&&n>0&&n<=60))return null;
  const pad=n=>String(n).padStart(2,'0'),seconds=t.precision==='second';
  const current=Array.isArray(field.value)?field.value:[field.value],seeds=[...current,t.min,t.max].filter(v=>typeof v==='string'&&v);
  const dates=new Set(['2026-09-21','2026-09-22',...seeds.map(v=>v.slice(0,10))].filter(v=>/^\d{4}-\d{2}-\d{2}$/.test(v)));
  const months=new Set(['2026-09','2026-10',...seeds.map(v=>v.slice(0,7))].filter(v=>/^\d{4}-\d{2}$/.test(v)));
  for(const date of [...dates]){const d=new Date(date+'T00:00:00Z');if(Number.isFinite(+d)){d.setUTCDate(d.getUTCDate()+1);dates.add(d.toISOString().slice(0,10));}}
  for(const month of [...months]){const d=new Date(month+'-01T00:00:00Z');if(Number.isFinite(+d)){d.setUTCMonth(d.getUTCMonth()+1);months.add(d.toISOString().slice(0,7));}}
  const valid=value=>{
    if(t.min&&value<t.min||t.max&&value>t.max)return false;
    if(t.kind==='date'||t.kind==='datetime'){const date=value.slice(0,10),d=new Date(date+'T00:00:00Z');if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==date)return false;}
    if(t.kind==='month'&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(value))return false;
    return true;
  };
  const candidates=[],add=value=>{if(valid(value)&&!candidates.includes(value))candidates.push(value);};
  if(t.kind==='date')for(const date of dates)add(date);
  else if(t.kind==='month')for(const month of months)add(month);
  else {
    const dateParts=t.kind==='time'?['']:[...dates];
    outer:for(const date of dateParts)for(let hour=0;hour<24;hour++)for(let minute=0;minute<60;minute+=t.minuteStep)for(let second=0;second<(seconds?60:1);second+=t.secondStep){
      add((date?date+' ':'')+pad(hour)+':'+pad(minute)+(seconds?':'+pad(second):''));
      if(candidates.length>=4)break outer;
    }
  }
  if(!candidates.length)return null;
  const options=t.range?[...candidates.flatMap(a=>candidates.filter(b=>b>a).map(b=>[a,b])),...candidates.map(value=>[value,value])]:candidates;
  return options.find(v=>JSON.stringify(v)!==JSON.stringify(differentFrom))??null;
}

export async function fillTemporal(source,field,value) {
  const input=source.locator('#'+field.id),root=input.locator('xpath=ancestor::*[@data-ui="document-temporal"][1]');
  if(field.temporal?.range) {
    await root.hover();const clear=root.locator('[data-temporal-trigger-clear]');
    if(await clear.isVisible()&&await clear.isEnabled())await clear.click();
  }
  const values=Array.isArray(value)?value:[value];
  for(let i=0;i<values.length;i++)await root.locator('[data-temporal-input="'+i+'"]').fill(values[i]);
  await root.locator('[data-temporal-input]').last().press('Tab');
  await source.waitForFunction(({id,expected})=>{
    const root=document.getElementById(id)?.closest('[data-ui="document-temporal"]'),raw=root?.querySelector('[data-temporal-value]')?.value;
    let actual=raw;if(Array.isArray(expected)){try{actual=JSON.parse(raw);}catch{return false;}}
    return JSON.stringify(actual)===JSON.stringify(expected);
  },{id:field.id,expected:value},{timeout:5000});
}

const numeric = type => /number|money|tel/.test(type);

export async function fill(source, fields, tag) {
  const written = [];
  for (const field of fields) {
    if (field.type === 'temporal') {
      const value=temporalWitness(field);
      if(value===null)throw new Error('没有符合类型、范围与步长的日期时间测试值：'+field.id);
      await fillTemporal(source,field,value);written.push({id:field.id,key:field.name,value});continue;
    }
    if (field.type === 'unsupported-temporal')throw new Error('日期时间控件缺少可验证的类型声明：'+field.id);
    if (field.type === 'checkbox') {
      const input = source.locator(`#${field.id}`);
      const checked = !(await input.isChecked());
      // Mobile switches hide the input; use the visible standard control so its
      // normal handler updates the form draft. Native checkboxes remain clickable.
      const control = input.locator('xpath=ancestor::*[@data-field-row][1]').locator('[data-action="record-switch"][role="switch"]');
      if (await control.isVisible()) await control.click();
      else if (await input.isVisible()) await input.setChecked(checked);
      else throw new Error('未找到可见复选框或标准开关：' + field.id);
      await source.waitForFunction(({ id, checked }) => document.getElementById(id)?.checked === checked,
        { id: field.id, checked }, { timeout: 5000 });
      written.push({ id: field.id, value: checked });
      continue;
    }
    const value = field.type === 'date' ? '2026-09-21' : numeric(field.type) ? '888.5' : `${tag}${field.id.replace(/^field-/, '')}`;
    if (field.type === 'select') {
      const options = await source.locator(`#${field.id} option`).evaluateAll(nodes => nodes.map(n => n.value).filter(Boolean));
      if (!options.length) continue;
      await source.selectOption(`#${field.id}`, options[options.length - 1]);
      written.push({ id: field.id, value: options[options.length - 1] });
      continue;
    }
    await source.fill(`#${field.id}`, value);
    written.push({ id: field.id, value, ...(field.type==='number'?{type:'number'}:{}) });
  }
  // Native business forms render select widgets as a button plus hidden value,
  // rather than an HTML <select>. Required empty widgets must be exercised through
  // the real UI before save; otherwise a valid form is falsely reported broken.
  const required = await source.locator('[data-ui="select"] button[role="combobox"][data-required="true"]:not(:disabled)').evaluateAll(nodes => nodes.map(node => ({id:node.id, value:node.closest('[data-ui="select"]')?.querySelector('input')?.value || ''})));
  for (const field of required) {
    if (field.value) continue;
    const control=source.locator(`#${field.id}`);
    await control.click();
    const listId=await control.getAttribute('aria-controls');
    if (!listId) throw new Error('必填下拉未打开：'+field.id);
    const index=await control.evaluate(node=>{const root=node.closest('[data-ui="select"]'),input=root.querySelector('input');let options=JSON.parse(root.dataset.options||'[]');if(input.dataset.foreignDisplay){const binding=(window.DeliveryUI.model.foreignEditBindings||[]).find(x=>x.displayKey===input.dataset.foreignDisplay);options=[{value:''},...window.DeliveryUI.foreignOptions(binding)];}return options.findIndex(option=>String((option&&typeof option==='object'?option.value:option)??'')!=='');});
    if (index<0) throw new Error('必填下拉无可选值：'+field.id);
    await source.locator(`#${listId} [role="option"][data-index="${index}"]`).click();
    const value=await control.locator('..').locator('input[type="hidden"]').inputValue();
    if (!value) throw new Error('必填下拉未选中有效值：'+field.id);
    written.push({id:field.id,value});
  }
  return written;
}

// Values reach the detail page formatted (thousands separators, dates), so compare on the
// digits/text a person can actually see instead of the raw string typed.
const appearsIn = (text, value) => {
  const clean = String(value).replace(/\s+/g, '');
  if (clean && text.replace(/\s+/g, '').includes(clean)) return true;
  const number = Number(value);
  if (!Number.isFinite(number)) return false;
  return [...new Set([number.toFixed(2), number.toLocaleString('zh-CN', { minimumFractionDigits: 2 })])].some(form => text.includes(form));
};

export function sequenceTarget(target, name) {
  return { ...target, sequence: name };
}

// A copy can traverse list → detail → edit → detail → list.  The final list
// is valid only when it is reachable through declared routes in this delivery;
// accepting every page would hide a route leak, while inspecting only the
// source page's immediate routes incorrectly rejects an explicit return route.
export function reachableRouteSurface(pageSpec, contract) {
  const pages = (contract.pages || []).filter(item => item.role === 'page' && item.file);
  const byFile = new Map(pages.map(item => [item.file, item]));
  const start = byFile.get(pageSpec.file) || pageSpec;
  const pending = [start];
  const visited = new Set();
  const surface = [];
  while (pending.length) {
    const current = pending.shift();
    if (!current || visited.has(current.file)) continue;
    visited.add(current.file);
    surface.push(current.key || current.file.replace(/\.html$/, ''));
    for (const file of Object.values(current.routes || {})) {
      const next = byFile.get(file);
      if (next && !visited.has(next.file)) pending.push(next);
    }
  }
  return surface;
}

async function mobileSearchSequence({ page, target }) {
  const out = sequenceTarget(target, 'search');
  const input = page.locator('[data-ui="search"] input[type="search"]').first();
  const snapshot = () => page.evaluate(() => {
    const fields = (document.body.dataset.searchFields || '').split(',').filter(Boolean);
    const key = document.body.dataset.recordKey || 'OrderNo';
    const storage = document.body.dataset.recordStorage === 'session' ? sessionStorage : localStorage;
    let records;
    try { records = JSON.parse(storage.getItem('mobile-records:' + document.body.dataset.mobileNamespace)); } catch { records = null; }
    if (!Array.isArray(records)) records = [...(document.querySelector('template[data-initial-records]')?.content.querySelectorAll('[data-seed-id]') || [])].map(seed => Object.fromEntries([...seed.querySelectorAll('[data-seed-key]')].map(field => [field.dataset.seedKey, field.dataset.value])));
    const cards = [...document.querySelectorAll('[data-record-id]:not([hidden])')].filter(el => el.getClientRects().length);
    return cards.map(card => {
      const record = records.find(row => String(row[key]) === card.dataset.recordId);
      return { id: card.dataset.recordId, values: Object.fromEntries(fields.map(field => [field, record ? String(record[field] ?? '') : ''])) };
    });
  });
  if (!(await input.count())) return [result('sequence-search', out, STATUS.NOT_COVERED, { reason: '未渲染移动查询框' }, 'NO_SEARCH_SURFACE')];
  const before = await snapshot();
  if (before.length < 2) return [result('sequence-search', out, STATUS.NOT_COVERED, { rows: before.length, reason: '至少两条可见记录才能验证查询筛选值' }, 'FEW_SEARCH_ROWS')];
  let witness = null;
  for (const row of before) {
    for (const [field, value] of Object.entries(row.values)) {
      if (value && before.filter(item => Object.values(item.values).some(v => v.includes(value))).length === 1) { witness = { id: row.id, field, value }; break; }
    }
    if (witness) break;
  }
  if (!witness) return [result('sequence-search', out, STATUS.NOT_COVERED, { reason: '查询字段没有能区分记录的筛选值' }, 'NO_FILTERABLE_CELL')];
  const original = await input.inputValue();
  const waitCount = count => page.waitForFunction(n => [...document.querySelectorAll('[data-record-id]:not([hidden])')].filter(el => el.getClientRects().length).length === n, count, { timeout: 4000 });
  let evidence, error = null;
  try {
    await input.fill(witness.value);
    await waitCount(1);
    const matched = await snapshot();
    const unmatched = matched.filter(row => row.id !== witness.id).map(row => row.id);
    if (unmatched.length || matched.length !== 1) throw Error('查询结果与匹配记录不一致');
    let absent = marker();
    while (before.some(row => Object.values(row.values).some(v => v.includes(absent)))) absent = marker();
    await input.fill(absent);
    await waitCount(0);
    const emptyVisible = await page.locator('[data-empty-state]').first().isVisible().catch(() => false);
    if (!emptyVisible) throw Error('无结果时没有显示空状态');
    evidence = { field: witness.field, value: witness.value, rowsBefore: before.length, rowsAfter: matched.length, unmatched, emptyRows: 0, emptyVisible };
  } catch (cause) { error = String(cause.message || cause).split('\n')[0]; }
  try {
    await input.fill(original);
    await waitCount(before.length);
    const restored = await snapshot();
    if (JSON.stringify(restored.map(row => row.id)) !== JSON.stringify(before.map(row => row.id))) throw Error('清空查询后结果未恢复');
  } catch (cause) { error = '恢复查询失败：' + String(cause.message || cause).split('\n')[0]; }
  return [result('sequence-search', out, error ? STATUS.FAIL : STATUS.PASS, error ? { reason: error, ...(evidence || {}) } : { ...evidence, restored: true }, error ? 'SEARCH_INTERACTION_FAILED' : undefined)];
}

async function searchSequence({ page, target }) {
  if (target.platform === 'mobile') return mobileSearchSequence({ page, target });
  const out = [];
  const before = await rowSnapshot(page);
  const input = page.locator(PROBE.searchInput).first();
  if (!before.length || !(await input.count())) {
    return [result('sequence-search', sequenceTarget(target, 'search'), STATUS.NOT_COVERED, { rows: before.length, reason: '列表未渲染行或没有可输入的查询框' }, 'NO_SEARCH_SURFACE')];
  }
  if (before.length < 2) return [result('sequence-search', sequenceTarget(target, 'search'), STATUS.NOT_COVERED, { rows: before.length, reason: '至少两行才能证明查询缩小结果集' }, 'FEW_SEARCH_ROWS')];
  const cell = (before[0].text.split('¦').map(part => part.trim()).filter(part => part && !/^\d{1,2}$/.test(part) && !/^[\d.,%]+$/.test(part))[0] || '').trim();
  if (!cell) return [result('sequence-search', sequenceTarget(target, 'search'), STATUS.NOT_COVERED, { reason: '首行没有可作筛选值的文本单元格' }, 'NO_FILTERABLE_CELL')];
  const name = await input.getAttribute('name');
  await input.fill(cell);
  await press(page, PROBE.queryAction);
  let after = before;
  try {
    await page.waitForFunction(state => document.querySelectorAll(state.rows).length > 0 && document.querySelectorAll(state.rows).length < state.expected,
      { rows: PROBE.rows, expected: before.length }, { timeout: 8000 });
    after = await rowSnapshot(page);
  } catch (error) {
    out.push(result('sequence-search', sequenceTarget(target, 'search'), STATUS.FAIL, {
      value: cell, field: name, rowsBefore: before.length, rowsAfter: after.length, message: String(error.message || error).split('\n')[0],
    }, 'RESULT_SET_UNCHANGED'));
    return out;
  }
  const matched = after.filter(row => row.text.includes(cell));
  out.push(result('sequence-search', sequenceTarget(target, 'search'), matched.length === after.length && after.length < before.length ? STATUS.PASS : STATUS.FAIL, {
    field: name, value: cell, rowsBefore: before.length, rowsAfter: after.length,
    unmatched: after.filter(row => !row.text.includes(cell)).map(row => row.id).slice(0, 4),
  }, matched.length === after.length && after.length < before.length ? undefined : 'RESULT_SET_MISMATCH'));
  await input.fill('');
  await press(page, PROBE.queryAction);
  await page.waitForFunction(state => document.querySelectorAll(state.rows).length === state.expected,
    { rows: PROBE.rows, expected: before.length }, { timeout: 8000 }).catch(() => {});
  return out;
}

// The full browser run uses a fresh browser context; additionally restore its storage so
// later probes in the same context see the exact data they started with.
async function advancedSearchSequence({ page, target, pageSpec }) {
  const out = sequenceTarget(target, 'advanced-search');
  const before = await rowSnapshot(page);
  const opener = page.locator(PROBE.advancedOpen).first();
  if (!(await opener.isVisible().catch(() => false))) return [result('sequence-advanced-search', out, STATUS.FAIL, { reason: '已声明高级查询，但入口不可见' }, 'ADVANCED_ENTRY_MISSING')];
  const snapshot = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map(key => [key, localStorage.getItem(key)])));
  try {
    await opener.click({ timeout: 4000 });
    const dialog = page.locator(PROBE.advancedDialog);
    if (!(await dialog.isVisible().catch(() => false))) return [result('sequence-advanced-search', out, STATUS.FAIL, { reason: '高级查询入口未打开弹窗' }, 'ADVANCED_DIALOG_MISSING')];
    if (!before.length) return [
      result('sequence-advanced-open', out, STATUS.PASS, { rowsBefore: 0, declared: (pageSpec.required || []).includes('advanced-search') }),
      result('sequence-advanced-search', out, STATUS.NOT_COVERED, { reason: '空表已验证弹窗可打开；没有记录，无法验证查询过滤及恢复' }, 'NO_ADVANCED_RECORDS'),
    ];
    if (!(await dialog.locator(PROBE.advancedText).count())) return [result('sequence-advanced-search', out, STATUS.NOT_COVERED, { reason: '没有可输入文本的高级查询条件' }, 'NO_ADVANCED_TEXT')];
    const value='验收不匹配'+marker(),scheme='验收方案'+marker();
    await dialog.locator(PROBE.advancedText).first().fill(value);
    const auto=dialog.locator(PROBE.advancedAutoQuery);
    if(await auto.count()!==1)throw Error('高级查询缺少自动查询设置');
    await auto.uncheck();
    await dialog.locator(PROBE.advancedSaveAs).click({timeout:4000});
    const naming=page.locator('dialog[open]').filter({has:page.locator(PROBE.advancedSchemeName)});
    await naming.locator(PROBE.advancedSchemeName).fill(scheme);
    await naming.getByRole('button',{name:'确定',exact:true}).click({timeout:4000});
    await naming.waitFor({state:'hidden',timeout:6000});
    await dialog.waitFor({state:'hidden',timeout:6000});
    const saved=await page.evaluate(({scheme,value})=>{
      const item=window.DeliveryUI?.getSchemes?.().find(entry=>entry.name===scheme);
      return Boolean(item&&item.autoQuery===false&&item.advancedConditions?.some(condition=>condition.value===value));
    },{scheme,value});
    if(!saved)throw Error('高级查询方案未按填写条件保存');
    const beforeQuery=await rowSnapshot(page);
    if(JSON.stringify(beforeQuery)!==JSON.stringify(before))throw Error('保存方案时提前改变了查询结果');
    if(await page.locator('[data-query-pending]').count())throw Error('查询区不应显示条件未应用提示');
    if(await press(page,PROBE.queryAction)!=='clicked')throw Error('顶部查询按钮不可用');
    await page.waitForFunction(selector => !document.querySelector(selector), PROBE.rows, { timeout: 4000 });
    const applied=await page.locator(PROBE.advancedRemove).first();
    if(!await applied.count())throw Error('查询后未显示可清除的高级条件');
    await applied.click({timeout:4000});
    await page.waitForFunction(({ selector, expected }) => document.querySelectorAll(selector).length === expected, { selector: PROBE.rows, expected: before.length }, { timeout: 4000 });
    const restored = await rowSnapshot(page);
    const ok = JSON.stringify(restored) === JSON.stringify(before);
    return [result('sequence-advanced-search', out, ok ? STATUS.PASS : STATUS.FAIL, { saved, autoQuery:false, queriedAfterSave:true, rowsBefore: before.length, rowsAfterFilter: 0, rowsAfterClear: restored.length }, ok ? undefined : 'ADVANCED_RESTORE_MISMATCH')];
  } catch (error) {
    return [result('sequence-advanced-search', out, STATUS.FAIL, { reason: String(error.message || error).split('\n')[0] }, 'ADVANCED_INTERACTION_FAILED')];
  } finally {
    await page.evaluate(saved => { localStorage.clear(); for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, value); }, snapshot);
    await page.reload({ waitUntil: 'load', timeout: 12000 });
    await READY(page);
  }
}

async function deleteSequence({ page, target }) {
  const out = sequenceTarget(target, 'delete');
  const before = await rowSnapshot(page);
  if (!before.length) return [result('sequence-delete', out, STATUS.NOT_COVERED, { reason: '没有可测试的记录' }, 'NO_DELETE_RECORD')];
  const snapshot = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map(key => [key, localStorage.getItem(key)])));
  let evidence;
  try {
    const first = page.locator(PROBE.row(before[0].id));
    await first.locator('td').first().hover({ timeout: 4000 });
    const trigger = page.locator(PROBE.hoverOverlay(before[0].id));
    const rowTrigger = first.locator(PROBE.rowMenuTrigger);
    if (await trigger.isVisible()) await trigger.click({ timeout: 4000 });
    else if (await rowTrigger.count()) await rowTrigger.first().click({ timeout: 4000 });
    const remove = page.locator(PROBE.deleteRowAction).first();
    if (!(await remove.count())) return [result('sequence-delete', out, STATUS.FAIL, { reason: '已声明删除但没有可操作的行删除入口' }, 'NO_DELETE_ENTRY')];
    await remove.click({ timeout: 4000 });
    await page.locator(PROBE.confirmDialogOpen).waitFor({ timeout: 4000 });
    await page.locator(PROBE.confirmCancel).click({ timeout: 4000 });
    const cancelled = await rowSnapshot(page);
    if (JSON.stringify(cancelled) !== JSON.stringify(before)) throw Error('取消删除改变了列表');
    await first.locator('td').first().hover({ timeout: 4000 });
    if (await trigger.isVisible()) await trigger.click({ timeout: 4000 });
    else if (await rowTrigger.count()) await rowTrigger.first().click({ timeout: 4000 });
    await page.locator(PROBE.deleteRowAction).first().click({ timeout: 4000 });
    await page.locator(PROBE.confirmDialogOpen).waitFor({ timeout: 4000 });
    await page.locator(PROBE.confirmAccept).click({ timeout: 4000 });
    await page.waitForFunction(({ selector, id }) => ![...document.querySelectorAll(selector)].some(row => row.dataset.row === id), { selector: PROBE.rows, id: before[0].id }, { timeout: 4000 });
    await page.reload({ waitUntil: 'load', timeout: 12000 });
    await READY(page);
    const afterReload = await rowSnapshot(page);
    const ok = !afterReload.some(row => row.id === before[0].id);
    evidence = result('sequence-delete', out, ok ? STATUS.PASS : STATUS.FAIL, { cancelled: true, deletedId: before[0].id, absentAfterReload: ok }, ok ? undefined : 'DELETE_NOT_PERSISTED');
  } catch (error) {
    evidence = result('sequence-delete', out, STATUS.FAIL, { reason: String(error.message || error).split('\n')[0] }, 'DELETE_INTERACTION_FAILED');
  } finally {
    await page.evaluate(saved => { localStorage.clear(); for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, value); }, snapshot);
    await page.reload({ waitUntil: 'load', timeout: 12000 });
    await READY(page);
  }
  const restored = await rowSnapshot(page);
  const restoredStorage = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map(key => [key, localStorage.getItem(key)])));
  const sameStorage = Object.keys(snapshot).length === Object.keys(restoredStorage).length && Object.entries(snapshot).every(([key, value]) => restoredStorage[key] === value);
  if (!sameStorage || JSON.stringify(restored) !== JSON.stringify(before)) return [result('sequence-delete', out, STATUS.FAIL, { reason: '删除探针未恢复原始存储和列表' }, 'DELETE_RESTORE_FAILED')];
  evidence.evidence.storageRestored = true;
  return [evidence];
}

function pageRoute(page, relative) {
  const url = new URL(relative, page.url());
  if (new URL(page.url()).searchParams.get('embedded') === '1') url.searchParams.set('embedded', '1');
  return url.href;
}

async function openEditor({ page, pageSpec, contract }) {
  const create = page.locator(PROBE.createAction);
  if (await create.count()) {
    await create.first().click({ timeout: 4000 });
    await READY(page);
    return { via: 'toolbar' };
  }
  if (pageSpec.routes && pageSpec.routes.edit) {
    await page.goto(pageRoute(page, pageSpec.routes.edit + '?mode=create'));
    await READY(page);
    return { via: 'route' };
  }
  return null;
}

// Bounded so a control that never becomes operable fails fast with its own code instead of
// inheriting Playwright's 30s default and surfacing as a boot timeout.
const press = async (page, selector, { timeout = 4000, force = false } = {}) => {
  const target = page.locator(selector).first();
  if (!(await target.count())) return 'absent';
  try {
    await target.click({ timeout, force });
    return 'clicked';
  } catch (error) {
    return 'blocked: ' + String(error.message || error).split('\n')[0];
  }
};

// The identity column is declared by the page, not assumed: the mobile line keys records by
// business code while PC uses an internal id.
const recordKeyOf = page => page.evaluate(() => document.body.dataset.recordKey || 'id').catch(() => 'id');

// Numeric/date/choice-only forms cannot carry the random text marker. Read the
// exact named store and compare identities plus every value actually entered.
// This function is self-contained because Playwright evaluates it in the page.
export function numericCreateEvidenceInPage(expected) {
  const base = { storageKey: expected.storageKey, identityField: expected.identityField,
    storePresent: false, matches: false, newIds: [], mismatches: [] };
  const validId = value => (typeof value === 'string' && value.trim() !== '')
    || (typeof value === 'number' && Number.isFinite(value));
  const baseline = expected.knownIds, previousRows = expected.knownRecords;
  const sameValue = (left, right) => {
    if (left === right) return true;
    if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
    if (Array.isArray(left) || Array.isArray(right)) return Array.isArray(left) && Array.isArray(right)
      && left.length === right.length && left.every((value, index) => sameValue(value, right[index]));
    const a = Object.keys(left).sort(), b = Object.keys(right).sort();
    return a.length === b.length && a.every((key, index) => key === b[index] && sameValue(left[key], right[key]));
  };
  let raw, rows;
  try { raw = expected.storageKey && localStorage.getItem(expected.storageKey); rows = raw === null ? null : JSON.parse(raw); }
  catch { return expected.waitForMatch ? false : { ...base, reason: 'STORE_UNREADABLE' }; }
  const knownValid = Array.isArray(baseline) && baseline.every(validId) && new Set(baseline).size === baseline.length
    && Array.isArray(previousRows) && previousRows.length === baseline.length
    && previousRows.every(row => row && typeof row === 'object' && !Array.isArray(row) && baseline.includes(row[expected.identityField]))
    && new Set(previousRows.map(row => row[expected.identityField])).size === baseline.length;
  const rowsValid = Array.isArray(rows) && rows.every(row => row && typeof row === 'object' && !Array.isArray(row) && validId(row[expected.identityField]));
  if (!knownValid || !rowsValid) return expected.waitForMatch ? false : { ...base, reason: !knownValid ? 'BASELINE_UNREADABLE' : 'STORE_NOT_RECORDS' };
  const ids = rows.map(row => row[expected.identityField]);
  const fresh = rows.filter(row => !baseline.includes(row[expected.identityField]));
  const oneNew = fresh.length === 1 && ids.length === baseline.length + 1
    && new Set(ids).size === ids.length && baseline.every(id => ids.includes(id));
  const record = oneNew ? fresh[0] : null;
  const fields = Array.isArray(expected.written) ? expected.written : [];
  const values = fields.map(field => {
    const actual = record && field.key && Object.hasOwn(record, field.key) ? record[field.key] : undefined;
    const wanted = field.type === 'number' ? Number(field.value) : field.value;
    const matches = Boolean(record && field.key && Object.hasOwn(record, field.key))
      && (field.type === 'number' ? String(field.value).trim() !== '' && Number.isFinite(wanted)
        && typeof actual === 'number' && Number.isFinite(actual) && actual === wanted
        : typeof actual === typeof wanted && sameValue(actual, wanted));
    return { id: field.id, key: field.key, type: field.type, expected: wanted, actual, matches };
  });
  const mismatches = values.filter(field => !field.matches);
  const previous = new Map(previousRows.map(row => [row[expected.identityField], row]));
  const current = new Map(rows.map(row => [row[expected.identityField], row]));
  const changedExistingIds = baseline.filter(id => !sameValue(previous.get(id), current.get(id)));
  const existingRowsUnchanged = changedExistingIds.length === 0;
  const matches = oneNew && values.length > 0 && !mismatches.length && existingRowsUnchanged;
  const evidence = { ...base, storePresent: raw !== null, matches, newIds: fresh.map(row => row[expected.identityField]),
    knownIds: baseline.length, rowCount: rows.length, oneNew, values, mismatches, existingRowsUnchanged, changedExistingIds };
  return expected.waitForMatch && !matches ? false : evidence;
}

export async function createSequence({ page, target, pageSpec, contract }) {
  const idKey = await recordKeyOf(page);
  const existing = await storeRecords(page);
  const known = existing && Array.isArray(existing.value) ? existing.value.map(row => row[idKey]) : null;
  const opened = await openEditor({ page, pageSpec, contract });
  if (!opened) return [result('sequence-create', sequenceTarget(target, 'create'), STATUS.NOT_COVERED, { reason: '既无新增控件也未声明编辑路由' }, 'NO_CREATE_ENTRY')];
  const fields = await editableFields(page);
  if (!fields.length) return [result('sequence-create', sequenceTarget(target, 'create'), STATUS.FAIL, { reason: '编辑器没有可写字段' }, 'NO_FIELDS')];
  const tag = marker();
  const written = await fill(page, fields, tag);
  const hasTextMarker = written.some(field => typeof field.value === 'string' && field.value.includes(tag));
  const bindings = hasTextMarker ? null : await page.evaluate(written => written.map(field => {
    const node = document.getElementById(field.id);
    const control = node?.matches('input,textarea,select') ? node : node?.closest('[data-ui="select"]')?.querySelector('input[type="hidden"]');
    return { ...field, key: field.key || control?.name || control?.dataset.field || null,
      type: typeof field.value === 'boolean' ? 'boolean' : (field.type === 'number' || control?.type === 'number') ? 'number' : 'string' };
  }), written);
  const expected = hasTextMarker ? null : { storageKey: existing?.key || null, identityField: idKey, knownIds: known, knownRecords: existing?.value || null, written: bindings };
  await press(page, PROBE.saveAction);
  let persisted, identityEvidence;
  if (hasTextMarker) persisted = await waitForStored(page, tag);
  else {
    try {
      const handle = await page.waitForFunction(numericCreateEvidenceInPage, { ...expected, waitForMatch: true }, { timeout: 8000 });
      await handle.dispose();
    } catch { /* Keep a failed observation and read its exact final reason below. */ }
  }
  await READY(page).catch(() => {});
  if (!hasTextMarker) {
    identityEvidence = await page.evaluate(numericCreateEvidenceInPage, expected).catch(() => ({ matches: false, reason: 'STORE_UNREADABLE', newIds: [] }));
    persisted = identityEvidence.matches === true;
  }
  const stored = await storeRecords(page);
  const rows = stored && Array.isArray(stored.value) ? stored.value : [];
  const fresh = hasTextMarker ? rows.filter(row => JSON.stringify(row).includes(tag))
    : rows.filter(row => identityEvidence?.newIds?.includes(row[idKey]));
  const url = new URL(page.url()).pathname.split('/').pop();
  const detailText = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  const missing = hasTextMarker
    ? written.filter(item => !appearsIn(detailText, item.value) && !fresh.some(row => String(row[item.id.replace(/^field-/, '')]) === String(item.value)))
    : written.filter(item => !identityEvidence?.values?.some(field => field.id === item.id && field.matches));
  const identityValid = hasTextMarker ? Boolean(fresh[0]?.[idKey]) : identityEvidence?.matches === true;
  const ok = persisted && fresh.length === 1 && identityValid && (!known || !known.includes(fresh[0][idKey]))
    && !missing.length;
  return [result('sequence-create', sequenceTarget(target, 'create'), ok ? STATUS.PASS : STATUS.FAIL, {
    identityField: idKey, via: opened.via, landedOn: url, storageKey: stored && stored.key, newIds: fresh.map(row => row[idKey]),
    knownIds: known ? known.length : 'unknown', written, notVisible: missing, persisted,
    persistenceMode: hasTextMarker ? 'text-marker' : 'identity-and-written-values',
    ...(identityEvidence ? { identityEvidence } : {}),
  }, ok ? undefined : 'RECORD_NOT_PERSISTED')];
}

// The mobile line has no separate editor route: its detail template *is* the edit form.
const editorRoute = (pageSpec, contract) => {
  if (pageSpec.routes && pageSpec.routes.edit) return pageSpec.routes.edit;
  const detail = pageSpec.routes && pageSpec.routes.detail;
  if (!detail) return null;
  const target2 = contract.pages.find(item => item.file === detail);
  return target2 && /edit/i.test(target2.template || '') ? detail : null;
};

async function editSequence({ page, target, pageSpec, contract }) {
  const idKey = await recordKeyOf(page);
  const stored = await storeRecords(page);
  if (!stored || !Array.isArray(stored.value) || !stored.value.length) {
    return [result('sequence-edit', sequenceTarget(target, 'edit'), STATUS.NOT_COVERED, { reason: '没有可编辑的既有记录' }, 'NO_EXISTING_RECORD')];
  }
  const original = stored.value[0];
  const originalId = original[idKey];
  const route = editorRoute(pageSpec, contract);
  if (!route) {
    return [result('sequence-edit', sequenceTarget(target, 'edit'), STATUS.NOT_COVERED, { reason: '未声明编辑路由（且详情模板不是编辑器）' }, 'NO_EDIT_ROUTE')];
  }
  await page.goto(pageRoute(page, target.platform === 'mobile' ? `${route}?orderNo=${encodeURIComponent(originalId)}&mode=edit` : `${route}?id=${encodeURIComponent(originalId)}`));
  await READY(page);
  const fields = await editableFields(page);
  const protectedKeys=[idKey,...await page.evaluate(()=>[window.DeliveryUI?.model?.identity,...(window.DeliveryUI?.model?.foreignIncomingRelations||[]).map(item=>item.targetKey)].filter(Boolean))];
  const target2 = fields.find(field=>!protectedKeys.includes(field.name||field.id.replace(/^field-/,''))&&['text','number','date','email','tel','textarea','select','temporal'].includes(field.type));
  if (!target2) return [result('sequence-edit', sequenceTarget(target, 'edit'), STATUS.NOT_COVERED, { reason: '没有可安全修改的非身份字段' }, 'NO_SAFE_EDIT_FIELD')];
  const key = target2.name || target2.id.replace(/^field-/, '');
  const untouched = fields.filter(field => field.id !== target2.id);
  const before = { ...original };
  let value;
  if(target2.type==='temporal'){
    value=temporalWitness(target2,{differentFrom:before[key]});
    if(value===null)return [result('sequence-edit',sequenceTarget(target,'edit'),STATUS.NOT_COVERED,{id:originalId,field:target2.id,temporal:target2.temporal,reason:'声明范围内没有不同的合法日期时间值'},'NO_VALID_TEMPORAL_ALTERNATIVE')];
    await fillTemporal(page,target2,value);
  }else if(target2.type==='select'){
    const options=await page.locator(`#${target2.id} option`).evaluateAll(nodes=>nodes.map(node=>node.value).filter(Boolean));
    value=options.find(option=>option!==String(before[key]??''));
    if(!value)return [result('sequence-edit',sequenceTarget(target,'edit'),STATUS.NOT_COVERED,{id:originalId,field:target2.id,reason:'没有可改选的选项'},'NO_ALTERNATE_OPTION')];
    await page.selectOption(`#${target2.id}`,value);
  }else{
    value=target2.type==='date'?(String(before[key])==='2026-09-21'?'2026-09-22':'2026-09-21'):numeric(target2.type)?(Number(before[key])===888.5?'777.5':'888.5'):marker()+key;
    await page.fill(`#${target2.id}`,value);
  }
  // A successful PC save can write localStorage before its navigation commits.
  // Capture the explicitly configured destination while still in the editor and
  // wait for that actual destination before inspecting the new document.
  const expected = target.platform === 'pc' ? await page.evaluate(() => {
    const ui=window.DeliveryUI, model=ui?.model;
    if (!model?.businessProduction) return null;
    const nav=model.saveNavigation || (ui.editIntent?.returnPage||model.routes?.detail ? 'detail' : 'stay');
    return nav==='stay' ? null : model.routes?.[nav] || null;
  }) : null;
  const navigation = expected ? page.waitForURL(url => url.pathname.split('/').pop() === expected.split('/').pop(), {timeout:8000}).then(()=>true).catch(()=>false) : null;
  await press(page, PROBE.saveAction);
  if (navigation && !(await navigation)) return [result('sequence-edit', sequenceTarget(target, 'edit'), STATUS.FAIL, { id: originalId, expected, landed: page.url().split('/').pop(), reason:'保存后未到达声明的目标页面' }, 'SAVE_LANDING_MISMATCH')];
  // Once a route is expected, never evaluate in the outgoing execution context.
  // For stay/mobile paths there is no PC route assertion, so wait for storage as before.
  if (navigation) await READY(page);
  const saved = await page.waitForFunction(({storageKey,idKey,id,key,value})=>{
    try{const rows=JSON.parse(localStorage.getItem(storageKey));return Array.isArray(rows)&&rows.some(row=>row[idKey]===id&&(Array.isArray(value)?JSON.stringify(row[key])===JSON.stringify(value):String(row[key])===String(value)));}catch{return false;}
  },{storageKey:stored.key,idKey,id:originalId,key,value},{timeout:8000}).then(()=>true).catch(()=>false);
  const after = await storeRecords(page);
  const row = after && Array.isArray(after.value) ? after.value.find(item => item[idKey] === originalId) : null;
  if (!row) return [result('sequence-edit', sequenceTarget(target, 'edit'), STATUS.FAIL, { id: originalId, identityField: idKey, saved, reason: '保存后找不到原记录' }, 'RECORD_LOST')];
  const changed = saved && (Array.isArray(value)?JSON.stringify(row[key])===JSON.stringify(value):String(row[key])===String(value)) && JSON.stringify(row[key])!==JSON.stringify(before[key]);
  const cleared = untouched.filter(field => {
    const name = field.name || field.id.replace(/^field-/, '');
    return before[name] !== undefined && before[name] !== null && before[name] !== '' &&
      (row[name] === undefined || row[name] === null || row[name] === '');
  }).map(field => field.id);
  return [result('sequence-edit', sequenceTarget(target, 'edit'), changed && !cleared.length ? STATUS.PASS : STATUS.FAIL, {
    id: originalId, identityField: idKey, field: target2.id, value, observedValue: row[key], saved, clearedFields: cleared,
    others: Object.fromEntries(untouched.map(field => {
      const name = field.name || field.id.replace('field-', '');
      return [name, { before: before[name], after: row[name] }];
    })),
  }, changed && !cleared.length ? undefined : 'OTHER_FIELDS_CHANGED')];
}

async function copySequence({ page, target, pageSpec, contract }) {
  const idKey = await recordKeyOf(page);
  if (/edit$/i.test(pageSpec.template || '') || /Edit/.test(pageSpec.template || '')) {
    return [result('sequence-copy', sequenceTarget(target, 'copy'), STATUS.NOT_COVERED, {
      reason: '编辑页自身即复制态的落地页，复制入口在列表或详情页', template: pageSpec.template,
    }, 'COPY_ENTRY_NOT_ON_THIS_PAGE')];
  }
  const stored = await storeRecords(page);
  if (!stored || !Array.isArray(stored.value) || stored.value.length < 2) {
    return [result('sequence-copy', sequenceTarget(target, 'copy'), STATUS.NOT_COVERED, { reason: '少于两条记录，无法证明复制生成了新记录' }, 'FEWER_THAN_TWO_RECORDS')];
  }
  let sourceRow = stored.value[0];
  let sourceId = sourceRow[idKey];
  // On the mobile line the detail template *is* the editor, so the copy entry stays on the list.
  const detailPage = contract.pages.find(item => item.file === (pageSpec.routes && pageSpec.routes.detail));
  const detailIsEditor = Boolean(detailPage) && /edit/i.test(detailPage.template || '');
  let via = 'detail-route';
  if (pageSpec.routes && pageSpec.routes.detail && !detailIsEditor) {
    await page.goto(pageRoute(page, `${pageSpec.routes.detail}?id=${encodeURIComponent(sourceId)}`));
    await READY(page);
    if (await press(page, PROBE.copyAction) !== 'clicked') {
      return [result('sequence-copy', sequenceTarget(target, 'copy'), STATUS.FAIL, {
        sourceId, reason: '详情页未渲染可用的复制控件', actions: await page.evaluate(selector => [...document.querySelectorAll(selector)].map(el => el.dataset.action), PROBE.declaredActions),
      }, 'MISSING_CONTROL')];
    }
  } else {
    // No detail route means the list itself carries the operation: mobile cards show it inline,
    // PC reveals it on row hover and folds the overflow behind 更多.
    via = 'list-control';
    const row = await page.evaluate(selector => { const tr = document.querySelector(selector); return tr ? tr.dataset.row : null; }, PROBE.rowIdentityCell);
    if (row) await page.locator(PROBE.rowSequenceCell(row)).first().hover({ timeout: 3000 }).catch(() => {});
    let selectedId = null;
    for (const extra of ['', row ? PROBE.hoverOverlay(row) : '']) {
      if (extra) await press(page, extra);
      const found = await page.evaluate(selectors => {
        const button = [...document.querySelectorAll(selectors.copy)]
          .find(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
        if (!button) return null;
        button.setAttribute('data-acc-target', '1');
        const card = button.closest(selectors.recordCard);
        return button.dataset.id || (card && (card.dataset.row || card.dataset.recordId)) || null;
      }, { copy: PROBE.copyRowAction, recordCard: PROBE.recordCard });
      if (found) { selectedId = found; break; }
    }
    if (selectedId != null) {
      sourceRow = stored.value.find(item => String(item[idKey]) === String(selectedId));
      if (!sourceRow) return [result('sequence-copy', sequenceTarget(target, 'copy'), STATUS.FAIL, { sourceId: selectedId, reason: '复制控件所指记录不存在' }, 'RECORD_NOT_FOUND')];
      sourceId = sourceRow[idKey];
    }
    if (await press(page, '[data-acc-target]') !== 'clicked') {
      return [result('sequence-copy', sequenceTarget(target, 'copy'), STATUS.FAIL, { sourceId, reason: '列表未渲染可用的复制控件' }, 'MISSING_CONTROL')];
    }
  }
  await READY(page);
  const fields = await editableFields(page);
  if (!fields.length) {
    return [result('sequence-copy', sequenceTarget(target, 'copy'), STATUS.FAIL, { via, sourceId, reason: '复制态编辑器没有可写字段' }, 'NO_FIELDS')];
  }
  const tag = marker();
  // Only one field is touched, so every other value must carry over untouched.
  await page.fill(`#${fields[0].id}`, `${tag}${fields[0].id.replace(/^field-/, '')}`);
  await press(page, PROBE.saveAction);
  const persisted = await waitForStored(page, tag);
  const after = await storeRecords(page);
  const rows = after && Array.isArray(after.value) ? after.value : [];
  const fresh = rows.filter(row => JSON.stringify(row).includes(tag));
  const copied = persisted && fresh.length === 1 && fresh[0][idKey] && fresh[0][idKey] !== sourceId;
  const carried = copied ? fields.slice(1).filter(field => {
    const name = field.id.replace(/^field-/, '');
    return sourceRow[name] !== undefined && String(fresh[0][name]) !== String(sourceRow[name]);
  }).map(field => field.id) : [];
  await press(page, PROBE.leaveAction);
  await READY(page).catch(() => {});
  const landed = new URL(page.url()).pathname.split('/').pop().replace('.html', '');
  const declared = reachableRouteSurface(pageSpec, contract);
  const ok = copied && !carried.length && declared.includes(landed);
  return [result('sequence-copy', sequenceTarget(target, 'copy'), ok ? STATUS.PASS : STATUS.FAIL, {
    via, sourceId, identityField: idKey, newId: fresh[0] && fresh[0][idKey], persisted, fieldsNotCarried: carried,
    carriedBack: landed, declaredSurface: declared,
  }, ok ? undefined : 'COPY_OR_RETURN_MISMATCH')];
}

// F4（保存去向门禁）：页模型声明了 saveNavigation，就必须真的存一次、等一次跳转，再把实际
// 落点与声明对上。写不进字段、存不进盘、等不到落点，只能 FAIL 或 NOT_COVERED——"没触发"
// 不许折成 PASS，否则行为声明又回到没人验证的自由文本。
export async function saveLandingSequence({ page, pageSpec, target }) {
  const declaredNav = pageSpec.saveNavigation;
  const expected = declaredNav === 'stay' ? pageSpec.file : (pageSpec.routes || {})[declaredNav] || null;
  const output = sequenceTarget(target, 'save-landing');
  const stored = await storeRecords(page), rows = stored && Array.isArray(stored.value) ? stored.value : [];
  if (!rows.length) return [result('sequence-save-landing', output, STATUS.NOT_COVERED,
    { saveNavigation: declaredNav, expected, reason: '没有可编辑的既有记录，保存无法真实触发' }, 'NO_EXISTING_RECORD')];
  const idKey = await recordKeyOf(page), before = rows[0], recordId = before[idKey];
  const editor = pageSpec.file + '?id=' + encodeURIComponent(recordId);
  await page.goto(pageRoute(page, editor)); await READY(page);
  const fields = await editableFields(page);
  const protectedKeys = [idKey, ...await page.evaluate(() => [
    window.DeliveryUI?.model?.identity,
    ...(window.DeliveryUI?.model?.foreignIncomingRelations || []).map(item => item.targetKey)
  ].filter(Boolean))];
  let chosen, written;
  const omitted = [];
  for (const field of fields) {
    const key = field.name || field.id.replace(/^field-/, '');
    if (protectedKeys.includes(key)) continue;
    let value;
    if (field.type === 'temporal') {
      value = temporalWitness(field, { differentFrom: before[key] });
      if (value === null) { omitted.push({ field: key, reason: 'NO_VALID_TEMPORAL_ALTERNATIVE' }); continue; }
      await fillTemporal(page, field, value);
    } else if (field.type === 'select') {
      const options = await page.locator('#' + field.id + ' option').evaluateAll(nodes =>
        nodes.filter(node => !node.disabled && node.value).map(node => node.value));
      value = options.find(option => option !== String(before[key] ?? ''));
      if (value === undefined) { omitted.push({ field: key, reason: 'NO_ALTERNATE_OPTION' }); continue; }
      await page.selectOption('#' + field.id, value);
    } else if (['text', 'textarea', 'number', 'date', 'email', 'tel'].includes(field.type)) {
      const input = page.locator('#' + field.id);
      const limits = await input.evaluate(el => ({ min: el.min, max: el.max, step: el.step, pattern: el.pattern, maxLength: el.maxLength }));
      if (limits.pattern) { omitted.push({ field: key, reason: 'PATTERN_REQUIRES_TYPED_WITNESS' }); continue; }
      if (field.type === 'date') {
        value = temporalWitness({ value: field.value, temporal: { kind: 'date', min: limits.min, max: limits.max } }, { differentFrom: before[key] });
        if (value === null) { omitted.push({ field: key, reason: 'NO_VALID_TEMPORAL_ALTERNATIVE' }); continue; }
      } else if (field.type === 'number') {
        const step = Number(limits.step) > 0 ? Number(limits.step) : 1;
        const base = limits.min !== '' ? Number(limits.min) : Number(field.value) || 0;
        value = [base, base + step, base - step].map(number => Number(number.toPrecision(15))).find(number =>
          Number.isFinite(number) && number !== Number(before[key]) &&
          (limits.min === '' || number >= Number(limits.min)) && (limits.max === '' || number <= Number(limits.max)));
        if (value === undefined) { omitted.push({ field: key, reason: 'NO_VALID_NUMERIC_ALTERNATIVE' }); continue; }
      } else {
        value = field.type === 'email' ? marker().replace('验收', 'qa') + '@example.test'
          : field.type === 'tel' ? (String(before[key]) === '13800138000' ? '13800138001' : '13800138000')
          : marker() + key;
        if (limits.maxLength >= 0) value = value.slice(0, limits.maxLength);
        if (!value || value === before[key]) { omitted.push({ field: key, reason: 'NO_VALID_TEXT_ALTERNATIVE' }); continue; }
      }
      await input.fill(String(value)); await input.press('Tab');
      if (!(await input.evaluate(el => el.checkValidity()))) return [result('sequence-save-landing', output, STATUS.NOT_COVERED,
        { saveNavigation: declaredNav, expected, field: key, reason: '候选值不符合该字段声明的原生校验' }, 'NO_VALID_FIELD_WITNESS')];
    } else continue;
    chosen = { ...field, key }; written = { id: field.id, key, value }; break;
  }
  if (!written) return [result('sequence-save-landing', output, STATUS.NOT_COVERED,
    { saveNavigation: declaredNav, expected, omitted, reason: '没有可改变且不属于记录身份的字段' }, 'NO_SAFE_EDIT_FIELD')];
  // Keep the typed value actually entered as the witness. A temporal control's
  // visible text input must never be replaced by a separately invented marker.
  const navigation = declaredNav === 'stay' ? null : page.waitForURL(
    url => url.pathname.split('/').pop() === expected, { timeout: 8000 }).then(() => true).catch(() => false);
  const saveAction = await press(page, PROBE.saveAction);
  if (navigation) await navigation;
  await READY(page).catch(() => {});
  const saved = await page.waitForFunction(({ storageKey, idKey, recordId, written }) => {
    try {
      const rows = JSON.parse(localStorage.getItem(storageKey));
      const matches = Array.isArray(rows) ? rows.filter(row => row[idKey] === recordId) : [];
      return matches.length === 1 && JSON.stringify(matches[0][written.key]) === JSON.stringify(written.value);
    } catch { return false; }
  }, { storageKey: stored.key, idKey, recordId, written }, { timeout: 8000 }).then(() => true).catch(() => false);
  const landed = new URL(page.url()).pathname.split('/').pop();
  const pageKey = await page.evaluate(() => document.body.dataset.pageKey || null).catch(() => null);
  let reopened = false, visibleRecordId = null, reopenedValue = null, observedValue = null;
  let changedOtherFields = [], changedOtherRecords = false, sameRecordCount = false;
  if (saved) {
    await page.reload(); await READY(page);
    // A list has no current editor; reopen the same saved identity explicitly.
    if (declaredNav === 'list') { await page.goto(pageRoute(page, editor)); await READY(page); }
    const after = await storeRecords(page), records = after && Array.isArray(after.value) ? after.value : [];
    const matches = records.filter(row => row[idKey] === recordId), record = matches[0];
    observedValue = record?.[written.key];
    const visible = await page.evaluate(({ idKey, key }) => ({
      id: window.DeliveryUI?.current?.[idKey] ?? null, value: window.DeliveryUI?.current?.[key]
    }), { idKey, key: written.key });
    visibleRecordId = visible.id; reopenedValue = visible.value;
    sameRecordCount = matches.length === 1 && records.length === rows.length;
    reopened = sameRecordCount && isDeepStrictEqual(observedValue, written.value) &&
      visibleRecordId === recordId && isDeepStrictEqual(reopenedValue, written.value);
    changedOtherFields = fields.filter(field => {
      const key = field.name || field.id.replace(/^field-/, '');
      return key !== chosen.key && !isDeepStrictEqual(before[key], record?.[key]);
    }).map(field => field.name || field.id.replace(/^field-/, ''));
    changedOtherRecords = !isDeepStrictEqual(records.filter(row => row[idKey] !== recordId), rows.filter(row => row[idKey] !== recordId));
  }
  const ok = Boolean(saved && reopened && expected && landed === expected && !changedOtherFields.length && !changedOtherRecords);
  return [result('sequence-save-landing', output, ok ? STATUS.PASS : STATUS.FAIL, {
    saveNavigation: declaredNav, expected, landed, pageKey, saveAction, storageKey: stored.key,
    identityField: idKey, recordId, written, saved, reopened, visibleRecordId, reopenedValue,
    observedValue, sameRecordCount, changedOtherFields, changedOtherRecords, omitted
  }, ok ? undefined : 'SAVE_LANDING_MISMATCH')];
}


async function browseSequence({ page, pageSpec, target }) {
  const originalUrl=page.url(),results=[];
  const fields=await page.evaluate(()=>(window.DeliveryUI?.model?.tables?.['main-table']?.columns||[]).filter(column=>column.type==='link'&&column.linkTarget).map(column=>column.key));
  if(!fields.length)return [result('sequence-browse',sequenceTarget(target,'browse'),STATUS.NOT_COVERED,{reason:'没有声明可核对的字段链接目标'},'NO_LINK_TARGET')];
  for(const field of fields){
    await page.goto(originalUrl,{waitUntil:'load',timeout:12000});await READY(page);
    const links=await page.locator(PROBE.browseLink).evaluateAll(nodes=>nodes.map(node=>({id:node.dataset.id,key:node.dataset.key})));
    const rows=[...new Map(links.filter(link=>link.key===field).map(link=>[link.id,link])).values()].slice(0,2);
    if(rows.length<2){results.push(result('sequence-browse',sequenceTarget(target,'browse'),STATUS.NOT_COVERED,{field,reason:'该字段需要至少两条有详情入口的记录',rows:rows.length},'FEWER_THAN_TWO_BROWSE_ROWS'));continue;}
    const checks=[];let failure=null;
    for(const row of rows){
      const link=page.locator(PROBE.browseLink);
      const index=await link.evaluateAll((nodes,wanted)=>nodes.findIndex(node=>node.dataset.id===wanted.id&&node.dataset.key===wanted.key),row);
      if(index<0){failure={reason:'记录详情入口消失',id:row.id};break;}
      const expected=await link.nth(index).evaluate(node=>{
        const ui=window.DeliveryUI,column=ui?.model?.tables?.['main-table']?.columns?.find(item=>item.key===node.dataset.key),target=column?.linkTarget;
        const source=ui?.records?.find(item=>item.id===node.dataset.id);
        return target?{relation:target.relation,file:target.page+'.html',dataset:target.entity,key:target.targetKey,value:target.relation==='foreign-key'?source?.[target.sourceKey]:null,labelKey:target.targetLabelKey??null,displayValue:target.relation==='foreign-key'?source?.[node.dataset.key]:null}:null;
      });
      if(!expected?.file){failure={reason:'无法读取链接目标声明',id:row.id};break;}
      try{
        await Promise.all([page.waitForURL(url=>url.pathname.endsWith('/'+expected.file),{timeout:12000}),link.nth(index).click()]);
        await READY(page);
      }catch(error){failure={reason:'点击后未到达可用的声明详情页面',id:row.id,detail:String(error.message||error).split('\n')[0]};break;}
      const observed=await page.evaluate(({key,labelKey})=>({id:window.DeliveryUI?.current?.id??null,dataset:window.DeliveryUI?.model?.dataset??null,value:key?window.DeliveryUI?.current?.[key]:null,label:labelKey?window.DeliveryUI?.current?.[labelKey]:null,path:location.pathname}),{key:expected.key,labelKey:expected.labelKey});
      checks.push({relation:expected.relation,expectedId:expected.relation==='same-record'?row.id:null,observedId:observed.id,expectedDataset:expected.dataset,observedDataset:observed.dataset,expectedValue:expected.value,observedValue:observed.value,labelKey:expected.labelKey,displayValue:expected.displayValue,observedLabel:observed.label,path:observed.path,file:expected.file,key:field});
      await page.goto(originalUrl,{waitUntil:'load',timeout:12000});await READY(page);
    }
    if(failure){results.push(result('sequence-browse',sequenceTarget(target,'browse'),STATUS.FAIL,{field,...failure},'BROWSE_NAVIGATION_FAILED'));continue;}
    const ok=checks.every(item=>item.path.endsWith('/'+item.file)&&item.expectedDataset===item.observedDataset&&item.observedId&&(item.relation==='same-record'?item.expectedId===item.observedId:item.relation==='foreign-key'&&item.expectedValue===item.observedValue));
    if(!ok){results.push(result('sequence-browse',sequenceTarget(target,'browse'),STATUS.FAIL,{field,checks},'BROWSE_WRONG_RECORD'));continue;}
    if(checks.some(item=>item.relation==='foreign-key'&&!item.labelKey)){results.push(result('sequence-browse',sequenceTarget(target,'browse'),STATUS.NOT_COVERED,{field,checks,reason:'未声明目标显示字段，无法核验来源显示值与目标名称的一致性'},'FOREIGN_LABEL_NOT_DECLARED'));continue;}
    const labelsMatch=checks.every(item=>item.relation!=='foreign-key'||(typeof item.displayValue==='string'&&item.displayValue.trim()&&item.displayValue===item.observedLabel));
    results.push(result('sequence-browse',sequenceTarget(target,'browse'),labelsMatch?STATUS.PASS:STATUS.FAIL,{field,checks},labelsMatch?undefined:'BROWSE_LABEL_MISMATCH'));
  }
  return results;
}

// A stored row precedes the transaction's afterCommit callback. Do not start another
// navigation until the declared destination (or visible stay feedback) proves completion.
export function foreignSaveEvidenceInPage(expected) {
  const ui=window.DeliveryUI,url=new URL(location.href),destination=new URL(expected.url);
  const visible=node=>{
    if(!node)return false;
    const rect=node.getBoundingClientRect();
    if(!rect.width||!rect.height)return false;
    for(let el=node;el;el=el.parentElement){const style=getComputedStyle(el);if(el.hidden||style.display==='none'||style.visibility!=='visible'||Number(style.opacity)===0)return false;}
    return true;
  };
  const text=node=>String(node?.tagName==='SELECT'?node.selectedOptions[0]?.textContent:node&&'value'in node?node.value:node?.innerText??'').replace(/\s+/g,' ').trim();
  const equal=row=>row?.id===expected.recordId&&row?.[expected.sourceKey]===expected.value&&row?.[expected.displayKey]===expected.label;
  const row=expected.navigation==='list'?(ui?.records||[]).find(row=>row.id===expected.recordId):ui?.current;
  const rowNode=expected.navigation==='list'?[...document.querySelectorAll('tbody tr[data-row]')].find(node=>node.dataset.row===expected.recordId):null;
  const fieldNodes=expected.navigation==='list'?(rowNode?[...rowNode.querySelectorAll('[data-key],[data-column-key]')].filter(node=>(node.dataset.key||node.dataset.columnKey)===expected.displayKey):[]):
    [...document.querySelectorAll('[id],[data-field]')].filter(node=>node.id==='field-'+expected.displayKey||node.dataset.field===expected.displayKey);
  const labelVisible=fieldNodes.some(node=>visible(node)&&text(node)===String(expected.label).replace(/\s+/g,' ').trim());
  const successVisible=[...document.querySelectorAll('[data-ui="message"] .bip-message-success')].some(node=>visible(node)&&[...node.querySelectorAll('.bip-message-content')].some(content=>visible(content)&&/^(保存成功|已保存)$/.test(text(content))));
  const queryId=url.searchParams.get('id');
  const queryMatches=expected.navigation==='list'||(expected.navigation==='detail'?queryId===String(expected.recordId):
    queryId===expected.editorQueryId&&(!queryId||queryId===String(expected.recordId)));
  const evidence={navigation:expected.navigation,path:url.pathname,recordId:row?.id??null,dataset:ui?.model?.dataset??null,
    value:row?.[expected.sourceKey]??null,label:row?.[expected.displayKey]??null,queryId,labelVisible,
    busy:Boolean(ui?.businessBusy||document.body?.getAttribute('aria-busy')==='true'),dirty:Boolean(ui?.dirty),editing:Boolean(ui?.editing),successVisible};
  evidence.matches=url.origin===destination.origin&&url.pathname===destination.pathname&&queryMatches&&
    evidence.dataset===expected.dataset&&equal(row)&&labelVisible&&!evidence.busy&&!evidence.dirty&&
    (expected.navigation!=='stay'||(!evidence.editing&&successVisible));
  return expected.waitForMatch?(evidence.matches?evidence:false):evidence;
}

// Exercise each declared association separately. All writes stay in this browser
// context and are restored even when a navigation or save fails.
export async function foreignMutationSequence({page,pageSpec,target,field,action}) {
  const out=sequenceTarget(target,'foreign-'+action),id='sequence-foreign-'+action,originalUrl=page.url();
  const snapshot=await page.evaluate(()=>({local:Object.fromEntries(Object.keys(localStorage).map(key=>[key,localStorage.getItem(key)])),session:Object.fromEntries(Object.keys(sessionStorage).map(key=>[key,sessionStorage.getItem(key)]))}));
  const uncovered=(reason,code)=>Object.assign(new Error(reason),{notCoveredCode:code});
  let outcome;
  try {
    const initial=await page.evaluate(({field})=>{
      const ui=window.DeliveryUI,column=ui?.model?.tables?.['main-table']?.columns?.find(item=>item.key===field);
      return {link:column?.linkTarget,record:ui?.records?.[0]??null};
    },{field});
    if(!initial.link?.targetLabelKey) throw uncovered('未声明目标显示字段，无法可靠选择关联','FOREIGN_LABEL_NOT_DECLARED');
    if(action==='edit'&&(!initial.record?.id||!pageSpec.routes?.edit)) throw uncovered('没有可编辑记录或编辑路由','FOREIGN_NO_EDIT_RECORD');
    if(action==='edit') {await page.goto(pageRoute(page,`${pageSpec.routes.edit}?id=${encodeURIComponent(initial.record.id)}`));await READY(page);}
    else if(!await openEditor({page,pageSpec})) throw uncovered('没有可用的新增入口','NO_CREATE_ENTRY');
    const binding=await page.evaluate(field=>(window.DeliveryUI?.model?.foreignEditBindings||[]).find(item=>item.displayKey===field)||null,field);
    const control=page.locator('[data-ui="select"]').filter({has:page.locator(`input[data-foreign-display="${field}"]`)});
    if(!binding?.targetLabelKey||await control.count()!==1) throw uncovered('编辑页未提供可核验的关联选择器','FOREIGN_SELECTOR_UNAVAILABLE');
    const options=await page.evaluate(binding=>window.DeliveryUI.foreignOptions(binding),binding);
    const current=initial.record?.[binding.sourceKey],index=options.findIndex(option=>option.value&&option.value!==current);
    if(index<0) throw uncovered('没有可改选的不同目标记录','FOREIGN_NO_ALTERNATE');
    const chosen=options[index],tag=marker();
    if(action==='create') {const fields=await editableFields(page);if(!fields.length)throw uncovered('新增页没有可写字段','NO_FIELDS');await fill(page,fields,tag);}
    await control.getByRole('combobox').click({timeout:4000});
    const visibleOptions=page.getByRole('listbox').getByRole('option');
    await visibleOptions.first().waitFor({state:'visible',timeout:4000});
    const matching=await visibleOptions.evaluateAll((nodes,value)=>nodes.flatMap((node,index)=>node.getAttribute('data-value')===value?[index]:[]),String(chosen.value));
    if(matching.length!==1)throw Error('关联目标选项必须唯一：'+String(chosen.value)+'，匹配 '+matching.length+' 项');
    await visibleOptions.nth(matching[0]).click({timeout:4000});
    const completion=await page.evaluate(()=>{
      const ui=window.DeliveryUI,model=ui.model,fromDetail=Boolean(ui.editIntent?.returnPage);
      const navigation=model.saveNavigation||(fromDetail||model.routes?.detail?'detail':'stay');
      const route=navigation==='stay'?location.href:navigation==='detail'&&fromDetail&&!model.saveNavigation?
        model.detailReturnRoutes?.[ui.editIntent.returnPage]||model.routes?.detail:model.routes?.[navigation];
      if(!['list','detail','stay'].includes(navigation)||!route||!ui.namespace||!model.dataset)return null;
      return {navigation,url:new URL(route,location.href).href,dataset:model.dataset,editorQueryId:new URL(location.href).searchParams.get('id'),storageKey:ui.namespace+':records:'+model.dataset};
    });
    if(!completion)throw Error('无法核验关联保存的声明目的地与数据集');
    const destination=new URL(completion.url);
    // Attach rejection handling immediately: a failed save must not leave an unhandled waiter.
    const navigation=completion.navigation==='stay'?null:page.waitForURL(url=>url.origin===destination.origin&&url.pathname===destination.pathname,{waitUntil:'load',timeout:12000})
      .then(()=>({ok:true}),error=>({ok:false,error:String(error.message||error).split('\n')[0]}));
    if(await press(page,PROBE.saveAction)!=='clicked') throw Error('关联选择后保存控件不可用');
    const storageMatch={storageKey:completion.storageKey,action,id:initial.record?.id,tag,sourceKey:binding.sourceKey,displayKey:field,value:chosen.value,label:chosen.foreignLabel};
    const stored=await page.waitForFunction(({storageKey,action,id,tag,sourceKey,displayKey,value,label})=>{
      try {const rows=JSON.parse(localStorage.getItem(storageKey));return Array.isArray(rows)&&rows.some(row=>(action==='edit'?row.id===id:JSON.stringify(row).includes(tag))&&row[sourceKey]===value&&row[displayKey]===label);}catch{return false;}
    },storageMatch,{timeout:8000}).then(()=>true).catch(()=>false);
    if(!stored) throw Error('关联选择后没有保存对应名称与编码');
    if(navigation){const landed=await navigation;if(!landed.ok)throw Error('关联保存未完成声明跳转：'+landed.error);await READY(page);}
    // Read the row in the settled destination; a JSHandle from the editor can be
    // destroyed by the legitimate afterCommit navigation between wait and jsonValue.
    const saved=await page.evaluate(({storageKey,action,id,tag,sourceKey,displayKey,value,label})=>{
      try {const rows=JSON.parse(localStorage.getItem(storageKey));return Array.isArray(rows)&&rows.find(row=>(action==='edit'?row.id===id:JSON.stringify(row).includes(tag))&&row[sourceKey]===value&&row[displayKey]===label)||null;}catch{return null;}
    },storageMatch);
    if(!saved?.id)throw Error('关联提交完成后没有读回同一名称与编码');
    const expected={...completion,recordId:saved.id,sourceKey:binding.sourceKey,displayKey:field,value:chosen.value,label:chosen.foreignLabel};
    if(!navigation)await page.waitForFunction(foreignSaveEvidenceInPage,{...expected,waitForMatch:true},{timeout:12000});
    const saveCompletion=await page.evaluate(foreignSaveEvidenceInPage,expected);
    if(!saveCompletion.matches)throw Error('关联保存目的地、记录或提交反馈不一致：'+JSON.stringify(saveCompletion));
    await page.goto(originalUrl,{waitUntil:'load',timeout:12000});await READY(page);
    const row=await page.evaluate(({action,id,tag})=>(window.DeliveryUI?.records||[]).find(item=>action==='edit'?item.id===id:JSON.stringify(item).includes(tag))||null,{action,id:initial.record?.id,tag});
    if(!row?.id||row[binding.sourceKey]!==chosen.value||row[field]!==chosen.foreignLabel)throw Error('返回列表后未读回选中的关联');
    const links=page.locator(PROBE.browseLink),linkIndex=await links.evaluateAll((nodes,wanted)=>nodes.findIndex(node=>node.dataset.id===wanted.id&&node.dataset.key===wanted.field),{id:row.id,field});
    if(linkIndex<0)throw Error('保存后的关联入口不存在');
    await Promise.all([page.waitForURL(url=>url.pathname.endsWith('/'+binding.page+'.html'),{timeout:12000}),links.nth(linkIndex).click()]);await READY(page);
    const observed=await page.evaluate(binding=>({dataset:window.DeliveryUI?.model?.dataset,key:window.DeliveryUI?.current?.[binding.targetKey],label:window.DeliveryUI?.current?.[binding.targetLabelKey]}),binding);
    if(observed.dataset!==binding.entity||observed.key!==chosen.value||observed.label!==chosen.foreignLabel)throw Error('重开目标与保存的关联不一致');
    outcome=result(id,out,STATUS.PASS,{field,recordId:row.id,sourceKey:binding.sourceKey,targetKey:binding.targetKey,targetLabelKey:binding.targetLabelKey,selectedKey:chosen.value,selectedLabel:chosen.foreignLabel,observed,saveCompletion});
  } catch(error) {outcome=result(id,out,error.notCoveredCode?STATUS.NOT_COVERED:STATUS.FAIL,{field,reason:String(error.message||error).split('\n')[0]},error.notCoveredCode||'FOREIGN_EDIT_FAILED');}
  finally {
    try {
      await page.goto(originalUrl,{waitUntil:'load',timeout:12000});
      await page.evaluate(saved=>{for(const [storage,values] of [[localStorage,saved.local],[sessionStorage,saved.session]]){storage.clear();for(const [key,value] of Object.entries(values))storage.setItem(key,value);}},snapshot);
      await page.reload({waitUntil:'load',timeout:12000});await READY(page);
      const restored=await page.evaluate(()=>({local:Object.fromEntries(Object.keys(localStorage).map(key=>[key,localStorage.getItem(key)])),session:Object.fromEntries(Object.keys(sessionStorage).map(key=>[key,sessionStorage.getItem(key)]))}));
      if(['local','session'].some(kind=>JSON.stringify(Object.entries(restored[kind]).sort())!==JSON.stringify(Object.entries(snapshot[kind]).sort())))throw Error('关联验收未能恢复浏览器存储');
    } catch(error) {
      outcome=result(id,out,STATUS.FAIL,{field,reason:String(error.message||error).split('\n')[0],originalOutcome:outcome},'FOREIGN_RESTORE_FAILED');
    }
  }
  return [outcome];
}

// Exercise the declared header return through a real, declared editor entry.
// An explicitly read-only detail has no edit action; its list can own that entry.
export async function returnLandingSequence({page,contract,pageSpec,target}) {
  const pages=contract.pages||[], incoming=pages.find(p=>p.dataset===pageSpec.dataset&&p.routes?.edit===pageSpec.file&&/DetailPage(?!.*Edit)/.test(p.template||''));
  const label=sequenceTarget(target,'return-landing'), detail=pageSpec.routes?.detail||incoming?.file, expected=pageSpec.routes?.list;
  const detailSpec=pages.find(p=>p.file===detail&&p.dataset===pageSpec.dataset);
  const viaDetail=Boolean(detailSpec?.required?.includes('edit'));
  const listSpec=pages.find(p=>p.file===expected&&p.dataset===pageSpec.dataset&&p.routes?.edit===pageSpec.file&&p.required?.includes('edit'));
  const rows=(await storeRecords(page))?.value || [];
  if(!expected || !rows.length) return [result('sequence-return-landing',label,STATUS.NOT_COVERED,{reason:'缺少列表路由或既有记录，无法实测进入编辑后的返回'},'NO_RETURN_ROUTE_OR_RECORD')];
  try {
    const idKey=await recordKeyOf(page),id=rows[0][idKey];
    if(id==null)return [result('sequence-return-landing',label,STATUS.NOT_COVERED,{reason:'记录没有可用身份'},'NO_RETURN_RECORD_ID')];
    if(!viaDetail&&!listSpec)return [result('sequence-return-landing',label,STATUS.NOT_COVERED,{reason:'没有声明指向当前编辑页的详情或列表编辑入口'},'NO_ENTRY_EDIT')];
    await page.goto(pageRoute(page,`${viaDetail?detail:expected}?id=${encodeURIComponent(id)}`));await READY(page);
    let edit;
    if(viaDetail)edit=page.locator('[data-action="record-edit"]:visible').first();
    else {
      const candidates=page.locator('[data-row-action="edit"]:visible');
      const index=await candidates.evaluateAll((nodes,id)=>nodes.findIndex(node=>(node.closest('[data-row]')?.dataset.row||node.dataset.id)===id),String(id));
      if(index>=0)edit=candidates.nth(index);
    }
    if(!edit||!await edit.isVisible())return [result('sequence-return-landing',label,STATUS.NOT_COVERED,{reason:(viaDetail?'详情':'列表对应记录')+'没有可见编辑入口'},'NO_ENTRY_EDIT')];
    await Promise.all([page.waitForURL(url=>url.pathname.split('/').pop()===pageSpec.file,{timeout:8000}),edit.click()]);await READY(page);
    const opened=await page.evaluate(key=>({id:window.DeliveryUI?.current?.[key],dataset:window.DeliveryUI?.model?.dataset}),idKey);
    if(opened.id!==id||opened.dataset!==pageSpec.dataset)throw Error('编辑入口打开了错误记录或数据集');
    const back=page.locator('[data-action="record-back"][data-required-return]:visible').first();
    if(!await back.isVisible())return [result('sequence-return-landing',label,STATUS.FAIL,{reason:'编辑页缺少声明的顶部返回'},'NO_HEADER_RETURN')];
    await Promise.all([page.waitForURL(url=>url.pathname.split('/').pop()===expected,{timeout:8000}),back.click()]);
    await READY(page);
    const landed=new URL(page.url()).pathname.split('/').pop(),after=(await storeRecords(page))?.value;
    if(!isDeepStrictEqual(rows,after))throw Error('顶部返回意外修改了业务记录');
    return [result('sequence-return-landing',label,STATUS.PASS,{expected,landed,recordId:id,recordsUnchanged:true,via:viaDetail?'detail-edit-header-return':'list-edit-header-return'})];
  } catch(error) {return [result('sequence-return-landing',label,STATUS.FAIL,{expected,landed:new URL(page.url()).pathname.split('/').pop(),reason:String(error.message).split('\n')[0]},'RETURN_LANDING_MISMATCH')];}
}

async function mobileReadonlyRouteSequence({page,pageSpec,target}) {
  const scoped = sequenceTarget(target,'browse');
  const action = page.locator('[data-record-id] [data-action="record-browse"]').first();
  if (!await action.count()) return result('sequence-mobile-readonly-route',scoped,STATUS.NOT_COVERED,{reason:'列表没有可打开的记录'},'NO_EXISTING_RECORD');
  const recordId = await action.evaluate(node=>node.closest('[data-record-id]').dataset.recordId);
  try {
    await action.click({timeout:4000});
    const documentId = (await page.locator('[data-browse-number]').first().textContent({timeout:4000})).trim();
    if (!new URL(page.url()).pathname.endsWith('/'+pageSpec.routes.detail) || documentId !== recordId) throw Error('详情路由或记录编号不匹配');
    await page.locator('[data-action="browse-back"]').click({timeout:4000});
    if (!new URL(page.url()).pathname.endsWith('/'+pageSpec.file)) throw Error('没有返回对应列表');
    return result('sequence-mobile-readonly-route',scoped,STATUS.PASS,{recordId,returned:true});
  } catch(error) {
    return result('sequence-mobile-readonly-route',scoped,STATUS.FAIL,{reason:String(error.message).split('\n')[0],recordId},'MOBILE_READONLY_ROUTE_FAILED');
  }
}

async function workbenchSequences({page, target, declared, url}) {
  const results = [];
  const selector = '#categories [data-category]';
  const switchTo = async index => {
    const tab = page.locator(selector).nth(index);
    const label = await tab.getAttribute('data-category');
    await tab.click({timeout:4000});
    if (await page.locator(selector+'[aria-pressed="true"]').getAttribute('data-category') !== label) throw Error('工作台页签未切换：'+label);
    return label;
  };
  async function check(action, test) {
    if (!declared.has(action)) return;
    const scoped = sequenceTarget(target,action);
    try { results.push(result('sequence-workbench-'+action,scoped,STATUS.PASS,await test())); }
    catch(error) { results.push(result('sequence-workbench-'+action,scoped,STATUS.FAIL,{reason:String(error.message).split('\n')[0]},'WORKBENCH_INTERACTION_FAILED')); }
  }
  await check('switch-tab',async () => {
    const tabs = [];
    const count = await page.locator(selector).count();
    if (count < 2) throw Error('找不到可切换的分类页签');
    for (let index = 0; index < count; index++) tabs.push(await switchTo(index));
    return {tabs};
  });
  await check('search',async () => {
    await page.locator('[data-action="workbench-search"]').click({timeout:4000});
    const input = page.locator('#sheet input[type="search"]');
    const matches = page.locator('#app-results a[data-workbench-route]');
    const label = await matches.first().getAttribute('data-app',{timeout:4000});
    const query = label.trim().slice(0,2).toLowerCase();
    await input.fill(query);
    const found = await matches.evaluateAll(items=>items.map(item=>[item.dataset.app,item.dataset.domain]));
    if (!found.length || !found.every(values=>values.some(text=>text.toLowerCase().includes(query)))) throw Error('搜索结果与输入不一致');
    await input.fill('~__missing_workbench_app__~');
    if (await matches.count() || !(await page.locator('#app-results').textContent()).includes('没有找到')) throw Error('缺少无匹配结果状态');
    await page.locator('#sheet-close').click({timeout:4000});
    return {query, matches:found.length, noResult:true};
  });
  await check('navigate',async () => {
    const checked = new Set();
    const tabCount = await page.locator(selector).count();
    for (let index = 0; index < tabCount; index++) {
      await switchTo(index);
      const routes = await page.locator('main a[href]').evaluateAll(items=>items.map(item=>item.getAttribute('href')));
      for (const route of new Set(routes)) {
        if (checked.has(route)) continue;
        const link = page.locator('main a[href="' + route + '"]').first();
        await link.click({timeout:4000});
        if (!page.url().endsWith('/'+route) || !await page.locator('body[data-mobile-page="mobile-list-card"]').count()) throw Error('未打开业务列表：'+route);
        await page.getByRole('link',{name:'返回工作台'}).click({timeout:4000});
        if (!await page.locator('body[data-mobile-page="mobile-workbench"]').count()) throw Error('列表无法返回工作台：'+route);
        checked.add(route);
        await page.goto(url,{waitUntil:'load',timeout:12000});
        await switchTo(index);
      }
    }
    if (!checked.size) throw Error('找不到业务应用入口');
    return {routes:[...checked], returnVerified:true};
  });
  return results;
}

export async function runSequences({ page, contract, pageSpec, target, url }) {
  const declared = new Set(pageSpec.required || []);
  const results = [];
  const reset = async () => {
    await page.goto(url, { waitUntil: 'load', timeout: 12000 });
    await page.waitForFunction(settledHere, null, { timeout: 12000 });
  };
  if (pageSpec.template === 'mobile-workbench') {
    await reset();
    return workbenchSequences({page,target,declared,url});
  }
  if(pageSpec.inlineAlerts?.length){await reset();results.push(...await inlineAlertSequences({page,pageSpec,target}));}
  const detail = contract.pages.find(item=>item.file===pageSpec.routes.detail);
  if (contract.platform==='mobile' && declared.has('browse') && ['mobile-detail-browse','mobile-detail-flow-browse'].includes(detail?.template)) {
    await reset();
    results.push(await mobileReadonlyRouteSequence({page,pageSpec,target}));
  }
  const treeMaintenance=Boolean(pageSpec.treeMaintenance);
  if(treeMaintenance){await reset();results.push(...await treeNodeActionSequences({page,pageSpec,target,temporalWitness,fillTemporal}));}
  const dashboard = pageSpec.kind === 'dashboard' || pageSpec.template === 'StandardDashboardTinperTemplate';
  if (dashboard) {
    await reset();
    results.push(...await dashboardSequences({page,pageSpec,target}));
  }
  for (const [verb, run] of [['search', searchSequence], ['advanced-search', advancedSearchSequence], ['browse', browseSequence], ['delete', deleteSequence], ['create', createSequence], ['edit', editSequence], ['copy', copySequence]]) {
    if (treeMaintenance&&TREE_NODE_ACTIONS.includes(verb))continue;
    if (dashboard && verb === 'search') continue;
    if (verb === 'advanced-search') {
      if (contract.platform !== 'pc' || !['StandardListTinperTemplate', 'ApiSupportPublish'].includes(pageSpec.template)) continue;
      await reset();
      const visible = await page.locator(PROBE.advancedOpen).first().isVisible().catch(() => false);
      if (!declared.has(verb) && !visible) continue;
      results.push(...await run({ page, contract, pageSpec, target }));
      continue;
    }
    if (!declared.has(verb)) continue;
    if (verb === 'delete' && (contract.platform !== 'pc' || pageSpec.template !== 'StandardListTinperTemplate')) continue;
    if (verb==='browse' && (contract.platform!=='pc' || !['StandardListTinperTemplate','ApiSupportPublish'].includes(pageSpec.template))) continue;
    await reset();
    const dialog=pageSpec.businessDialogs?.find(item=>item.trigger.action===verb);
    if(dialog){const row=await businessDialogSequence({page,pageSpec,target,spec:dialog,temporalWitness,fillTemporal});results.push(row,...(row.evidence?.inlineAlerts||[]));}
    else results.push(...await run({ page, contract, pageSpec, target }));
  }
  // Generic CRUD probes do not exercise the association; test it independently.
  if (contract.platform==='pc' && ['StandardListTinperTemplate','ApiSupportPublish'].includes(pageSpec.template) && (declared.has('create') || declared.has('edit'))) {
    await reset();
    const fields=await page.evaluate(()=>(window.DeliveryUI?.model?.tables?.['main-table']?.columns||[]).filter(column=>column.linkTarget?.relation==='foreign-key').map(column=>column.key));
    for(const field of fields)for(const action of ['create','edit'])if(declared.has(action)&&!pageSpec.businessDialogs?.some(dialog=>dialog.trigger.action===action)){await reset();results.push(...await foreignMutationSequence({page,pageSpec,target,field,action}));}
  }
  if(contract.platform==='pc'&&pageSpec.requiredFields?.length)results.push(...await requiredRuleSequences({page,pageSpec,target,url}));
  if (pageSpec.returnNavigation === 'list' && /edit/i.test(pageSpec.template || '')) {
    await reset();
    results.push(...await returnLandingSequence({page,contract,pageSpec,target}));
  }
  if (pageSpec.saveNavigation && /edit/i.test(pageSpec.template || '')) {
    await reset();
    results.push(...await saveLandingSequence({ page, pageSpec, target }));
  }
  return results;
}

// F68：需求第三段逐字要求"取消切换应保留输入，确认后切换记录"，编辑页还要有保存与取消闭环。
//
// 这条序列把控件真的点下去：进编辑 → 写一个看得见的值 → 点另一条记录 → 分别在确认框上点取消与确定，
// 然后比较记录身份与输入值的前后变化。三条纪律是这一轮评审逼出来的，别再退回去：
//   1) 选择器全部来自 contract 的 INTERACTION_PROBE，序列里不许出现产品私有类名；
//   2) 身份只认"被测那个文档"自己的状态，别的窗口（例如来源列表）换了记录不算答案；
//   3) 造不出脏态、等不到确认框，就是 NOT_COVERED／FAIL，绝不写成 PASS。
const SWITCH_IDS = ['sequence-cancel-switch', 'sequence-confirm-switch', 'sequence-input-protection', 'sequence-save-persist', 'sequence-cancel-discard'];

const editState = source => source.evaluate(PROBE.recordIdentity).catch(() => null);
const frameByFile = (page, file) => page.frames().find(entry => (entry.url().split('?')[0].split('/').pop() || '') === file) || null;

// 出现类断言等条件；缺席类断言只能观察一个有界窗口，把窗口长度与读到什么都写进证据。
const awaitDialog = async (source, timeout = 8000) => {
  const at = Date.now();
  try {
    await source.waitForFunction(selector => Boolean(document.querySelector(selector)), PROBE.confirmDialogOpen, { timeout });
    return { appeared: true, waitedMs: Date.now() - at };
  } catch {
    return { appeared: false, waitedMs: Date.now() - at };
  }
};
const awaitDialogGone = async (source, timeout = 4000) => {
  const at = Date.now();
  try {
    await source.waitForFunction(selector => !document.querySelector(selector), PROBE.confirmDialog, { timeout });
    return { gone: true, waitedMs: Date.now() - at };
  } catch {
    return { gone: false, waitedMs: Date.now() - at };
  }
};
const dialogPresent = source => source.evaluate(selector => Boolean(document.querySelector(selector)), PROBE.confirmDialog).catch(() => null);
const dialogTitle = source => source.evaluate(selector => document.querySelector(selector)?.textContent?.trim() ?? null, PROBE.confirmTitle).catch(() => null);
const dialogButtons = source => source.evaluate(selector => [...document.querySelectorAll(`${selector} button`)].map(button => button.textContent.trim()), PROBE.confirmButtons).catch(() => []);
// 宿主自己声明的状态条：读不到就返回 null，让调用方区分"没有这个控件"与"控件说是空的"。
const readHostStatus = source => source.evaluate(selector => document.querySelector(selector)?.textContent?.trim() ?? null, PROBE.hostStatus).catch(() => null);
// 宿主的拒绝说明是 postMessage 往返之后才写进状态条的：点完立刻读，读到的是上一句话或者空串，
// 那不是"没说话"，是"没等它说完"。有界轮询到有文本为止，并把等了多久、等到没有一起写进证据（评审 B 路 P2-3）。
// 控件在不在，与它有没有话要说，是两件事：只有前者能区分"产品没做这个界面"与"界面存在但这次没说话"。
const hostStatusWidget = source => source.evaluate(selector => (document.querySelector(selector) ? 'present' : 'absent'), PROBE.hostStatus).catch(() => 'unreadable');
async function awaitHostStatus(source, timeoutMs = 1500) {
  const widget = await hostStatusWidget(source);
  const at = Date.now();
  for (;;) {
    const value = await readHostStatus(source);
    if (typeof value === 'string' && value.trim() !== '') return { value, waitedMs: Date.now() - at, sawText: true, widget };
    if (Date.now() - at >= timeoutMs) return { value, waitedMs: Date.now() - at, sawText: false, widget };
    await new Promise(resolve => setTimeout(resolve, 60));
  }
}
const fieldRead = (source, id) => source.evaluate(name => {
  const el = document.querySelector(`#${name}`);
  return el ? String(el.value) : null;
}, id).catch(() => null);

// 选择用户可点的纯文本区域；滚动和定位不能绕过浏览器的命中、可见性及可用性检查。
const clickRow = async (frame, rowId) => {
  const sequenceCell = frame.locator(PROBE.rowSequenceCell(rowId));
  const cell = (await sequenceCell.count()) ? sequenceCell : frame.locator(PROBE.rowPlainCell(rowId)).first();
  if (!(await cell.count())) return { clicked: false, via: 'absent', reason: '行内没有可点的纯文本单元格' };
  const target = cell.first();
  await target.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
  const box = await target.boundingBox().catch(() => null);
  const position = { x: 2, y: Math.max(1, Math.round((box ? box.height : 20) / 2)) };
  const attempted = { clicked: false, via: null, position, cellSize: box ? `${Math.round(box.width)}x${Math.round(box.height)}` : null };
  try {
    await target.click({ position, timeout: 3000 });
    return { ...attempted, clicked: true, via: 'normal' };
  } catch (error) {
    return { ...attempted, via: 'blocked', reason: String(error.message || error).split('\n')[0], detail: String(error.message || error).slice(0, 2000) };
  }
};

const switchTarget = (target, slot, name) => sequenceTarget({ ...target, slot }, name);

// 验收只接受普通用户能完成的点击。先正常滚动，再由浏览器核对可见性、可用性和命中目标；
// 被遮挡、禁用或仍不可达就保留失败证据，不能靠 force 发送指针事件后宣称动作已完成。
export const pressReachable = async (source, selector) => {
  const locator = source.locator(selector).first();
  const count = await locator.count().catch(() => 0);
  if (!count) return { via: 'absent', reason: '控件不存在', count: 0 };
  await locator.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
  try {
    await locator.click({ timeout: 3000 });
    return { via: 'normal', count };
  } catch (error) {
    return { via: 'blocked', reason: String(error.message || error).split('\n')[0],
      detail: String(error.message || error).slice(0, 2000), count,
      visible: await locator.isVisible().catch(() => false), enabled: await locator.isEnabled().catch(() => false) };
  }
};
const clicked = outcome => Boolean(outcome) && outcome.via === 'normal';

// 取消丢弃这一半的入口控件用**有界等待＋每轮重定位**（每轮重新取 locator，不复用旧句柄）。
// 为什么：一次瞬时 count() 会把"模板还没重画出来"读成"控件不存在"，而旧写法把"控件当时取不到"
// 与"点了取消却没丢弃"折进同一个 CANCEL_DID_NOT_DISCARD——本轮盘上实测同一提交同一命令两笔读数
// 一笔 PASS 一笔 FAIL，红正落在那次瞬时计数上（触发条件仍未确认，所以这里只修取证时序，不猜负载根因）。
// 等待只为了不冤枉产品，不是为了放行：只在 via=absent 时重试（blocked 直接具名失败，
// 不该靠轮询掩盖），到点仍不可达照旧是 FAIL，另具一个码，绝不折成 NOT_COVERED 或 PASS；
// selector／frame URL／逐轮计数与可见性／页面模式／dirty／前后存储与实际动作都留在证据里。
const pressReachableWithin = async (page, source, selector, { budgetMs = 6000, stepMs = 200, label = null } = {}) => {
  const startedAt = Date.now();
  const attempts = [];
  let outcome = null;
  for (;;) {
    outcome = await pressReachable(source, selector);
    attempts.push({
      atMs: Date.now() - startedAt, via: outcome.via, count: outcome.count ?? null,
      reason: outcome.reason ?? null, detail: outcome.detail ?? null,
    });
    if (clicked(outcome) || outcome.via !== 'absent') break;
    if (Date.now() - startedAt >= budgetMs) break;
    await page.waitForTimeout(stepMs);
  }
  return {
    ...outcome, label, selector, frameUrl: String(source.url ? source.url() : ''),
    budgetMs, stepMs, waitedMs: Date.now() - startedAt, rounds: attempts.length, attempts,
    reached: clicked(outcome), pageMode: await editState(source),
  };
};

export async function cancelSwitchSequence({ page, contract, frames, target }) {
  const relationship = (contract.composition?.relationships || []).find(entry => entry.type === 'record');
  const hostSlot = relationship ? relationship.to : 'detail';
  const listFrame = relationship ? frames.get(relationship.from) : null;
  const hostFrame = frames.get(hostSlot);
  const editPage = (contract.pages || []).find(entry => String(entry.template || '').includes(PROBE.editTemplateMarker));
  const rows = listFrame ? await rowSnapshot(listFrame).catch(() => []) : [];
  const row = id => SWITCH_IDS.map(name => switchTarget(target, hostSlot, name.replace('sequence-', '')));
  const notCovered = (reason, code, extra = {}) => SWITCH_IDS.map(id => result(id, switchTarget(target, hostSlot, id.replace('sequence-', '')),
    STATUS.NOT_COVERED, { reason, ...extra }, code));

  if (!listFrame || !hostFrame) return notCovered('本视口没有可用的来源列表或目标 Pane（被收起或未展开）', 'NO_PANES', { from: relationship ? relationship.from : null, to: hostSlot });
  if (!editPage) return notCovered('本方向的交付里没有编辑页，取消切换没有发生的场所', 'NO_EDIT_PAGE');
  if (rows.length < 2) return notCovered(`来源列表只有 ${rows.length} 行，切换需要两条记录`, 'FEW_ROWS', { rows: rows.length });

  const early = (status, reason, code, extra = {}) => SWITCH_IDS.map(id => result(id, switchTarget(target, hostSlot, id.replace('sequence-', '')),
    status, { reason, ...extra }, code));
  const editFile = `${editPage.key}.html`;
  const openAt = Date.now();
  const pressed = await pressReachable(hostFrame, PROBE.editAction);
  if (!clicked(pressed)) return early(STATUS.FAIL, '目标 Pane 的编辑入口不可操作', 'EDIT_CONTROL_UNREACHABLE', { pressed, expects: editFile });
  let edit = null;
  while (Date.now() - openAt < 12000) {
    edit = frameByFile(page, editFile);
    if (edit) {
      await edit.waitForFunction(settledHere, null, { timeout: 6000 }).catch(() => {});
      break;
    }
    await page.waitForTimeout(120);
  }
  if (!edit) {
    return early(STATUS.FAIL, `目标 Pane 声明了编辑，但 ${Date.now() - openAt}ms 内没换成编辑文档（点击结果 ${pressed.via}）`, 'EDIT_NOT_OPENED', {
      pressed, expects: editFile, frames: page.frames().map(entry => (entry.url().split('/').pop() || '').split('?')[0]),
    });
  }

  const fields = await editableFields(edit);
  const field = fields.find(entry => entry.type !== 'select' && !numeric(entry.type) && entry.type !== 'date') || fields[0];
  if (!field) return early(STATUS.FAIL, '编辑文档里没有可写字段，输入保护无法验证', 'NO_FIELDS', { fields: fields.length });

  const out = [];
  const home = await editState(edit);
  if (!home || !home.recordId) {
    return early(STATUS.FAIL, '编辑文档不暴露可观察的记录身份（DeliveryUI.current.id 读不到），切换前后无法比较', 'NO_OBSERVABLE_IDENTITY', { state: home });
  }
  const token = marker();
  await edit.fill(`#${field.id}`, token).catch(() => {});
  const typed = await fieldRead(edit, field.id);
  const afterType = await editState(edit);
  if (typed !== token || !afterType || afterType.dirty !== true) {
    return early(STATUS.FAIL, '写入字段后没有进入"未保存修改"状态，取消/确认路径的前提不成立', 'NOT_DIRTY_AFTER_TYPING', {
      field: field.id, token, typedValue: typed, dirty: afterType ? afterType.dirty : null, editing: afterType ? afterType.editing : null,
    });
  }

  const otherRow = rows.find(entry => entry.id !== home.recordId) || rows[1];
  const emit = (id, status, evidence, code) => out.push(result(id, switchTarget(target, hostSlot, id.replace('sequence-', '')), status, evidence, code));

  // 输入保护之一：脏态下点同一条记录不应弹确认（产品对同记录是复用），也不能吃掉输入。
  const sameRow = await clickRow(listFrame, home.recordId);
  const noGuard = await awaitDialog(edit, 1500);
  const stateAfterSame = await editState(edit);
  const valueAfterSame = await fieldRead(edit, field.id);
  const sameOk = sameRow.clicked && !noGuard.appeared && stateAfterSame && stateAfterSame.recordId === home.recordId && valueAfterSame === token;
  emit('sequence-input-protection', sameOk ? STATUS.PASS : STATUS.FAIL, {
    field: field.id, token, wroteValue: typed, sameRow, observationWindowMs: noGuard.waitedMs,
    dialogAppearedForSameRecord: noGuard.appeared, recordIdBefore: home.recordId,
    recordIdAfterSameRecordClick: stateAfterSame ? stateAfterSame.recordId : null, valueAfterSameRecordClick: valueAfterSame,
  }, sameOk ? undefined : !sameRow.clicked ? 'SAME_ROW_UNREACHABLE' : 'SPURIOUS_GUARD_OR_LOST_INPUT');

  // 输入保护之二：确认框开着时"再点一次要切去的那条记录"，必须被拒绝（框仍在、记录未换、输入仍在）。
  // 这里点的必须是第一次那个切换目标本身：点回已经打开的那条记录测的是"同记录复用"，
  // 上一半已经覆盖，用它冒充"切换被拒绝"会让这一半什么都没断言。
  const firstClick = await clickRow(listFrame, otherRow.id);
  const guard = firstClick.clicked ? await awaitDialog(edit) : { appeared: false, waitedMs: 0 };
  if (!firstClick.clicked || !guard.appeared) {
    const code = firstClick.clicked ? 'NO_LEAVE_GUARD' : 'SWITCH_ROW_UNREACHABLE';
    const reason = firstClick.clicked ? '未保存输入状态下切换记录没有出现确认框' : '切换目标行不可操作，不能用未改变的记录与输入冒充保护成功';
    const index = out.findIndex(entry => entry.id === 'sequence-input-protection');
    out[index] = result('sequence-input-protection', switchTarget(target, hostSlot, 'input-protection'), STATUS.FAIL,
      { ...out[index].evidence, reason, firstClick, reentryHalf: false }, code);
    emit('sequence-cancel-switch', STATUS.FAIL, { reason, firstClick, wroteValue: typed }, code);
    for (const id of ['sequence-input-protection', 'sequence-confirm-switch', 'sequence-save-persist', 'sequence-cancel-discard']) {
      if (id === 'sequence-input-protection') continue;
      emit(id, STATUS.SKIPPED, { reason: '依赖确认框出现' }, 'DEPENDENCY_FAILED');
    }
    return out;
  }
  const title = await dialogTitle(edit);
  const buttons = await dialogButtons(edit);
  // 状态条只用来抓一种真矛盾：宿主界面宣称已经切到了"被拒绝的那条记录"，而编辑文档证明还停在原记录。
  // 不能要求状态条前后不变——宿主在守卫弹出时把状态改成"请先处理未保存修改"是正确行为，不是缺陷。
  const hostStatusBefore = await readHostStatus(page);
  const refusedClick = await clickRow(listFrame, otherRow.id);
  const statusRead = await awaitHostStatus(page);
  const hostStatusAfter = statusRead.value;
  const claimTokens = [otherRow.id, ...(otherRow.text ?? '').split('¦').map(part => part.trim()).filter(part => part.length > 2)]
    .filter(token => token && token !== home.recordId);
  const hostStatusClaimsSwitch = typeof hostStatusAfter === 'string' && claimTokens.some(token => hostStatusAfter.includes(token));
  // 空字符串不是"读到了"：控件在但没有任何文本时，这一半根本没被观察过，不能声称它参与判定。
  const readable = value => typeof value === 'string' && value.trim() !== '';
  const hostStatusComparable = readable(hostStatusBefore) && readable(hostStatusAfter);
  // 前一次为空、后一次有文本：说明宿主在被拒绝那一刻确实说了话，只是没有"前后一致"可言——
  // 这一半算被观测到，判据是"它说的不是已切换"，不是"它前后没变"。
  const hostStatusRefusalText = readable(hostStatusAfter) && /未保存|请先|拒绝|保留|不能|无法/.test(String(hostStatusAfter));
  const hostStatusObserved = hostStatusComparable || hostStatusClaimsSwitch || hostStatusRefusalText;
  const hostStatusConsistent = !hostStatusClaimsSwitch;
  const hostStatus = hostStatusAfter;
  const valueWhilePending = await fieldRead(edit, field.id);
  const guardStillOpen = await dialogPresent(edit);
  const stateWhilePending = await editState(edit);
  const pendingOk = sameOk && refusedClick.clicked && guardStillOpen === true && valueWhilePending === token
    && Boolean(stateWhilePending) && stateWhilePending.recordId === home.recordId && hostStatusConsistent;
  const reentryHalf = refusedClick.clicked && guardStillOpen === true && valueWhilePending === token
    && Boolean(stateWhilePending) && stateWhilePending.recordId === home.recordId;
  const pendingIndex = out.findIndex(entry => entry.id === 'sequence-input-protection');
  if (pendingIndex >= 0) {
    out[pendingIndex] = result('sequence-input-protection', switchTarget(target, hostSlot, 'input-protection'),
      pendingOk ? STATUS.PASS : STATUS.FAIL, {
      ...out[pendingIndex].evidence, secondClickWhileGuard: refusedClick, guardStillOpen,
      hostStatus, hostStatusBefore, hostStatusClaimsSwitch, hostStatusConsistent, hostStatusObserved,
      hostStatusRefusalText, hostStatusWaitedMs: statusRead.waitedMs, hostStatusSawText: statusRead.sawText,
      hostStatusWidget: statusRead.widget,
      hostStatusBasis: hostStatusClaimsSwitch
        ? '状态条宣称已切到被拒绝的那条记录，而编辑文档仍是原记录——界面与真状态矛盾，参与判定'
        : hostStatusComparable
          ? '状态条两次都读到非空文本且没有指认被拒绝的记录：这一半参与判定（守卫期间的说明性文案不算矛盾）'
          : hostStatusRefusalText
            ? `被拒绝时状态条写出了拒绝说明（等待 ${statusRead.waitedMs}ms 读到非空文本；点击前的读取为空，因此只核"说的是不是已切换"）：${String(hostStatusAfter).slice(0, 60)}`
            : statusRead.widget === 'present'
              ? `状态条控件在页面上存在，但被拒绝之后 ${statusRead.waitedMs}ms 内它一个字也没说：这一半本轮未观测——要收口得由产品在拒绝路径上发布这条说明，不是本层能补的`
              : `状态条控件不存在（${statusRead.widget}），或被拒绝之后 ${statusRead.waitedMs}ms 内读不到文本：这一半本轮未观测，不许声称它参与了判定`,
      recordIdWhileGuard: stateWhilePending ? stateWhilePending.recordId : null,
      valueWhileGuardOpen: valueWhilePending, dialogTitle: title, dialogButtons: buttons,
      // 两半都要成立：同一条记录不该弹确认（上半），弹了确认时再次切换必须被拒绝（下半）。
      // 只覆盖后半会让"多弹一次确认"这种错法被后半段的正确行为洗白。
      sameRecordHalf: sameOk, reentryHalf,
    }, pendingOk ? undefined : (!sameRow.clicked ? 'SAME_ROW_UNREACHABLE' : !refusedClick.clicked ? 'SWITCH_ROW_UNREACHABLE' : !sameOk ? 'SPURIOUS_GUARD_OR_LOST_INPUT' : !reentryHalf ? 'GUARD_REENTRANCY_UNSAFE' : 'HOST_STATUS_CLAIMS_REFUSED_RECORD'));
  }

  // 取消：确认框关闭、记录不变、输入保留——三件事都要等出来再读。
  const cancelClicked = await pressReachable(edit, PROBE.confirmCancel);
  const cancelClosed = await awaitDialogGone(edit);
  const afterCancel = await editState(edit);
  const valueAfterCancel = await fieldRead(edit, field.id);
  const cancelOk = clicked(cancelClicked) && cancelClosed.gone && Boolean(afterCancel)
    && afterCancel.recordId === home.recordId && valueAfterCancel === token;
  emit('sequence-cancel-switch', cancelOk ? STATUS.PASS : STATUS.FAIL, {
    cancelClicked, dialogGone: cancelClosed.gone, dialogCloseWaitedMs: cancelClosed.waitedMs,
    guardWaitedMs: guard.waitedMs, recordIdBefore: home.recordId,
    recordIdAfterCancel: afterCancel ? afterCancel.recordId : null, documentAfterCancel: afterCancel ? afterCancel.file : null,
    token, valueAfterCancel, dirtyBeforeGuard: afterType.dirty,
  }, cancelOk ? undefined : 'CANCEL_DID_NOT_PRESERVE');

  // 确认：必须落到"被点的那条记录"，而且落地的文档是编辑页或目标详情页——来源列表换了选中行不算切换成功。
  const secondClick = await clickRow(listFrame, otherRow.id);
  const guard2 = secondClick.clicked ? await awaitDialog(edit) : { appeared: false, waitedMs: 0 };
  if (!secondClick.clicked || !guard2.appeared) {
    emit('sequence-confirm-switch', STATUS.FAIL, { reason: '第二次切换目标必须可操作并再次出现确认框，才能断言"确认后切换"', secondClick, firstClick }, secondClick.clicked ? 'NO_LEAVE_GUARD_SECOND' : 'SWITCH_ROW_UNREACHABLE');
    emit('sequence-save-persist', STATUS.SKIPPED, { reason: '确认路径未走完，保存/取消闭环另一次再跑' }, 'DEPENDENCY_FAILED');
    emit('sequence-cancel-discard', STATUS.SKIPPED, { reason: '确认路径未走完，保存/取消闭环另一次再跑' }, 'DEPENDENCY_FAILED');
    return out;
  }
  const confirmed = await pressReachable(edit, PROBE.confirmAccept);
  const switchedAt = Date.now();
  let landed = null;
  const destinationFiles = new Set([editFile, ...((contract.pages || []).filter(entry => String(entry.template || '').includes(PROBE.detailTemplateMarker)).map(entry => `${entry.key}.html`))]);
  while (Date.now() - switchedAt < 12000) {
    for (const entry of page.frames()) {
      if (entry === page.mainFrame()) continue;
      const state = await editState(entry);
      const file = state ? state.file : null;
      if (state && file && destinationFiles.has(file) && state.recordId && state.recordId === otherRow.id) {
        landed = { state, frame: entry, file };
        break;
      }
    }
    if (landed) break;
    await page.waitForTimeout(150);
  }
  const stillShowsToken = landed ? await landed.frame.evaluate(needle => document.body.innerText.includes(needle), token).catch(() => true) : true;
  const confirmOk = clicked(confirmed) && Boolean(landed) && landed.state.recordId === otherRow.id && !stillShowsToken;
  emit('sequence-confirm-switch', confirmOk ? STATUS.PASS : STATUS.FAIL, {
    confirmed, recordIdBefore: home.recordId, wantedRecordId: otherRow.id,
    recordIdAfterConfirm: landed ? landed.state.recordId : null, documentAfterConfirm: landed ? landed.file : null,
    waitedMs: Date.now() - switchedAt, token, abandonedTokenStillVisible: stillShowsToken,
    frames: page.frames().map(entry => (entry.url().split('/').pop() || '').split('?')[0]),
  }, confirmOk ? undefined : 'CONFIRM_DID_NOT_SWITCH');

  // 保存／取消闭环拆成两条，各自只在真的做到了时才叫 PASS。
  const saveFrame = frameByFile(page, editFile) || edit;
  const saveState = await editState(saveFrame);
  if (!saveState || !saveFrame) {
    emit('sequence-save-persist', STATUS.FAIL, { reason: '确认切换后缺少可写编辑文档，要求的保存流程未完成', landed: landed ? landed.file : null }, 'NO_EDIT_FOR_SAVE');
    emit('sequence-cancel-discard', STATUS.FAIL, { reason: '同上：没有可写的编辑文档' }, 'NO_EDIT_FOR_SAVE');
    return out;
  }
  const savedValue = marker();
  await saveFrame.fill(`#${field.id}`, savedValue).catch(() => {});
  const typedSave = await fieldRead(saveFrame, field.id);
  const savedClicked = await pressReachable(saveFrame, PROBE.saveAction);
  const readStore = async () => {
    for (const entry of [listFrame, ...page.frames()]) {
      const stored = await storeRecords(entry);
      if (stored && stored.value) return stored;
    }
    return null;
  };
  const storeAt = Date.now();
  let store = null;
  let persisted = false;
  while (Date.now() - storeAt < 10000 && !persisted) {
    store = await readStore();
    persisted = Boolean(store && JSON.stringify(store.value).includes(savedValue));
    if (!persisted) await page.waitForTimeout(200);
  }
  const saveOk = clicked(savedClicked) && typedSave === savedValue && persisted === true;
  emit('sequence-save-persist', saveOk ? STATUS.PASS : STATUS.FAIL, {
    savedValue, savedClicked, typedSave, persistedInStore: persisted, storeKey: store ? store.key : null,
  }, saveOk ? undefined : 'SAVE_NOT_PERSISTED');

  // 取消丢弃：必须再造一个脏态、真的看到确认框、放弃之后存储里仍是保存过的值。要求的动作不可达就是 FAIL。
  // 交叉复核 F84／XR-06：同一提交同一视口下，smoke 里这一半是 PASS、full 里却直接落 NOT_COVERED——
  // 因为保存后编辑文档不在了，旧代码就此放弃。先按声明的编辑入口再进一次（宿主优先，再逐窗格），
  // 进得去就继续断言；声明的编辑入口仍不可达就具名失败，并保留每个窗格的尝试结果。
  let discardFrame = frameByFile(page, editFile);
  const reopenAttempts = [];
  if (!discardFrame) {
    for (const candidate of [hostFrame, ...page.frames()]) {
      if (candidate === page.mainFrame() || candidate === discardFrame) continue;
      const file = (candidate.url().split('/').pop() || '').split('?')[0];
      const pressed = await pressReachableWithin(page, candidate, PROBE.editAction, { budgetMs: 900, stepMs: 150, label: 'reopen-candidate' });
      reopenAttempts.push({ file, ...pressed });
      if (!clicked(pressed)) continue;
      await page.waitForTimeout(300);
      discardFrame = frameByFile(page, editFile);
      if (discardFrame) break;
    }
  }
  if (!discardFrame) {
    emit('sequence-cancel-discard', STATUS.FAIL, {
      reason: '保存后编辑文档不在，且按声明的编辑入口逐个再进（宿主与各窗格都试过）仍进不去，"取消丢弃"这一半未验证；"未保存必须确认"由 sequence-cancel-switch 在本页真实证明',
      savedValue, persistedInStore: persisted, reopenAttempts,
    }, 'NO_EDIT_FOR_DISCARD');
    return out;
  }
  // 先核对页面模式再决定要不要按编辑入口：已经在编辑态里还去按"进入编辑"，既不是产品要求的动作，
  // 也会把有界预算白烧在一个本就不该存在的控件上。
  const modeBeforeReentry = await editState(discardFrame);
  const reentered = reopenAttempts.length
    ? { via: 'reopened', attempts: reopenAttempts }
    : (modeBeforeReentry && modeBeforeReentry.editing === true)
      ? { via: 'not-needed', reason: '页面已在编辑态，无需再按编辑入口', pageMode: modeBeforeReentry }
      : await pressReachableWithin(page, discardFrame, PROBE.editAction, { budgetMs: 1500, stepMs: 150, label: 'reopen-for-discard' });
  if (!['normal', 'not-needed', 'reopened'].includes(reentered.via)) {
    emit('sequence-cancel-discard', STATUS.FAIL, {
      reason: '保存后的编辑入口不可操作，不能跳过重新编辑动作直接验证丢弃', reentered, savedValue,
    }, 'DISCARD_EDIT_UNREACHABLE');
    return out;
  }
  // 评审 B 路 P2-4：同一提交同一档位，这一半在录制那次落过 3 次 CANNOT_BECOME_DIRTY、这次 0 次。
  // 保存后模板可能退回浏览态：填不进去就先按声明的编辑入口把它再打开，再换下一个可写字段试一次，
  // 每次尝试都留在证据里。有界重试完仍造不出脏态就具名失败。
  const discardedValue = marker();
  const discardTries = [];
  let typedDiscard = null;
  let dirtyBeforeLeave = null;
  for (const candidate of [field, ...fields.filter(entry => entry.id !== field.id)].slice(0, 3)) {
    for (const attempt of ['fill', 'reopen-then-fill']) {
      const record = { attempt, field: candidate.id };
      if (attempt === 'reopen-then-fill') {
        record.reopened = await pressReachableWithin(page, discardFrame, PROBE.editAction, { budgetMs: 900, stepMs: 150, label: 'reopen-then-fill' });
        if (!clicked(record.reopened)) { discardTries.push(record); continue; }
        await new Promise(resolve => setTimeout(resolve, 250));
      }
      await discardFrame.fill(`#${candidate.id}`, discardedValue).catch(() => {});
      typedDiscard = await fieldRead(discardFrame, candidate.id);
      dirtyBeforeLeave = await editState(discardFrame);
      record.typedDiscard = typedDiscard;
      record.dirty = dirtyBeforeLeave ? dirtyBeforeLeave.dirty : null;
      discardTries.push(record);
      if (typedDiscard === discardedValue && record.dirty === true) break;
    }
    if (typedDiscard === discardedValue && dirtyBeforeLeave && dirtyBeforeLeave.dirty === true) break;
  }
  if (typedDiscard !== discardedValue || !dirtyBeforeLeave || dirtyBeforeLeave.dirty !== true) {
    emit('sequence-cancel-discard', STATUS.FAIL, {
      reason: '按声明的编辑入口重开并换过可写字段仍造不出"未保存修改"状态，取消丢弃这一半不成立', reentered, savedValue, discardedValue,
      typedDiscard, dirty: dirtyBeforeLeave ? dirtyBeforeLeave.dirty : null, discardTries,
    }, 'CANNOT_BECOME_DIRTY');
    return out;
  }
  // 真点下去之前先读一次存储：这样"没丢弃"与"根本没点到入口"是两件可分开记的事。
  const storeBeforeDiscard = await readStore();
  const beforeText = storeBeforeDiscard && storeBeforeDiscard.value ? JSON.stringify(storeBeforeDiscard.value) : '';
  const backClicked = await pressReachableWithin(page, discardFrame, PROBE.leaveAction, { budgetMs: 6000, stepMs: 200, label: 'leave-for-discard' });
  const discardScene = {
    savedValue, discardedValue, reentered, backClicked, discardTries,
    selector: backClicked.selector, frameUrl: backClicked.frameUrl, rounds: backClicked.rounds,
    waitedMs: backClicked.waitedMs, budgetMs: backClicked.budgetMs, stepMs: backClicked.stepMs,
    reached: backClicked.reached, label: backClicked.label,
    attempts: backClicked.attempts, pageMode: backClicked.pageMode,
    dirtyBeforeLeave: dirtyBeforeLeave ? dirtyBeforeLeave.dirty : null,
    storeBeforeHasSaved: beforeText.includes(savedValue), storeBeforeLeakedDiscarded: beforeText.includes(discardedValue),
  };
  if (!clicked(backClicked)) {
    // 有限等待内离开控件仍不可达 ⇒ 这条序列失败，不是"本轮未覆盖"：本页确实声明了该动作，脏态也确实
    // 造出来了（dirtyBeforeLeave 记在证据里），入口取不到就是没把取消给到用户。折成 NOT_COVERED
    // 会让要求该能力的链照样 PASS，那正是这次要避免的事。
    emit('sequence-cancel-discard', STATUS.FAIL, {
      reason: `有界等待 ${backClicked.budgetMs}ms（${backClicked.rounds} 轮重定位）内，离开控件仍不可达：${backClicked.selector} @ ${backClicked.frameUrl}`,
      ...discardScene,
    }, 'CANCEL_ENTRY_UNREACHABLE');
    return out;
  }
  const discardGuard = await awaitDialog(discardFrame, 2500);
  if (!discardGuard.appeared) {
    // 离开确实点到了，可脏态下没有拦下来的守卫 ⇒ 这是产品行为失败，不是"没验证"。
    // 也不许把它并进 CANCEL_DID_NOT_DISCARD：那是"点完确认之后存储没丢"的事实，两者是不同的坏法。
    emit('sequence-cancel-discard', STATUS.FAIL, {
      ...discardScene,
      reason: `真点了离开（via=${backClicked.via}），但有界等待 ${discardGuard.waitedMs}ms 内没有弹出放弃守卫：脏态离开必须被拦下来确认`,
      guardAppearedForDiscard: false, guardWaitedMs: discardGuard.waitedMs, leaveConfirmed: null,
    }, 'CANCEL_GUARD_NOT_SHOWN');
    return out;
  }
  // 确认按钮同样用有界重定位（守卫刚弹，瞬时计数同样会把"还没画好"读成"控件不存在"）。
  const leaveConfirmed = await pressReachableWithin(page, discardFrame, PROBE.confirmAccept, { budgetMs: 2500, stepMs: 150, label: 'confirm-for-discard' });
  if (!clicked(leaveConfirmed)) {
    emit('sequence-cancel-discard', STATUS.FAIL, {
      ...discardScene,
      reason: `守卫已弹，但有界等待 ${leaveConfirmed.budgetMs}ms（${leaveConfirmed.rounds} 轮重定位）内放弃确认按钮仍不可达：${leaveConfirmed.selector} @ ${leaveConfirmed.frameUrl}`,
      guardAppearedForDiscard: true, confirmSelector: leaveConfirmed.selector, confirmFrameUrl: leaveConfirmed.frameUrl,
      confirmRounds: leaveConfirmed.rounds, confirmWaitedMs: leaveConfirmed.waitedMs, confirmAttempts: leaveConfirmed.attempts,
      leaveConfirmed,
    }, 'CANCEL_CONFIRM_UNREACHABLE');
    return out;
  }
  await awaitDialogGone(discardFrame);
  const storeAfterDiscard = await readStore();
  const storedText = storeAfterDiscard && storeAfterDiscard.value ? JSON.stringify(storeAfterDiscard.value) : '';
  // 三条各买各的：守卫真弹（上面已判）、确认真点（上面已判）、存储既保住已保存值又不留被丢弃值——
  // 走到这里只剩最后一件，所以这一形红就是"实际确认后存储未丢弃"，不再和取不到控件混码。
  const discardOk = storedText.includes(savedValue) && !storedText.includes(discardedValue);
  emit('sequence-cancel-discard', discardOk ? STATUS.PASS : STATUS.FAIL, {
    ...discardScene,
    guardAppearedForDiscard: discardGuard.appeared, guardWaitedMs: discardGuard.waitedMs, leaveConfirmed,
    confirmRounds: leaveConfirmed.rounds, confirmWaitedMs: leaveConfirmed.waitedMs,
    storeHasSaved: storedText.includes(savedValue), storeLeakedDiscarded: storedText.includes(discardedValue),
  }, discardOk ? undefined : 'CANCEL_DID_NOT_DISCARD');
  return out;
}

// 移动线没有组合式宿主，但它有自己的守卫：详情页本身就是编辑器，未保存时按返回会弹离开确认
// （packs/bip-mobile 的 record-actions.js：leave() → UI.confirm('…若有未保存数据将丢失', back)）。
// 评审 B 路 P1-1 的残留是"移动侧只有结构断言"；这里把能真断的那几段断出来，剩下断不了的按半段具名，
// 而不是继续用五条 PC 形状的 id 一律喊"没有场所"。
export const MOBILE_LEAVE_IDS = ['sequence-mobile-leave-guard', 'sequence-mobile-cancel-keep', 'sequence-mobile-confirm-leave'];

const mobileTarget = (target, name) => sequenceTarget(target, name.replace('sequence-mobile-', ''));

// 缺席类断言只能观察一个有界窗口：等到条件成立立刻就走，到点不成立就带着"等了多久、当时还剩什么"
// 回来——既不是"固定 sleep 后一次瞬时计数"（产品自己的关闭链是 UI.Layer.close() 里
// setTimeout(done, 180) 再 node.remove()，慢一点就被读成"没关"），也不是无限加时。
const awaitLeaveGuardGone = async (page, budgetMs = 4000) => {
  const at = Date.now();
  const outcome = await page
    .waitForFunction(selector => !document.querySelector(selector), PROBE.leaveGuardDialog, { timeout: budgetMs, polling: 100 })
    .then(() => ({ gone: true }))
    .catch(error => ({ gone: false, timeoutHit: true, error: String((error && error.message) || error).split('\n')[0] }));
  // 只有"没等到"才补一次读数，用来区分"预算内确实还挂着"与"读法本身出错"。
  const count = outcome.gone ? 0 : await page.locator(PROBE.leaveGuardDialog).count().catch(() => null);
  return { ...outcome, budgetMs, waitedMs: Date.now() - at, dialogCountAfterBudget: count };
};

export async function leaveGuardSequences({ page, contract, target }) {
  const out = [];
  const emit = (id, status, evidence, code) => out.push(result(id, mobileTarget(target, id), status, evidence, code));
  const fields = await editableFields(page);
  const field = fields.find(entry => entry.type !== 'select' && !numeric(entry.type) && entry.type !== 'date') || fields[0];
  const leaveCount = await page.locator(PROBE.leaveAction).count().catch(() => 0);
  // 没有可写字段的页（例如移动列表页）不是"守卫失败"，也不是"守卫未覆盖"：守卫这件事压根不发生在这一页，
  // 由有字段的那一页来回答。这里返回空，是为了不把每页都刷成三行噪音。
  if (!field && !leaveCount) return [];
  if (!field || !leaveCount) {
    const reason = !field
      ? `本页没有可写字段（读到 ${fields.length} 个），但声明了离开控件：离开守卫无法在"没有输入"的页上验证`
      : `本页有 ${fields.length} 个可写字段却没有声明离开控件（${PROBE.leaveAction}），守卫无从触发`;
    for (const id of MOBILE_LEAVE_IDS) emit(id, STATUS.NOT_COVERED, { reason, fields: fields.length, leaveCount }, 'NO_LEAVE_SURFACE');
    return out;
  }

  const editorFile = (page.url().split('?')[0].split('/').pop() || '').replace(/%20/g, ' ');
  const token = marker();
  await page.fill(`#${field.id}`, token).catch(() => {});
  const typed = await fieldRead(page, field.id);
  if (typed !== token) {
    for (const id of MOBILE_LEAVE_IDS) emit(id, STATUS.FAIL, {
      reason: '写入字段后页面读不回同一个值，离开守卫的前提不成立', field: field.id, token, typed,
    }, 'NOT_DIRTY_AFTER_TYPING');
    return out;
  }

  // 守卫必须真的出现，并且说的是"未保存会丢"。没弹框就是产品没守住，FAIL 而不是沉默。
  const pressed = await press(page, PROBE.leaveAction);
  const openedAt = Date.now();
  // 出现类断言等条件、缺席类断言只看有界窗口——这条纪律对移动框同样成立，不许拿瞬时计数冒充观测。
  const guardWait = await page.waitForFunction(selector => Boolean(document.querySelector(selector)), PROBE.leaveGuardDialog, { timeout: 8000 })
    .then(() => true).catch(() => false);
  const dialogCountAt = await page.locator(PROBE.leaveGuardDialog).count().catch(() => 0);
  const dialogText = dialogCountAt ? String(await page.locator(PROBE.leaveGuardText).first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim() : '';
  const guardAppeared = dialogCountAt > 0;
  // 框开着再按一次离开：输入不许被吃掉，框也不许悄悄消失（PC 的同一条判据，移到移动形状上）。
  const secondPress = await press(page, PROBE.leaveAction);
  const stillOpen = (await page.locator(PROBE.leaveGuardDialog).count().catch(() => 0)) > 0;
  const valueWhileGuard = await fieldRead(page, field.id);
  emit('sequence-mobile-leave-guard',
    guardAppeared && stillOpen && valueWhileGuard === token ? STATUS.PASS : STATUS.FAIL, {
      field: field.id, token, wroteValue: typed, leaveClicked: pressed, secondAttempt: secondPress,
      guardAppeared, guardText: dialogText, guardWaitedMs: Date.now() - openedAt, guardWaitedForAppearance: guardWait,
      guardStillOpen: stillOpen, valueWhileGuardOpen: valueWhileGuard, editorFile,
    },
    guardAppeared ? (stillOpen && valueWhileGuard === token ? undefined : 'GUARD_LOST_INPUT') : 'GUARD_NOT_SHOWN');

  // 取消这一半：点框里的取消按钮 → 框要真的关掉 → 还停在同一份编辑文档上 → 输入原样还在。
  // 旧写法是「点击 + 固定 sleep 250ms + 一次瞬时计数」，四件事折成一个 CANCEL_DID_NOT_KEEP_INPUT：
  // 慢关闭会被冤枉，真坏法（点了没反应／框根本不关／跳走了／输入丢了）在报告里长得一模一样。
  // 现在按钮走有界重定位、关闭走有界观测（预算写进证据），四种坏法各自一个码。
  const cancelClicked = await pressReachableWithin(page, page, PROBE.leaveGuardCancel, { budgetMs: 3000, stepMs: 150, label: 'cancel-in-leave-guard' });
  const dismissed = await awaitLeaveGuardGone(page, 4000);
  const stayedFile = (page.url().split('?')[0].split('/').pop() || '').replace(/%20/g, ' ');
  const valueAfterCancel = await fieldRead(page, field.id);
  const cancelCode = !clicked(cancelClicked) ? 'CANCEL_CLICK_BLOCKED'
    : !dismissed.gone ? 'CANCEL_DIALOG_NOT_CLOSED'
      : stayedFile !== editorFile ? 'CANCEL_LEFT_EDITOR'
        : valueAfterCancel !== token ? 'CANCEL_DID_NOT_KEEP_INPUT' : undefined;
  const keptOk = cancelCode === undefined;
  emit('sequence-mobile-cancel-keep', keptOk ? STATUS.PASS : STATUS.FAIL, {
    cancelClicked, dialogGone: dismissed.gone, dialogGoneWaitedMs: dismissed.waitedMs, dialogGoneBudgetMs: dismissed.budgetMs,
    dialogCountAfterBudget: dismissed.dialogCountAfterBudget, dismissError: dismissed.error ?? null,
    editorFile, stayedFile, token, valueAfterCancel,
    ...(keptOk ? {} : {
      reason: cancelCode === 'CANCEL_CLICK_BLOCKED'
        ? `有界等待 ${cancelClicked.budgetMs}ms（${cancelClicked.rounds} 轮重定位）内点不到确认框里的取消按钮（via=${cancelClicked.via}）：${cancelClicked.reason ?? cancelClicked.detail ?? ''}`
        : cancelCode === 'CANCEL_DIALOG_NOT_CLOSED'
          ? `取消按钮点到过（via=${cancelClicked.via}），但有界观察 ${dismissed.budgetMs}ms 之后离开确认框仍挂着（读到 ${JSON.stringify(dismissed.dialogCountAfterBudget)} 个）——这是"根本不关"，不是"没等到"`
          : cancelCode === 'CANCEL_LEFT_EDITOR'
            ? `取消之后页面已经从 ${editorFile} 跳到了 ${stayedFile}：取消该留在原编辑文档上`
            : `确认框关了、页也没跳，但字段 ${field.id} 读回的是 ${JSON.stringify(valueAfterCancel)}，不是取消前写进去的 ${JSON.stringify(token)}：输入真丢了`,
    }),
  }, cancelCode);

  // 确认这一半：先做一次真保存并证明它进了存储（阳性对照），再造一个脏态、点离开→点确定，
  // 要求"保存过的值还在、被丢弃的值不在"。少了对照，"存储里没有这个值"对任何值都成立——
  // 空存储不能证明产品守住了丢弃语义（交叉复核 NF-2／F133：PC 侧早就有 storeHasSaved 这条对照）。
  const savedValue = token;
  const savedClicked = await press(page, PROBE.saveAction);
  let savedSnapshot = null;
  for (let waited = 0; waited < 8000; waited += 250) {
    savedSnapshot = await storageSnapshot(page, savedValue);
    if (savedSnapshot && savedSnapshot.readable === true && savedSnapshot.contains === true) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  const controlLanded = Boolean(savedSnapshot && savedSnapshot.readable === true && savedSnapshot.contains === true && (savedSnapshot.keys ?? []).length);
  if (!controlLanded) {
    emit('sequence-mobile-confirm-leave', STATUS.NOT_COVERED, {
      reason: `阳性对照没成立：按了保存（${JSON.stringify(savedClicked)}）之后存储里读不到刚保存的值，`
        + '于是"被丢弃的值没落盘"这句压根没法判——存储为空不能同时充当"没落盘"的证据和"读得到"的证据',
      savedValue, saveClicked: savedClicked,
      storeKeys: savedSnapshot ? savedSnapshot.keys : null,
      storeReadable: savedSnapshot ? savedSnapshot.readable === true : null,
      storeError: savedSnapshot && savedSnapshot.readable !== true ? savedSnapshot.error : null,
    }, 'SAVE_NOT_PERSISTED_ON_MOBILE');
    return out;
  }

  // 保存之后移动模板退回浏览态（字段被禁用），要先按页面自己声明的"启用编辑"控件才写得进第二个值；
  // 不按它就断言"没弹守卫"，那是把"我没试"写成"产品没做"（与 PC 侧 F84 同一纪律）。
  const discarded = marker();
  const enableEdit = await press(page, PROBE.enableEditAction);
  await page.fill(`#${field.id}`, discarded).catch(() => {});
  let typedDiscard = await fieldRead(page, field.id);
  if (typedDiscard !== discarded) {
    await press(page, PROBE.enableEditAction);
    await page.fill(`#${field.id}`, discarded).catch(() => {});
    typedDiscard = await fieldRead(page, field.id);
  }
  await press(page, PROBE.leaveAction);
  const guardForDiscard = (await page.locator(PROBE.leaveGuardDialog).count().catch(() => 0)) > 0;
  const confirmed = await page.locator(PROBE.leaveGuardConfirm).first().click({ timeout: 4000 }).then(() => ({ via: 'normal' })).catch(error => ({ blocked: String(error.message ?? error).split('\n')[0] }));
  await page.waitForTimeout(700);
  const leftFile = (page.url().split('?')[0].split('/').pop() || '').replace(/%20/g, ' ');
  const leftEditor = leftFile !== editorFile;
  let snapshot = await storageSnapshot(page, discarded);
  let storeCheckedVia = '当前文档';
  const needsReadableCheck = !snapshot || snapshot.readable !== true || (snapshot.keys ?? []).length === 0;
  if (needsReadableCheck) {
    // 确认离开后落在哪儿是产品决定的（移动线用 history.back()，本机直接打开单页时会退到空白文档）。
    // 回到交付自己声明的列表页再读一次，并把这一跳写进证据——读不到就报未观测，不写成"没泄漏"。
    const listFile = await page.evaluate(() => document.body.dataset.listPage || null).catch(() => null);
    const target2 = listFile ?? (contract.pages || []).find(entry => entry.key !== target.page)?.file ?? null;
    if (target2) {
      await page.goto(pathToFileURL(path.join(contract.root, target2)).href, { waitUntil: 'load', timeout: 12000 }).catch(() => {});
      await page.waitForTimeout(400);
      snapshot = await storageSnapshot(page, discarded);
      storeCheckedVia = `重新打开 ${target2}`;
    }
  }
  const storageReadable = Boolean(snapshot && snapshot.readable === true && (snapshot.keys ?? []).length);
  const leaked = storageReadable ? snapshot.contains === true : null;
  // 同一份快照里既要看"保存过的还在"，也要看"被丢弃的不在"：两个一起才叫丢弃。
  const savedStillThere = storageReadable ? (await storageSnapshot(page, savedValue)).contains === true : false;
  const ok = typedDiscard === discarded && guardForDiscard && Boolean(confirmed.via) && leftEditor
    && storageReadable && savedStillThere && leaked === false;
  // 一个码对应一种结论（F137 的口径；第 5 路复核 W5 指出这里曾经把三种压成一种）：
  // 读不到存储、写不进第二个值、三条件没同时成立——下一步要查的地方完全不同。
  const discardCode = ok ? undefined
    : !storageReadable ? 'STORE_UNREADABLE_AFTER_LEAVE'
      : typedDiscard !== discarded ? 'DISCARD_INPUT_NOT_WRITABLE'
        : 'DISCARD_PRECONDITIONS_UNMET';
  emit('sequence-mobile-confirm-leave', ok ? STATUS.PASS : STATUS.NOT_COVERED, {
    savedValue, storeHasSaved: savedStillThere, controlLanded, enableEdit,
    discardedValue: discarded, typedDiscard, guardAppearedForDiscard: guardForDiscard,
    confirmed, editorFile, leftFile, leftEditor,
    storeKeys: snapshot ? snapshot.keys : null, storeLeakedDiscarded: leaked, storeCheckedVia,
    storeError: snapshot && snapshot.readable !== true ? snapshot.error : null,
    ...(ok ? {} : { reason: !storageReadable ? `离开后（${storeCheckedVia}）读不到本地存储或存储里没有那条已保存记录，"被丢弃的值没落盘"这一半本轮没被观测`
      : typedDiscard !== discarded ? `按了"启用编辑"（${JSON.stringify(enableEdit)}）仍写不进第二个值，丢弃这一半没有可判的脏态`
      : '确认离开、已保存值仍在、被丢弃值不在——三者没同时成立' }),
  }, discardCode);
  return out;
}

// 交付里没有组合式宿主时，上面那五条切换／保存／丢弃断言一行都不会进报告（评审 B 路 P1-1：

// "既没有断言、也没有'未覆盖'声明"，而 runtime 层照样记 PASS）。场所不存在不是沉默的理由：
// 按同一批 id 具名未覆盖，读报告的人才知道这一层没回答需求里那句"取消切换保留输入、确认后换记录"。
export function uncoveredSwitchSequences({ target, contract, judgedThisRun = [] }) {
  // 同一句承诺在移动形状上有它自己的断言行（离开守卫那三条，加上 create/edit 对落盘的核验）。
  // 这里说的"未覆盖"因此只指 PC 的那个形状，不许被读成"这句承诺本轮没人判"——判了哪几条要当场列出来。
  const reason = `本交付没有组合式工作台宿主（contract.composition 里没有 record 关系），${SWITCH_IDS.join('、')} 这五条按 PC 的"宿主内换记录"形状没有发生的场所；需求若承诺了它们，就不能把本层的"结构断言全过"读成这些行为被验证过`
    + (judgedThisRun.length ? `；本轮在同一交付上真断的序列行是 ${judgedThisRun.join('、')}，要对照的是那些行而不是这五条的缺席` : '；本轮没有任何 sequence-* 行 PASS，这句承诺确实一条都没被断言');
  return SWITCH_IDS.map(id => result(id, { ...target, slot: 'host' }, STATUS.NOT_COVERED,
    { reason, judgedThisRun, entry: contract?.entry ?? null, composition: contract?.composition ?? null, pages: (contract?.pages ?? []).map(page => page.key) }, 'NO_COMPOSITION_HOST'));
}

// Explicitly unpromised paths (D8 risk list): kept in the report so "not looked at" is visible.
export function notCoveredSequences(target) {
  return [
    result('sequence-external-assistant', sequenceTarget(target, 'external-assistant'), STATUS.NOT_COVERED, { reason: '业务助手外置模式未纳入首版动作序列' }, 'ASSISTANT_OUT_OF_SCOPE'),
  ];
}

// Browser-side evidence: one visible field belonging to the current record, never an
// unrelated token elsewhere in the document. Kept standalone for the real-browser tests.
export function linkageTargetEvidenceInPage(expected) {
  const normalize = value => String(value ?? '').replace(/\s+/g, ' ').trim();
  const ui = window.DeliveryUI;
  const field = document.getElementById('field-' + expected.fieldKey);
  const visible = element => {
    if (!element || element.matches('input[type="hidden"]')) return false;
    const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
    if (!rect.width || !rect.height || style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
    for (let node = element; node; node = node.parentElement) if (Number(getComputedStyle(node).opacity) === 0) return false;
    return true;
  };
  const control = field?.matches('input,textarea,select') ? field
    : [...(field?.querySelectorAll('input,textarea,select') || [])].find(visible);
  const shown = control || field;
  const fieldVisible = visible(shown);
  const value = fieldVisible ? normalize(shown.matches('select')
    ? [...shown.selectedOptions].map(option => option.label).join(' ')
    : shown.matches('input,textarea') ? shown.value : shown.innerText) : null;
  const recordId = ui?.current?.id == null ? null : String(ui.current.id);
  const matches = recordId === String(expected.recordId) && fieldVisible && value === normalize(expected.value);
  const evidence = { recordId, expectedRecordId: String(expected.recordId), fieldKey: expected.fieldKey,
    value, expectedValue: normalize(expected.value), fieldVisible, matches,
    pageKey: ui?.model?.key || document.body.dataset.pageKey || null, editing: Boolean(ui?.editing), dirty: Boolean(ui?.dirty) };
  return expected.waitForMatch && !matches ? false : evidence;
}

// 5.5: the confirmed-switch path only. Linkage propagation measured ~1.5s, so the wait is on
// the expected value appearing in the target document, never on a fixed sleep.
export async function linkageSequence({ from, to, target, relationship }) {
  // 上一段序列可能把这个帧换掉了；此时要说"看不到来源列表"，而不是抛异常把整轮 full 判成崩溃。
  let rows = [];
  try { rows = await rowSnapshot(from); } catch (error) {
    return [result('sequence-composition-linkage', sequenceTarget(target, 'record-linkage'), STATUS.NOT_COVERED, {
      reason: `来源列表文档已不可读：${String(error.message || error).split('\n')[0]}`,
    }, 'SOURCE_FRAME_GONE')];
  }
  if (rows.length < 2) {
    return [result('sequence-composition-linkage', sequenceTarget(target, 'record-linkage'), STATUS.NOT_COVERED, { rows: rows.length, reason: '来源列表不足两行，无法证明切换' }, 'TOO_FEW_SOURCE_ROWS')];
  }
  const pick = rows[1];
  const token = (pick.text.split('¦').map(part => part.trim()).filter(part => part && !/^[\d.,%]+$/.test(part))[0] || '').trim();
  if (!token) {
    return [result('sequence-composition-linkage', sequenceTarget(target, 'record-linkage'), STATUS.NOT_COVERED, { row: pick.id, reason: '所选行没有可识别的文本标识' }, 'NO_ROW_TOKEN')];
  }
  const sourceField = await from.locator(PROBE.row(pick.id)).evaluate((row, value) => {
    const cell = [...row.querySelectorAll('td[data-column-key]')].find(td => !td.dataset.columnKey.startsWith('_')
      && (td.innerText || '').replace(/\s+/g, ' ').trim() === value);
    return cell ? { key: cell.dataset.columnKey, value } : null;
  }, token);
  if (!sourceField) {
    return [result('sequence-composition-linkage', sequenceTarget(target, 'record-linkage'), STATUS.FAIL, {
      rowId: pick.id, token, reason: '所选行文本无法绑定到具体数据字段，不能用任意页面文本证明记录联动',
    }, 'ROW_FIELD_NOT_FOUND')];
  }
  const expected = { recordId: pick.id, fieldKey: sourceField.key, value: sourceField.value };
  const at = Date.now();
  const rowClick = await clickRow(from, pick.id);
  if (!rowClick.clicked) {
    return [result('sequence-composition-linkage', sequenceTarget(target, 'record-linkage'), STATUS.FAIL, {
      relationship: `${relationship.from}→${relationship.to}`, rowId: pick.id, token, rowClick, sourceField,
      reason: '来源行不可操作，不能用目标文档的已有状态证明联动成功',
    }, 'ROW_CLICK_UNREACHABLE')];
  }
  const cell = from.locator(PROBE.rowSequenceCell(pick.id));
  const target2 = (await cell.count()) ? cell : from.locator(PROBE.rowPlainCell(pick.id)).first();
  const hit = await target2.first().evaluate((cell, point) => {
    const rect = cell.getBoundingClientRect(), x = rect.x + point.x, y = rect.y + point.y;
    const el = document.elementFromPoint(x, y);
    return el ? { tag: el.tagName, operation: el.dataset.nativeRowOperation || null,
      label: (el.textContent || '').trim().slice(0, 10), rowId: el.closest('tr[data-row]')?.dataset.row || null, x, y } : null;
  }, rowClick.position).catch(() => null);
  let shown = false, targetRecord = null;
  try {
    const matched = await to.waitForFunction(linkageTargetEvidenceInPage, { ...expected, waitForMatch: true }, { timeout: 12000 });
    targetRecord = await matched.jsonValue();
    await matched.dispose();
    shown = targetRecord.matches === true;
  } catch { targetRecord = await to.evaluate(linkageTargetEvidenceInPage, expected).catch(() => null); }
  const text = await to.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 160)).catch(() => null);
  const paneWidth = await from.evaluate(() => innerWidth).catch(() => null);
  return [result('sequence-composition-linkage', sequenceTarget(target, 'record-linkage'), shown ? STATUS.PASS : STATUS.FAIL, {
    relationship: `${relationship.from}→${relationship.to}`, rowId: pick.id, token, waitedMs: Date.now() - at,
    clicked: hit, rowClick, paneWidth, targetText: text, targetRecord, sourceField,
  }, shown ? undefined : hit && hit.operation ? 'ROW_CLICK_OBSTRUCTED' : 'LINKAGE_NOT_APPLIED')];
}


// 5.6: the app shell must actually swap its stage. A tab that points at a page the instance
// never built is the failure mode this guards (mobile-frame.js sets iframe.src from
// data-tab-page, so a stale placeholder silently yields a blank stage).
export async function shellSequence({ context, contract, pageSpec, viewport, outDir }) {
  const started = Date.now();
  const page = await context.newPage();
  const results = [];
  const target = { page: pageSpec.key, platform: contract.platform, role: 'app-shell', viewport: viewport.label };
  try {
    await page.goto(pathToFileURL(path.join(contract.root, pageSpec.file)).href, { waitUntil: 'load', timeout: 12000 });
    await page.waitForFunction(selector => Boolean(document.querySelector(selector)), PROBE.shellStage, { timeout: 12000 });
    const tabs = await page.evaluate(selector => [...document.querySelectorAll(selector)].map(tab => ({ tab: tab.dataset.tab, page: tab.dataset.tabPage })), PROBE.shellTabs);
    const declared = contract.pages.filter(item => item.role === 'page').map(item => item.file);
    const unreachable = declared.filter(file => !tabs.some(tab => tab.page === file));
    results.push(result('sequence-shell-tabs', sequenceTarget(target, 'shell-tabs'), unreachable.length ? STATUS.FAIL : STATUS.PASS, {
      tabs, declaredPages: declared, unreachable,
    }, unreachable.length ? 'SHELL_TABS_INCOMPLETE' : undefined));
    for (const tab of tabs) {
      const key = tab.page.replace(/\.html$/, '');
      const at = Date.now();
      await press(page, PROBE.shellTab(tab.page));
      // The stage frame is replaced rather than navigated, so poll the frame list for a
      // document that identifies itself as the target page.
      let identity = null;
      let seen = [];
      while (Date.now() - at < 8000) {
        seen = page.frames().map(frame => (frame.url().split('/').pop() || '').split('?')[0]);
        const frame = page.frames().find(candidate => candidate.url().endsWith(tab.page));
        if (frame) {
          identity = await frame.evaluate(() => document.body && (document.body.dataset.mobileKey || document.body.dataset.pageKey) || null).catch(() => null);
          if (identity === key) break;
        }
        await page.waitForTimeout(100);
      }
      const ok = identity === key;
      results.push(result('sequence-shell-navigation', sequenceTarget(target, 'shell-navigation'), ok ? STATUS.PASS : STATUS.FAIL, {
        tab: tab.tab, expects: tab.page, identity, waitedMs: Date.now() - at, frames: [...new Set(seen)],
      }, ok ? undefined : 'SHELL_STAGE_NOT_SWAPPED'));
    }
    const shot = path.join(outDir, 'artifacts', `shell-${viewport.label}.png`);
    await page.screenshot({ path: shot }).catch(() => {});
    results.filter(r => r.status === STATUS.FAIL).forEach(r => { r.screenshot = path.relative(outDir, shot); });
  } catch (error) {
    results.push(result('sequence-shell-navigation', sequenceTarget(target, 'shell-navigation'), STATUS.FAIL, {
      message: String((error && error.message) || error).split('\n')[0],
    }, 'NAVIGATION_FAILED'));
  }
  await page.close();
  return { results, ms: Date.now() - started };
}
