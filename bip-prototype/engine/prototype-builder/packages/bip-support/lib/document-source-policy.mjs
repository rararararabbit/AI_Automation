import crypto from 'node:crypto';

const NUMBER='[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)';
const validUnit=value=>/^[^\d+.\-\s、，,；;。]/u.test(value);
const absent=()=>({status:'absent',sourceQuote:'',source:null});
const escaped=value=>Array.from(value,char=>'\\^$.*+?()[]{}|'.includes(char)?'\\'+char:char).join('');
const numeric=value=>{const number=Number(value);if(!Number.isFinite(number))throw Error('数值不是有限数字');return number;};
const dictionaryHeading=text=>/^#{1,6}[ \t]+(?:本地|演示|类型|税率|数据|字段)?字典(?:定义|映射)?[ \t]*[：:]?$/u.test(text);
const factsHeading=text=>/^#{1,6}[ \t]+(?:初始|原始|本地演示|本地模拟)(?:数据|事实|明细|记录)[ \t]*[：:]?$/u.test(text);
function statements(source){
  return [...source.matchAll(/[^\r\n。！？]+[。！？]?/gu)].map(match=>{
    const offset=match[0].search(/\S/u),text=match[0].trim();
    return {start:match.index+offset,end:match.index+offset+text.length,text};
  }).filter(item=>item.text&&(!/^#{1,6}\s/u.test(item.text)||dictionaryHeading(item.text)||factsHeading(item.text)));
}
function evidence(source,ranges){
  const start=Math.min(...ranges.map(item=>item.start)),end=Math.max(...ranges.map(item=>item.end));
  return {sourceQuote:source.slice(start,end),source:{kind:'text',start,end}};
}
function decision(status,source,ranges,extra={}){
  return {status,...evidence(source,ranges),...extra};
}
function unresolved(section,source,ranges,reason,pending){
  const item=decision('pending',source,ranges,{reason});
  pending.push({code:section==='dictionary'?'DOCUMENT_DICTIONARY_REVIEW_REQUIRED':'DOCUMENT_FACTS_REVIEW_REQUIRED',message:reason,sourceQuote:item.sourceQuote,source:item.source});
  return item;
}
const noDictionary=text=>/(?:没有|不使用|不要|禁止|不启用)(?:任何|默认|演示|本地)?(?:税率)?字典|(?:没有|不使用|不要|禁止)(?:税率)?自动回填(?:规则)?|税率(?:全部|均|逐行)?手工录入|不(?:自动)?回填税率|不自动带出税率/u.test(text);
const dictionaryMention=text=>dictionaryHeading(text)||noDictionary(text)||/字典/u.test(text)&&/[：:]|提供|给定|使用|采用|指定|需要|如下|包含|包括|另见|附件|待确认|未提供|缺少/u.test(text)||/类型[^\s，,]+[，,]\s*名称.*默认税率/u.test(text);
function parseDictionary(statement){
  const text=statement.text.replace(/[。！？]+$/u,'').trim(),at=text.search(/类型[^\s，,；;：:]*\s*[，,]\s*名称/u);
  if(at<0)throw Error('显式字典未提供受支持的逐项类型、名称及映射文本');
  const body=text.slice(at),segments=body.split(/[；;]/u).map(part=>part.trim()).filter(Boolean);
  if(!segments.length)throw Error('显式字典没有可解析条目');
  return segments.map(segment=>{
    const match=/^类型\s*([^\s，,；;：:]+)\s*[，,]\s*名称\s*([^，,；;]+)(?:[，,]\s*(.*))?$/u.exec(segment);
    if(!match)throw Error('字典条目必须明确给出类型编码及名称');
    const value=match[1],label=match[2].trim(),data={},seen=new Set(),missing=new Set();
    for(const property of (match[3]||'').split(/[，,]/u).map(value=>value.trim()).filter(Boolean)){
      const tax=new RegExp('^默认税率\\s*('+NUMBER+')\\s*[%％]$','u').exec(property);
      const unit=/^计量单位\s*(\S+)$/u.exec(property);
      const none=/^不提供(税率|计量单位)(?:[或和与、](税率|计量单位))?$/u.exec(property);
      if(tax||unit){
        const key=tax?'taxRate':'unit';
        if(seen.has(key)||missing.has(key))throw Error('同一类型的映射重复或与缺映射声明冲突');
        seen.add(key);data[key]=tax?numeric(tax[1])/100:unit[1];
      }else if(none){
        for(const name of none.slice(1).filter(Boolean)){
          const key=name==='税率'?'taxRate':'unit';
          if(seen.has(key)||missing.has(key))throw Error('同一类型的缺映射声明冲突或重复');
          missing.add(key);
        }
      }else throw Error('显式字典含未支持的映射语句，不能使用全局演示字典替代');
    }
    return {value,label,data};
  });
}
function analyzeDictionary(source,parts,pending){
  const declarations=parts.filter(part=>dictionaryMention(part.text));
  if(!declarations.length)return absent();
  const forbidden=declarations.filter(part=>noDictionary(part.text));
  const supplied=declarations.filter(part=>!noDictionary(part.text)||/[：:].*类型[^\s，,]+[，,]/u.test(part.text));
  if(forbidden.length&&supplied.length)return unresolved('dictionary',source,declarations,'原文同时声明禁用与提供字典，需明确本次采用范围',pending);
  if(forbidden.length)return decision('forbidden',source,forbidden,{reason:'原文明示没有/禁用字典或自动回填'});
  try{
    const entries=supplied.flatMap(parseDictionary),codes=new Set();
    for(const entry of entries){if(codes.has(entry.value))throw Error('字典类型编码重复，不能选用其中一个映射');codes.add(entry.value);}
    return decision('provided',source,supplied,{entries});
  }catch(error){return unresolved('dictionary',source,declarations,error.message,pending);}
}
const noFacts=text=>/(?:不要|不生成|禁止|不需要)(?:任何|自动)?(?:演示|示例|模拟)(?:数据|记录|明细|行)|(?:初始(?:数据|记录|明细|状态|单据)?|明细初始)[：:]?(?:明确)?(?:为|是|保持)?(?:空(?:数组|表)?|\[\])|没有初始(?:数据|记录|明细)/u.test(text);
function factMention(text){
  if(noFacts(text)||factsHeading(text))return true;
  const marker=/明确标识为本地(?:演示|模拟)|初始(?:数据|记录|明细|单据)|原始(?:数据|事实)|(?:演示|模拟|示例)(?:的)?(?:数据|记录|明细|单据)/u.test(text);
  return marker&&(/[：:]/u.test(text)||/(?:有|包含)[一二三四五六七八九十两\d]+条/u.test(text)||/^(?:本次|以下)?(?:本地)?(?:初始|原始|演示|模拟|示例)(?:数据|事实|记录|明细)/u.test(text));
}
function declaredCount(text){
  const match=/(?:有|包含)([一二三四五六七八九十两\d]+)条/u.exec(text);
  if(!match)return null;
  const simple={一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10};
  const count=/^\d+$/u.test(match[1])?Number(match[1]):simple[match[1]];
  if(!Number.isSafeInteger(count))throw Error('声明行数暂不能可靠识别');
  return count;
}
function resolveType(label,unit,dictionary){
  if(dictionary.status==='pending')throw Error('显式字典待确认，不能为给定事实猜测类型编码');
  if(dictionary.status!=='provided')return {typeValue:label,typeLabel:label};
  const entries=dictionary.entries.filter(entry=>entry.label===label);
  if(entries.length!==1)throw Error('给定事实的类型名称没有唯一对应的本次字典编码');
  if(entries[0].data.unit!=null&&entries[0].data.unit!==unit)throw Error('给定事实单位与本次字典单位冲突');
  return {typeValue:entries[0].value,typeLabel:label};
}
function parallelRows(text,dictionary){
  const match=/类型为(.+?)[，,]\s*用量分别(.+?)[、，,]\s*费用分别(.+?)元$/u.exec(text);
  if(!match)return null;
  const labels=match[1].split(/[与和、]/u).map(label=>label.trim());
  const values=new RegExp('^('+NUMBER+'(?:\\s*[与和、]\\s*'+NUMBER+')*)\\s*(\\S+)$','u').exec(match[2].trim());
  const amounts=new RegExp('^'+NUMBER+'(?:\\s*[与和、]\\s*'+NUMBER+')*$','u');
  if(!values||!validUnit(values[2])||!amounts.test(match[3].trim()))throw Error('并列用量或费用没有完整数值与共同单位');
  const quantities=values[1].split(/[与和、]/u).map(numeric),costs=match[3].trim().split(/[与和、]/u).map(numeric);
  if(labels.some(label=>!label)||labels.length!==quantities.length||labels.length!==costs.length)throw Error('并列类型、用量与费用数量不一致');
  return labels.map((label,index)=>({...resolveType(label,values[2],dictionary),quantity:quantities[index],unit:values[2],amount:costs[index]}));
}
function namedRows(text,dictionary){
  const colon=text.search(/[：:]/u);
  if(colon<0)throw Error('给定初始数据缺少可定位的数据段');
  const parts=text.slice(colon+1).split(/[；;]/u).map(value=>value.trim()).filter(Boolean);
  if(!parts.length)throw Error('给定初始数据没有可解析的明细');
  return parts.map(part=>{
    let label,quantity,unit,amount;
    if(dictionary.status==='provided'){
      const matches=dictionary.entries.flatMap(entry=>{
        const match=new RegExp('^'+escaped(entry.label)+'\\s*('+NUMBER+')\\s*([^\\s、，,；;。]+)[、，,]\\s*费用\\s*('+NUMBER+')\\s*元$','u').exec(part);
        return match?[{entry,match}]:[];
      });
      if(matches.length!==1)throw Error('给定事实没有唯一匹配的字典名称与数值组合');
      label=matches[0].entry.label;[,quantity,unit,amount]=matches[0].match;
    }else{
      const match=new RegExp('^([^\\d、，,；;。]+?)\\s*('+NUMBER+')\\s*([^\\s、，,；;。]+)[、，,]\\s*费用\\s*('+NUMBER+')\\s*元$','u').exec(part);
      if(!match)throw Error('未支持的给定初始明细格式，不能改用默认演示行');
      [,label,quantity,unit,amount]=match;label=label.trim();
    }
    if(!validUnit(unit))throw Error('给定用量缺少明确计量单位，不能把数值末位当作单位');
    return {...resolveType(label,unit,dictionary),quantity:numeric(quantity),unit,amount:numeric(amount)};
  });
}
function analyzeFacts(source,parts,dictionary,pending){
  const mentions=parts.filter(part=>factMention(part.text));
  // A section label introduces its concrete declaration; it is not a second dataset.
  const declarations=mentions.filter((part,index)=>{
    const next=mentions[index+1];
    return !factsHeading(part.text)||!next||factsHeading(next.text)||source.slice(part.end,next.start).trim()!=='';
  });
  if(!declarations.length)return absent();
  const forbidden=declarations.filter(part=>noFacts(part.text));
  const supplied=declarations.filter(part=>!noFacts(part.text)||/[：:].*(?:费用|用量)/u.test(part.text));
  if(forbidden.length&&supplied.length)return unresolved('facts',source,declarations,'原文同时声明初始空/禁止演示与给定初始事实，不能选择其中一方',pending);
  if(forbidden.length)return decision('forbidden',source,forbidden,{reason:'原文明示初始为空或不生成演示数据'});
  try{
    if(supplied.length!==1)throw Error('存在多个初始数据段，需明确本次采用范围，不能自动合并或选一份');
    const rows=supplied.flatMap(statement=>{
      const text=statement.text.replace(/[。！？]+$/u,'').trim();
      const rows=parallelRows(text,dictionary)||namedRows(text,dictionary),count=declaredCount(text);
      if(count!==null&&rows.length!==count)throw Error('声明行数与给定明细数量不一致');
      return rows;
    });
    if(!rows.length)throw Error('显式数据段没有可用明细');
    return decision('provided',source,supplied,{rows});
  }catch(error){return unresolved('facts',source,declarations,error.message,pending);}
}
function blankDefaults(parts){
  let blankPrice=false,blankTax=false;const sourceQuotes=[];
  for(const part of parts)for(const clause of part.text.split(/[；;]/u)){
    if(!/保留空值|保持空值|留空|为空/u.test(clause)||/(?:不得|不能|不可|不允许|不应|禁止).*(?:保留空值|保持空值|为空|留空)|不(?:为空|留空)/u.test(clause))continue;
    const price=/单价/u.test(clause),tax=/税率/u.test(clause);
    if(price||tax){blankPrice||=price;blankTax||=tax;sourceQuotes.push(clause.trim());}
  }
  // A bare tax column supplies no seed rate. Keep the preview cell blank
  // without attributing an explicit blank-value instruction to the user.
  const taxMentions=parts.filter(part=>part.text.includes('税率'));
  if(taxMentions.length&&taxMentions.every(part=>/(?:字段|列)(?:包含|包括|为|[：:])/u.test(part.text)&&
    !part.text.replace(/(?:[、，,：:]|包含|包括)\s*税率[%％]?\s*(?=[、，,。；;]|$)/gu,'').includes('税率')))blankTax=true;
  return {blankPrice,blankTax,sourceQuotes:[...new Set(sourceQuotes)]};
}
/** Extract explicit source policies only. Unrecognized declarations stay pending, without fallback or review signatures. */
export function analyzeDocumentSource(input){
  const source=String(input??''),parts=statements(source),pending=[];
  const dictionary=analyzeDictionary(source,parts,pending);
  return {sourceSha256:crypto.createHash('sha256').update(source).digest('hex'),dictionary,defaults:blankDefaults(parts),
    demoFacts:analyzeFacts(source,parts,dictionary,pending),pending};
}
