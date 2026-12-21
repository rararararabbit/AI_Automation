import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const R = path.dirname(fileURLToPath(import.meta.url));
const D = path.join(R, 'delivery');
const KEY = 'AIWorkflow';
const TITLE = 'AI 工作流';
const SERVICE_KEY = 'aiWorkflow';
const ICON = 'assets/workbench/ty/ty_c1.svg';
const COLOR = '#2C8CF9';

const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const read = name => fs.readFileSync(path.join(D, name));
const write = (name, text) => fs.writeFileSync(path.join(D, name), text);
const fail = message => { throw new Error(message); };

const iconDataUri = 'data:image/svg+xml;base64,' + read(ICON).toString('base64');
const changed = [];

// ---------------------------------------------------------------- 1. 页面文件
function extractSprite(html) {
  const start = html.indexOf('<svg');
  if (start < 0) fail('AutomationRunList.html 未找到图标 sprite');
  let depth = 0;
  for (let index = start; index < html.length; index++) {
    if (html.startsWith('<svg', index)) depth++;
    else if (html.startsWith('</svg>', index)) {
      depth--;
      if (depth === 0) return html.slice(start, index + 6);
    }
  }
  fail('图标 sprite 未闭合');
}

const source = fs.readFileSync(path.join(R, 'ai-workflow-page.src.html'), 'utf8');
if (!source.includes('<!--SPRITE-->')) fail('源页面缺少 <!--SPRITE--> 占位符');
const sprite = extractSprite(read('AutomationRunList.html').toString('utf8'));
const pageHtml = source.replace('<!--SPRITE-->', sprite);
if (pageHtml.includes('<!--SPRITE-->')) fail('sprite 注入失败');
if (!pageHtml.includes('data-page-key="AIWorkflow"')) fail('页面缺少 data-page-key');
write('AIWorkflow.html', pageHtml);
changed.push('AIWorkflow.html');

// ---------------------------------------------------------------- 2. 入口页数据与静态入口
const pageEntry = {
  key: KEY,
  title: TITLE,
  file: 'AIWorkflow.html',
  templateKey: KEY,
  kind: 'custom',
  entryRole: 'service',
  serviceKey: SERVICE_KEY,
  serviceTitle: TITLE,
  serviceEntryKey: KEY,
  pageRole: 'business-instance'
};
const serviceEntry = {
  key: SERVICE_KEY,
  title: TITLE,
  entryKey: KEY,
  pageKeys: [KEY],
  quickApp: {title: TITLE, target: KEY, iconSource: ICON, iconAsset: ICON, iconColor: COLOR, serviceKey: SERVICE_KEY}
};
const quickAppEntry = {title: TITLE, target: KEY, iconSource: ICON, iconAsset: iconDataUri, iconColor: COLOR, serviceKey: SERVICE_KEY};

function patchDeliveryData(html, file) {
  const match = html.match(/(<script type="application\/json" id="delivery-data">)([\s\S]*?)(<\/script>)/);
  if (!match) fail(file + ' 缺少 delivery-data');
  const data = JSON.parse(match[2]);
  const workbench = data.model.workbench;
  if (!workbench.pages.some(page => page.key === KEY)) workbench.pages.push({...pageEntry});
  if (!workbench.services.some(service => service.key === SERVICE_KEY)) workbench.services.push({...serviceEntry});
  data.model.workbenchServices = JSON.parse(JSON.stringify(workbench.services));
  if (!workbench.quickApps.some(app => app.target === KEY)) workbench.quickApps.push({...quickAppEntry});
  workbench.serviceIcons = workbench.serviceIcons || {};
  if (!workbench.serviceIcons[KEY]) workbench.serviceIcons[KEY] = {...quickAppEntry};
  if (!workbench.openPages.includes(KEY)) workbench.openPages.push(KEY);
  data.model.workbenchOpenPages = [...workbench.openPages];
  return html.slice(0, match.index) + match[1] + JSON.stringify(data) + match[3] + html.slice(match.index + match[0].length);
}

const iconMarkup = `<i class="wb-appMenuIcon" style="--app-icon-color:${COLOR}"><img src="${iconDataUri}" class="wb-appMenuIconAsset" alt="" aria-hidden="true"></i>`;
const staticButtons = [
  {
    label: '左侧常用',
    anchor: /<button type="button" class="wb-railQuickItem" data-action="wb-home-open" data-key="AutomationRunList"[\s\S]*?<\/button>/,
    markup: `<button type="button" class="wb-railQuickItem" data-action="wb-home-open" data-key="${KEY}" data-service-icon="${ICON}" data-service-color="${COLOR}" data-wb-launcher-item data-launcher-group="common" data-launcher-label="${TITLE}" data-launcher-key="${KEY}">${iconMarkup}<span class="wb-appMenuTitle">${TITLE}</span></button>`
  },
  {
    label: '应用菜单常用服务',
    anchor: /<button type="button" class="wb-launcherApp yd-button" data-action="wb-home-open" data-key="AutomationRunList"[\s\S]*?<\/button>/,
    markup: `<button type="button" class="wb-launcherApp yd-button" data-action="wb-home-open" data-key="${KEY}" data-service-icon="${ICON}" data-service-color="${COLOR}" data-wb-launcher-item data-launcher-group="common" data-launcher-label="${TITLE}" data-launcher-key="${KEY}">${iconMarkup}<span class="wb-appMenuTitle">${TITLE}</span></button>`
  },
  {
    label: '全部收藏和历史',
    anchor: /<button type="button" class="wb-railHistoryEntry" data-action="wb-home-open" data-key="AutomationRunList" role="menuitem"><span class="wb-railHistoryEntryTitle">运行记录<\/span><\/button>/,
    markup: `<button type="button" class="wb-railHistoryEntry" data-action="wb-home-open" data-key="${KEY}" role="menuitem"><span class="wb-railHistoryEntryTitle">${TITLE}</span></button>`
  },
  {
    label: '首页快捷应用',
    anchor: /<button type="button" class="wb-quickApp" data-action="wb-home-open" data-key="AutomationRunList"[\s\S]*?<\/button>/,
    markup: `<button type="button" class="wb-quickApp" data-action="wb-home-open" data-key="${KEY}" data-service-icon="${ICON}" data-service-color="${COLOR}"><span class="wb-quickIcon" style="--quick-icon-bg:${COLOR}"><img src="${iconDataUri}" class="wb-quickAssetIcon" alt="" aria-hidden="true"></span><em>${TITLE}</em></button>`
  }
];

function insertStaticButtons(html, file) {
  if (html.includes(`data-key="${KEY}"`)) return html;
  for (const button of staticButtons) {
    const matches = [...html.matchAll(new RegExp(button.anchor.source, 'g'))];
    if (matches.length !== 1) fail(`${file} 的「${button.label}」锚点匹配 ${matches.length} 次，期望 1 次`);
    const match = matches[0];
    html = html.slice(0, match.index + match[0].length) + button.markup + html.slice(match.index + match[0].length);
  }
  return html;
}

for (const file of ['index.html', 'AutomationHome.html']) {
  let html = read(file).toString('utf8');
  const before = html.length;
  html = patchDeliveryData(html, file);
  html = insertStaticButtons(html, file);
  write(file, html);
  changed.push(`${file}（+${html.length - before} 字符）`);
}

// ---------------------------------------------------------------- 3. RUN-8654 节点类型对齐
const mock = JSON.parse(read('data/mock.json').toString('utf8'));
const typeByNodeName = new Map();
for (const flow of mock.datasets.automationFlow?.records || []) {
  for (const node of flow.details?.nodes || []) typeByNodeName.set(node.nodeName, node.nodeType);
}
const typeFixes = [];
function alignRunNodeTypes(datasets, where) {
  for (const run of datasets?.automationRun?.records || []) {
    for (const log of run.details?.nodeLog || []) {
      const expected = typeByNodeName.get(log.logNodeName);
      if (expected && log.logNodeType !== expected) {
        typeFixes.push(`${where} ${run.runNo} ${log.logNodeName}：${log.logNodeType} → ${expected}`);
        log.logNodeType = expected;
      }
    }
  }
}
alignRunNodeTypes(mock.datasets, 'data/mock.json');
write('data/mock.json', JSON.stringify(mock, null, 2) + '\n');
changed.push('data/mock.json');

for (const file of ['AutomationRunList.html', 'RunLogDetail.html']) {
  let html = read(file).toString('utf8');
  const match = html.match(/(<script type="application\/json" id="delivery-data">)([\s\S]*?)(<\/script>)/);
  if (!match) fail(file + ' 缺少 delivery-data');
  const data = JSON.parse(match[2]);
  alignRunNodeTypes(data.mock?.datasets, file);
  html = html.slice(0, match.index) + match[1] + JSON.stringify(data) + match[3] + html.slice(match.index + match[0].length);
  write(file, html);
  changed.push(file);
}

// ---------------------------------------------------------------- 4. 清单与哈希
const manifestPath = path.join(D, 'delivery-manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
if (!manifest.files.includes('AIWorkflow.html')) {
  manifest.files.push('AIWorkflow.html');
  manifest.files.sort();
}
const hashes = {};
for (const name of manifest.files) hashes[name] = sha(read(name));
manifest.hashes = hashes;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

console.log('已写入：');
for (const item of changed) console.log('  - ' + item);
console.log('节点类型对齐：' + typeFixes.length + ' 处');
for (const item of typeFixes) console.log('  - ' + item);
console.log('清单文件数：' + manifest.files.length + '，哈希已全部重算');
