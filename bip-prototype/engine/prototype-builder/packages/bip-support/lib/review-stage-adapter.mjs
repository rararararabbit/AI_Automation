import fs from 'node:fs';
import path from 'node:path';
import { digestOf } from '../../core/src/design-contracts.mjs';
import { verifyReviewRecord } from '../../core/src/workflow/review.mjs';
import { verifiedStageArtifacts } from '../../core/src/workflow/stages.mjs';
import { prepareArtifact, publishArtifact, commitArtifacts } from '../../core/src/task-runtime/artifact-store.mjs';
const refuse = message => { throw Object.assign(new Error(message), { code:'REVIEW_STAGE_UNVERIFIED' }); };

// Selected by trusted host code, not by runner return data. Never manufacture a review.
export function createReviewStageAdapter(assembly) {
  if (!assembly?.reviewId || !assembly.candidateId || typeof assembly.grantById !== 'function' || !assembly.issuerRegistry || typeof assembly.resolveSourceRef !== 'function') refuse('缺可信reviewId/candidateId与既有授权解析器装配');
  const {reviewId,candidateId,grantById,issuerRegistry,resolveSourceRef}=assembly;
  function read(ctx) {
    const task=ctx.store.db.prepare('SELECT current_revision FROM tasks WHERE project_id=? AND task_id=?').get(ctx.projectId,ctx.taskId);
    if(task?.current_revision!==ctx.revision)refuse('review阶段不是当前任务修订');
    const row=ctx.store.db.prepare('SELECT project_id,task_id,revision,attempt_id,record_json,binding_json,evidence_seq FROM review_records WHERE review_id=?').get(reviewId);
    if(!row || row.project_id!==ctx.projectId || row.task_id!==ctx.taskId || row.revision!==ctx.revision || !row.record_json || !row.binding_json)refuse('reviewId没有当前主体的真实完整持久记录');
    const record=JSON.parse(row.record_json),binding=JSON.parse(row.binding_json);
    const event=ctx.store.db.prepare('SELECT kind,project_id,task_id,revision,attempt_id,payload_json FROM events WHERE seq=?').get(row.evidence_seq);
    if(!event || event.kind!=='review.recorded' || event.project_id!==ctx.projectId || event.task_id!==ctx.taskId || event.revision!==ctx.revision || event.attempt_id!==row.attempt_id || binding.matrixEventAttemptId!==row.attempt_id)refuse('review记录与真实事件/被评审attempt不一致');
    const payload=JSON.parse(event.payload_json);
    if(payload.recordId!==reviewId || payload.candidateId!==candidateId || digestOf(payload.record)!==digestOf(record) || digestOf(payload.binding)!==digestOf(binding))refuse('review事件正文与记录/绑定不一致');
    const checked=verifyReviewRecord({store:ctx.store,record,projectId:ctx.projectId,taskId:ctx.taskId,revision:ctx.revision,candidateId,matrixDigest:record.inputs.matrixDigest,grantById,issuerRegistry,resolveSourceRef});
    if(!checked.ok)refuse(`review使用点复核拒绝：${checked.reason} ${checked.detail??''}`);
    if(checked.matrixEventSeq!==binding.matrixEventSeq)refuse('review绑定的矩阵事件已不是当前事件');
    return {record,binding,recordedSeq:row.evidence_seq,reviewedAttemptId:row.attempt_id};
  }
  async function produce(stage,ctx) {
    const snapshot=read(ctx);
    const ref=prepareArtifact(ctx.store,{attemptId:ctx.attempt.attemptId,root:ctx.attempt.outputRoot,logicalPath:'review-record',content:Buffer.from(JSON.stringify(snapshot))});
    publishArtifact(ctx.store,{artifactId:ref.artifactId});
    commitArtifacts(ctx.store,{attemptId:ctx.attempt.attemptId,artifactIds:[ref.artifactId],seq:ctx.receiptSeq,projectId:ctx.projectId,taskId:ctx.taskId,revision:ctx.revision});
    return {ok:true,detail:{reviewId,recordedVerdict:snapshot.record.verdict,productQualificationGranted:false,reviewedAttemptId:snapshot.reviewedAttemptId,gates:[{name:'findings-cited',artifact:'review-record',status:'PASS'}]}};
  }
  async function verify(ctx) {
    const snapshot=read(ctx);
    const refs=verifiedStageArtifacts(ctx.store,{attemptId:ctx.attemptId,projectId:ctx.projectId,subject:{taskId:ctx.taskId,revision:ctx.revision},logicalPaths:['review-record']});
    const fact=refs.verified['review-record'];
    if(!fact)refuse('review-record缺当前阶段attempt的COMMITTED登记');
    const stored=JSON.parse(fs.readFileSync(path.join(refs.root,'review-record'),'utf8'));
    if(digestOf(stored)!==digestOf(snapshot))refuse('review产物与真实库记录/事件不同');
    // Existing schema provides evidenceIndex, not line/field locators. Bind the actual design-plan bytes.
    const inputHash=ctx.preFacts?.source?.sha256;
    if(!inputHash || !snapshot.record.inputs.evidence.some(e=>e.sha256===inputHash))refuse('本阶段designPlan来源字节未在真实评审证据中');
    for(const finding of snapshot.record.findings)if(!snapshot.record.inputs.evidence[finding.evidenceIndex])refuse('finding的evidenceIndex没有实际证据');
    return {ok:true,reviewId,recordedVerdict:snapshot.record.verdict,reviewedAttemptId:snapshot.reviewedAttemptId,reviewStageAttemptId:ctx.attemptId,recordedSeq:snapshot.recordedSeq,artifact:fact,productQualificationGranted:false};
  }
  return Object.freeze({produce,verify});
}
