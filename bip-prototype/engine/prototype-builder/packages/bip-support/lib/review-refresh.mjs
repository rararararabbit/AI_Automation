import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {readBoundReviewPacket, createReviewDecisions, buildReviewAnswersTemplate} from './review-decisions.mjs';
import {buildReviewGuide} from './review-guide.mjs';
import {describeDeliveryChecks} from './delivery-check-scope.mjs';
import {buildReviewContinuation} from './review-continuation.mjs';
import {createReviewPacket} from './review-packet.mjs';
import {resolveRequirementPath} from '../scripts/requirement-plan.mjs';
import {loadParsedRequirementInput} from './requirement-input.mjs';
import {assertSourceVisualReview,assertSourceVisualBinding} from './source-visual-review.mjs';

const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const copy = value => structuredClone(value);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const read = file => {
  const target = path.resolve(file), stat = fs.lstatSync(target);
  if (!stat.isFile() || stat.isSymbolicLink()) throw Error('Review revision input must be a regular, non-symlink file: ' + target);
  const bytes = fs.readFileSync(target);
  return {bytes, artifact:{path:target, sha256:hash(bytes), bytes:bytes.length}, stat};
};
const artifact = file => read(file).artifact;
const canonical = file => {
  let current = path.resolve(file), suffix = [];
  while (!fs.existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) break;
    suffix.unshift(path.basename(current)); current = parent;
  }
  return path.join(fs.realpathSync(current), ...suffix);
};
const recheck = snapshots => {
  for (const input of snapshots) {
    if (hash(fs.readFileSync(input.artifact.path)) !== input.artifact.sha256) throw Error('Review input changed during refresh: ' + input.artifact.path);
  }
};
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', {flag:'wx'});


const visualFields=(page,affected)=>new Set([...affected].filter(key=>key.startsWith('field:'+page.key+'.')).flatMap(key=>{
 const field=key.slice(('field:'+page.key+'.').length);
 return ['list','tree-list'].includes(page.kind)&&field.startsWith('main-table.')?[field,field.slice(11)]:[field];
}));
function outsideVisualPageScope(page,plan,affected){
 if(!page)return page;
 const value=copy(page),fields=visualFields(page,affected),actions=new Set([...affected].filter(key=>key.startsWith('action:'+page.key+'.')).map(key=>key.slice(('action:'+page.key+'.').length)));
 if(actions.size){
  value.actions=value.actions.filter(action=>!actions.has(action));
  value.actionScopes=(value.actionScopes||[]).filter(scope=>!actions.has(scope.action));
 }
 if(fields.size){
  value.fieldKeys=(value.fieldKeys??plan.entities?.[page.entity]?.fields?.map(field=>field.key)??[]).filter(key=>!fields.has(key));
  for(const [key,table] of Object.entries(value.config?.tables||{}))if(table.columns)table.columns=table.columns.filter(field=>!fields.has(key+'.'+field.key)&&!(key==='main-table'&&fields.has(field.key)));
  for(const group of value.config?.groups||[])if(group.fields)group.fields=group.fields.filter(field=>!fields.has(field.key));
  for(const collection of value.collections||[])if(collection.fields)collection.fields=collection.fields.filter(field=>!fields.has(collection.key+'.'+field.key));
 }
 return value;
}

/** Refresh an explicit draft revision. Never interpret requirements or supply review decisions. */
export async function refreshReviewMaterials({packetFile, planFile, outDir}) {
  const bound = readBoundReviewPacket(packetFile), {packet, source} = bound;
  const revision = read(planFile), plan = JSON.parse(revision.bytes);
  if (!object(plan)) throw Error('Revised draft must be a JSON object');
  if (packet.plan.semanticReview?.status !== 'pending') throw Error('refresh-review requires an original unsigned draft; an approved plan uses its normal revision workflow');
  const repeated=Boolean(packet.draftReview?.refresh);
  const repeatBlocked=()=>{throw Error('refresh-review already ran once for this request. Only a newly bound, explicit user decision for a current image/text conflict may refresh again; ordinary or repeated decisions must use the current review.');};
  if(repeated&&(!packet.source?.visuals?.images?.length||!plan.sourceVisualReview))repeatBlocked();
  for (const key of ['version','terminal','semanticReview','requirementCoverage','requirementAttestation']) {
    if (!isDeepStrictEqual(plan[key], packet.plan[key])) throw Error('refresh-review cannot change ' + key + '; retain the unsigned review and coverage, then author new decisions');
  }
  for (const input of bound.snapshots) {
    const original = fs.statSync(input.artifact.path);
    if (canonical(revision.artifact.path) === canonical(input.artifact.path) ||
        (revision.stat.dev === original.dev && revision.stat.ino === original.ino)) {
      throw Error('Revise an independent copy of the draft; original packet artifacts must remain unchanged');
    }
  }
  const snapshots = [...bound.snapshots, revision];
  const requirementFile = await resolveRequirementPath(revision.artifact.path, plan.requirement);
  const requirement = read(requirementFile); snapshots.push(requirement);
  if (requirement.artifact.sha256 !== packet.artifacts.requirement.sha256) throw Error('Changed requirement requires a new prepare; refresh-review only accepts the same complete source');
  if (Boolean(plan.cleanedRequirement) !== Boolean(packet.plan.cleanedRequirement)) throw Error('refresh-review must retain the original cleaned requirement declaration');
  if (plan.cleanedRequirement) {
    const cleaned = read(await resolveRequirementPath(revision.artifact.path, plan.cleanedRequirement, 'plan.cleanedRequirement'));
    snapshots.push(cleaned);
    if (cleaned.artifact.sha256 !== requirement.artifact.sha256) throw Error('Different cleaned requirement requires a new prepare');
  }
  const currentInput=await loadParsedRequirementInput({requirementFile,source});
  assertSourceVisualBinding(packet.source?.visuals,currentInput?.manifest?.visuals);
  const output = path.resolve(outDir), realOutput = canonical(output);
  try { fs.lstatSync(output); throw Error('Review refresh output must be a new directory'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  for (const input of snapshots) {
    const inputPath = canonical(input.artifact.path);
    if (inputPath === realOutput || inputPath.startsWith(realOutput + path.sep) || realOutput.startsWith(inputPath + path.sep)) {
      throw Error('Review refresh output overlaps a protected input');
    }
  }
  const changedSections = [...new Set([...Object.keys(plan), ...Object.keys(packet.plan)])]
    .filter(key => !['requirement','cleanedRequirement'].includes(key) && !isDeepStrictEqual(plan[key], packet.plan[key])).sort();
  if (revision.artifact.sha256 === packet.artifacts.draft.sha256 || changedSections.length === 0) {
    throw Error('refresh-review requires an actual draft change; this copy is identical to the current draft. Apply the existing review and produce. Do not start another review or read review implementation source.');
  }
  let guide,visualClarification=null;
  if(repeated){
    if(changedSections.some(key=>!['entities','pages','userConfirmations','sourceVisualReview'].includes(key)))throw Error('Visual clarification refresh cannot change frame, usage intent or unrelated top-level configuration');
    const context=currentInput;if(!context)repeatBlocked();
    guide=await buildReviewGuide({plan,source,planFile:revision.artifact.path,planBytes:revision.bytes,requirementFile});
    visualClarification=assertSourceVisualReview({visuals:context.manifest.visuals,review:plan.sourceVisualReview,source,plan,planFile:revision.artifact.path,
      controlKeys:guide.availableControlIds,parsedInput:context.parsedInput,inputContext:context});
    if(!visualClarification)repeatBlocked();
    const decisionKey=row=>JSON.stringify([row.resolution.conflictSha256,row.resolution.choice,row.resolution.answerQuote]);
    const previous=new Set((packet.plan.sourceVisualReview?.images||[]).filter(row=>row.resolution).map(decisionKey));
    const additions=plan.sourceVisualReview.images.filter(row=>row.resolution&&!previous.has(decisionKey(row)));
    if(!additions.length)repeatBlocked();
    const confirmationIds=new Set(additions.map(row=>row.resolution.confirmationId)),oldConfirmations=new Map((packet.plan.userConfirmations||[]).map(item=>[item.id,item])),newConfirmations=new Map((plan.userConfirmations||[]).map(item=>[item.id,item]));
    for(const id of new Set([...oldConfirmations.keys(),...newConfirmations.keys()]))if(!isDeepStrictEqual(oldConfirmations.get(id),newConfirmations.get(id))&&!confirmationIds.has(id))throw Error('Visual clarification changed an unrelated user confirmation: '+id);
    const affected=new Set(additions.flatMap(row=>row.affected)),pages=new Set([...affected].map(key=>key.slice(key.indexOf(':')+1).split('.')[0]));
    const beforePages=new Map(packet.plan.pages.map(page=>[page.key,page])),afterPages=new Map(plan.pages.map(page=>[page.key,page]));
    if(!isDeepStrictEqual(packet.plan.pages.filter(page=>!pages.has(page.key)).map(page=>page.key),plan.pages.filter(page=>!pages.has(page.key)).map(page=>page.key)))throw Error('Visual clarification reordered unaffected pages');
    for(const key of new Set([...beforePages.keys(),...afterPages.keys()])){
      const before=beforePages.get(key),after=afterPages.get(key);if(isDeepStrictEqual(before,after))continue;
      if(!pages.has(key))throw Error('Visual clarification changed an unaffected page: '+key);
      if(!affected.has('page:'+key)&&!isDeepStrictEqual(outsideVisualPageScope(before,packet.plan,affected),outsideVisualPageScope(after,plan,affected)))throw Error('Visual clarification changed unrelated page configuration: '+key+'. Field scope permits only the named field; action scope only the named actions/actionScopes. For a genuinely wider change, state the actual affected page in the question and rebind the user decision; do not expand scope silently.');
    }
    for(const key of new Set([...Object.keys(packet.plan.entities||{}),...Object.keys(plan.entities||{})])){
      const before=packet.plan.entities[key],after=plan.entities[key];if(isDeepStrictEqual(before,after))continue;
      const owners=[...beforePages.values(),...afterPages.values()].filter(page=>page.entity===key&&pages.has(page.key));
      if(!owners.length)throw Error('Visual clarification changed an unaffected entity: '+key);
      if(owners.some(page=>affected.has('page:'+page.key)))continue;
      const fields=new Set(owners.flatMap(page=>[...visualFields(page,affected)]));
      if(!before||!after||!isDeepStrictEqual({...before,fields:null},{...after,fields:null}))throw Error('Visual clarification changed unrelated entity configuration: '+key);
      if(!isDeepStrictEqual((before.fields||[]).filter(field=>!fields.has(field.key)).map(field=>field.key),(after.fields||[]).filter(field=>!fields.has(field.key)).map(field=>field.key)))throw Error('Visual clarification reordered unaffected fields: '+key);
      const oldFields=new Map((before.fields||[]).map(field=>[field.key,field])),newFields=new Map((after.fields||[]).map(field=>[field.key,field]));
      for(const field of new Set([...oldFields.keys(),...newFields.keys()]))if(!isDeepStrictEqual(oldFields.get(field),newFields.get(field))&&!fields.has(field))throw Error('Visual clarification changed an unaffected field: '+key+'.'+field);
    }
    visualClarification.recheck();
  }
  // Keep the draft at its original location: all normal relative attachment/source references retain their meaning.
  const draftFile = revision.artifact.path, sourceFile = requirement.artifact.path;
  const guideFile = path.join(output, 'review-guide.json'), reviewFile = path.join(output, 'draft.review.json');
  const packetOutput = path.join(output, 'review.packet.json'), entryFile = path.join(output, 'review.entry.json');
  const decisionsFile = path.join(output, 'review.decisions.json'), revisionFile = path.join(output, 'revised-input.json');
  const reviewedPlanFile = path.join(path.dirname(draftFile), path.basename(output) + '.reviewed-plan.json');
  if (fs.existsSync(reviewedPlanFile)) throw Error('The next reviewed plan must use a new file; choose a fresh review directory name');
  recheck(snapshots);
  visualClarification?.recheck();
  fs.mkdirSync(path.dirname(output), {recursive:true});
  fs.mkdirSync(output);
  // The snapshot is evidence; the unchanged authored draft remains the exact packet input.
  fs.writeFileSync(revisionFile, revision.bytes, {flag:'wx'});
  guide ??= await buildReviewGuide({plan, source, planFile:draftFile, planBytes:revision.bytes, requirementFile:sourceFile});
  write(guideFile, guide);
  const refresh = {
    schemaVersion:'prototype-builder.review-refresh/v1',
    previousPacket:copy(bound.input.artifact), previousEntry:copy(bound.entry.artifact),
    previousDraft:copy(packet.artifacts.draft), revisedInput:copy(revision.artifact), revisionSnapshot:artifact(revisionFile),
    previousPreparation:copy(packet.artifacts.review), changedSections,
    reviewReused:false, decisionsResetToPending:true,
    ...(visualClarification?{sourceVisualClarification:{...visualClarification}}:{}),
    preparationNotesScope:'fieldMapping, data and sourceOwnership retain the prior preparation suggestions and source notes; they are not assertions about the revised configuration. Current configuration is the complete entities, pages and tables in this entry. Review it against the unchanged original source.'
  };
  const review = {...copy(packet.draftReview), plan:copy(plan), planFile:draftFile,
    requirementSha256:requirement.artifact.sha256, refresh};
  write(reviewFile, review);
  recheck(snapshots);
  const collected = createReviewPacket({
    outputFile:packetOutput, entryFile, original:packet.source.original,
    sourceKind:packet.source.kind, parsedSummary:packet.source.parsedSummary,
    paths:{requirement:sourceFile, draft:draftFile, review:reviewFile, reviewGuide:guideFile,
      catalog:packet.artifacts.catalog.path, recommendation:packet.artifacts.recommendation.path,
      ...(packet.artifacts.inputManifest ? {inputManifest:packet.artifacts.inputManifest.path} : {})}
  });
  const decisions = createReviewDecisions({packetFile:packetOutput, outputFile:decisionsFile});
  recheck(snapshots);
  const publicReview={required:true,packetFile:packetOutput,entryFile,guideFile,decisionsFile,reviewedPlanFile,
    readFirst:['planContext','reviewSummary','decisionContract'],reading:collected.reviewEntry.reading,
    authoring:{mode:'BOUND_AUTHORED_ANSWERS',answersFile:path.join(output,'review.answers.json'),
      template:buildReviewAnswersTemplate(JSON.parse(fs.readFileSync(decisionsFile,'utf8'))),
      instruction:'Read the complete current entry and write new explicit answers; keep the unsigned worksheet unchanged. Previous answers are stale after a draft revision.'},
    controlRegistryStatus:guide.controlRegistryStatus};
  const continuation=buildReviewContinuation({review:publicReview,guide,plan,planFile:draftFile,refreshed:true});
  publicReview.authoring=continuation.authoring;
  publicReview.readFirst=continuation.readFirst;
  publicReview.reading=continuation.reading;
  return {
    continuation,
    schemaVersion:'prototype-builder.review-refresh-result/v1', command:'refresh-review',
    status:'REFRESHED_REQUIRES_REVIEW', productionApproved:false, output,
    source:copy(packet.source.original ?? packet.artifacts.requirement),
    previousPacket:copy(bound.input.artifact), changedSections, deliveryChecks:describeDeliveryChecks(plan,{source}),
    artifacts:{draft:artifact(draftFile), revisedInput:artifact(revisionFile), requirement:artifact(sourceFile),
      review:artifact(reviewFile), reviewGuide:artifact(guideFile), reviewPacket:collected,
      reviewEntry:collected.reviewEntry, reviewDecisions:decisions},
    review:{...publicReview,nextCommand:continuation.nextCommand},
    limits:['All original artifacts remain unchanged. This command does not approve a plan, materialize pages, sign FULL or reset delivery timing.',
      'Read the new entry and author new decisions. Previous decisions are stale for this revision; normal apply-review and produce retain every existing gate.']
  };
}
