import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {buildReviewSummary, buildReviewEntry} from './review-decisions.mjs';
import {serializeReviewEntry} from './review-entry-format.mjs';

const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const read = file => {
  const target = path.resolve(file), bytes = fs.readFileSync(target);
  return {bytes, artifact: {path: target, sha256: digest(bytes), bytes: bytes.length}};
};

/** One unsigned reading packet; original artifacts remain complete and authoritative. */
export function createReviewPacket({paths, outputFile, entryFile, original, sourceKind, parsedSummary = null} = {}) {
  const names = ['requirement', 'draft', 'review', 'reviewGuide', 'catalog', 'recommendation'];
  if (!object(paths) || names.some(name => typeof paths[name] !== 'string')) throw Error('Review packet requires all current preparation artifact paths');
  const output = path.resolve(outputFile), entryOutput = path.resolve(entryFile || outputFile + '.review-entry.json');
  if (output === entryOutput) throw Error('Review packet and entry outputs must be distinct');
  if (fs.existsSync(output)) throw Error('Review packet output must be a new file');
  if (fs.existsSync(entryOutput)) throw Error('Review entry output must be a new file');
  const inputs = Object.fromEntries(names.map(name => [name, read(paths[name])]));
  if (paths.inputManifest) inputs.inputManifest = read(paths.inputManifest);
  const values = Object.fromEntries(Object.entries(inputs).filter(([name]) => name !== 'requirement').map(([name, input]) => [name, JSON.parse(input.bytes)]));
  const {draft: plan, review, reviewGuide: guide, catalog, recommendation, inputManifest = null} = values;
  if (![plan, review, guide, catalog, recommendation].every(object)) throw Error('Review packet inputs must contain JSON objects');
  if (!isDeepStrictEqual(review.plan, plan)) throw Error('Review packet draft and embedded review plan do not match');
  const sourceHash = inputs.requirement.artifact.sha256;
  if (guide.binding?.planSha256 !== inputs.draft.artifact.sha256 || guide.binding?.requirementSha256 !== sourceHash || review.requirementSha256 !== sourceHash || recommendation.requirementSha256 !== sourceHash) throw Error('Review packet source or plan bindings do not match');
  const guideRequirement = read(guide.binding.requirementFile);
  if (guideRequirement.artifact.sha256 !== sourceHash) throw Error('Review packet guide source snapshot changed');
  if (guide.binding.cleanedRequirementSha256 !== sourceHash) throw Error('Review packet requires the complete cleaned requirement when it differs from the original');
  inputs.guideRequirement = guideRequirement;
  const {plan: duplicatePlan, ...reviewDetails} = review;
  const source = {kind: sourceKind, original: original ?? null, parsedSummary, text: inputs.requirement.bytes.toString('utf8'), ...(inputManifest?.visuals?{visuals:inputManifest.visuals}:{})};
  const packet = {
    schemaVersion: 'prototype-builder.review-packet/v2',
    reviewEntry:{path:entryOutput, schemaVersion:'prototype-builder.review-entry/v3', authoringMode:'BOUND_AUTHORED_ANSWERS', nativeFileRead:true},
    status: 'UNSIGNED_REVIEW_PACKET', approval: 'NOT_ASSESSED',
    semanticReviewRequired: true, productionApproved: false,
    reviewSummary: buildReviewSummary({plan, draftReview:reviewDetails, reviewGuide:guide, source, authoringMode:'BOUND_AUTHORED_ANSWERS'}),
    source,
    artifacts: Object.fromEntries(Object.entries(inputs).map(([name, input]) => [name, input.artifact])),
    plan, draftReview: reviewDetails, reviewGuide: guide, catalog, recommendation, inputManifest,
    deduplication: [{omitted: 'draftReview.plan', identicalValueAt: 'plan', comparison: 'JSON_DEEP_STRICT_EQUAL'}],
    limits: [
      'Read the current requirement, complete plan, source mappings, pending issues and capabilities; make an independent semantic review.',
      'Only the exactly equal embedded draft plan is omitted. All other artifact fields, including unknown fields and diagnostics, remain present.',
      'This packet is not a plan, approval, production contract or operation-acceptance result; it does not clear pending issues or declare FULL.',
      'After any source, plan or runtime change, regenerate guidance and review current materials. No prior review or timing is reused.'
    ]
  };
  for (const input of Object.values(inputs)) {
    if (digest(fs.readFileSync(input.artifact.path)) !== input.artifact.sha256) throw Error('Review packet input changed during collection');
  }
  fs.mkdirSync(path.dirname(output), {recursive: true});
  fs.writeFileSync(output, JSON.stringify(packet, null, 2) + '\n', {flag: 'wx'});
  const packetArtifact = read(output).artifact;
  const entry = buildReviewEntry({packet, packetArtifact});
  fs.mkdirSync(path.dirname(entryOutput), {recursive:true});
  const formatted = serializeReviewEntry(entry);
  fs.writeFileSync(entryOutput, formatted.text, {flag:'wx'});
  return {...packetArtifact, status: packet.status, requiresAgentReview: true,
    reviewEntry:{...read(entryOutput).artifact, status:entry.status, productionApproved:false, reading:formatted.reading}};
}
