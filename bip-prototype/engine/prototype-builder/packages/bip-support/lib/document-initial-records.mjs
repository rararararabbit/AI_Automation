// Import only an explicitly declared set of numbered business documents. Nothing
// is published from a partially understood block (including its candidate lists).
import {createHash} from 'node:crypto';
import {flattenDocumentOptions} from './document-field-semantics.mjs';

const countToken='[0-9一二两三四五六七八九十]+';
const heading=new RegExp('(?:^|[。；;])\\s*((?:初始|初始演示|初始示例)('+countToken+')?(?:张|条|笔|份|个)?(?:业务)?(?:单据|记录)(?:如下)?[：:])\\s*$','u');
const detailStart=new RegExp('[，,]\\s*(?:明细|表体)\\s*(?:共)?('+countToken+')?行?[：:]','u');
const digits='零一二三四五六七八九';
function count(raw){
 if(!raw)return null;
 if(/^\d+$/.test(raw))return Number(raw);
 if(raw==='两')return 2;
 if(digits.includes(raw)&&raw.length===1)return digits.indexOf(raw);
 const m=/^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/u.exec(raw);
 return m?(m[1]?digits.indexOf(m[1]):1)*10+(m[2]?digits.indexOf(m[2]):0):NaN;
}
function must(ok,msg){if(!ok)throw Error(msg);}
const literal=s=>s.trim();
const choices=s=>s.split(/[、和与]/u).map(literal);
const simpleName=s=>s.length>0&&!/[\s，,。；;：:、|]/u.test(s);
function declaredOptions(before,fields){
 const options=new Map();
 for(const sentence of before.split(/[。；;\n]/u)){
  const decl=/^\s*(.+?)(?:只使用|使用)(?:明确的)?(?:演示|模拟|本地)?(?:选项|候选)[：:]\s*(.+)$/u.exec(sentence);
  if(!decl)continue;
  const owners=fields.filter(f=>choices(decl[1]).includes(f.label));
  for(const clause of decl[2].split(/[，,]/u).map(literal)){
   const tree=/^(.+?)下设(.+)$/u.exec(clause),flat=/^(.+?)(?:为|包括)(.+)$/u.exec(clause);
   if(!tree&&!flat)continue;
   const found=tree?owners.filter(f=>f.reference?.kind==='tree'&&!f.reference.multiple):owners.filter(f=>f.label.endsWith(flat[1]));
   if(found.length!==1)continue;
   const field=found[0],names=choices((tree||flat)[2]);
   must(names.every(simpleName)&&new Set(names).size===names.length,'候选名称不唯一或不完整');
   const leaves=names.map(label=>({label,value:label}));
   if(tree)must(simpleName(tree[1])&&!names.includes(tree[1]),'候选树父子名称不明确');
   must(!options.has(field.key),'同字段存在多项候选声明：'+field.label);
   options.set(field.key,{items:tree?[{label:tree[1],value:tree[1],children:leaves}]:leaves,quote:sentence.trim()});
  }
 }
 return options;
}
function valueOf(field,text,domains){
 must(text!==''&&!field.percentage&&!field.reference?.multiple,'值缺失或需确认特殊存储语义：'+field.label);
 const options=field.options?.length?field.options:domains.get(field.key)?.items;
 if(options?.length){
  const matches=flattenDocumentOptions(options).filter(o=>typeof o==='string'?o===text:(o.label??o.text)===text);
  must(matches.length===1,'候选值未唯一绑定：'+field.label+'='+text);
  return typeof matches[0]==='string'?text:matches[0].value;
 }
 must(!field.control||field.control==='temporal','参照或控件值需明确来源：'+field.label);
 if(['number','money'].includes(field.type)){
  const n=Number(text);
  must(/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/u.test(text)&&Number.isFinite(n)&&Math.abs(n)<=Number.MAX_SAFE_INTEGER&&String(n)===text.replace(/(\.\d*?[1-9])0+$|\.0+$/u,'$1'),'数值不能无损绑定：'+field.label+'='+text);return n;
 }
 if(field.type==='date'||field.control==='temporal'){
  const d=new Date(text+'T00:00:00Z');
  must(/^\d{4}-\d{2}-\d{2}$/u.test(text)&&!Number.isNaN(+d)&&d.toISOString().slice(0,10)===text,'日期无效：'+text);return text;
 }
 must(['text','textarea'].includes(field.type),'字段类型需人工映射：'+field.label);return text;
}
function tagged(token,fields){
 const matches=fields.filter(f=>token.startsWith(f.label));
 must(matches.length<=1,'字段名前缀不唯一：'+token);
 if(!matches.length)return null;
 const field=matches[0];return {field,text:token.slice(field.label.length).trim().replace(/^[：:=]\s*/u,'')};
}
export function documentInitialRecords({source,fields,identity,collections}){
 const lines=source.split(/\r?\n/u),starts=[];let fence=null;
 for(const [i,line] of lines.entries()){
  const marker=/^ {0,3}(`{3,}|~{3,})/u.exec(line);
  if(marker){if(!fence)fence=marker[1];else if(marker[1].startsWith(fence))fence=null;continue;}
  if(!fence&&!/^\s*>/u.test(line)&&heading.test(line))starts.push(i);
 }
 if(!starts.length)return null;
 const start=starts[0],m=heading.exec(lines[start]),block=[];
 for(let i=start+1;i<lines.length&&!/^#{1,6}\s/u.test(lines[i]);i++)if(lines[i].trim())block.push(lines[i].trim());
 const quote=[m[1],...block].join('\n'),columns=collections.flatMap(t=>t.fields.map(f=>f.label));
 let at=m[1];
 try{
  must(starts.length===1&&collections.length===1,'存在多个记录块或明细集合');
  must(!/(?:初始(?:记录|单据|数据)(?:为|应为|为空表时为)?空|禁止(?:生成|添加)?(?:任何)?初始(?:数据|记录|单据))/u.test(source),'原文同时声明初始为空或禁止初始数据');
  const id=fields.find(f=>f.key===identity);must(id,'缺少唯一表头标识');
  const section=lines.slice(0,start).findLastIndex(line=>/^#{1,6}\s/u.test(line));
  const declarations=[...lines.slice(section+1,start),lines[start].slice(0,m.index)].join('\n');
  const table=collections[0],domains=declaredOptions(declarations,[...fields,...table.fields]),seen=new Set();
  must(block.length>0&&(count(m[2])===null||count(m[2])===block.length),'声明的单据数与条目数不一致');
  const records=block.map(line=>{
   at=line;const bullet=/^[-*+]\s+(.+?)。?$/u.exec(line);must(bullet,'记录必须是独立、完整的条目行');
   const row=bullet[1],sep=detailStart.exec(row);must(sep,'缺少明确的明细起点');
   const head=row.slice(0,sep.index).split(/[，,]/u).map(literal),record={};
   for(const [i,token] of head.entries()){
    const named=tagged(token,fields);let field=named?.field;
    if(!field&&i===0&&/^(?=.*\d)[\p{L}\d_-]+$/u.test(token))field=id;
    if(!field){
     const candidates=fields.filter(f=>!Object.hasOwn(record,f.key)&&(f.type==='date'||f.options?.length||domains.has(f.key))).filter(f=>{
      try{valueOf(f,token,domains);return true;}catch{return false;}
     });
     must(candidates.length===1,'未命名表头值没有唯一的日期或候选字段：'+token);field=candidates[0];
    }
    must(!Object.hasOwn(record,field.key),'表头字段重复：'+field.label);record[field.key]=valueOf(field,named?named.text:token,domains);
   }
   must(typeof record[identity]==='string'&&record[identity]&&!seen.has(record[identity]),'缺少或重复的单据标识');seen.add(record[identity]);record.id=record[identity];
   const detail=row.slice(sep.index+sep[0].length).split(/[；;]/u).map(literal);
   must(count(sep[1])===null||count(sep[1])===detail.length,'明细行数与声明不符');
   record.details={[table.key]:detail.map((item,index)=>{
    const cells=item.split(/、/u).map(literal);must(cells.length===table.fields.length,'明细值数与原文列数不一致');
    const fixed=table.fields.every(f=>f.source?.kind==='markdown-field-table'&&f.source.cells?.name?.raw===f.label);
    const lineId=createHash('sha256').update(JSON.stringify([record.id,table.key,index])).digest('hex').slice(0,20),data={id:'line-'+lineId};
    for(const [col,cell] of cells.entries()){
     const named=tagged(cell,table.fields),field=named?.field??table.fields[col];
     must(named||fixed,'缺少明确的原文列序或列名');must(!Object.hasOwn(data,field.key),'重复明细列：'+field.label);
     data[field.key]=valueOf(field,named?named.text:cell,domains);
    }
    return data;
   })};return record;
  });
  return {status:'provided',records,domains,sourceQuote:quote};
 }catch(err){
  return {status:'pending',message:err.message,sourceQuote:at,recordLines:block,headerFields:fields.map(f=>f.label),detailColumns:columns};
 }
}
