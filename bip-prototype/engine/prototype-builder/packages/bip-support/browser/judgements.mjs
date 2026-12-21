import { ACTION_ALIASES } from './contract.mjs';

export const STATUS = { PASS: 'PASS', FAIL: 'FAIL', SKIPPED: 'SKIPPED', NOT_COVERED: 'NOT_COVERED' };

export const result = (id, target, status, evidence, code) => ({
  id, ...target, status, ...(code ? { code } : {}), ...(evidence ? { evidence } : {}),
});

// Coverage rows summarize the whole run, so retain each unverified viewport instead of
// assigning the aggregate to the first viewport (which may actually have passed).
export function judgeSequenceCoverage({ results, viewports, page, platform, action, sequenceId, coverageId, code, reason }) {
  const matched = results.filter(row => row.id === sequenceId && row.page === page && (!['sequence-required-field','sequence-business-dialog','sequence-inline-alert'].includes(sequenceId) || row.action === action));
  const unverified = matched.filter(row => row.status !== STATUS.PASS).map(row => ({ viewport: row.viewport ?? null, status: row.status, code: row.code ?? null }));
  for (const { label } of viewports) {
    if (!matched.some(row => row.viewport === label)) unverified.push({ viewport: label, status: STATUS.NOT_COVERED, code: 'SEQUENCE_RESULT_MISSING' });
  }
  if (matched.length && !unverified.length) return null;
  return result(coverageId, { page, platform, role: 'page', viewport: null, action }, STATUS.FAIL, {
    unverifiedViewports: unverified,
    reason,
  }, code);
}

export function judgeBoot(target, observation, waitedMs, error) {
  if (!observation) {
    return result('boot', target, STATUS.FAIL, { reason: '文档未产生可读取的快照', waitedMs, ...(error ? { detail: error } : {}) }, 'NO_DOCUMENT');
  }
  const ok = target.role === 'composition-host'
    ? observation.compositionReady
    : target.role === 'app-shell'
      ? Boolean(observation.shellStage) && observation.shellTabs.length > 0
      : target.role === 'workbench-host'
        ? Boolean(observation.workbench?.present) && observation.workbench.tabs.length > 0
      : target.role === 'catalog'
      ? observation.textLength > 0
      : target.platform === 'mobile'
        ? observation.identity === target.page
        : observation.identity === target.page && observation.ready;
  if (ok) return result('boot', target, STATUS.PASS, { waitedMs, identity: observation.identity || observation.host, rows: observation.rows.length, textLength: observation.textLength });
  return result('boot', target, STATUS.FAIL, {
    waitedMs,
    expected: target.page,
    identity: observation.identity,
    ready: observation.ready,
    compositionReady: observation.compositionReady,
    startupPlaceholders: observation.startup,
  }, 'BOOT_TIMEOUT');
}

// Formal PC delivery is a real workbench host, not the mobile app-shell.  It has
// its own tab and quick-app protocol, so accepting only the child pages would let
// a bare-list delivery look complete while the promised host is missing.
export function judgeWorkbenchHost(target, observation, pageSpec) {
  const workbench = pageSpec.workbench || {};
  const registeredPages = (workbench.pages || []).map(page => page.key).filter(Boolean);
  const declaredQuickApps = (workbench.quickApps || []).map(app => app.target).filter(Boolean);
  const standardHome = workbench.preset === 'standard-home';
  const entry = workbench.initialPage || null;
  const hasOpenPages = Array.isArray(workbench.openPages);
  // Older explicit workbenches opened every registered page. New hosts declare
  // initial tabs independently, while keeping detail/edit routes registered.
  const declaredOpenPages = hasOpenPages ? workbench.openPages : registeredPages;
  const expectedPages = [...new Set([workbench.hostKey, ...declaredOpenPages, entry].filter(Boolean))];
  const unregistered = [...new Set([...declaredOpenPages, entry, ...declaredQuickApps].filter(key => key && key !== workbench.hostKey && !registeredPages.includes(key)))];
  const invalidInitialTabs = standardHome && (!hasOpenPages || declaredOpenPages.length !== 1 || declaredOpenPages[0] !== entry);
  const tabs = new Set((observation.workbench?.tabs || []).map(tab => tab.key));
  const renderedQuickApps = (observation.workbench?.quickApps || []).map(app => app.key);
  const quickApps = new Set(renderedQuickApps);
  const duplicateQuickApps = [...new Set([...declaredQuickApps.filter((key, index) => declaredQuickApps.indexOf(key) !== index), ...renderedQuickApps.filter((key, index) => renderedQuickApps.indexOf(key) !== index)])];
  const missingTabs = expectedPages.filter(key => !tabs.has(key));
  const unexpectedTabs = standardHome ? [...tabs].filter(key => !expectedPages.includes(key)) : [];
  const expectedQuickApps = declaredQuickApps;
  const missingQuickApps = expectedQuickApps.filter(key => !quickApps.has(key));
  const unexpectedQuickApps = [...quickApps].filter(key => !expectedQuickApps.includes(key));
  const tabCode = unregistered.length ? 'WORKBENCH_PAGE_NOT_REGISTERED'
    : invalidInitialTabs ? 'WORKBENCH_INITIAL_TABS_INVALID'
      : missingTabs.length ? 'WORKBENCH_TABS_MISSING'
        : unexpectedTabs.length ? 'WORKBENCH_TABS_UNEXPECTED' : undefined;
  const quickCode = duplicateQuickApps.length ? 'WORKBENCH_QUICK_APPS_DUPLICATE'
    : missingQuickApps.length ? 'WORKBENCH_QUICK_APPS_MISSING'
    : unexpectedQuickApps.length ? 'WORKBENCH_QUICK_APPS_UNEXPECTED' : undefined;
  const active = observation.workbench?.active || null;
  return [
    result('workbench-host-tabs', { ...target, sequence: hasOpenPages ? 'initial-tabs' : 'registered-tabs' }, tabCode ? STATUS.FAIL : STATUS.PASS, {
      expected: expectedPages, registered: registeredPages, rendered: [...tabs], missing: missingTabs, unexpected: unexpectedTabs, unregistered,
    }, tabCode),
    result('workbench-host-quick-apps', { ...target, sequence: 'quick-apps' }, quickCode ? STATUS.FAIL : STATUS.PASS, {
      expected: expectedQuickApps, rendered: renderedQuickApps, missing: missingQuickApps, unexpected: unexpectedQuickApps, duplicates: duplicateQuickApps,
    }, quickCode),
    result('workbench-host-entry', { ...target, sequence: 'entry-page' }, !entry || active === entry ? STATUS.PASS : STATUS.FAIL, {
      expected: entry, active, frames: observation.workbench?.frames || [],
    }, !entry || active === entry ? undefined : 'WORKBENCH_ENTRY_NOT_ACTIVE'),
  ];
}

export function judgeConsole(target, errors) {
  if (!errors.length) return result('console-clean', target, STATUS.PASS, { count: 0 });
  return result('console-clean', target, STATUS.FAIL, { count: errors.length, errors: errors.slice(0, 8) }, 'CONSOLE_ERROR');
}

export function judgeOffline(target, external, failed) {
  if (external.length || failed.length) {
    return result('offline-resources', target, STATUS.FAIL, {
      externalHosts: [...new Set(external.map(e => e.url.replace(/^([a-z]+:)\/\/([^/?#]*)/i, '$1//$2')))].slice(0, 8),
      external: external.slice(0, 8),
      failedLocal: failed.slice(0, 8),
    }, external.length ? 'EXTERNAL_HOST' : 'LOCAL_REQUEST_FAILED');
  }
  return result('offline-resources', target, STATUS.PASS, { externalHosts: 0, failedLocal: 0 });
}

export function judgeRendered(target, observation) {
  if (!observation) return result('rendered-content', target, STATUS.FAIL, {}, 'NO_DOCUMENT');
  if (observation.textLength > 0 && (target.role !== 'composition-host' || observation.slots.length > 0)) {
    return result('rendered-content', target, STATUS.PASS, { textLength: observation.textLength, rows: observation.rows.length, controls: observation.controls.length });
  }
  return result('rendered-content', target, STATUS.FAIL, {
    textLength: observation.textLength,
    slots: observation.slots,
    panes: observation.panes,
  }, 'BLANK_PAGE');
}

export function judgeOverflow(target, observation) {
  const { width, client, inner } = observation.scroll;
  if (width <= inner + 1) return result('no-horizontal-overflow', target, STATUS.PASS, { scrollWidth: width, viewport: inner });
  return result('no-horizontal-overflow', target, STATUS.FAIL, {
    scrollWidth: width, viewport: inner, clientWidth: client, widest: observation.wide,
  }, 'HORIZONTAL_OVERFLOW');
}

export function judgeControlIntegrity(target, observation) {
  const visible = observation.controls.filter(c => c.shown);
  const bad = visible.filter(c => c.clippedBy || c.occludedBy);
  if (!bad.length) {
    return result('controls-not-clipped', target, STATUS.PASS, {
      visible: visible.length,
      offscreen: visible.filter(c => c.offscreen).map(c => c.name),
    });
  }
  return result('controls-not-clipped', target, STATUS.FAIL, {
    visible: visible.length,
    offenders: bad.slice(0, 8).map(c => ({
      control: c.path, name: c.name, box: c.box, label: c.label,
      clippedBy: c.clippedBy || null, occludedBy: c.occludedBy || null,
    })),
  }, bad.every(c => c.clippedBy) ? 'CLIPPED' : bad.some(c => c.clippedBy) ? 'CLIPPED_OR_OCCLUDED' : 'OCCLUDED');
}

// On a detail or editor page some verbs are the page itself rather than a control standing on
// it: opening the record *is* 浏览, and 新增/编辑/复制 are the modes an editor boots into.
// Each is reported with the template that justifies it so a human can check the claim.
const TEMPLATE_REALIZES = [
  ['Edit', ['create', 'edit', 'copy', 'browse'], 'editor-page'],
  ['Detail', ['browse'], 'detail-page'],
  ['mobile-detail-edit', ['create', 'edit', 'copy', 'browse'], 'editor-page'],
];

const realizesByTemplate = (template, action) => {
  if (!template) return null;
  for (const [needle, verbs, label] of TEMPLATE_REALIZES) {
    if (template.includes(needle) && verbs.includes(action)) return label;
  }
  return null;
};

// The 业务助手 Pane is a narrower surface than the standalone page: it carries the current
// record's context, not the editor footer. Actions it cannot host are listed in the evidence
// instead of being dropped, so the report still says what was not judged.
const ASSISTANT_ACTIONS = ['browse', 'search', 'refresh', 'switch-view', 'scheme-save', 'clear', 'reset'];

// D10: a declared action whose control never rendered is a delivery defect (MISSING_CONTROL),
// which is a different finding from a control that renders but cannot be operated.
function declaredEmptyRowEdit(pageSpec, observation, contract) {
  const state = observation?.listRecordState, route = pageSpec.routes?.edit;
  if (!pageSpec.production || !['StandardListTinperTemplate','ApiSupportPublish'].includes(pageSpec.template) ||
      !observation?.ready || observation.rows?.length !== 0 || state?.count !== 0 ||
      !state.tableRendered || !state.emptyStateVisible || !pageSpec.dataset || state.dataset !== pageSpec.dataset ||
      !pageSpec.rowActions?.includes('edit') || !state.rowActions?.includes('edit') ||
      !Array.isArray(pageSpec.toolbarActions) || !Array.isArray(state.toolbarActions) ||
      pageSpec.toolbarActions.includes('edit') || state.toolbarActions.includes('edit') || typeof route !== 'string') return null;
  const editor = contract?.pages?.find(page => page.file === route.replace(/^\.\//, ''));
  if (!editor || editor.missing || !editor.production || editor.bootSource !== 'delivery-data' ||
      editor.dataset !== pageSpec.dataset || editor.kind !== 'edit' || !editor.allowedRecordModes?.includes('edit')) return null;
  return editor;
}

export function judgeDeclaredActions(target, declared, renderedNames, pageSpec, observation, contract) {
  const results = [];
  if (pageSpec.legacyDeclaredActions) return [result('declared-action-rendered', {...target, action:'*'}, STATUS.NOT_COVERED, {reason:'旧移动交付未保留已审查动作声明，不能从模板动作推断需求'}, 'LEGACY_ACTIONS_UNAVAILABLE')];
  const assistant = target.role === 'composition-frame' && pageSpec.assistant;
  const scoped = assistant ? declared.filter(action => ASSISTANT_ACTIONS.includes(action)) : declared;
  if (assistant && scoped.length !== declared.length) {
    results.push(result('declared-action-rendered', { ...target, action: 'assistant-surface' }, STATUS.PASS, {
      note: '业务助手 Pane 只承载当前记录上下文',
      notApplicable: declared.filter(action => !ASSISTANT_ACTIONS.includes(action)),
    }));
  }
  for (const action of scoped) {
    const aliases = ACTION_ALIASES[action];
    if (!aliases) {
      results.push(result('declared-action-rendered', { ...target, action }, STATUS.NOT_COVERED, {
        reason: '验收器没有该动作的可操作判定',
      }, 'NO_ACTION_JUDGEMENT'));
      continue;
    }
    const hit = [...new Set(renderedNames.filter(name => aliases.includes(name)))];
    const realized = hit.length ? null
      : action === 'search' && pageSpec.template === 'mobile-list-card' && observation?.mobileSearchControl ? 'visible-mobile-search'
      : action === 'browse' && observation?.mobileReadonlyDocument ? 'visible-mobile-readonly-document'
      : realizesByTemplate(pageSpec.template, action);
    if(action==='browse' && !hit.length && !realized && ['StandardListTinperTemplate','ApiSupportPublish'].includes(pageSpec.template) && observation?.rows?.length===0){
      results.push(result('declared-action-rendered', {...target,action}, STATUS.NOT_COVERED, {reason:'列表没有记录，无法观察行内详情入口'}, 'NO_EXISTING_RECORD'));
      continue;
    }
    const emptyEditor = action === 'edit' && !hit.length && !realized ? declaredEmptyRowEdit(pageSpec, observation, contract) : null;
    if (emptyEditor) {
      results.push(result('declared-action-rendered', {...target,action}, STATUS.NOT_COVERED, {
        reason: '列表没有记录，无法观察已声明的行内编辑入口',
        recordCount: observation.listRecordState.count, dataset: pageSpec.dataset, editor: emptyEditor.file,
      }, 'NO_EXISTING_RECORD'));
      continue;
    }
    if (hit.length || realized) {
      results.push(result('declared-action-rendered', { ...target, action }, STATUS.PASS, realized ? { realizedBy: realized, template: pageSpec.template } : { via: hit.slice(0, 4) }));
    } else {
      results.push(result('declared-action-rendered', { ...target, action }, STATUS.FAIL, {
        expectedAnyOf: aliases,
        rendered: [...new Set(renderedNames)].sort(),
      }, 'MISSING_CONTROL'));
    }
  }
  if (!declared.length) {
    results.push(result('declared-action-rendered', { ...target, action: '*' }, STATUS.PASS, {
      note: pageSpec.role === 'composition-host' ? '宿主页面只承载 Pane，动作在子文档判定' : '该页未声明动作',
    }));
  }
  return results;
}

export function judgeCompositionFrames(target, expected, documents) {
  const results = [];
  for (const frame of expected) {
    const found = documents.find(doc => doc.slot === frame.slot);
    if (found && found.collapsed) {
      results.push(result('composition-frame-boots', { ...target, slot: frame.slot, page: frame.page }, STATUS.SKIPPED, {
        reason: 'narrow 模式下该 Pane 收起为 0 宽，控件判定改由激活该 Pane 的动作序列覆盖',
      }, 'PANE_COLLAPSED'));
      continue;
    }
    if (!found) {
      results.push(result('composition-frame-boots', { ...target, slot: frame.slot }, STATUS.FAIL, {
        expectedFile: frame.file, observedSlots: documents.map(d => d.slot),
      }, 'MISSING_FRAME'));
      continue;
    }
    if (!found.observation) {
      results.push(result('composition-frame-boots', { ...target, slot: frame.slot }, STATUS.FAIL, { reason: 'frame 无法取快照', detail: found.error || null }, 'NO_DOCUMENT'));
      continue;
    }
    const ok = found.observation.identity === frame.page && found.observation.ready;
    results.push(result('composition-frame-boots', { ...target, slot: frame.slot, page: frame.page }, ok ? STATUS.PASS : STATUS.FAIL, ok ? {
      rows: found.observation.rows.length,
    } : {
      identity: found.observation.identity, ready: found.observation.ready, expectedPage: frame.page,
    }, ok ? undefined : 'FRAME_NOT_READY'));
  }
  return results;
}

export function rollup(results) {
  const failed = results.filter(r => r.status === STATUS.FAIL);
  const notCovered = results.filter(r => r.status === STATUS.NOT_COVERED);
  return {
    status: failed.length ? 'FAIL' : results.length ? 'PASS' : 'SKIPPED',
    assertions: results.length,
    pass: results.filter(r => r.status === 'PASS').length,
    fail: failed.length,
    notCovered: notCovered.length,
    codes: [...new Set(failed.map(r => r.code).filter(Boolean))].sort(),
  };
}

// 2.5 (unblock-poc-iteration): a class the runtime puts on the page but the shipped
// stylesheet never defines renders unstyled. verify.sh cannot see it because it only scans
// markup, and utility coverage is a rendering fact rather than a file-set fact.
export function judgeStyleCoverage(target, observation, contract) {
  const inlineStyleSheets = observation.inlineStyleSheets || [];
  const definedClasses = new Set(contract.definedClasses);
  for (const sheet of inlineStyleSheets) if (sheet.readable && !sheet.disabled) {
    for (const name of sheet.definedClasses || []) definedClasses.add(name);
  }
  const ancestorMarkers=new Set();
  if(definedClasses.has('bip-temporal-control')&&observation.temporalSuffixCoverage?.covered===true)ancestorMarkers.add('bip-temporal-suffix');
  const missing = (observation.classes || []).filter(name => !definedClasses.has(name) && !ancestorMarkers.has(name) && !(name === 'bip-row-more' && observation.rowMoreIsDropdownMarker === true && contract.definedClasses.has('bip-dropdown')));
  if (!missing.length) {
    return result('styles-cover-classes', target, STATUS.PASS, { used: observation.classes.length, defined: definedClasses.size, cssFiles: contract.cssFiles.length, inlineStyleSheets, ...(ancestorMarkers.size?{temporalSuffixCoverage:observation.temporalSuffixCoverage}:{}) });
  }
  return result('styles-cover-classes', target, STATUS.FAIL, {
    missing: missing.slice(0, 12),
    missingCount: missing.length,
    used: observation.classes.length,
    cssFiles: contract.cssFiles,
    inlineStyleSheets,
  }, 'UTILITY_NOT_SHIPPED');
}
