// Preview promotion consumes existing qualification readers; it never grants Owner/production authority.
import path from 'node:path';
import { StoreFailure } from '../task-runtime/store.mjs';
import { ownedAcceptanceGate } from '../acceptance/read-gate.mjs';
import { readEvidence } from '../acceptance/evidence-index.mjs';
import { caseIdentity, inspectBinding, bindingDigest } from '../acceptance/matrix.mjs';
import { rejudgeQualification } from '../workflow/review.mjs';

export function previewQualification(store, target, expected) {
  const refuse = message => { throw new StoreFailure('PREVIEW_QUALIFICATION_REFUSED', message); };
  if (!expected || typeof expected !== 'object') refuse('可信宿主未登记该预览目标的候选/矩阵预期身份');
  for (const field of ['projectId', 'taskId', 'revision', 'attemptId', 'artifactId']) {
    if (expected[field] !== target[field]) refuse(`宿主预期 ${field} 与目标不一致，不从请求或待验事件反填身份`);
  }
  const owned = ownedAcceptanceGate(store, expected);
  if (owned.gate.verdict !== 'PASS') refuse(`当前矩阵不是PASS：${owned.gate.verdict}`);
  // Mandatory case identities come from the host's registered matrix, not the event being checked.
  if (!Array.isArray(expected.requiredCaseIds) || !expected.requiredCaseIds.length) refuse('可信宿主未登记必验case身份');
  const event = store.db.prepare('SELECT payload_json FROM events WHERE seq=?').get(owned.eventSeq);
  const cases = JSON.parse(event.payload_json).cases ?? [];
  if (expected.requiredCaseIds.some(id => !cases.some(row => row.caseId === id && row.required === true && row.state === 'PASS'))) {
    refuse('当前矩阵缺少必验项或必验项非PASS');
  }
  if (!Array.isArray(expected.sourceFiles) || !expected.sourceFiles.length) refuse('可信宿主未登记当前来源字节绑定');
  const specRow = store.db.prepare('SELECT task_spec_json FROM revisions WHERE project_id=? AND task_id=? AND revision=?').get(target.projectId, target.taskId, target.revision);
  let spec;
  try { spec = JSON.parse(specRow?.task_spec_json); } catch { refuse('当前TaskSpec不可解析'); }
  const declaredSources = [...(spec?.inputs ?? []).map(input => ({ ref: input.sourceRef, sha256: input.rawSha256 })),
    ...(spec?.goal?.sourceSha256 ? [{ ref: spec.goal.sourceRef, sha256: spec.goal.sourceSha256 }] : [])];
  if (!declaredSources.length || declaredSources.some(source => !expected.sourceFiles.some(file => file.sourceRef === source.ref && file.sha256 === source.sha256))) {
    refuse('可信宿主来源绑定未覆盖当前TaskSpec的输入引用与原始摘要');
  }
  const source = readEvidence({ files: expected.sourceFiles });
  if (source.state !== 'VERIFIED') refuse(`来源当前不可核：${source.state}`);
  const artifact = store.db.prepare('SELECT digest FROM artifact_refs WHERE artifact_id=? AND attempt_id=?').get(target.artifactId, target.attemptId);
  const qualification = rejudgeQualification({ store, records: [], reviewRecords: [], ...target,
    candidateId: expected.candidateId, matrixDigest: expected.matrixDigest, currentManifestDigest: artifact?.digest });
  if (qualification.recommendation !== true) refuse(`当前TaskSpec/模式/矩阵不具推荐资格：${qualification.qualificationNote ?? '资格不成立'}`);
  const latest = ownedAcceptanceGate(store, expected);
  if (latest.eventSeq !== owned.eventSeq || latest.gate.verdict !== 'PASS') refuse('资格读取期间矩阵发生变化');
  // ── 12.2 落地页资格门（LG-LANDING-QUALIFICATION-0520，0545 契约修订）────────────────
  // 预览推广必须由可信宿主登记落地资格；不能通过省略页字段回退为无落地核验。
  // 落地门读的是：本页 case 的 identityKey（routeTaskId/pageId/revision 等 13 格由
  // pageIdentityBindings 同源生成，contractDigest 走 dataDigest 格——不另造 binding.pageId 私有形态）
  // ＋ binding.verify（inspectBinding 形状＋自摘要按绑定正文重算＋绑定属于本次 attempt）
  // ＋ 绑定必须指向本次已提交产物文件（binding.files 的 artifactId/logicalPath/contentDigest 对库内
  // artifact_refs 逐格相等，旧修订同路径字节拒）＋ 现场按登记摘要重读证据字节（readEvidence）。
  // HTTP200、manifest 列名、其它必验全绿都不构成落地页资格；页面 HTML 语义解释留在 Pack 装配侧。
  const landing = expected.landingPage ?? null;
  if (!landing) {
    refuse(`可信宿主没有同源登记落地页资格（expected.landingPage）：LANDING_NOT_ASSEMBLED——没有落地页门不能切换最终产品页`);
  }
  if (landing) {
    if (typeof landing.contractKind !== 'string' || !landing.contractKind) refuse('落地页资格缺 Pack 契约种类');
    if (typeof landing.caseId !== 'string' || !landing.caseId) refuse('落地页资格缺 caseId 登记');
    if (typeof landing.entryPath !== 'string' || !landing.entryPath.startsWith('/')) refuse('落地页资格缺可信 entryPath 登记');
    if (landing.identity?.candidateId !== expected.candidateId) refuse('落地页身份的 candidateId 与本次候选不符');
    if (typeof landing.finalPath !== 'string' || !landing.finalPath.startsWith('/')) refuse('落地页资格缺 finalPath 登记（须为 / 起始的最终产品页路径）');
    if (landing.artifactId !== target.artifactId) refuse(`落地页资格指向的产物（${landing.artifactId}）不是本次推广目标（${target.artifactId}）：最终产品页必须出自本次已提交产物`);
    let expectKey;
    try { expectKey = caseIdentity(landing.identity).key; } catch (error) {
      refuse(`落地页预期身份不是正式 caseIdentity 契约形态：${String(error?.message ?? error).split('\n')[0]}`);
    }
    if (landing.identity.projectId !== target.projectId || landing.identity.taskId !== target.taskId || landing.identity.revision !== target.revision) {
      refuse(`落地页必验身份不是本次推广的 project/task/revision（${landing.identity.projectId}/${landing.identity.taskId}/${landing.identity.revision} ≠ ${target.projectId}/${target.taskId}/${target.revision}）`);
    }
    const row = cases.find(r => r.caseId === landing.caseId && r.required === true && r.state === 'PASS');
    if (!row) {
      refuse(`落地页当前必验未成立（case=${landing.caseId}）：本次 verdict 里缺少该项、或它非必验／非 PASS——HTTP200、manifest 列名与其它必验全绿都不能替代这一格`);
    }
    if (row.identityKey !== expectKey) {
      refuse(`落地页必验的 case 身份与本次登记的 13 格身份不符（routeTaskId=${landing.identity.routeTaskId}、pageId=${landing.identity.pageId}、修订 ${landing.identity.revision}）：同名路径的旧页身份／旧 revision 证据（含 dataDigest 换页身份契约摘要）拒绝沿用`);
    }
    if (!row.binding || typeof row.binding !== 'object') {
      refuse(`落地页必验（case=${landing.caseId}）没有正式证据绑定：只有声明没有 attempt／事件／摘要的 PASS 不能切换最终产品页`);
    }
    const shape = inspectBinding(row.binding);
    if (!shape.ok) {
      refuse(`落地页证据绑定不成立：${shape.missing.length ? `缺 ${shape.missing.join('、')}` : ''}${shape.mismatched.length ? `；${shape.mismatched.join('、')} 与按绑定正文重算不符` : ''}`);
    }
    const recomputed = bindingDigest({ attemptId: row.binding.attemptId, eventSeq: row.binding.eventSeq, files: row.binding.files, toolDigest: row.binding.toolDigest, policyDigest: row.binding.policyDigest, inputDigest: row.binding.inputDigest, sourceDigests: row.binding.sourceDigests ?? [] });
    if (row.binding.digest !== recomputed) refuse('落地页证据绑定的自摘要与正式契约重算值不符：改过序列化时间的旧记录冒充本次观察，拒');
    if (row.binding.attemptId !== target.attemptId) refuse('落地页证据绑定不属于本次推广的 attempt：跨执行的同名 case 证据不能顶替');
    const artifactRow = store.db.prepare('SELECT root_path, logical_path, digest FROM artifact_refs WHERE artifact_id = ? AND attempt_id = ?').get(target.artifactId, target.attemptId);
    if (!artifactRow) refuse('落地页资格指向的产物不在库内登记：没有 artifact_refs 就谈不上最终产品页字节');
    const pagePath = path.resolve(artifactRow.root_path, artifactRow.logical_path);
    const pageFile = row.binding.files.find(file => file.artifactId === target.artifactId && file.logicalPath === artifactRow.logical_path);
    if (!pageFile) refuse(`落地页证据绑定必须包含本次已提交产物文件（artifactId=${target.artifactId}）的实格证据：只绑说明文件／其它记录不能替代页面字节`);
    if (path.resolve(pageFile.path) !== pagePath) refuse(`落地页证据文件路径（${pageFile.path}）与产物登记根不符（${pagePath}）：不同根目录的同名路径拒绝`);
    if (pageFile.sha256 !== artifactRow.digest || pageFile.contentDigest !== artifactRow.digest) refuse(`落地页证据摘要与本次登记产物（${String(artifactRow.digest).slice(0, 12)}…）不符：同路径旧一版字节／改过的 contentDigest 都不能沿用`);
    if (expected.sourceFiles.some(source => !row.binding.files.some(file => path.resolve(file.path) === path.resolve(source.path) && file.sha256 === source.sha256))) refuse('落地页必验的证据绑定未覆盖本次当前输入字节：旧输入证据不能替代');
    const verify = readEvidence({ files: row.binding.files });
    if (verify.state !== 'VERIFIED') refuse(`落地页证据字节此刻不可核：${verify.state}——登记后漂移的页面文件不是本次可放行的最终页`);
  }
  return { candidateId: expected.candidateId, matrixVersion: expected.matrixVersion, matrixDigest: expected.matrixDigest,
    matrixEventSeq: owned.eventSeq, executionMode: spec.executionMode, sources: expected.sourceFiles.map(file => ({ sourceRef: file.sourceRef, path: file.path, sha256: file.sha256 })),
    landingPage: landing ? { caseId: landing.caseId, pageId: landing.identity.pageId, routeTaskId: landing.identity.routeTaskId,
      revision: landing.identity.revision, artifactId: landing.artifactId, entryPath: landing.entryPath, finalPath: landing.finalPath, contractDigest: landing.identity.dataDigest, contractKind: landing.contractKind, identityKey: caseIdentity(landing.identity).key, matrixEventSeq: owned.eventSeq } : null,
    ownerAcceptanceGranted: false, productionGranted: false };
}
