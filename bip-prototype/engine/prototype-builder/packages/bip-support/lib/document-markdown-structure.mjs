import crypto from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {documentDefinitionSource} from './document-field-semantics.mjs';
import {documentMarkdownFieldTables} from './document-markdown-fields.mjs';

const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const results=new WeakSet();
const freeze=value=>{if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;};
const unsafe=/历史|旧版|旧方案|此前|曾经|引用|摘录|参考(?:材料|方案)|假设|假如|如果|仅当|除非/u;
const documentTemplates=new Set(['StandardListTinperTemplate','ApiSupportPublish','DetailPageTinperTemplate','DetailPageTinperTemplateEdit','DetailPageFlowTinperTemplate','DetailPageLayoutSwitchTinperTemplate']);

function currentHeadings(text){
 const allowed=new Set(),ancestors=[];let comment=false,previous='';
 for(const [index,line] of text.split(/\r\n|\n|\r/u).entries()){
  const open=line.indexOf('<!--'),close=line.lastIndexOf('-->');
  const commented=comment||open>=0;
  if(commented)comment=close<Math.max(open,0);
  if(commented)continue;
  const heading=/^[ \t]{0,3}(#{1,6})[ \t]+(.+?)\s*$/u.exec(line);
  if(heading){
   const depth=heading[1].length;
   while(ancestors.length&&ancestors.at(-1).depth>=depth)ancestors.pop();
   ancestors.push({depth,title:heading[2]});
   if(!ancestors.some(item=>unsafe.test(item.title))&&!/^>\s*|^(?:历史|旧版|此前|引用|摘录|假设|如果|假如|若|(?:当|在).{0,80}时(?:[，,:：]|$)|(?:本段|本节|以下|下面|这里).{0,40}(?:历史|旧版|旧方案|假设|示例|引用|仅供参考))/u.test(previous))allowed.add(index+1);
  }
  if(line.trim())previous=line.trim();
 }
 return allowed;
}
function surfaces(page){
 const config=page.config||{},answer=[];
 if(['StandardListTinperTemplate','ApiSupportPublish'].includes(page.template)){
  answer.push({scope:'header',key:'main-table',prefix:'',fields:config.tables?.['main-table']?.columns||[]});
 }else answer.push({scope:'header',key:'header',prefix:'',fields:(config.groups||[]).flatMap(group=>group.fields||[])});
 for(const tab of config.tabs||[]){
  if(tab.relatedRecords)continue;
  const key='detail-'+tab.key,table=config.tables?.[key];
  if(table)answer.push({scope:'detail',key,prefix:key+'.',fields:table.columns||[]});
 }
 return answer;
}

/** Mechanical ownership of formatting only. Every source row must already be
 * present on one current real surface with its unchanged parser provenance.
 * A completed agent review is still required, but formatting is proved by that
 * current field projection, not by a second literal heading/control quotation.
 * This never reviews a row's business semantics or removes a row/body from STRICT. */
export function verifyDocumentFieldTableStructure({source,contract,instance}={}){
 if(typeof source!=='string')throw Error('Markdown field structure requires the complete original source');
 const report={schemaVersion:'prototype-builder.markdown-field-structure/v1',sourceSha256:sha(source),tables:[],lines:[],bodyCoverage:'UNCHANGED',semanticApproval:'NOT_ASSESSED'};
 const review=contract?.semanticReview;
 const ready=contract?.terminal==='pc'&&instance?.terminal==='pc'
  &&review?.status==='complete'&&review.method==='agent'&&typeof review.reviewer==='string'&&review.reviewer.trim()
  &&Array.isArray(review.unresolved)&&!review.unresolved.length
  &&Array.isArray(instance.pages)&&Array.isArray(contract.pages)&&instance.pages.length===contract.pages.length
  &&new Set(instance.pages.map(page=>page.key)).size===instance.pages.length
  &&new Set(contract.pages.map(page=>page.key)).size===contract.pages.length
  &&instance.pages.every(page=>isDeepStrictEqual(contract.pages.find(item=>item.key===page.key)?.definition,page));
 if(ready){
  const definitions=documentDefinitionSource(source),allowed=currentHeadings(definitions);
  const {tables,sectionHeadings}=documentMarkdownFieldTables(definitions);
  for(const table of tables){
   if(!allowed.has(table.heading.line))continue;
   const structural=[['heading',table.heading],['column-header',table.header],['separator',table.separator]];
   if(structural.some(([,line])=>source.slice(line.start,line.end)!==line.text))continue;
   const consumers=[];
   for(const page of instance.pages){
    if(!documentTemplates.has(page.template))continue;
    for(const surface of surfaces(page)){
     if(surface.scope!==table.scope)continue;
     const mapped=table.rows.map(row=>surface.fields.map((field,index)=>({field,index})).filter(({field})=>
      field.label===row.label&&isDeepStrictEqual(field.source,row.source)
      &&source.slice(row.source.start,row.source.end)===row.sourceQuote));
     if(mapped.some(matches=>matches.length!==1))continue;
     const targets=mapped.map(matches=>matches[0]);
     if(targets.some((target,index)=>index&&target.index<=targets[index-1].index))continue;
     const controls=targets.map(({field})=>'field:'+page.key+'.'+surface.prefix+field.key);
     if(new Set(controls).size!==controls.length)continue;
     const findings=(review.findings||[]).filter(finding=>finding.status==='resolved'
      &&finding.sourceQuote===table.heading.text&&finding.resolution?.sourceQuote===table.heading.text
      &&typeof finding.resolution.decision==='string'&&finding.resolution.decision.trim()
      &&Array.isArray(finding.deliveredBy)&&controls.every(control=>finding.deliveredBy.includes(control)));
     // The actual unique row-to-control projection above owns formatting.
     // Matching authored findings remain audit context; they are not another
     // required quotation of metadata already proved by the current fields.
     consumers.push({page:page.key,surface:surface.key,controls,method:'current-field-projection',reviewFindings:findings.map(finding=>finding.id),
      rows:table.rows.map((row,index)=>({control:controls[index],sourceQuote:row.sourceQuote,sourceSha256:sha(row.sourceQuote),source:structuredClone(row.source)}))});
    }
   }
   if(!consumers.length)continue;
   report.tables.push({scope:table.scope,headingLine:table.heading.line,consumers});
   report.lines.push(...structural.map(([role,line])=>({role,lineNumber:line.line,start:line.start,end:line.end,sourceQuote:line.text,lineSha256:sha(line.text)})));
  }
  if(report.tables.length){
   for(const line of sectionHeadings){
    if(!allowed.has(line.line)||source.slice(line.start,line.end)!==line.text)continue;
    const heading=line.text.trim();
    if(source.split(/\r\n|\n|\r/u).some(raw=>raw.includes(heading)&&raw.trim()!==heading))continue;
    report.lines.push({role:'section-heading',lineNumber:line.line,start:line.start,end:line.end,sourceQuote:line.text,lineSha256:sha(line.text)});
   }
  }
 }
 freeze(report);results.add(report);return report;
}

/** Repeated identical titles/headers cannot borrow ownership from another table.
 * Every exact complete-line occurrence must belong to this fresh proof. */
export function ownsDocumentFieldTableStructure({source,sentence,verification}={}){
 if(verification==null)return false;
 if(!results.has(verification)||verification.sourceSha256!==sha(source))throw Error('Markdown field structure requires a fresh proof for the same complete source');
 if(typeof sentence!=='string'||!sentence.trim())return false;
 const owned=new Set(verification.lines.map(line=>line.lineNumber));
 let found=false;
 for(const [index,line] of source.split(/\r\n|\n|\r/u).entries()){
  if(line.trim()!==sentence)continue;
  found=true;if(!owned.has(index+1))return false;
 }
 return found;
}
