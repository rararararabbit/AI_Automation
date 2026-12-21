import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {describeDeliveryChecks} from './delivery-check-scope.mjs';

const hash = value => crypto.createHash('sha256').update(value).digest('hex');

/**
 * Run the existing materialize/seal and certification ownership gates before a FULL review.
 * The candidate has the same source references and recommendation root as
 * delivery. Only owned temporary files are removed; no HTML or timing event
 * is produced, and normal produce must repeat every production gate.
 */
export async function preflightAuthoredSource({plan, outputFile, preparation, binding}) {
  if (plan.requirementAttestation?.delivered !== 'FULL' || !describeDeliveryChecks(plan).pipelineSupported ||
      plan.layout || plan.deliveryProfile === 'reference-fidelity') return null;
  const {materialize} = await import('../scripts/requirement-plan.mjs');
  const directory = path.dirname(path.resolve(outputFile));
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), '.review-source-preflight-'));
  const id = path.basename(temporary);
  const candidate = path.join(directory, '.' + path.basename(outputFile) + '.' + id + '.json');
  const reportFile = path.resolve(outputFile) + '.' + id + '.json';
  const planBytes = JSON.stringify(plan, null, 2) + '\n';
  const startedAt = new Date().toISOString();
  let failure, materialization, certificationOwnership, candidateCreated=false;
  const retainedScratch=[];
  let phase='materialize-and-seal';
  try {
    fs.writeFileSync(candidate, planBytes, {flag:'wx'});
    candidateCreated=true;
    materialization = await materialize(candidate, path.join(temporary, 'materialized'),
      preparation?.project ? {memoryRoot:preparation.project} : {});
    if (materialization.coverageAudit !== 'STRICT') throw Error('FULL review preflight requires the existing current STRICT recommendation record; this check does not create or waive it.');
    phase='certification-source-ownership';
    const {requirementOwnershipAsync}=await import('./coverage-audit.mjs');
    const baseDir=path.join(temporary,'materialized'),ownerFile=path.join(baseDir,'production-contract.json');
    certificationOwnership=await requirementOwnershipAsync(JSON.parse(fs.readFileSync(ownerFile,'utf8')),
      fs.readFileSync(path.join(baseDir,'requirement.md'),'utf8'),
      {instance:JSON.parse(fs.readFileSync(path.join(baseDir,'instance.json'),'utf8')),baseDir,ownerFile});
    if(certificationOwnership.unowned.length){
      const error=Error('The existing certification source-ownership rule still has '+certificationOwnership.unowned.length+' unowned clauses; materialization alone is not certification.');
      Object.defineProperty(error,'uncoveredRequirementSentences',{value:certificationOwnership.unowned});
      throw error;
    }
  } catch (error) {
    failure = error;
  } finally {
    for(const file of candidateCreated?[candidate,temporary]:[temporary]){
      try {fs.rmSync(file,{force:true,recursive:file===temporary});}
      catch(error){
        // Leave owned scratch in place when the host refuses cleanup. Its
        // retention does not change the result of either source check.
        if(!['EACCES','EPERM'].includes(error.code)&&!String(error.message).startsWith('[safe-delete] broker denied delete:'))throw error;
        retainedScratch.push({path:file,reason:error.message});
      }
    }
  }
  const uncovered = failure?.uncoveredRequirementSentences || [];
  const sourceProvenance = certificationOwnership?.sourceProvenance || failure?.sourceProvenance || [];
  const report = {
    schemaVersion:'prototype-builder.review-source-preflight/v1',
    status:failure ? 'BLOCKED_UNBUILT' : 'MATERIALIZATION_CHECKS_PASSED_UNBUILT',
    ...(retainedScratch.length?{retainedScratch}:{}),
    productionApproved:false, semanticApproval:'AGENT_PROVIDED_NOT_CERTIFIED',
    operationAcceptance:'NOT_RUN', T1:null, T2:null,
    method:'existing materialize -> sealProductionReview -> certification requirementOwnershipAsync; no build, browser or export',
    checks:{materializeAndSeal:materialization?'PASS':'NOT_PASSED',certificationSourceOwnership:certificationOwnership?{status:certificationOwnership.unowned.length?'BLOCKED':'PASS',requiredClauses:certificationOwnership.total,unownedCount:certificationOwnership.unowned.length}:{status:'NOT_RUN'}},
    binding, candidatePlanSha256:hash(planBytes),
    ...(sourceProvenance.length ? {sourceProvenance} : {}),
    startedAt, completedAt:new Date().toISOString(),
    ...(failure ? {failedCheck:phase,failure:failure.message, uncoveredRequirementSentences:uncovered} :
      {coverageAudit:materialization.coverageAudit, requirementSha256:materialization.requirementSha256}),
    correction:{
      findings:'Resolved findings retain the semantic review; their quotes do not automatically discharge source clauses.',
      pageScopes:'Use pageScopes.<actual page key>.sourceQuotes for exact individual requirements genuinely belonging to that page; do not assign unrelated clauses or paste the whole source as a coverage shortcut.',
      fields:'Field evidence comes from actual field declarations. Correct configuration or field provenance in an independent draft and refresh when needed; answers cannot replace fields or data.',
      tableHeadings:'A Markdown field-table heading finding must name every actual field control on one matching table surface. A page ID or unrelated table fields cannot prove that structure.',
      actions:'Use only actual declared actionScopes and surfaces. A known control ID alone is not semantic proof.',
      gaps:'A real unsupported clause stays explicit in requirementCoverage.unimplemented with PARTIAL; never sign FULL to suppress it.'
    },
    boundary:'This preflight does not publish a reviewed plan, certify semantics or replace normal produce/verify/export/native acceptance.'
  };
  const bytes = JSON.stringify(report, null, 2) + '\n';
  fs.writeFileSync(reportFile, bytes, {flag:'wx'});
  const artifact = {path:reportFile, sha256:hash(bytes), bytes:Buffer.byteLength(bytes)};
  if (failure) {
    const listing = uncovered.length ? '\nComplete uncovered source clauses (' + uncovered.length + '):\n' +
      uncovered.map((quote,index) => (index + 1) + '. ' + JSON.stringify(quote)).join('\n') : '';
    const error = Error('REVIEW_SOURCE_PREFLIGHT_BLOCKED: ' + failure.message + listing +
      '\nKeep the current entry and unsigned worksheet; correct explicit source ownership in the authored answers (or revise actual configuration through the supported draft route). Findings do not supply source ownership automatically. No reviewed plan was written. Full diagnostic: ' + reportFile);
    Object.defineProperties(error, {
      uncoveredRequirementSentences:{value:uncovered},
      reviewSourcePreflight:{value:{...artifact, status:report.status}}
    });
    throw error;
  }
  return {...artifact, status:report.status, productionApproved:false};
}
