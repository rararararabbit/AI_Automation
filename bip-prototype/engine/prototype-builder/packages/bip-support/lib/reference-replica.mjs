import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {parseRequirementInputs} from '../office-input/index.mjs';
import {measureStaticHtml,observeScreenshot} from './reference-replica-observe.mjs';
import {renderReviewedTable} from './reference-replica-table.mjs';

const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const actions = ['filter', 'open', 'cancel', 'save', 'required', 'refilter'];
const reviewKeys = ['profile','reviewer','source','uncovered','evidence','labels','columns','rows','fields','options','layout'];
const text = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 500;
const unique = items => new Set(items).size === items.length;
const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
function requireValue(ok, message) { if (!ok) throw Error('REFERENCE_REPLICA: '+message); }

async function localFile(name, limit) {
  const stat = await fs.lstat(name);
  requireValue(stat.isFile() && stat.size > 0 && stat.size <= limit, 'expected a bounded local regular file: '+name);
  return fs.readFile(name);
}

// Consume the document parser's inert HTML table projection; never render the input.
async function readVisibleTable(reference, sha256) {
  const parsed=await parseRequirementInputs({inputs:[reference]});
  const doc=parsed.documents[0];
  requireValue(parsed.status==='EXTRACTED' && doc?.documentSha256===sha256, 'HTML extraction failed or source changed during inspection');
  const extracted=doc.extractions.filter(item=>item.source.table);
  requireValue(extracted.length>1 && extracted.every(item=>item.source.table===1), 'one populated rectangular table required');
  const cells=extracted.map(item=>{
    const line=item.raw.split('\n')[0];
    requireValue(line.startsWith('| ') && line.endsWith(' |'), 'unsupported HTML row projection');
    return line.slice(2,-2).split(' | ').map(cell=>cell.replaceAll('\\|','|'));
  });
  const title=doc.extractions.find(item=>item.raw.startsWith('# '))?.raw.slice(2);
  const [heading,...body]=cells, edit=body[0].at(-1);
  requireValue(title && body.every(row=>row.at(-1)===edit), 'expected a page heading and one consistent row action');
  return {title,operation:heading.at(-1),edit,columns:heading.slice(0,-1),rows:body.map(row=>row.slice(0,-1)),
    evidenceIds:extracted.map(item=>item.evidenceId)};
}

// Input files are data only. Neither path starts a browser or imports reference code.
export async function inspectReplicaSource(reference, interactions, {observe=true,viewport:requestedViewport}={}) {
  const bytes = await localFile(reference, 16_000_000);
  const ext = path.extname(reference).toLowerCase();
  let kind, viewport=null, evidence;
  if (ext === '.png') {
    requireValue(bytes.length >= 33 && bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))
      && bytes.readUInt32BE(8)===13 && bytes.toString('ascii',12,16)==='IHDR','invalid PNG header');
    viewport = [bytes.readUInt32BE(16),bytes.readUInt32BE(20)];
    requireValue(viewport.every(v=>integer(v,1,16384)), 'invalid PNG dimensions');
    requireValue(interactions, 'provide explicit interaction instructions for a screenshot');
    requireValue(viewport[0]*viewport[1]<=16_000_000,'screenshot exceeds pixel budget');
    evidence = await localFile(interactions, 1_000_000);
    kind='screenshot';
  } else {
    requireValue(['.html','.htm'].includes(ext), 'expected local reference HTML or PNG with instructions');
    evidence=bytes;
    kind='html';
  }
  const evidenceText=new TextDecoder('utf-8',{fatal:true}).decode(evidence);
  const binding={kind,sha256:hash(bytes),evidenceSha256:hash(evidence),viewport};
  let table=null;
  if(kind==='html'){
    if(interactions)binding.requestSha256=hash(await localFile(interactions,1_000_000));
    table=await readVisibleTable(reference,binding.sha256);
    if(observe)Object.assign(table,await measureStaticHtml(evidenceText,requestedViewport));
  }else if(observe){
    table=await observeScreenshot(bytes,evidenceText);
  }
  return {binding,evidenceText,table};
}

function validateReview(review, source) {
  requireValue(Object.keys(review).every(key=>reviewKeys.includes(key)), 'unrecognized review keys; record unsupported behavior in uncovered');
  requireValue(review.evidence && Object.keys(review.evidence).every(k=>actions.includes(k)), 'unsupported action evidence');
  requireValue(review.profile==='local-filter-edit-table/v1' && text(review.reviewer), 'reviewed table profile and reviewer required');
  const binding=review.source;
  requireValue(binding && binding.kind===source.binding.kind && binding.sha256===source.binding.sha256
    && binding.evidenceSha256===source.binding.evidenceSha256,'source or interaction evidence differs from reviewed bytes');
  requireValue(Array.isArray(review.uncovered) && review.uncovered.every(text), 'declare uncovered behaviors');
  for (const action of actions) {
    const quote=review.evidence?.[action];
    requireValue(text(quote) && source.evidenceText.includes(quote), 'missing source evidence for '+action);
  }
  const {labels,columns,rows,fields,options,layout} = review;
  requireValue(labels && ['title','all','dialog','edit','cancel','save','operation'].every(key=>text(labels[key])), 'missing visible label');
  requireValue(Array.isArray(columns) && integer(columns.length,3,16) && columns.every(text) && unique(columns), 'invalid column names');
  const indices=['identity','text','choice'].map(k=>fields?.[k]);
  requireValue(indices.every(i=>integer(i,0,columns.length-1)) && unique(indices), 'distinct key, editable text and choice columns required');
  requireValue(Array.isArray(options) && integer(options.length,1,100) && options.every(text) && unique([labels.all,...options]),'invalid filter choices');
  requireValue(Array.isArray(rows) && rows.length<=2000 && rows.every(row=>Array.isArray(row) && row.length===columns.length
    && row.every(v=>typeof v==='string' && v.length<=500) && text(row[fields.identity]) && options.includes(row[fields.choice]))
    && unique(rows.map(row=>row[fields.identity])), 'invalid initial rows, keys or choices');
  requireValue(layout && Array.isArray(layout.viewport) && layout.viewport.length===2 && layout.viewport.every(v=>integer(v,240,8192)), 'invalid reviewed viewport');
  if(source.binding.viewport)requireValue(layout.viewport.every((v,i)=>v===source.binding.viewport[i]),'viewport differs from screenshot');
  const bounds={width:[240,4096],top:[0,512],inset:[4,100],row:[24,160],head:[20,120],heading:[12,80]};
  for(const [key,[min,max]] of Object.entries(bounds))requireValue(integer(layout[key],min,max),'invalid layout '+key);
  for(const key of ['canvas','ink','accent','line','headFill','buttonFill'])requireValue(/^#[0-9a-f]{6}$/i.test(layout[key]),'invalid color '+key);
}

export async function buildReferenceReplica({reference,interactions,reviewFile,out}) {
  const reviewBytes=await localFile(reviewFile,2_000_000), semantics=JSON.parse(reviewBytes);
  const semanticKeys=['profile','reviewer','source','viewport','labels','fields','options','evidence','uncovered'];
  requireValue(semantics && Object.keys(semantics).every(k=>semanticKeys.includes(k)), 'review may supply semantics only; data, coordinates and layout come from the reference');
  if(semantics.viewport!==undefined)requireValue(Array.isArray(semantics.viewport) && semantics.viewport.length===2 && semantics.viewport.every(v=>integer(v,240,8192)),'invalid inspection viewport');
  const source=await inspectReplicaSource(reference,interactions,{viewport:semantics.viewport});
  const t=source.table;
  requireValue(semantics.source?.requestSha256===source.binding.requestSha256,'reference request drift');
  requireValue(semantics.labels && Object.keys(semantics.labels).every(k=>['dialog','cancel','save'].includes(k)),'visible main-page labels come from the source');
  requireValue(semantics.fields && Object.keys(semantics.fields).every(k=>['identity','text'].includes(k)),'expected semantic column names');
  const fields={identity:t.columns.indexOf(semantics.fields.identity),text:t.columns.indexOf(semantics.fields.text),choice:t.columns.indexOf(t.filter)};
  if(t.options)requireValue(!semantics.options,'HTML options come from the reference');
  else requireValue(Array.isArray(semantics.options) && semantics.options.every(v=>text(v)&&source.evidenceText.includes(v)), 'screenshot choices need explicit instruction evidence');
  const review={profile:semantics.profile,reviewer:semantics.reviewer,source:semantics.source,evidence:semantics.evidence,uncovered:semantics.uncovered,
    fields,options:t.options??semantics.options,labels:{...semantics.labels,title:t.title,all:t.all,operation:t.operation,edit:t.edit},
    rows:t.rows,columns:t.columns,layout:t.layout};
  validateReview(review,source);
  const html=renderReviewedTable(review);
  const receipt={version:1,status:'GENERATED_REPLAY_REQUIRED',profile:review.profile,source:source.binding,reviewSha256:hash(reviewBytes),
    htmlSha256:hash(html),tableEvidenceIds:source.table?.evidenceIds??[],renderer:'local-filter-edit-table/v1',reviewer:review.reviewer,uncovered:review.uncovered};
  await fs.mkdir(out);
  // The receipt is published last. An interrupted run has no success receipt.
  await fs.writeFile(path.join(out,'index.html'),html,{flag:'wx'});
  await fs.writeFile(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
  return receipt;
}
