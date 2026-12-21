#!/usr/bin/env node
// Standalone browser acceptance (Migration Plan step 1): runner + install + smoke assertions,
// wired to no existing entry point yet. Usage:
//   node runner.mjs <delivery-dir> [--profile smoke|interaction|full] [--out <dir>] [--page <key>] [--json]
//   node runner.mjs install [--registry <url>]
//   node runner.mjs probe
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

import { acceptanceHome, engineStatus, launchBrowser, probe, PINNED } from './engine.mjs';
import { createEngineFailureReport, ENGINE_BLOCKED_NEXT_ACTION } from './engine-failure.mjs';
import { resolveContract, viewportMatrix, MATRIX_VERSION, DASHBOARD_CONTROLS } from './contract.mjs';
import { surveyInPage, FIRST_ROW_CELL, watchPage, sourceAttributionDisclosure, requestLedgerSnapshot, lateRequestsAfter, lateRequestDecision, noteHarnessAction, BOOT_TIMEOUT, SETTLE_MS, notLaidOut } from './assertions.mjs';
import { UNDECLARED_ACTION } from './evidence-invariants.mjs';
import { result,
  judgeBoot, judgeConsole, judgeOffline, judgeRendered, judgeOverflow, judgeControlIntegrity,
  judgeDeclaredActions, judgeCompositionFrames, judgeStyleCoverage, judgeWorkbenchHost, judgeSequenceCoverage, rollup, STATUS,
} from './judgements.mjs';
import {runSequences, notCoveredSequences, linkageSequence, shellSequence, cancelSwitchSequence, uncoveredSwitchSequences, leaveGuardSequences } from './sequences.mjs';

const bootPredicate = expected => {
  if (document.readyState === 'loading') return false;
  const settled = [...document.querySelectorAll('[data-startup]')].every(el => {
    if (el.hidden) return true;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return cs.display === 'none' || r.width === 0 || r.height === 0;
  });
  if (!settled) return false;
  const body = document.body;
  if (expected.role === 'catalog') return (body.innerText || '').trim().length > 0;
  if (expected.role === 'app-shell') return Boolean(document.querySelector('[data-shell-stage]')) && document.querySelectorAll('.mt-tab-bar-item[data-tab-page]').length > 0;
  if (expected.role === 'workbench-host') return Boolean(document.querySelector('[data-ui="source-workbench"]'))
    && document.querySelectorAll('[data-wb-tabs] [data-key]').length > 0
    && Boolean(body.dataset.activePage);
  if (expected.role === 'composition-host') {
    return body.dataset.compositionReady === 'true' && document.querySelectorAll('[data-slot-frame]').length > 0;
  }
  const identity = body.dataset.pageKey || body.dataset.mobileKey || null;
  if (identity !== expected.page) return false;
  return expected.platform === 'mobile' ? true : body.dataset.ready === 'true';
};

// Reveal the hover-only row operations before the second survey; merged so the two passes
// describe one document state.
async function surveyDocument(source, expected) {
  let observation = await source.evaluate(surveyInPage, DASHBOARD_CONTROLS);
  if (observation.rows.length) {
    try {
      // Hover must pass the same hit testing as a real pointer; covered row actions
      // remain unavailable in the survey instead of being exposed through force.
      await source.locator(FIRST_ROW_CELL).first().hover({ timeout: 2000 });
    } catch { /* a row that cannot be hovered is judged by the merged survey below */ }
    const second = await source.evaluate(surveyInPage, DASHBOARD_CONTROLS);
    const seen = new Set(observation.controls.map(c => c.path + c.name));
    observation = { ...second, controls: [...observation.controls, ...second.controls.filter(c => !seen.has(c.path + c.name))] };
  }
  return observation;
}

const usage = message => {
  if (message) console.error('runner: ' + message);
  console.error([
    '用法: node runner.mjs <交付目录> [--profile smoke|interaction|full] [--out <目录>] [--page <key>] [--json]',
    '      node runner.mjs install [--registry <url>]',
    '      node runner.mjs probe',
  ].join('\n'));
  return process.exit(message ? 3 : 0);
};

const parseArgs = argv => {
  const options = { profile: 'smoke', out: null, page: null, runId: null, json: false, registry: null, command: null, target: null };
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--profile') options.profile = argv[++i];
    else if (arg === '--out') options.out = argv[++i];
    else if (arg === '--page') options.page = argv[++i];
    else if (arg === '--run-id') options.runId = argv[++i];
    else if (arg === '--registry') options.registry = argv[++i];
    else if (arg.startsWith('--registry=')) options.registry = arg.slice('--registry='.length);
    else if (arg === '--json') options.json = true;
    else if (arg === '--help' || arg === '-h') usage(null);
    else if (arg.startsWith('--')) usage('未知参数 ' + arg);
    else rest.push(arg);
  }
  if (rest[0] === 'install' || rest[0] === 'probe') options.command = rest[0];
  else if (rest.length === 1) options.target = rest[0];
  else usage('需要一个交付目录');
  if (!['smoke', 'interaction', 'full'].includes(options.profile)) usage('--profile 只能是 smoke、interaction 或 full');
  return options;
};

const slug = text => String(text).replace(/[^a-z0-9._-]+/gi, '-').toLowerCase();

async function surveyFrame(frame, expected) {
  const at = Date.now();
  try {
    await frame.waitForFunction(bootPredicate, expected, { timeout: BOOT_TIMEOUT });
    await frame.waitForTimeout(SETTLE_MS);
    return { observation: await surveyDocument(frame, expected), waitedMs: Date.now() - at };
  } catch (error) {
    return { observation: null, waitedMs: Date.now() - at, error: String(error.message || error).split('\n')[0] };
  }
}

const frameSlot = (frame, frames) => {
  const file = (frame.url().split('?')[0].split('/').pop() || '').replace(/%20/g, ' ');
  const query = (frame.url().split('?')[1] || '');
  const assistant = /assistant=only/.test(query);
  const match = frames.find(entry => entry.file === file && Boolean(entry.assistant) === assistant)
    || frames.find(entry => entry.file === file);
  return match ? match.slot : null;
};

function acceptancePageUrl(contract,pageSpec){
  const url=pathToFileURL(path.join(contract.root,pageSpec.file));
  if(contract.platform==='pc'&&contract.frame==='workbench'&&pageSpec.role==='page')url.searchParams.set('embedded','1');
  if(contract.platform==='pc'&&pageSpec.production&&pageSpec.template==='DetailPageTinperTemplateEdit'&&!pageSpec.allowedRecordModes.includes('create')){
    const id=pageSpec.initialRecordIds?.[0];if(!id)return null;
    url.searchParams.set('id',id);
  }
  return url;
}
async function acceptPage({ context, browser, contract, pageSpec, viewport, outDir, profile }) {
  const target = { page: pageSpec.key, platform: contract.platform, role: pageSpec.role, viewport: viewport.label };
  const sink = { consoleErrors: [], externalRequests: [], failedRequests: [], foreignRequests: [] };
  const opened = await context.newPage();
  watchPage(context, opened, sink);
  const results = [];
  const started = Date.now();
  let observation = null;
  let waitedMs = 0;
  const url = acceptancePageUrl(contract,pageSpec);
  if(!url){await opened.close();return {results:[result('boot',target,STATUS.NOT_COVERED,{reason:'仅编辑页面没有本数据集的可用初始记录'},'NO_EDIT_RECORD')],ms:Date.now()-started,requests:0};}
  try {
    await opened.goto(url.href, { waitUntil: 'load', timeout: BOOT_TIMEOUT });
  } catch (error) {
    return { results: [bootFailure(target, Date.now() - started, error, 'NAVIGATION_FAILED')], ms: Date.now() - started, requests: 0 };
  }
  try {
    const at = Date.now();
    await opened.waitForFunction(bootPredicate, { page: pageSpec.key, platform: contract.platform, role: pageSpec.role }, { timeout: BOOT_TIMEOUT });
    waitedMs = Date.now() - at;
    await opened.waitForTimeout(SETTLE_MS);
    observation = await surveyDocument(opened, pageSpec);
  } catch (error) {
    results.push(bootFailure(target, Date.now() - started, error, waitedMs ? 'BOOT_TIMEOUT' : 'BOOT_TIMEOUT'));
  }

  if (observation) {
    results.push(judgeBoot(target, observation, waitedMs));
    results.push(judgeRendered(target, observation));
    results.push(judgeOverflow(target, observation));
    results.push(judgeControlIntegrity(target, observation));
    results.push(judgeStyleCoverage(target, observation, contract));
    results.push(...judgeDeclaredActions(target, pageSpec.required, observation.controls.map(c => c.name), pageSpec, observation, contract));
    if (pageSpec.role === 'workbench-host') results.push(...judgeWorkbenchHost(target, observation, pageSpec));
    if (pageSpec.role === 'composition-host') {
      const documents = [];
      const handle = new Map();
      for (const frame of opened.frames()) {
        if (frame === opened.mainFrame()) continue;
        const slot = frameSlot(frame, contract.composition.frames || []);
        if (!slot) continue;
        const entry = (contract.composition.frames || []).find(f => f.slot === slot);
        const surveyed = await surveyFrame(frame, { page: entry.page, platform: contract.platform, role: 'page' });
        // Narrow mode keeps one pane active and collapses the rest to zero width, so their
        // controls are legitimately absent; activating each pane is a full-profile sequence.
        const collapsed = notLaidOut(surveyed.observation);
        documents.push({ slot, observation: collapsed ? null : surveyed.observation, error: surveyed.error, collapsed });
        if (!collapsed) handle.set(slot, frame);
        if (surveyed.observation && !collapsed) {
          const frameTarget = { ...target, slot, page: entry.page, role: 'composition-frame' };
          results.push(judgeBoot(frameTarget, surveyed.observation, surveyed.waitedMs, surveyed.error));
          results.push(judgeRendered(frameTarget, surveyed.observation));
          results.push(judgeOverflow(frameTarget, surveyed.observation));
          results.push(judgeControlIntegrity(frameTarget, surveyed.observation));
          results.push(judgeStyleCoverage(frameTarget, surveyed.observation, contract));
          const pane = { ...(contract.pages.find(p => p.key === entry.page) || {}), assistant: Boolean(entry.assistant) };
          results.push(...judgeDeclaredActions(frameTarget, pane.required || [], surveyed.observation.controls.map(c => c.name), pane, surveyed.observation, contract));
        }
      }
      results.push(...judgeCompositionFrames(target, contract.composition.frames || [], documents));
      // 取消/确认切换是需求逐字承诺的行为，不区分 profile：smoke 也要能回答交互假设，
      // 否则"37 条断言"里根本没有它，假设就只能停在 untested。
      // 每次可能换文档的序列都先记号：迟到失败的豁免只认"到达之前真被本层动过的 frame／页"，
      // 光靠现象四条（ERR_ABORTED／document／同页／文件在盘上存在）证明不了是我们取消的。
      noteHarnessAction(context, { kind: 'composition-cancel-switch', page: opened, frames: opened.frames() });
      results.push(...await cancelSwitchSequence({ page: opened, contract, frames: handle, target }));
      // 没被断言的路径在每个 profile 都要露面：smoke 只少跑几条序列，不该连"少跑了什么"都不说。
      results.push(...notCoveredSequences(target));
      if (profile !== 'smoke') {
        for (const relationship of (contract.composition.relationships || []).filter(rel => rel.type === 'record')) {
          const from = handle.get(relationship.from), to = handle.get(relationship.to);
          if (!from || !to) {
            results.push(result('sequence-composition-linkage', { ...target, slot: relationship.from, sequence: 'record-linkage' }, STATUS.NOT_COVERED, {
              reason: '关系两端的 Pane 在本视口未全部展开',
            }, 'PANE_NOT_EXPANDED_IN_VIEWPORT'));
            continue;
          }
          noteHarnessAction(context, { kind: 'record-linkage', page: opened, frames: opened.frames() });
          results.push(...await linkageSequence({ from, to, target, relationship }));
        }
      }
      } else if (contract.platform === 'mobile'
        && !(contract.composition?.relationships || []).some(rel => rel.type === 'record')
        && (pageSpec.required || []).includes('save')) {
      // 没有宿主的交付（移动线）：守卫发生在"离开这一页"的那一刻，所以只在页面自己声明了保存动作的
      // 编辑页上真断三条（评审 B 路 P1-1 的残留 F112）。那五条 PC 形状的未覆盖行由 run() 在每个视口
      // 跑完后统一发——那时才知道本轮真断过哪些行。
      noteHarnessAction(context, { kind: 'mobile-leave-guard', page: opened, frames: opened.frames() });
      results.push(...await leaveGuardSequences({ page: opened, contract, target }));
    }
  }

  results.push(judgeConsole(target, sink.consoleErrors));
  const ledgerSnapshot = requestLedgerSnapshot(sink);
  const offline = judgeOffline(target, sink.externalRequests, sink.failedRequests);
  // 附加披露，不改判定：归到别页的、来源未明而按不可验证拒的、以及本 context 里没页可记的，都要露面，
  // 否则「这条没算进本页」读起来跟「这条没发生」一模一样。
  const attribution = sourceAttributionDisclosure(context, sink);
  const offlineRow = Object.keys(attribution).length ? { ...offline, evidence: { ...offline.evidence, ...attribution } } : offline;
  results.push(offlineRow);

  const failing = results.filter(r => r.status === STATUS.FAIL);
  if (failing.length) {
    const shot = path.join(outDir, 'artifacts', `${slug([pageSpec.key, viewport.label].join('-'))}.png`);
    try {
      await opened.screenshot({ path: shot });
      failing.forEach(r => { r.screenshot = path.relative(outDir, shot); });
      results.filter(r => r.status === STATUS.PASS).forEach(r => { r.screenshotForRun = path.relative(outDir, shot); });
    } catch { /* a screenshot must never change a verdict */ }
  }
  await opened.close();
  // 关页本身就会取消这一页还在途的导航，先把这次动作记账，再取迟到账——豁免只给"到达前记过号"的那几条。
  noteHarnessAction(context, { kind: 'page-close', page: opened });
  // 判定与关闭之间还有一段窗（截图那一步）：这期间到达的请求会落进已经交出去的账本。
  // 关页之后按条数差把它们取回，逐条按各自能拿出的理由分档（lateRequestDecision）：外域照旧拒，
  // 迟到本地失败要"现象四条＋到达前记录在册的本层取消动作"都对上才豁免，其余照旧进判定。
  const late = lateRequestDecision(lateRequestsAfter(sink, ledgerSnapshot), context);
  if (late.recorded) {
    const lateDisclosure = {
      external: late.external, failed: late.failed,
      flipsVerdict: late.flipsVerdict,
      counts: {
        lateExternal: late.lateExternalCount, lateLocalRefused: late.lateLocalRefusedCount,
        lateLocalExcused: late.lateLocalExcusedCount, lateLocalNotVerifiable: late.lateLocalNotVerifiableCount,
      },
      note: late.note,
    };
    if (late.flipsVerdict) {
      // 重算只吃"判定窗口内的整段＋迟到里该拒的那几条"，豁免掉的在途导航取消不许顺手替整本账改判。
      const externalForVerdict = sink.externalRequests.slice(0, ledgerSnapshot.external).concat(late.external);
      const failedForVerdict = sink.failedRequests.slice(0, ledgerSnapshot.failed).concat(late.failedForVerdict);
      const recounted = judgeOffline(target, externalForVerdict, failedForVerdict);
      Object.assign(offlineRow, recounted, {
        evidence: { ...recounted.evidence, ...sourceAttributionDisclosure(context, sink), lateRequests: lateDisclosure },
      });
      // 翻红之后这一行的截图字段要按 FAIL 行的口径说话：PASS 行的 screenshotForRun 不能挂在红行上。
      if (offlineRow.screenshotForRun && !offlineRow.screenshot) {
        offlineRow.screenshot = offlineRow.screenshotForRun;
        delete offlineRow.screenshotForRun;
      }
    } else {
      offlineRow.evidence = { ...offlineRow.evidence, lateRequests: lateDisclosure };
    }
  }
  return { results, ms: Date.now() - started, requests: sink.failedRequests.length + sink.externalRequests.length };
}

const bootFailure = (target, waitedMs, error, code = 'NAVIGATION_FAILED', state) => ({
  id: 'boot', ...target, status: STATUS.FAIL, code,
  evidence: { message: String((error && error.message) || error).split('\n')[0], waitedMs, ...(state ? { document: state } : {}) },
});

async function runPageSequences({ context, contract, pageSpec, viewport, outDir }) {
  const target = { page: pageSpec.key, platform: contract.platform, role: 'page', viewport: viewport.label };
  const opened = await context.newPage();
  const sink = { consoleErrors: [], externalRequests: [], failedRequests: [], foreignRequests: [] };
  watchPage(context, opened, sink);
  const started = Date.now();
  let results = [];
  const url = acceptancePageUrl(contract,pageSpec);
  if(!url){await opened.close();return {results:[result('sequence-edit',target,STATUS.NOT_COVERED,{reason:'仅编辑页面没有本数据集的可用初始记录'},'NO_EDIT_RECORD')],ms:Date.now()-started,requests:0};}
  try {
    await opened.goto(url.href, { waitUntil: 'load', timeout: BOOT_TIMEOUT });
    await opened.waitForFunction(bootPredicate, { page: pageSpec.key, platform: contract.platform, role: 'page' }, { timeout: BOOT_TIMEOUT });
    results = await runSequences({ page: opened, contract, pageSpec, target, url: url.href });
  } catch (error) {
    const state = await opened.evaluate(() => ({
      ready: document.readyState,
      url: location.href.split('/').pop(),
      identity: document.body && (document.body.dataset.pageKey || document.body.dataset.mobileKey) || null,
      startup: [...document.querySelectorAll('[data-startup]')].map(el => ({ hidden: el.hidden, display: getComputedStyle(el).display })),
      scripts: [...document.querySelectorAll('script[src]')].length,
      textLength: (document.body && document.body.innerText || '').trim().length,
    })).catch(() => null);
    results = [bootFailure(target, Date.now() - started, error, /waitForFunction/.test(String(error && error.message)) ? 'BOOT_TIMEOUT' : 'NAVIGATION_FAILED', state)];
  }
  const errors = sink.consoleErrors.slice(0, 4);
  if (errors.length) results.push(judgeConsole(target, errors));
  const failing = results.filter(r => r.status === STATUS.FAIL);
  if (failing.length) {
    const shot = path.join(outDir, 'artifacts', `${slug(['seq', pageSpec.key, viewport.label].join('-'))}.png`);
    await opened.screenshot({ path: shot }).catch(() => {});
    failing.forEach(r => { r.screenshot = path.relative(outDir, shot); });
  }
  await opened.close();
  return { results, ms: Date.now() - started };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.command === 'install') {
    const { install } = await import('./install.mjs');
    return process.exit(await install({ registry: options.registry }));
  }
  if (options.command === 'probe') {
    const outcome = await probe();
    console.log(JSON.stringify(outcome, null, 2));
    return process.exit(outcome.ok ? 0 : 2);
  }

  const delivery = path.resolve(options.target || '');
  if (!fs.existsSync(path.join(delivery, 'delivery-manifest.json'))) {
    console.error('runner: 目录内没有 delivery-manifest.json：' + delivery);
    process.exit(3);
  }
  const contract = await resolveContract(delivery);
  const outDir = path.resolve(options.out || `${delivery}.acceptance`);
  await fsp.mkdir(path.join(outDir, 'artifacts'), { recursive: true });

  const status = engineStatus();
  const started = Date.now();
  const runId = options.runId || new Date().toISOString();
  const viewports = viewportMatrix(contract.platform, options.profile);
  let pages = contract.pages.filter(page => page.role !== 'catalog' || options.profile !== 'smoke');
  if (options.profile !== 'smoke') pages = contract.pages.slice();
  if (options.page) pages = pages.filter(page => page.key === options.page);
  else if (contract.composition && options.profile === 'smoke') {
    // Smoke costs the least by entering through the workspace host: every pane is judged
    // frame-by-frame in the same pass (2.4), so standalone pages wait for `full`.
    pages = [contract.pages.find(page => page.role === 'composition-host')].filter(Boolean);
  }
  // "Entered through the host" is not "covered every page". A page this pass never opens has declared
  // actions nobody asserted, and a summary that only counts what ran would report 37/37 with nothing
  // uncovered for it. The skipped pages are recorded as NOT_COVERED, one row per declared action.
  // Panes of the composition are excluded: smoke judges each of those frame-by-frame inside the host pass,
  // so calling them "never opened" would trade one over-claim for its opposite.
  const framed = new Set((contract.composition?.frames ?? []).map(frame => frame.page).filter(Boolean));
  const opened = new Set(pages.map(page => page.key));
  const skipped = contract.pages.filter(page => page.role !== 'catalog' && !opened.has(page.key) && !framed.has(page.key));

  const environment = {
    driver: 'playwright-core@' + (status.version || 'unknown'),
    pinned: PINNED.playwrightCore,
    home: acceptanceHome(),
    matrixVersion: MATRIX_VERSION,
    profile: options.profile,
    viewports: viewports.map(v => v.label),
    ...(options.profile === 'interaction' ? { untestedViewports: viewportMatrix(contract.platform, 'full').filter(v => !viewports.some(test => test.label === v.label)).map(v => v.label) } : {}),
  };

  const engineFailure=async(error=null)=>{
    const report=createEngineFailureReport({status,error,contract,environment,runId,matrixVersion:MATRIX_VERSION,totalMs:Date.now()-started});
    await fsp.writeFile(path.join(outDir,'browser-acceptance.json'),JSON.stringify(report,null,2));
    console.error(report.failures[0].summary);
    for(const attempt of report.engine.attempts)console.error('  '+attempt.channel+' → '+attempt.message);
    console.error(ENGINE_BLOCKED_NEXT_ACTION);
    console.error('报告：'+path.join(outDir,'browser-acceptance.json'));
    return process.exit(2);
  };
  if(!status.ok)return engineFailure();
  let launched;
  try { launched=await launchBrowser(status,{boundedShutdown:true}); }
  catch(error){return engineFailure(error);}
  const { browser, channel, kernelVersion } = launched;
  environment.channel = channel;
  environment.kernelVersion = kernelVersion;

  const results = [];
  const perTarget = [];
  const lifecycleTarget = { page: null, platform: contract.platform, role: 'browser', viewport: null };
  try {
  for (const viewport of viewports) {
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, deviceScaleFactor: viewport.deviceScaleFactor });
    for (const pageSpec of pages) {
      const outcome = await acceptPage({ context, browser, contract, pageSpec, viewport, outDir, profile: options.profile });
      results.push(...outcome.results);
      perTarget.push({ page: pageSpec.key, viewport: viewport.label, ms: outcome.ms, requests: outcome.requests });
      process.stdout.write(`${outcome.results.every(r => r.status !== STATUS.FAIL) ? '✓' : '✗'} ${pageSpec.key} @ ${viewport.label} ${outcome.ms}ms\n`);
      if (options.profile !== 'smoke' && pageSpec.role === 'app-shell') {
        const shell = await shellSequence({ context, contract, pageSpec, viewport, outDir });
        results.push(...shell.results);
        process.stdout.write(`  ${shell.results.every(r => r.status !== STATUS.FAIL) ? '✓' : '✗'} app 壳导航 ${pageSpec.key} @ ${viewport.label} ${shell.ms}ms\n`);
      }
      if (options.profile !== 'smoke' && pageSpec.role === 'page' && pageSpec.required.length) {
        const seq = await runPageSequences({ context, contract, pageSpec, viewport, outDir });
        results.push(...seq.results);
        process.stdout.write(`  ${seq.results.every(r => r.status !== STATUS.FAIL) ? '✓' : '✗'} 动作序列 ${pageSpec.key} @ ${viewport.label} ${seq.ms}ms\n`);
      }
      if (options.profile !== 'smoke' && contract.platform === 'mobile' && viewport === viewports[0] && !contract.shell) {
        // Mobile pages declare their surface in markup, not in a boot model, and this delivery
        // ships no tab shell, so shell navigation is stated as unjudged rather than skipped.
        results.push(result('sequence-mobile-shell-navigation', { page: pageSpec.key, platform: 'mobile', role: 'page', viewport: viewport.label, sequence: 'shell' }, STATUS.NOT_COVERED, {
          reason: '该交付未启用 app 壳（manifest.shell=false），多页签导航无契约可依据',
        }, 'NO_SHELL_DECLARED'));
      }
    }
    // 没有宿主的交付（移动线）：PC 那五条"宿主内换记录"形状的断言在这里具名未覆盖，而不是缺席；
    // 同一个视口里真 PASS 过的序列行逐条列出来，读的人才能分清"这个形状没场所"和"这句承诺没人断"。
    if (!(contract.composition?.relationships || []).some(rel => rel.type === 'record')) {
      const entrySpec = pages.find(spec => spec.key === (contract.entry ?? pages[0]?.key)) ?? pages[0] ?? { key: null };
      const judgedThisRun = [...new Set(results
        .filter(row => row.viewport === viewport.label && String(row.id ?? '').startsWith('sequence-') && row.status === STATUS.PASS)
        .map(row => row.id))];
      results.push(...uncoveredSwitchSequences({
        target: { page: entrySpec.key, platform: contract.platform, role: 'page', viewport: viewport.label },
        contract, judgedThisRun,
      }));
    }
    await context.close();
  }
  } catch (error) {
    // Preserve completed evidence on an unexpected execution error, and finish
    // closing any remaining contexts before process cleanup is allowed to run.
    const remaining = await Promise.allSettled(browser.contexts().map(context => context.close()));
    results.push(result('browser-execution', lifecycleTarget, STATUS.FAIL, {
      message: String(error?.message ?? error),
      contextCloseErrors: remaining.filter(item => item.status === 'rejected').map(item => String(item.reason?.message ?? item.reason)),
    }, 'BROWSER_EXECUTION_FAILED'));
  }
  let cleanup;
  try { cleanup = await launched.close(); }
  catch (error) {
    cleanup = { ...error?.browserCleanup, status: 'FAIL', message: String(error?.message ?? error), code: error?.code || 'BROWSER_CLEANUP_FAILED' };
    try { cleanup.recovery = await launched.abort(); }
    catch (recoveryError) { cleanup.recovery = { processExited: false, message: String(recoveryError?.message ?? recoveryError) }; }
    // A cleanup failure must write a fresh FAIL report with this run's bindings;
    // it must never discard measured checks or leave an old report looking current.
    results.push(result('browser-cleanup', lifecycleTarget, STATUS.FAIL, cleanup, 'BROWSER_CLEANUP_FAILED'));
  }

  // Stated before the rollup so the counts in the report are the counts a reader can check, not a
  // description of them written afterwards.
  for (const page of skipped) {
    const actions = (page.required ?? []).length ? page.required : [UNDECLARED_ACTION];
    for (const action of actions) {
      results.push(result(`page-not-opened-${page.key}`, { page: page.key, platform: contract.platform, role: page.role, viewport: viewports[0]?.label ?? null, action },
        STATUS.NOT_COVERED, { reason: `${options.profile} 只从${contract.composition ? '工作台宿主' : '已打开的页面'}进入，本页未被打开，声明动作 ${action} 无断言` }, 'PAGE_NOT_OPENED_IN_PROFILE'));
    }
  }
  // 交付声明过的每一页都必须被交代：有行＝这一趟判定过，`page-not-opened-*`＝这一档没打开它，
  // 两者都没有的（smoke 里的 catalog、被 --page 排除的窗格页这类）补一行 `page-out-of-scope-*`＝本档不算它。
  // 少了最后一类，"这页本来不算"和"这页被忘了"在报告里就是同一个样子（第 8 路复核 8-B 的 P1／8-A 的 P2③）。
  const accounted = new Set(results.map(row => row.page).filter(Boolean));
  for (const page of contract.pages.filter(item => !accounted.has(item.key))) {
    results.push(result(`page-out-of-scope-${page.key}`, { page: page.key, platform: contract.platform, role: page.role, viewport: viewports[0]?.label ?? null, action: UNDECLARED_ACTION },
      STATUS.NOT_COVERED, { reason: `${options.profile} 档没有为 ${page.key}（${page.role}）发任何判定行，也没列进未打开清单——这行就是那句"本页本轮不参与判定"的交代` }, 'PAGE_OUT_OF_SCOPE_FOR_PROFILE'));
  }

  if (options.profile === 'interaction') {
    for (const viewport of viewportMatrix(contract.platform, 'full').filter(v => !viewports.some(test => test.label === v.label))) {
      results.push(result('viewport-not-run', { page: null, platform: contract.platform, role: 'viewport', viewport: viewport.label }, STATUS.NOT_COVERED,
        { reason: '单视口交互档未验证此视口；多视口检查需运行 full' }, 'VIEWPORT_NOT_RUN'));
    }
  }

  // A mapped required field cannot be reported as a passing browser run unless
  // this invocation actually exercised the empty-value save for that field.
  for(const spec of contract.pages)for(const field of spec.requiredFields||[]){
    const coverage=judgeSequenceCoverage({results,viewports,page:spec.key,platform:contract.platform,action:field,sequenceId:'sequence-required-field',coverageId:'required-field-coverage',code:'REQUIRED_FIELD_NOT_VERIFIED',reason:'未完成该必填字段的真实空值保存验证；需要 interaction/full、可操作字段及样本'});
    if(coverage)results.push(coverage);
  }
  for(const spec of contract.pages)for(const dialog of spec.businessDialogs||[]){
    const coverage=judgeSequenceCoverage({results,viewports,page:spec.key,platform:contract.platform,action:dialog.key,sequenceId:'sequence-business-dialog',coverageId:'business-dialog-coverage',code:'BUSINESS_DIALOG_NOT_VERIFIED',reason:'未完成声明业务弹窗的身份、标准字段、必填阻止、取消、保存、重载与父状态隔离验证；需要 interaction/full 和可操作样本'});
    if(coverage)results.push(coverage);
  }
  for(const spec of contract.pages){
    const alerts=[...(spec.inlineAlerts||[]).map(item=>'page:'+item.key),...(spec.businessDialogs||[]).flatMap(dialog=>(dialog.inlineAlerts||[]).map(item=>'dialog:'+dialog.key+':'+item.key))];
    for(const action of alerts){const coverage=judgeSequenceCoverage({results,viewports,page:spec.key,platform:contract.platform,action,sequenceId:'sequence-inline-alert',coverageId:'inline-alert-coverage',code:'INLINE_ALERT_NOT_VERIFIED',reason:'未实际验证每项声明平面提示的官方样式、持续显示、关闭和业务状态隔离；需要 interaction/full'});if(coverage)results.push(coverage);}
  }
  for(const spec of contract.pages.filter(page=>page.returnNavigation==='list')){
    const coverage=judgeSequenceCoverage({results,viewports,page:spec.key,platform:contract.platform,action:'return',sequenceId:'sequence-return-landing',coverageId:'return-landing-coverage',code:'RETURN_LANDING_NOT_VERIFIED',reason:'未完成通过已声明详情或列表入口进入编辑后顶部返回列表的真实落点验证；需要 interaction/full、可见编辑入口及样本'});
    if(coverage)results.push(coverage);
  }
  const summary = rollup(results);
  const totalMs = Date.now() - started;
  const budgetMs = options.profile === 'smoke' ? 30000 : 180000;
  const report = {
    schemaVersion: 'v1',
    runId,
    status: summary.status,
    // memory/store.mjs only accepts a report that names its producer and carries the
    // per-check verdicts at the top level.
    generator: 'yondesign/browser-acceptance@' + MATRIX_VERSION,
    checks: results.map(r => ({ name: [r.id, r.page, r.slot, r.action, r.sequence, r.viewport].filter(Boolean).join('/'), status: r.status, ...(r.code ? { code: r.code } : {}) })),
    failures: results.filter(r => r.status === STATUS.FAIL).map(r => ({ id: r.id, page: r.page, code: r.code || null, summary: [r.page, r.slot, r.action, r.sequence, r.viewport].filter(Boolean).join(' / ') + ' ' + JSON.stringify(r.evidence).slice(0, 200) })),
    target: {
      delivery: contract.root, platform: contract.platform, entry: contract.entry,
      manifestSha256: contract.manifestSha256, namespace: contract.namespace,
      composition: contract.composition ? { entry: contract.composition.entry, frames: (contract.composition.frames || []).map(f => f.slot) } : null,
      lifecycle: contract.lifecycle, pages: contract.pages.map(p => ({ key: p.key, role: p.role, required: p.required })),
    },
    environment,
    static: { status: 'NOT_RUN', note: '静态层由 scripts/verify.mjs 提供，独立 runner 不重复执行' },
    browser: { status: summary.status, summary, results },
    parity: { status: 'NOT_RUN', note: '像素/结构等价未签核（D7），浏览器通过不等于还原通过' },
    notCovered: results.filter(r => r.status === STATUS.NOT_COVERED).map(r => ({ page: r.page, action: r.action, viewport: r.viewport, code: r.code })),
    timing: { totalMs, budgetMs, overBudget: totalMs > budgetMs, cleanup, slowest: perTarget.slice().sort((a, b) => b.ms - a.ms).slice(0, 5), perTarget },
  };
  const file = path.join(outDir, 'browser-acceptance.json');
  await fsp.writeFile(file, JSON.stringify(report, null, 2));

  if (options.json) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`\n${summary.status} — ${summary.pass}/${summary.assertions} 断言通过，${summary.fail} 失败，${summary.notCovered} 未覆盖；${(totalMs / 1000).toFixed(1)}s（预算 ${budgetMs / 1000}s）`);
    if (summary.codes.length) console.log('失败码: ' + summary.codes.join(', '));
    results.filter(r => r.status === STATUS.FAIL).slice(0, 12).forEach(r => {
      console.log(`  ✗ ${r.id}${r.action ? '[' + r.action + ']' : ''}${r.slot ? '[' + r.slot + ']' : ''} ${r.page}@${r.viewport} ${r.code || ''} ${JSON.stringify(r.evidence).slice(0, 220)}`);
    });
    if (options.profile === 'interaction') console.log('单视口交互验收；未验证视口：' + (environment.untestedViewports.join('、') || '无'));
    console.log('报告: ' + file);
  }
  return process.exit(summary.status === 'FAIL' ? 1 : 0);
}

main().catch(error => {
  console.error('runner 崩溃：' + (error && error.stack || error));
  process.exit(4);
});
