// 图稿往返身份核验：比较两份 draw.io XML 的「页集合 + 每页 cell 的身份属性」。
//
// 为什么要有这个函数：编辑器/运行时回读的 XML 与落盘的源图通常**不是同一串字节**（属性顺序、
// 显式默认值、缩进、实体写法、压缩与展开都可能不同），所以既不能用字符串相等，也不能只比 cell id 集合
// ——只比 id 时，同 id 改标签、改连线端点、改样式、改顶点/边身份的旧图会被当成"当前修订"。
//
// 本函数比较的身份属性：parent / source / target / edge / vertex / label / style（页按 id 成集合）。
// 明确不核查、也不宣称的东西（调用方不得把这些读成已核）：
//  · geometry：x/y/width/height/offset 等几何一律不比对（等价判定成立但排版可能不同）；
//  · 字节等价：本模块只声称"身份属性一致"，任何情况下都不得写成 bytes/SHA 等价；
//  · 语义正确：图是否真的表达业务，仍属人工审查；
//  · 其余 mxCell 属性与 object/UserObject metadata 不比对；页 name 只留痕不判等（编辑器可能改写显示名）。
// 归一化规则（都是为容忍编辑器写法差异，逐条有测试）：换行与连续空白折叠、&nbsp; 视作空格、
// 空值与缺失同义（null/''/absent → null）、布尔按解析器的 '1' 语义；style 只有在无重复键且无命名样式时才忽略声明顺序。
import { parseDrawio } from './diagram-runtime/xml.mjs';

export const COMPARED_CELL_ATTRIBUTES = Object.freeze(['parent', 'source', 'target', 'edge', 'vertex', 'label', 'style']);
export const GRAPH_IDENTITY_LIMITS = Object.freeze({
  geometry: 'NOT_CHECKED',
  bytes: 'NOT_COMPARED（本模块只判身份属性一致，不得读成字节或 SHA 等价）',
  semantics: 'NOT_JUDGED（图是否表达正确业务语义属人工审查）',
  extraAttributes: 'NOT_COMPARED（mxCell 其余属性与 object/UserObject metadata）',
  pageName: 'INFORMATIONAL_ONLY',
});

const foldText = value => String(value).replace(/\r\n?/g, '\n').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
// 空串/缺省/纯空白在这里同义：编辑器可能省略可能写成空。
const normOptional = value => {
  if (value === null || value === undefined) return null;
  const text = foldText(value);
  return text === '' ? null : text;
};
// 重复键和命名样式可能有顺序语义，保守地保留顺序；其他声明不比书写顺序与尾分号。
function normStyle(style) {
  const declarations = [];
  const residual = [];
  const tokens = [];
  const keys = new Set();
  let orderSensitive = false;
  for (const part of String(style ?? '').split(';')) {
    const token = foldText(part);
    if (!token) continue;
    tokens.push(token);
    if (token.includes('=')) {
      const key = token.slice(0, token.indexOf('=')).trim();
      if (keys.has(key)) orderSensitive = true;
      keys.add(key);
      declarations.push(token);
    } else {
      orderSensitive = true;
      residual.push(token);
    }
  }
  return { declarations: declarations.sort(), residual, tokens, orderSensitive, empty: tokens.length === 0 };
}
const sameStyle = (left, right) => {
  if (left.empty && right.empty) return true;
  if (left.orderSensitive || right.orderSensitive) return left.tokens.join('\n') === right.tokens.join('\n');
  return left.declarations.join('\n') === right.declarations.join('\n') && left.residual.join('\n') === right.residual.join('\n');
};

function cellIdentity(cell) {
  return {
    parent: normOptional(cell.parent),
    source: normOptional(cell.source),
    target: normOptional(cell.target),
    edge: Boolean(cell.edge),
    vertex: Boolean(cell.vertex),
    label: normOptional(cell.label),
    style: normStyle(cell.style),
  };
}

function indexOfDocument(xml, label) {
  const document = parseDrawio(xml);
  const pages = [];
  const pageIds = new Set();
  for (const page of document.pages) {
    if (pageIds.has(page.id)) return { ok: false, reason: `${label} 存在重复页 id：${page.id}` };
    pageIds.add(page.id);
    const cells = new Map();
    const duplicates = [];
    for (const cell of page.cells) {
      const identity = cellIdentity(cell);
      if (cells.has(cell.id)) { duplicates.push(cell.id); continue; }
      cells.set(cell.id, { id: cell.id, ...identity });
    }
    pages.push({ pageId: page.id, pageName: page.name, cells, duplicates });
  }
  if (pages.some(page => page.duplicates.length)) {
    const offenders = pages.filter(page => page.duplicates.length).map(page => `${page.pageId}: ${[...new Set(page.duplicates)].join(', ')}`);
    return { ok: false, reason: `${label} 同一页内 cell id 重复，身份映射无法成立（${offenders.join('；')}）` };
  }
  return { ok: true, pages };
}

const DIFFERENT_ATTRIBUTE = (pageId, cellId, attribute, expected, actual) =>
  ({ pageId, cellId, attribute, expected, actual });

// 主入口：expected = 落盘的不可变源修订字节；actual = 编辑器往返回读的 XML。
export function compareGraphIdentity(expected, actual) {
  const left = indexOfDocument(expected, '源修订');
  if (!left.ok) return { equal: false, fatal: left.reason, reasons: [left.reason], limits: GRAPH_IDENTITY_LIMITS, pages: null, cells: null };
  const right = indexOfDocument(actual, '编辑器回读');
  if (!right.ok) return { equal: false, fatal: right.reason, reasons: [right.reason], limits: GRAPH_IDENTITY_LIMITS, pages: null, cells: null };

  const reasons = [];
  const expectedPageIds = left.pages.map(page => page.pageId);
  const actualPageIds = right.pages.map(page => page.pageId);
  const missingPages = expectedPageIds.filter(id => !actualPageIds.includes(id));
  const addedPages = actualPageIds.filter(id => !expectedPageIds.includes(id));
  if (missingPages.length) reasons.push('编辑器回读缺少页：' + missingPages.join(', '));
  if (addedPages.length) reasons.push('编辑器回读多出页：' + addedPages.join(', '));

  const pageNameDifferences = [];
  const missingCells = [];
  const addedCells = [];
  const changed = [];
  let cellsCompared = 0;
  for (const expectedPage of left.pages) {
    const actualPage = right.pages.find(page => page.pageId === expectedPage.pageId);
    if (!actualPage) continue;
    if (normOptional(expectedPage.pageName) !== normOptional(actualPage.pageName)) {
      pageNameDifferences.push({ pageId: expectedPage.pageId, expected: expectedPage.pageName, actual: actualPage.pageName });
    }
    for (const [cellId, expectedCell] of expectedPage.cells) {
      const actualCell = actualPage.cells.get(cellId);
      cellsCompared += 1;
      if (!actualCell) { missingCells.push({ pageId: expectedPage.pageId, cellId }); continue; }
      for (const attribute of COMPARED_CELL_ATTRIBUTES) {
        if (attribute === 'style') {
          if (!sameStyle(expectedCell.style, actualCell.style)) {
            changed.push(DIFFERENT_ATTRIBUTE(expectedPage.pageId, cellId, 'style',
              expectedCell.style.empty ? '(空)' : [...expectedCell.style.declarations, ...expectedCell.style.residual].join(';'),
              actualCell.style.empty ? '(空)' : [...actualCell.style.declarations, ...actualCell.style.residual].join(';')));
          }
          continue;
        }
        if (expectedCell[attribute] !== actualCell[attribute]) {
          changed.push(DIFFERENT_ATTRIBUTE(expectedPage.pageId, cellId, attribute, expectedCell[attribute], actualCell[attribute]));
        }
      }
    }
    for (const cellId of actualPage.cells.keys()) {
      if (!expectedPage.cells.has(cellId)) addedCells.push({ pageId: expectedPage.pageId, cellId });
    }
  }
  if (missingCells.length) reasons.push('编辑器回读缺少 cell：' + missingCells.map(item => item.pageId + '/' + item.cellId).join(', '));
  if (addedCells.length) reasons.push('编辑器回读多出 cell：' + addedCells.map(item => item.pageId + '/' + item.cellId).join(', '));
  if (changed.length) {
    const byAttribute = {};
    for (const item of changed) byAttribute[item.attribute] = (byAttribute[item.attribute] ?? 0) + 1;
    reasons.push('身份属性不一致 ' + changed.length + ' 处（' + Object.entries(byAttribute).map(([k, v]) => k + '×' + v).join('、') + '）：'
      + changed.slice(0, 8).map(item => `${item.pageId}/${item.cellId}.${item.attribute} 期望 ${JSON.stringify(item.expected)} 实得 ${JSON.stringify(item.actual)}`).join('；'));
  }

  return {
    equal: reasons.length === 0,
    reasons,
    checked: { pages: expectedPageIds.length, cells: cellsCompared, attributes: COMPARED_CELL_ATTRIBUTES.slice() },
    pages: { expected: expectedPageIds, actual: actualPageIds, missing: missingPages, added: addedPages },
    cells: {
      missing: missingCells, added: addedCells, changed,
    },
    // 页显示名只留痕：编辑器可改写 name 而不改图的身份，判等会误拒；但差异必须说出来。
    pageNameDifferences,
    limits: GRAPH_IDENTITY_LIMITS,
  };
}
