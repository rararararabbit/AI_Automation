import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const inside = (root, file) => file === root || file.startsWith(root + path.sep);
const equalPath = (a, b) => typeof a === 'string' && typeof b === 'string' && path.resolve(a) === path.resolve(b);

export function captureVerificationArtifact(file) {
  const absolute = path.resolve(file), stat = fs.lstatSync(absolute);
  if (!stat.isFile() || stat.isSymbolicLink()) throw Error('Verification evidence must be a regular non-symlink file: ' + absolute);
  const bytes = fs.readFileSync(absolute);
  return {path:absolute, realPath:fs.realpathSync(absolute), sha256:hash(bytes), bytes:bytes.length, data:JSON.parse(bytes)};
}

function artifact(value) {
  return value ? {path:value.path, realPath:value.realPath, sha256:value.sha256, bytes:value.bytes} : null;
}

function canonicalThroughAncestor(value) {
  let current = path.resolve(value); const tail = [];
  while (!fs.existsSync(current)) {
    // existsSync follows links. A dangling link must never become a new parent.
    try { fs.lstatSync(current); throw Error('Dangling output path: ' + current); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    const parent = path.dirname(current);
    if (parent === current) throw Error('Cannot resolve verification report parent');
    tail.unshift(path.basename(current)); current = parent;
  }
  return path.join(fs.realpathSync(current), ...tail);
}

export function assertVerificationReportOutput({outputFile, protectedRoots = []}) {
  const output = path.resolve(outputFile);
  try { fs.lstatSync(output); throw Error('Verification report must be a new file: ' + output); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const resolved = canonicalThroughAncestor(output);
  for (const root of protectedRoots.filter(Boolean)) {
    const absolute = path.resolve(root), canonical = canonicalThroughAncestor(absolute);
    if (inside(absolute, output) || inside(canonical, resolved)) throw Error('Verification report must be outside delivery and existing evidence: ' + output);
  }
  return {output, resolved};
}

/** Record this invocation without changing its exit code or granting semantic approval. */
export function assembleVerificationReport({
  invocationId, startedAt, terminal, delivery, exitCode, manifestAtStart = null,
  receiptAtInspection = null, staticResult = null, flow = null, coverage = null,
  receiptConsistency = null, browser = null, failureCodes = [],
  browserRequested = false, browserGate = false, profile = null,
  hasRequiredProbes = false, invalidRequiredProbeManifest = false
}) {
  const diagnostics = [], capture = (file, code) => {
    try { return captureVerificationArtifact(file); }
    catch (error) { diagnostics.push({code, message:error.message}); return null; }
  };
  const target = delivery ? path.resolve(delivery) : null;
  const manifest = target ? capture(path.join(target, 'delivery-manifest.json'), 'MANIFEST_UNAVAILABLE') : null;
  const receipt = receiptAtInspection ? capture(receiptAtInspection.path, 'RECEIPT_UNAVAILABLE') : null;
  const run = browser?.reportFile ? capture(browser.reportFile, 'BROWSER_RUN_REPORT_UNAVAILABLE') : null;
  const published = browser?.aggregateReportFile ? capture(browser.aggregateReportFile, 'BROWSER_AGGREGATE_REPORT_UNAVAILABLE') : null;
  const manifestUnchanged = Boolean(manifest && manifestAtStart && manifest.sha256 === manifestAtStart.sha256 && manifest.realPath === manifestAtStart.realPath);
  const receiptUnchanged = Boolean(receipt && receiptAtInspection && receipt.sha256 === receiptAtInspection.sha256 && receipt.realPath === receiptAtInspection.realPath);
  const receiptBound = Boolean(receiptUnchanged && equalPath(receipt.data.output, target) && receipt.data.manifestSha256 === manifest?.sha256);
  const coverageBound = Boolean(coverage && receipt && equalPath(coverage.receiptFile, receipt.path));
  const flowBound = Boolean(flow && receipt && equalPath(flow.receiptFile, receipt.path));
  const runData = run?.data, publishedData = published?.data;
  const browserBound = Boolean(browserRequested && browser && run && published && manifest &&
    browser.expectedRunId && runData.runId === browser.expectedRunId && publishedData.runId === browser.expectedRunId &&
    runData.environment?.profile === profile && publishedData.environment?.profile === profile &&
    equalPath(runData.target?.delivery, target) && equalPath(publishedData.target?.delivery, target) &&
    runData.target?.manifestSha256 === manifest.sha256 && publishedData.target?.manifestSha256 === manifest.sha256 &&
    typeof publishedData.runReport === 'string' &&
    equalPath(path.resolve(path.dirname(published.path), publishedData.runReport), run.path));
  const browserPassed = Boolean(browserBound && browser.outcome?.status === 0 && !browser.outcome?.signal && !browser.outcome?.error && browser.exitCode === 0 &&
    runData.status === 'PASS' && publishedData.status === 'PASS' &&
    Array.isArray(runData.failures) && runData.failures.length === 0 &&
    Array.isArray(publishedData.failures) && publishedData.failures.length === 0 &&
    runData.browser?.status === 'PASS' && runData.browser?.summary?.fail === 0 &&
    publishedData.browser?.status === 'PASS' && publishedData.browser?.summary?.fail === 0);
  const consistencyChecked = Boolean(receiptConsistency && receiptConsistency.status === 'NOT_VERIFIABLE' &&
    Array.isArray(receiptConsistency.problems) && receiptConsistency.problems.length === 0 &&
    Array.isArray(receiptConsistency.unknown) && receiptConsistency.unknown.length === 0 &&
    ['NOT_VERIFIABLE','STRUCTURED_SOURCE_UNVERIFIED'].includes(receiptConsistency.requiredStatus));
  const incomplete = receipt?.data.incompleteReasons;
  const partialReceipt = Boolean(receiptBound && receipt.data.status === 'INCOMPLETE' && receipt.data.requirementAttestation?.delivered === 'PARTIAL' && receipt.data.partialPreview?.status === 'READY' &&
    Array.isArray(incomplete) && incomplete.length === 1 && incomplete[0]?.code === 'PARTIAL_PROTOTYPE_PREVIEW' &&
    Array.isArray(receipt.data.executionBlockers) && receipt.data.executionBlockers.length === 0);
  const commonChecks = {
    pc:terminal === 'pc', manifestUnchanged, receiptUnchanged, receiptBound,
    staticPassed:staticResult?.status === 'PASS' && staticResult?.exitCode === 0,
    flowBound,
    flowPassed:Boolean(flowBound && (flow.status === 'NOT_APPLICABLE' && !flow.expectedGenerate || flow.status === 'PASS' && flow.handoffVerified === true)),
    coverageBound,
    receiptConsistencyChecked:consistencyChecked,
    browserRequested:browserRequested === true,
    browserGate:browserGate === true,
    interactionProfile:['interaction','full'].includes(profile),
    browserBound, browserPassed,
    requiredManifestValid:!invalidRequiredProbeManifest,
    noOtherFailure:Array.isArray(failureCodes) && failureCodes.length === 0,
    evidenceReadable:diagnostics.length === 0
  };
  const checks = {...commonChecks, originalExitOne:exitCode === 1, partialReceipt,
    soleCoverageRefusal:Boolean(coverageBound && coverage.status === 'REFUSED' && coverage.code === 'RECEIPT_NOT_PASS' && coverage.receiptStatus === 'INCOMPLETE')};
  const fullChecks = {...commonChecks, originalExitZero:exitCode === 0,
    fullReceipt:Boolean(receiptBound && receipt.data.status === 'PASS' && receipt.data.requirementAttestation?.delivered === 'FULL' &&
      Array.isArray(incomplete) && incomplete.length === 0 && Array.isArray(receipt.data.executionBlockers) && receipt.data.executionBlockers.length === 0),
    coverageCertified:Boolean(coverageBound && ['CERTIFIED','CERTIFIED-DECLARED','CERTIFIED-WAIVED'].includes(coverage.status) && coverage.manifestSha256 === manifest?.sha256)};
  const blocked = values => Object.entries(values).filter(([, ok]) => !ok).map(([name]) => name);
  const blockingReasons = blocked(checks), fullBlockingReasons = blocked(fullChecks);
  return {
    schemaVersion:'prototype-builder.verification-report/v1', invocationId, startedAt, finishedAt:new Date().toISOString(),
    commandSucceeded:exitCode === 0, exitCode, terminal,
    target:{delivery:target, manifest:artifact(manifest)},
    static:staticResult || {status:'NOT_RUN', exitCode:null}, flow, coverage,
    receiptConsistency,
    matchedReceipt:receipt ? {...artifact(receipt), runId:receipt.data.runId ?? null, output:receipt.data.output ?? null,
      manifestSha256:receipt.data.manifestSha256 ?? null, status:receipt.data.status ?? null,
      partialPreview:receipt.data.partialPreview ?? null, incompleteReasons:receipt.data.incompleteReasons ?? [],
      executionBlockers:receipt.data.executionBlockers ?? [], coverageAudit:receipt.data.coverageAudit ?? null,
      requirementAttestation:receipt.data.requirementAttestation ?? null, sourceAuthentication:'UNVERIFIED'} : null,
    browser:{requested:browserRequested, gate:browserGate, profile, hasRequiredProbes,
      outcome:browser?.outcome ?? null, exitCode:browser?.exitCode ?? null, expectedRunId:browser?.expectedRunId ?? null,
      report:artifact(run), aggregateReport:artifact(published), bound:browserBound,
      status:runData?.status ?? 'NOT_RUN', aggregateStatus:publishedData?.status ?? 'NOT_RUN', runId:runData?.runId ?? null,
      code:runData?.code ?? null, executionStatus:runData?.browser?.status ?? 'NOT_RUN', engine:runData?.engine ?? null,
      nextAction:runData?.nextAction ?? null, recovery:runData?.recovery ?? null,
      summary:runData?.browser?.summary ?? null,
      failures:runData?.failures ?? [], notCovered:runData?.notCovered ?? [], parity:runData?.parity ?? null},
    partialPreviewExport:{eligible:blockingReasons.length === 0, checks, blockingReasons,
      scope:'Only the existing PARTIAL preview may be exported. The original command still exits 1; no acceptance or completion status is upgraded.'},
    fullDeliveryExport:{eligible:fullBlockingReasons.length === 0, checks:fullChecks, blockingReasons:fullBlockingReasons,
      scope:'The existing FULL declaration may follow the normal verified export path. This does not certify business semantics, source identity, native-host acceptance, or timing milestones.'},
    businessObjectRequirements:manifest?.data.businessObjectRequirements ?? null,
    failureCodes:[...new Set(failureCodes)], diagnostics,
    sourceAuthentication:'UNVERIFIED', semanticApproval:'NOT_ASSESSED', T1:null, T2:null,
    scope:'This invocation records existing verification outcomes and exact evidence bindings. It does not authenticate user inputs, certify full business coverage, perform native-host acceptance, or register timing milestones.'
  };
}

export function writeVerificationReport({outputFile, protectedRoots, report}) {
  const before = assertVerificationReportOutput({outputFile, protectedRoots});
  fs.mkdirSync(path.dirname(before.output), {recursive:true});
  const after = assertVerificationReportOutput({outputFile, protectedRoots});
  if (before.resolved !== after.resolved) throw Error('Verification report parent changed during preparation');
  const bytes = Buffer.from(JSON.stringify(report, null, 2) + '\n');
  fs.writeFileSync(after.output, bytes, {flag:'wx', mode:0o600});
  return {path:after.output, sha256:hash(bytes), bytes:bytes.length};
}
