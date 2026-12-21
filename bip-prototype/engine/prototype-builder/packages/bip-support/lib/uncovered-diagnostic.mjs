import fs from 'node:fs/promises';
import path from 'node:path';
import {splitRequirementPieces} from './source-disposition.mjs';
// Requirement text is sensitive project material; retain only inside the current run.
// Diagnostic-only grouping: no change to attribution or the sentence list.
// Exact splitter parity is checked by tests; repeated fragments map to every matching line.
export function groupSourceLines(source, uncovered, maxChars=16384, maxLine=2048){
 if(typeof source!=="string"||!source)return {lines:[],omittedLines:0};
 const matches=new Map();uncovered.forEach((text,index)=>{const a=matches.get(text)||[];a.push(index);matches.set(text,a)});
 const lines=[];let used=0,omittedLines=0;
 source.split('\n').forEach((line,index)=>{if(!line.trim())return;const ids=new Set();
  const parts=/^\s*#/.test(line)?[line.trim()]:[line.trim(),...splitRequirementPieces(line)];
  for(const part of parts)for(const id of matches.get(part)||[])ids.add(id);
  if(!ids.size)return;if(line.length>maxLine||used+line.length>maxChars){omittedLines++;return;}
  lines.push({lineNumber:index+1,text:line,sentenceIndexes:[...ids].sort((a,b)=>a-b)});used+=line.length;
 });return {lines,omittedLines};
}
// A short terminal preview only locates original lines; it does not attest their meaning.
// Keep whole lines, never truncate one into a misleading quote. Byte cap includes the JSON wrapper.
export function uncoveredPreview(count,groups,maxBytes=3000){
 const label='未核销原文行预览（仅定位，不代表业务实现）：';const selected=[];
 const render=()=>label+JSON.stringify({uncoveredCount:count,shownLines:selected.length,omittedLines:groups.omittedLines+groups.lines.length-selected.length,lines:selected});
 for(const row of groups.lines){if(selected.length>=6)break;selected.push({lineNumber:row.lineNumber,text:row.text,uncoveredFragments:row.sentenceIndexes.length});if(Buffer.byteLength(render(),'utf8')>maxBytes)selected.pop();}
 return render();
}
export async function reportUncovered(error,{work,runId,retain,source,writeFile=fs.writeFile,emit=console.error}){
 if(!Array.isArray(error.uncoveredRequirementSentences))return;
 const groups=groupSourceLines(source,error.uncoveredRequirementSentences);
 const diagnostic=JSON.stringify({schemaVersion:'bip.uncovered-requirements/v1',runId,count:error.uncoveredRequirementSentences.length,sentences:error.uncoveredRequirementSentences,sourceLineGroups:groups},null,2);
 emit(uncoveredPreview(error.uncoveredRequirementSentences.length,groups));
 if(retain){const file=path.join(work,'uncovered-requirements.json');try{await writeFile(file,diagnostic,{mode:0o600,flag:'wx'});error.message+='\n完整未核销需求清单：'+file;}catch(writeError){error.message+='\n未能保存完整未核销清单：'+writeError.message+'；完整清单输出至标准错误。';emit(diagnostic);}}
 else {error.message+='\n不留档模式：完整未核销清单输出至标准错误，未写入诊断文件。';emit(diagnostic);}
}
