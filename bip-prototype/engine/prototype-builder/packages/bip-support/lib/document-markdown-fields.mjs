// Only explicitly headed field tables enter planning; arbitrary data tables do not.
// Offsets refer to the unchanged input, including CRLF and original option JSON.
function cells(line){
 const boundaries=[];let last=0;
 for(let i=0;i<line.text.length;i++){
  if(line.text[i]!=='|')continue;
  let backslashes=0;for(let j=i-1;j>=0&&line.text[j]==='\\';j--)backslashes++;
  if(backslashes%2)continue;
  boundaries.push([last,i]);last=i+1;
 }
 if(!boundaries.length)return null;
 boundaries.push([last,line.text.length]);
 if(!line.text.slice(...boundaries[0]).trim())boundaries.shift();
 if(boundaries.length&&!line.text.slice(...boundaries.at(-1)).trim())boundaries.pop();
 return boundaries.map(([start,end])=>{
  const cell=line.text.slice(start,end),raw=cell.trim(),at=start+cell.indexOf(raw);
  return {raw,start:line.start+at,end:line.start+at+raw.length};
 });
}
const names=new Map([
 ['字段名','name'],['字段名称','name'],['名称','name'],
 ['类型','type'],['字段类型','type'],
 ['选项','options'],['候选','options'],['选项JSON','options'],['选项 JSON','options'],
 ['说明','description'],['备注','description'],['描述','description']
]);
export const markdownCellValue=cell=>{
 const raw=cell?.raw??'',code=/^(\x60+)([\s\S]*)\1$/u.exec(raw);
 return (code?code[2]:raw).replace(/\\\|/gu,'|');
};
export function documentMarkdownFieldTables(text){
 const sourceLines=[];let start=0;
 for(const raw of text.split(/(\r\n|\n|\r)/u)){
  if(/^(?:\r\n|\n|\r)$/u.test(raw)){start+=raw.length;continue;}
  sourceLines.push({text:raw,start,end:start+raw.length,line:sourceLines.length+1});start+=raw.length;
 }
 // A label describes the following section; its body keeps its own source occurrences.
 const sectionHeadings=sourceLines.filter((line,index)=>{
  if(!/^ {0,3}#{2,6}[ \t]+(?:页面范围|使用场景|演示数据和交付)[ \t]*$/u.test(line.text))return false;
  const next=sourceLines.slice(index+1).find(item=>item.text.trim());
  return next&&!/^\s*(?:#|>|<!--)/u.test(next.text);
 });
 const blocks=[],rows=[],tables=[];
 for(let i=0;i<sourceLines.length;i++){
  const heading=sourceLines[i],match=/^[ \t]{0,3}#{1,6}[ \t]+(表头|表体)(?:字段)?[ \t]*(?:#+[ \t]*)?$/u.exec(heading.text);
  if(!match)continue;
  let at=i+1;while(at<sourceLines.length&&!sourceLines[at].text.trim())at++;
  const header=cells(sourceLines[at]||{text:'',start:0});
  if(!header)continue;
  let end=at+1;while(end<sourceLines.length&&sourceLines[end].text.trim()&&cells(sourceLines[end]))end++;
  // Mask even malformed tables from the prose-list parser. A delimiter/header
  // or unparsed row must never become a synthetic business field.
  blocks.push({start:heading.start,end:sourceLines[end-1].end});
  const separator=cells(sourceLines[at+1]||{text:'',start:0}),keys=header.map(cell=>names.get(markdownCellValue(cell)));
  if(!separator||separator.length!==header.length||!separator.every(cell=>/^:?-{3,}:?$/u.test(cell.raw))||
     keys.filter(key=>key==='name').length!==1||keys.filter(Boolean).length!==new Set(keys.filter(Boolean)).size)continue;
  const data=sourceLines.slice(at+2,end).map(line=>({line,values:cells(line)}));
  if(data.some(row=>row.values.length!==header.length))continue;
  const tableRows=[];
  for(const {line,values} of data){
   const columns=Object.fromEntries(keys.flatMap((key,index)=>key?[[key,values[index]]]:[]));
   if(!columns.name.raw)continue;
   tableRows.push({scope:match[1]==='表头'?'header':'detail',label:markdownCellValue(columns.name),
    sourceQuote:line.text,source:{kind:'markdown-field-table',start:line.start,end:line.end,line:line.line,
     heading:{line:heading.line,start:heading.start,end:heading.end,text:heading.text},
     columns:header.map(cell=>cell.raw),cells:columns}});
  }
  rows.push(...tableRows);
  // Structural ownership is narrower than parsing: every column and row must be
  // a recognized field cell. Unknown/business column labels remain STRICT source.
  if(tableRows.length&&tableRows.length===data.length&&keys.every(Boolean))tables.push({
   scope:match[1]==='表头'?'header':'detail',heading,header:sourceLines[at],separator:sourceLines[at+1],rows:tableRows});
  i=end-1;
 }
 let cursor=0;const masked=[];
 for(const block of blocks){masked.push(text.slice(cursor,block.start),text.slice(block.start,block.end).replace(/[^\r\n]/gu,' '));cursor=block.end;}
 masked.push(text.slice(cursor));
 return {rows,blocks,tables,sectionHeadings,definitions:masked.join('')};
}
