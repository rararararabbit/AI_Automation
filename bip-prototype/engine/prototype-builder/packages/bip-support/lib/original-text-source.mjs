import {verifiedRequirementInput} from './requirement-input.mjs';

export const originalTextNeed=(ok,message)=>{if(!ok)throw Error('QUESTIONNAIRE_SOURCE_NEEDS_REVIEW: '+message);};
export function originalTextDocument(inputContext,source,documentSha256){
 const proof=verifiedRequirementInput(inputContext,source),matches=proof.parsedInput.documents.filter(row=>row.documentSha256===documentSha256);
 originalTextNeed(matches.length===1&&matches[0].kind==='text','binding must select one complete original text document');
 const document=matches[0],text=document.normalizedText,maps=proof.parsedInput.sourceMap.filter(row=>row.evidenceId!==null&&row.source.inputId===document.inputId);
 originalTextNeed(typeof text==='string'&&maps.length>0&&maps.every(row=>Number.isSafeInteger(row.source.start)&&Number.isSafeInteger(row.source.end)),'original text coordinates are unavailable');
 const bases=new Set(maps.map(row=>row.start-row.source.start));originalTextNeed(bases.size===1,'original text mapping is not contiguous');
 const start=[...bases][0],end=start+text.length;
 originalTextNeed(source.slice(start,end)===text&&maps.every(row=>row.end-row.source.end===start),'complete original text differs from its fresh source mapping');
 let at=start;const lines=text.split('\n').map((raw,index)=>{const text=raw.endsWith('\r')?raw.slice(0,-1):raw,row={text,start:at,end:at+text.length,lineNumber:index+1};at+=raw.length+1;return row;});
 return {document,text,start,end,lines,manifestSha256:proof.manifestSha256};
}
export function exactOriginalOccurrences(source,occurrences){
 for(const row of occurrences)originalTextNeed(Number.isSafeInteger(row.start)&&Number.isSafeInteger(row.end)&&row.start>=0&&row.end>row.start&&source.slice(row.start,row.end)===row.sourceQuote,'proof needs exact current source occurrences');
}
export function occurrenceSpans(row,spans,source){
 const overlaps=spans.filter(span=>span.start<row.end&&span.end>row.start).sort((a,b)=>a.start-b.start);
 if(!overlaps.length)return null;
 let cursor=row.start,remainder='';
 for(const span of overlaps){if(span.start>cursor)remainder+=source.slice(cursor,Math.min(span.start,row.end));cursor=Math.max(cursor,Math.min(span.end,row.end));}
 if(cursor<row.end)remainder+=source.slice(cursor,row.end);
 return /^[\s{}\[\],:]*$/u.test(remainder)?overlaps:null;
}
export function assertCurrentPageScope(document,offset,instance){
 const heading=[...document.text.slice(0,offset-document.start).matchAll(/^#{1,6}\s*页面[：:]\s*([^\r\n]+)$/gmu)].at(-1);
 originalTextNeed(!heading||instance.pages.some(page=>page.title===heading[1].trim()),'question transcript belongs to another explicit business page');
}
