import {productionAssistant} from '../src/assistant-components.mjs';
import {sourceDashboardPage} from '../src/dashboard-components.mjs';
import {sourceDashboardPage as renderConfigurableDashboard} from '../src/configurable-dashboard.mjs';
import {sourceWorkbenchPage} from '../src/workbench-components.mjs';
import {sourceRecordPage} from '../src/record-components.mjs';
import {sourceApiPage} from '../src/api-components.mjs';
import {sourceDepartmentPage, sourceTreeListPage} from '../src/tree-components.mjs';
import {sourceSwitchPage} from '../src/switch-components.mjs';
import { sourceFlowPage } from '../src/flow-components.mjs';
import { sourceGroupPage } from '../src/group-components.mjs';
import { sourceDetailPage } from '../src/detail-components.mjs';
import { sourceListSearch, sourceListToolbar, sourceListTable } from '../src/list-components.mjs';
import fs from 'node:fs/promises';
import { at } from './paths.mjs';
import { escape as e, button, iconButton, dropdown, table, tabs, search, tree, assistant, audit } from '../src/components.mjs';

export function fill(template, slots) {
  return template.replace(/\{\{([\w-]+)\}\}/g, (_, key) => {
    if (!(key in slots)) throw new Error(`Unknown or missing slot: ${key}`);
    return slots[key];
  });
}
function header(model) {
  if (['list', 'tree-list'].includes(model.kind)) return '';
  return `<header class="yd-title" data-slot="header"><div class="flex min-w-0 items-center gap-2">${iconButton('arrow-left', '返回', 'record-back')}<h1 class="text-md font-semibold" data-record-title>${e(model.title)}</h1><span class="yd-tag" data-record-status></span></div><div class="flex flex-wrap items-center gap-2" data-no-print>${model.kind === 'switch' ? button('切换布局', 'layout-mode', false, 'aria-pressed="false"') : ''}<span data-browse-only>${button('编辑', 'record-edit')}</span>${button('打印', 'print')}${button('导出', 'export')}${iconButton('refresh', '刷新', 'refresh')}</div></header>`;
}
function toolbar() {
  return `<div class="yd-toolbar" data-slot="toolbar" data-no-print>${button('新增', 'record-create', true)}${button('提交', 'batch-submit')}${button('删除', 'record-delete')}<span class="mx-1 h-4 border-l border-line"></span>${button('打印', 'print')}${button('导入', 'import')}${button('导出', 'export')}<div class="ml-auto flex gap-2">${iconButton('grid', '列表与卡片切换', 'table-view', 'data-target="main-table" aria-pressed="false"')}${iconButton('refresh', '刷新列表', 'refresh')}</div></div>`;
}
function detail(model) {
  const flow = model.kind === 'flow';
  return `<div data-ui="detail-layout" data-mode="${flow ? 'flow' : 'master-detail'}">${flow ? `<nav class="sticky top-0 z-10 flex flex-wrap border-b border-line bg-surface px-4" aria-label="分组锚点">${model.groups.map((group,i) => button(group.title, 'anchor', false, `data-target="form-group-${i}"`)).join('')}</nav>` : ''}<form id="main-form" data-ui="dataform" data-submit="form-ignore-submit" novalidate data-slot="form"></form>${model.tabs.length ? tabs('detail', model.tabs.map(tab => ({ ...tab, content: table(`detail-${tab.key}`, tab.source || tab.key, model.kind === 'edit') }))) : ''}${audit()}</div>`;
}
function footer() {
  return `<footer class="sticky bottom-0 flex flex-wrap justify-between gap-2 border-t border-line bg-surface px-4 py-3" data-edit-only data-no-print><div>${button('草稿箱', 'draft-open')}</div><div class="flex flex-wrap gap-2">${button('取消', 'record-back')}${button('保存草稿', 'draft-save')}${button('保存并新增', 'record-save-new')}${button('保存', 'record-save', true)}${button('提交', 'record-submit', true)}</div></footer>`;
}
function records() {
  return `<aside data-pane="selector" class="border-r border-line bg-surface"><div class="flex items-center gap-2 border-b border-line p-3"><input class="yd-input" data-input="record-search" aria-label="搜索单据" placeholder="单据编码 / 客户 / 供应商">${iconButton('refresh', '刷新单据', 'refresh')}</div><div data-record-list></div></aside>`;
}
function workbench(model) {
  const card = (title, body) => `<article data-workbench-card class="rounded-sm border border-subtle bg-surface"><header class="yd-title"><h2 class="font-semibold">${title}</h2><label data-card-toggle hidden><input type="checkbox" checked data-change="card-toggle"> 显示内容</label></header><div class="p-4" data-card-body>${body}</div></article>`;
  const quick = model.navigation.slice(0, 6).map(page => `<button class="flex flex-col items-center gap-2 py-2 text-xs" data-action="frame-open" data-key="${page.key}"><span class="flex h-8 w-8 items-center justify-center rounded-sm bg-selected text-primary">▤</span>${e(page.title)}</button>`).join('');
  return `<div class="p-4"><div class="mb-4 flex items-center justify-between"><h1 class="text-lg font-semibold">Hi，演示用户甲</h1>${button('编辑工作台', 'workbench-edit', false, 'aria-pressed="false"')}</div><div data-workbench-cards class="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(320px,1fr)]"><div class="space-y-4">${card('个人事项', '<div class="grid grid-cols-3 gap-4"><div>待办事项<strong class="mt-2 block text-2xl">12</strong></div><div>业务预警<strong class="mt-2 block text-2xl">3</strong></div><div>消息通知<strong class="mt-2 block text-2xl">8</strong></div></div>')}${card('关注业务', '<p class="py-8 text-center text-tertiary">暂无数据</p>')}${card('各大区销售数量', '<svg viewBox="0 0 600 180" class="h-44 w-full" role="img" aria-label="示例销售数量：华东 80、华南 60、华北 45、西南 70"><path d="M30 10V150H580" fill="none" stroke="var(--yd-line)"/><g fill="var(--yd-primary)"><rect x="80" y="30" width="60" height="120"/><rect x="210" y="60" width="60" height="90"/><rect x="340" y="82" width="60" height="68"/><rect x="470" y="45" width="60" height="105"/></g><g fill="var(--yd-ink)" font-size="13"><text x="90" y="174">华东</text><text x="220" y="174">华南</text><text x="350" y="174">华北</text><text x="480" y="174">西南</text></g></svg>')}${card('服务入口', '<div class="flex flex-wrap gap-4"><span>财务服务</span><span>人力服务</span><span>协同服务</span><span>资产服务</span></div>')}</div><div class="space-y-4">${card('常用应用', `<div class="grid grid-cols-6 gap-2">${quick}</div>`)}${card('我的日程', `<div class="flex items-center justify-between">${button('‹', 'calendar', false, 'data-step="-1" aria-label="前一天"')}<span data-calendar-date data-date="2026-09-05T04:00:00.000Z">9月5日星期六</span>${button('›', 'calendar', false, 'data-step="1" aria-label="后一天"')}</div><p class="py-8 text-center text-tertiary">暂无日程</p>`)}${card('通知公告', '<p class="py-8 text-center text-tertiary">暂无公告</p>')}${card('帮助中心', '<p>从常用应用打开工作区，关闭页签可返回工作台。</p>')}</div></div></div>`;
}

export async function renderPage(model, datasets) {
  if (model.dashboard && (model.templateKey || model.key) === 'StandardDashboardTinperTemplate') return renderConfigurableDashboard(model,datasets);
  if (model.sourceDashboard) return sourceDashboardPage(model);
  if (model.sourceWorkbench) return sourceWorkbenchPage(model);
  if (model.sourceRecords) return sourceRecordPage(model);
  if (model.sourceApi) return sourceApiPage(model);
  if (model.sourceDepartment) return sourceDepartmentPage(model);
  if (model.sourceTreeList) return sourceTreeListPage(model);
  if (model.sourceSwitch || model.sourceFlow) {
    const content=model.sourceSwitch?sourceSwitchPage(model):sourceFlowPage(model);
    const side=model.businessProduction?productionAssistant(model):'';
    return side?`<div class="bip-detail-workspace"><div data-pane="content">${content}</div>${side}</div>`:content;
  }
  if (model.sourceGroup) return sourceGroupPage(model);
  if (model.sourceDetail) return sourceDetailPage(model);
  let content = '', selector = '', side = '';
  if (model.key === 'StandardListTinperTemplate' || model.sourceList) content = `<div data-source-list-page="true">${sourceListSearch(model)}${sourceListToolbar(model)}${sourceListTable()}</div>`;
  else if (['list', 'tree-list'].includes(model.kind)) { content = search(model) + toolbar() + table('main-table', 'records'); if (model.kind === 'tree-list') selector = tree(); }
  else if (model.kind === 'multi') content = `<div class="yd-toolbar"><label>关联方式 <select class="yd-input w-40" aria-label="关联方式" data-change="group-relation"><option value="parent-child">父子联动</option><option value="parallel-compare">并列对比</option><option value="selection-transfer">选择穿梭</option></select></label>${button('横向 / 纵向', 'group-direction')}${button('加入 →', 'transfer')}${button('← 移回', 'transfer', false, 'data-direction="back"')}</div><div data-ui="tablegroup" data-direction="horizontal" class="flex"><section>${iconButton('maximize', '最大化主表', 'maximize', 'data-target="main-table"')}${table('main-table', 'group-primary')}</section><section>${iconButton('maximize', '最大化关联表', 'maximize', 'data-target="secondary-table"')}${table('secondary-table', 'group-secondary')}</section></div>`;
  else if (['workbench', 'frame'].includes(model.kind)) content = workbench(model);
  else content = detail(model);
  if (model.kind === 'tree-detail') selector = tree();
  if (model.kind === 'records') selector = records();
  if (['detail', 'edit', 'switch', 'records'].includes(model.kind)) side = model.businessProduction?productionAssistant(model):assistant();
  if (model.kind === 'purchase-frame') content = `<div data-ui="split" class="m-2 bg-surface">${records()}<div data-pane="content">${header(model)}${content}</div>${assistant()}</div>`;
  if (model.kind === 'document-frame') content = `<div class="m-2 bg-surface">${header(model)}${content}</div>`;
  const body = fill(await fs.readFile(at('templates', model.templateKey || model.key, 'index.html'), 'utf8'), { header: ['workbench','frame','purchase-frame','document-frame'].includes(model.kind) ? '' : header(model), content, footer: ['edit','detail','records','switch','flow','tree-detail'].includes(model.kind) ? footer() : '' });
  if (model.layout === 'frame') selector = model.navigation.map(page => `<button class="block w-full px-1 py-3 text-xs hover:bg-secondary" data-action="frame-open" data-key="${page.key}" title="${e(page.title)}">${e(page.title.slice(0, 6))}</button>`).join('');
  return fill(await fs.readFile(at('layouts', `${model.layout}.html`), 'utf8'), { content: body, selector, assistant: side });
}
