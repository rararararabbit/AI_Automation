import crypto from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {verifiedRequirementInput} from './requirement-input.mjs';
import {treeRecordIdentityField,validateTreeRecordIdentityDataset} from './tree-record-identity.mjs';
import {validateTitleSourceQuote} from './source-title-ownership.mjs';
import {verifyJsonUserReplyOwnership} from './json-user-reply-ownership.mjs';
import {verifyReferenceArtifactOwnership} from './reference-artifact-ownership.mjs';
import {verifyQuestionnaireSourceOwnership} from './questionnaire-source-ownership.mjs';
import {verifyReferenceAnswerOwnership} from './reference-answer-ownership.mjs';
import {verifyProvenancePolicyOwnership} from './source-provenance-policy.mjs';
import {verifyHostFrameSource} from './host-frame-source.mjs';

const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const need=(ok,message)=>{if(!ok)throw Error('INPUT_SOURCE_OWNERSHIP_NEEDS_REVIEW: '+message);};
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const shape=(value,keys,label)=>need(object(value)&&Object.keys(value).every(key=>keys.includes(key)),label+' has unsupported properties');
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/u.test(value);
const sourceKey=source=>JSON.stringify(['kind','documentSha256','part','paragraph','table','row','cell','cellSha256'].map(key=>source?.[key]??null));
const empty=()=>({indices:new Set(),sourceProvenance:[]});
const headings=new Set(['详细功能','业务说明','业务流程图','业务流程描述','功能实现','字段说明']);
const columnNames=new Set(['序号','字段编码','字段名称','字段名','字段','数据类型','字段类型','类型','是否必录','是否必填','必填','说明','规则','约束']);
const blockFor=(document,source)=>(document.wordStructure?.blocks||[]).find(block=>source.table?block.kind==='table'&&block.table===source.table:block.kind==='paragraph'&&block.paragraph===source.paragraph);

// Reuse the existing title-rule guard only as a predicate. This synthetic title
// grants no source authority; all ownership still uses freshly parsed Word spans.
function isStructuralHeadingText(text){
  const quote='# '+text;
  try{return validateTitleSourceQuote({source:quote,page:{key:'SourceHeading',title:text,titleSourceQuote:quote}})===quote;}
  catch{return false;}
}

function directAuthority(document,mapped,binding,source){
  need(document.kind==='text'&&mapped.evidenceId!==null,'scope authority must belong to original plain-text instructions');
  const localStart=mapped.source.start+binding.start-mapped.start;
  const localEnd=localStart+binding.sourceQuote.length,text=document.normalizedText;
  need(text.slice(localStart,localEnd)===binding.sourceQuote,'scope authority does not match original input coordinates');
  const before=text.slice(0,localStart),line=before.slice(before.lastIndexOf('\n')+1);
  need(!line.trim()||/[。！？!?]\s*$/u.test(line),'scope authority must be a direct complete statement');
  const after=text.slice(localEnd);
  need(!after||/^[。！？!?\s]/u.test(after),'scope authority is only a fragment of a larger statement');
  need(!/[<>]|\x60{3}|~~~/u.test(before+binding.sourceQuote),'quoted, fenced or markup scope directives require review');
  need(!/^(?: {4}| {0,3}\t)/u.test(line),'indented code cannot authorize document scope');
  const stack=[],pairs=new Map([['“','”'],['‘','’'],['「','」'],['『','』']]);
  for(let i=0;i<before.length;i++){
    const c=before[i];if(c==='\\'){i++;continue;}
    if(pairs.has(c))stack.push(pairs.get(c));
    else if(['”','’','」','』'].includes(c)){need(stack.at(-1)===c,'scope prefix has an unmatched quotation');stack.pop();}
    else if(['"',"'",'`'].includes(c)){if(stack.at(-1)===c)stack.pop();else stack.push(c);}
  }
  need(stack.length===0,'scope directive occurs inside a quotation');
  need(!/(?:^|\n)[ \t]*(?:#{1,6}[ \t]*)?(?:历史(?:记录|说明|方案)?|旧版(?:本|方案)?|此前|原方案|示例(?:说明)?|例如|引用)[：:\s]|(?:^|\n)[ \t]*(?:历史记录|历史|旧版|示例|引用)[ \t]*$/u.test(before),'historical or example context cannot authorize document scope');
  need(!/(?:上一(?:版|轮)|旧(?:要求|需求|版本)|被否定|已作废|历史(?:要求|需求)|此前(?:要求|需求))/u.test(before),'historical or superseded scope directives require review');
  const previous=before.trimEnd().split(/\r?\n/u).at(-1)||'';
  need(!/[:：]\s*$/u.test(previous)&&!/(?:若|如果|假如|引用|示例|历史|旧版)[^。！？!?]*$/u.test(line),'conditional or historical scope directives require review');
  const match=/^文档中的总体项目介绍作为背景[，,]具体交付范围以“([^”\r\n]+)”为准[。]?$/u.exec(binding.sourceQuote);
  need(match,'scope requires the supported explicit background and section-selection statement');
  const path=match[1].split('—');
  need(path.length>=2&&path.length<=6&&path.every(text=>text.trim()===text&&text.length>0&&text.length<=80),'scope path must name a precise heading chain');
  return path;
}

function resolveScope(binding,parsed,source){
  if(binding==null)return null;
  shape(binding,['documentSha256','section','authority'],'documentScope');
  need(hex(binding.documentSha256),'documentScope requires its original DOCX SHA');
  shape(binding.section,['paragraph','path'],'documentScope.section');
  need(Number.isSafeInteger(binding.section.paragraph)&&binding.section.paragraph>0&&Array.isArray(binding.section.path),'documentScope requires a real heading locator');
  shape(binding.authority,['documentSha256','start','end','sourceQuote'],'documentScope.authority');
  const authority=binding.authority;
  need(hex(authority.documentSha256)&&Number.isSafeInteger(authority.start)&&Number.isSafeInteger(authority.end)&&authority.start>=0&&authority.end>authority.start&&
    typeof authority.sourceQuote==='string'&&source.slice(authority.start,authority.end)===authority.sourceQuote,'scope authority must bind exact complete-source UTF-16 coordinates');
  const documents=parsed.documents.filter(document=>document.documentSha256===binding.documentSha256&&document.kind==='docx');
  need(documents.length===1,'scope must identify one original Word document');
  const document=documents[0],structure=document.wordStructure;
  need(structure?.version===1&&Array.isArray(structure.headings)&&Array.isArray(structure.blocks),'scope requires freshly parsed Word heading structure');
  const origins=parsed.documents.filter(doc=>doc.documentSha256===authority.documentSha256);
  const mapped=parsed.sourceMap.filter(row=>row.source.documentSha256===authority.documentSha256&&row.evidenceId!==null&&row.start<=authority.start&&row.end>=authority.end);
  need(origins.length===1&&mapped.length===1,'scope authority must bind one original instruction occurrence');
  const path=directAuthority(origins[0],mapped[0],authority,source);
  need(isDeepStrictEqual(path,binding.section.path),'scope declaration differs from the original user-selected section path');
  const byParagraph=new Map(structure.headings.map(item=>[item.paragraph,item]));
  const matches=structure.headings.filter(item=>{
    const block=blockFor(document,{paragraph:item.paragraph});
    const actual=block?.section.map(paragraph=>byParagraph.get(paragraph)?.text);
    return actual&&isDeepStrictEqual(actual.slice(-path.length),path);
  });
  need(matches.length===1&&matches[0].paragraph===binding.section.paragraph,'selected heading path is absent, ambiguous or points at another paragraph');
  const selected=matches[0],block=blockFor(document,{paragraph:selected.paragraph});
  // Direct body content of the requested ancestor headings may apply to the
  // selected section. Retain those obligations instead of silently scoping them out.
  const sharedAncestorParagraphs=block.section.slice(-path.length,-1);
  return {document,selected,ancestors:block.section,sharedAncestorParagraphs,authority,path};
}

function actualFields(instance,page){
  const config=page.config||{},list=['StandardListTinperTemplate','ApiSupportPublish'].includes(page.template);
  const fields=list?config.tables?.['main-table']?.columns||[]:(config.groups||[]).flatMap(group=>group.fields||[]);
  const identity=treeRecordIdentityField(page,instance.datasets?.[page.dataset]);
  if(identity)return [...fields,identity];
  return fields;
}
function tableMetadata(document,table,parsed,instance){
  if(table.scope?.section!=='header')return null;
  const headers=table.rows.filter(row=>row.some(cell=>['字段名称','字段名','字段'].includes(cell.text.trim()))&&row.filter(cell=>cell.text.trim()).every(cell=>columnNames.has(cell.text.trim())));
  if(headers.length!==1)return null;
  const header=headers[0],name=header.find(cell=>['字段名称','字段名','字段'].includes(cell.text.trim()));
  const metadata=[],rows=[];
  for(const row of table.rows){
    if(row===header)continue;
    const texts=row.filter(cell=>cell.text.trim());
    if(!texts.length)continue;
    if(row.some(cell=>cell.gridSpan>1)&&texts.every(cell=>/^(?:表头|主表|表名)\s*[：:]\s*[^。；;\n]*$/u.test(cell.text.trim()))){metadata.push(...texts);continue;}
    const label=row.find(cell=>cell.logicalColumn===name.logicalColumn);
    if(!label?.text.trim()||label.inherited)return null;
    const definitions=parsed.fields.filter(field=>field.name===label.text.trim()&&(field.properties?.name?.sources||field.sources||[]).some(item=>sourceKey(item.source)===sourceKey(label.source)));
    if(definitions.length!==1)return null;
    rows.push({label,definition:definitions[0]});
  }
  if(!rows.length)return null;
  const consumers=[];
  for(const page of instance.pages||[]){
    const fields=actualFields(instance,page);
    const mapped=rows.map(row=>fields.filter(field=>field.label===row.label.text.trim()&&sourceKey(field.source)===sourceKey(row.label.source)));
    if(mapped.some(matches=>matches.length!==1))continue;
    const keys=mapped.map(matches=>matches[0].key);
    if(new Set(keys).size!==keys.length)continue;
    const model=instance.businessObjects?.[page.dataset],entityNames=new Set([page.title,model?.name,page.config?.treeRecord?.entityLabel].filter(Boolean));
    if(metadata.some(cell=>{
      const text=cell.text.trim(),name=/^(?:表头|主表)\s*[：:]\s*(.*)$/u.exec(text),tableName=/^表名\s*[：:]\s*(.*)$/u.exec(text);
      return name&&name[1]&&!entityNames.has(name[1])||tableName&&tableName[1]&&tableName[1]!==model?.tableCode;
    }))continue;
    consumers.push({page:page.key,fields:keys});
  }
  return consumers.length?{header,metadata,consumers}:null;
}

/** Fresh input proof supplies only exact formatting and explicitly scoped-out
 * occurrences. Field/action/SQL/reference/enum bodies remain ordinary obligations. */
export function verifyInputSourceOwnership({source,inputContext,occurrences=[],contract,instance}={}){
  const bindings=contract?.requirementCoverage?.sourceBindings;
  if(bindings!=null)shape(bindings,['documentScope','workflowObligations','userReplies','referenceArtifacts','questionnaires','referenceAnswers','provenancePolicies','hostFrame'],'sourceBindings');
  if(!inputContext){need(bindings?.documentScope==null&&bindings?.userReplies==null&&bindings?.referenceArtifacts==null&&bindings?.questionnaires==null&&bindings?.referenceAnswers==null&&bindings?.provenancePolicies==null&&bindings?.hostFrame==null,'source bindings require fresh original input replay');return empty();}
  const {parsedInput:parsed,manifestSha256}=verifiedRequirementInput(inputContext,source);
  for(const row of occurrences)need(Number.isSafeInteger(row.start)&&Number.isSafeInteger(row.end)&&row.start>=0&&row.end>row.start&&source.slice(row.start,row.end)===row.sourceQuote,'source ownership requires exact current source occurrences');
  const scope=resolveScope(bindings?.documentScope,parsed,source);
  const ready=contract?.terminal==='pc'&&instance?.terminal==='pc'&&contract.semanticReview?.status==='complete'&&contract.semanticReview.method==='agent'&&
    typeof contract.semanticReview.reviewer==='string'&&contract.semanticReview.reviewer.trim()&&!contract.semanticReview.unresolved?.length&&
    Array.isArray(instance.pages)&&Array.isArray(contract.pages)&&instance.pages.length===contract.pages.length&&
    instance.pages.every(page=>isDeepStrictEqual(contract.pages.find(item=>item.key===page.key)?.definition,page));
  const structuralSpans=[],tableReports=[];
  if(ready)for(const name of Object.keys(instance.datasets||{}))validateTreeRecordIdentityDataset(instance,name);
  if(ready)for(const document of parsed.documents.filter(doc=>doc.kind==='docx')){
    const structure=document.wordStructure;
    if(structure?.version!==1)continue;
    for(const table of document.tables){
      const proof=tableMetadata(document,table,parsed,instance);
      if(!proof)continue;
      const cells=new Set([...proof.header,...proof.metadata].map(cell=>cell.evidenceId));
      structuralSpans.push(...parsed.sourceMap.filter(row=>row.source.documentSha256===document.documentSha256&&
        (cells.has(row.evidenceId)||row.evidenceId===null&&row.source.table===table.source.table&&source.slice(row.start,row.end)==='\n【第'+table.source.table+'表】\n'))
        .map(row=>({...row,role:row.evidenceId===null?'table-marker':'field-table-metadata'})));
      tableReports.push({documentSha256:document.documentSha256,table:table.source.table,consumers:proof.consumers});
    }
    for(const heading of structure.headings){
      const selected=scope?.document.documentSha256===document.documentSha256&&scope.ancestors.includes(heading.paragraph);
      if((!headings.has(heading.text)&&!selected)||!isStructuralHeadingText(heading.text))continue;
      if(heading.text==='字段说明'&&!tableReports.some(row=>row.documentSha256===document.documentSha256&&blockFor(document,{table:row.table})?.section.includes(heading.paragraph)))continue;
      structuralSpans.push(...parsed.sourceMap.filter(row=>row.evidenceId===heading.evidenceId).map(row=>({...row,role:'word-heading'})));
    }
  }
  const result=empty(),sourceSha256=sha(source);
  for(const [index,row] of occurrences.entries()){
    const mapped=parsed.sourceMap.filter(span=>span.start<=row.start&&span.end>=row.end);
    let classification,rule,locator;
    if(scope&&row.start>=scope.authority.start&&row.end<=scope.authority.end){classification='SOURCE_SCOPE';rule='verified-explicit-section-selection/v1';}
    const current=mapped.find(span=>span.source.documentSha256===scope?.document.documentSha256);
    if(!classification&&current){
      const block=blockFor(scope.document,current.source);
      const sharedAncestorBody=scope.sharedAncestorParagraphs.includes(block?.section?.at(-1))&&!scope.ancestors.includes(block?.paragraph);
      if(block&&!block.section.includes(scope.selected.paragraph)&&!scope.ancestors.includes(block.paragraph)&&!sharedAncestorBody){
        classification='OUTSIDE_AUTHORIZED_SECTION';rule='verified-word-section-complement/v1';locator=current.source;
      }
    }
    if(!classification){
      const metadata=structuralSpans.find(span=>row.start>=span.start&&row.end<=span.end);
      if(metadata){classification='SOURCE_STRUCTURE';rule=metadata.role;locator=metadata.source;}
    }
    if(!classification)continue;
    result.indices.add(index);
    result.sourceProvenance.push({classification,rule,sourceSha256,manifestSha256,...row,...(locator?{source:locator}:{}),
      ...(scope?{scope:{documentSha256:scope.document.documentSha256,paragraph:scope.selected.paragraph,path:scope.path,authority:scope.authority}}:{})});
  }
  if(scope)result.documentScope={status:'VERIFIED',documentSha256:scope.document.documentSha256,paragraph:scope.selected.paragraph,path:scope.path,authority:scope.authority,
    selectedBlocks:scope.document.wordStructure.blocks.filter(block=>block.section.includes(scope.selected.paragraph)),
    sharedAncestorBlocks:scope.document.wordStructure.blocks.filter(block=>scope.sharedAncestorParagraphs.includes(block.section.at(-1))&&!scope.ancestors.includes(block.paragraph)),
    bodyCoverage:'SELECTED_SECTION_REMAINS_REQUIRED'};
  if(structuralSpans.length)result.wordStructure={status:'VERIFIED',tables:tableReports,bodyCoverage:'UNCHANGED',semanticApproval:'NOT_ASSESSED'};
  const replies=verifyJsonUserReplyOwnership({source,inputContext,bindings:bindings?.userReplies,occurrences,contract,instance});
  for(const index of replies.indices)result.indices.add(index);
  result.sourceProvenance.push(...replies.sourceProvenance);
  const references=verifyReferenceArtifactOwnership({source,inputContext,bindings:bindings?.referenceArtifacts,occurrences,contract,instance});
  for(const index of references.indices)result.indices.add(index);
  result.sourceProvenance.push(...references.sourceProvenance);
  if(references.fieldProofs.length)result.referenceArtifacts={status:'VERIFIED',fields:references.fieldProofs,scope:'REFERENCE_DEFINITION_PROJECTION_ONLY'};
  const questionnaires=verifyQuestionnaireSourceOwnership({source,inputContext,bindings:bindings?.questionnaires,occurrences,contract,instance});
  for(const index of questionnaires.indices)result.indices.add(index);
  result.sourceProvenance.push(...questionnaires.sourceProvenance);
  const answers=verifyReferenceAnswerOwnership({source,inputContext,bindings:bindings?.referenceAnswers,occurrences,contract,instance});
  for(const index of answers.indices)result.indices.add(index);
  result.sourceProvenance.push(...answers.sourceProvenance);
  if(answers.answerProofs.length)result.referenceAnswers={status:'VERIFIED',answers:answers.answerProofs,sourceAuthentication:'UNVERIFIED'};
  const policies=verifyProvenancePolicyOwnership({source,inputContext,bindings:bindings?.provenancePolicies,occurrences,contract,instance});
  for(const index of policies.indices)result.indices.add(index);
  result.sourceProvenance.push(...policies.sourceProvenance);
  if(bindings?.hostFrame!==undefined){
   const host=verifyHostFrameSource({source,inputContext,binding:bindings.hostFrame,occurrences,contract,instance});
   for(const index of host.indices)result.indices.add(index);
   result.sourceProvenance.push(...host.sourceProvenance);
   result.hostFrame={targetHost:host.targetHost,previousFrame:host.previousFrame,currentFrame:host.currentFrame,superseded:host.superseded,sourceAuthentication:'UNVERIFIED',runtimeHostIdentity:'NOT_ASSERTED'};
  }
  return result;
}

/** Unsigned convenience only. The returned declaration must be reviewed and
 * reverified from frozen bytes when applied or sealed. Ambiguity yields no guess. */
export function suggestDocumentScope({source,inputContext}={}){
  if(!inputContext)return null;
  const {parsedInput:parsed}=verifiedRequirementInput(inputContext,source),candidates=[];
  const quotes=/文档中的总体项目介绍作为背景[，,]具体交付范围以“[^”\r\n]+”为准[。]?/gu;
  for(const match of source.matchAll(quotes)){
    const start=match.index,end=start+match[0].length;
    const maps=parsed.sourceMap.filter(row=>row.evidenceId!==null&&row.source.kind==='text'&&row.start<=start&&row.end>=end);
    if(maps.length!==1)continue;
    const path=/“([^”]+)”/u.exec(match[0])[1].split('—');
    for(const document of parsed.documents.filter(doc=>doc.kind==='docx')){
      for(const heading of document.wordStructure?.headings||[]){
        const binding={documentSha256:document.documentSha256,section:{paragraph:heading.paragraph,path},
          authority:{documentSha256:maps[0].source.documentSha256,start,end,sourceQuote:match[0]}};
        try{resolveScope(binding,parsed,source);candidates.push(binding);}catch{}
      }
    }
  }
  verifiedRequirementInput(inputContext,source);
  return candidates.length===1?candidates[0]:null;
}
