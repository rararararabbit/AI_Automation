import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {ENGINE_BLOCKED_NEXT_ACTION} from './engine-failure.mjs';

// A report belongs to this invocation only if its bytes changed after the runner started.
// An interrupted runner must not leave an earlier PASS at the current report path.
export function finishBrowserRun({ outcome, reportFile, previous, gate, profile, delivery, engineGuidance, expectedRunId }) {
  let current = null, report = null;
  try { current = fs.readFileSync(reportFile); report = JSON.parse(current); } catch {}
  const fresh = current && (!previous || !current.equals(previous));
  const expected = outcome.status === 0 ? 'PASS' : outcome.status === 1 || outcome.status === 2 ? 'FAIL' : null;
  const identityMatches = !expectedRunId || (report?.runId === expectedRunId && report?.environment?.profile === profile && path.resolve(report?.target?.delivery || '') === path.resolve(delivery));
  const valid = fresh && report && typeof report.runId === 'string' && report.runId && report.status === expected && identityMatches;
  if (outcome.error || outcome.signal || expected === null || !valid) {
    const detail = outcome.error ? String(outcome.error.message || outcome.error)
      : outcome.signal ? 'signal ' + outcome.signal : 'exit ' + String(outcome.status);
    try {
      const dir = path.dirname(reportFile);
      fs.mkdirSync(dir, { recursive: true });
      const archive = bytes => fs.writeFileSync(path.join(dir, 'browser-acceptance.previous-' + crypto.randomUUID() + '.json'), bytes, { flag: 'wx' });
      if (previous) archive(previous);
      if (current && (!previous || !current.equals(previous))) archive(current);
      const failure = {
        schemaVersion: 'v1', runId: expectedRunId || new Date().toISOString(), status: 'FAIL', code: 'RUNNER_ABORTED',
        generator: 'yondesign/browser-acceptance@v1',
        checks: [{ name: 'browser-runner', status: 'FAIL', code: 'RUNNER_ABORTED' }],
        failures: [{ id: 'browser-runner', page: null, code: 'RUNNER_ABORTED', summary: detail }],
        target: { delivery: path.resolve(delivery) }, environment: { profile },
        browser: { status: 'FAIL', summary: { status: 'FAIL', assertions: 0, pass: 0, fail: 1, notCovered: 0 }, results: [] },
        parity: { status: 'NOT_RUN' }, notCovered: [],
        nativeAcceptance:'NOT_RUN', T1:null, T2:null,
        ...(outcome.status === 2 ? { guidance:ENGINE_BLOCKED_NEXT_ACTION, nextAction:ENGINE_BLOCKED_NEXT_ACTION, recovery:{automaticRetry:false,privilegeEscalation:false,alternateDriver:false,oldReportReuse:false} } : {}),
        note: '浏览器进程异常退出或未产生本次有效报告，未完成验收。此前报告如存在已另存。',
      };
      const temp = path.join(dir, '.browser-failure-' + crypto.randomUUID() + '.tmp');
      fs.writeFileSync(temp, JSON.stringify(failure, null, 2), { flag: 'wx' });
      fs.renameSync(temp, reportFile);
    } catch (error) {
      console.error('浏览器失败报告写入失败，现有报告可能属于先前运行：' + String(error.message || error));
    }
    console.error('浏览器验收未完成：' + detail + '；不得使用旧报告作为本次结果。');
    if (outcome.status === 2) console.error(ENGINE_BLOCKED_NEXT_ACTION);
    return outcome.status === 2 ? 2 : 1;
  }
  if (outcome.status === 2) return 2;
  if (outcome.status === 1 && !gate) {
    console.log('浏览器验收 FAIL：默认不改写本次命令的退出码；CI 严格模式加 --browser-gate。');
    return 0;
  }
  return outcome.status;
}

// Every invocation keeps its own report and screenshots, even when callers share an output directory.
export function createBrowserRun(outputDirectory) {
  const runs = path.join(outputDirectory, 'runs');
  fs.mkdirSync(runs, { recursive: true });
  return fs.mkdtempSync(path.join(runs, 'run-'));
}

export function publishBrowserRun(outputDirectory, runDirectory) {
  const source = path.join(runDirectory, 'browser-acceptance.json');
  const report = JSON.parse(fs.readFileSync(source, 'utf8'));
  const prefix = path.relative(outputDirectory, runDirectory).split(path.sep).join('/');
  const rebaseScreenshots = value => {
    if (!value || typeof value !== 'object') return;
    for (const [key, item] of Object.entries(value)) {
      if ((key === 'screenshot' || key === 'screenshotForRun') && typeof item === 'string') value[key] = prefix + '/' + item;
      else rebaseScreenshots(item);
    }
  };
  rebaseScreenshots(report);
  report.runReport = prefix + '/browser-acceptance.json';
  const canonical = path.join(outputDirectory, 'browser-acceptance.json');
  if (report.code === 'RUNNER_ABORTED') {
    try { fs.copyFileSync(canonical, path.join(outputDirectory, 'browser-acceptance.previous-' + crypto.randomUUID() + '.json'), fs.constants.COPYFILE_EXCL); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  const temporary = path.join(outputDirectory, '.browser-report-' + crypto.randomUUID() + '.tmp');
  fs.writeFileSync(temporary, JSON.stringify(report, null, 2), { flag: 'wx' });
  fs.renameSync(temporary, canonical);
  return source;
}
