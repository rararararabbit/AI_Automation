// Object identity never selects a renderer or invents candidate archives.
export const DOCUMENT_REFERENCE_OBJECTS = Object.freeze(['organization','department','company','person','supplier','customer','material','warehouse','currency','project','contract']);
const objectNames={组织:'organization',部门:'department',公司:'company',人员:'person',员工:'person',经办人:'person',负责人:'person',供应商:'supplier',客户:'customer',物料:'material',仓库:'warehouse',币种:'currency',项目:'project',合同:'contract',协议:'contract'};
export function documentReferenceObjectDefaults(object) {
 return DOCUMENT_REFERENCE_OBJECTS.includes(object)?{control:'reference',referenceObject:object}:null;
}
export function explicitDocumentReferenceObject(declaration) {
 const token=String(declaration).toLowerCase().replace(/[\s，,、：]/gu,'');
 const match=/^(?:多选)?(组织|部门|公司|人员|员工|经办人|负责人|供应商|客户|物料|仓库|币种|项目|合同|协议)(树|树形|列表|表格|单表)?参照(?:多选|单选|multiple)?$/u.exec(token);
 if(!match||/单选/u.test(token)&&/多选|multiple/u.test(token))return null;
 const kind=match[2]?(match[2]==='树'||match[2]==='树形'?'tree':match[2]==='列表'?'list':'table'):null;
 return {...documentReferenceObjectDefaults(objectNames[match[1]]),reference:{...(kind?{kind}:{}),multiple:/多选|multiple/u.test(token)}};
}
export function namedDocumentReferenceObject(label) {
 // A bare 项目/合同 remains ambiguous unless it explicitly names a reference.
 const name=Object.keys(objectNames).filter(name=>!['项目','合同','协议'].includes(name)).sort((a,b)=>b.length-a.length).find(name=>String(label).endsWith(name));
 return name?documentReferenceObjectDefaults(objectNames[name]):null;
}

// Shared evidence grammar: list presentation is independent of candidate data.
// Callers mask operational prompts/fences while retaining original offsets.
export function documentListReferenceDeclarations(source,{definitions=source}={}) {
  const locator=(start,end)=>({sourceQuote:source.slice(start,end),source:{kind:'text',start,end}});
  const parts=[...definitions.matchAll(/[^\r\n。！？]+[。！？]?/gu)].map(match=>{
    const offset=match[0].search(/\S/u),text=match[0].trim();
    return {text,start:match.index+offset,end:match.index+offset+text.length};
  }).filter(item=>item.text);
  const control=/^(.+?)(?:均|都)?(?:是|为|采用|使用)(?:单选)?(?:平铺|业务)?列表参照$/u;
  const empty=/^([^，,；;：:、。]+?)(?:的)?候选(?:列表|数据)?(?:明确)?(?:为空|为\s*\[\]|为空数组)$/u;
  // The end of the control declaration separates a comma-delimited list of
  // subjects from its following behavior or candidate clauses.
  const declarationParts=text=>{
    const end=text.indexOf('列表参照')+'列表参照'.length;
    const tail=text.slice(end).replace(/[。！？]$/u,'');
    if(!text.includes('列表参照')||tail&&!/^[，,]/u.test(tail))return null;
    const match=control.exec(text.slice(0,end));
    if(!match||/如果|假如|历史|旧版|不要|不得|禁止|不使用|不采用/u.test(match[1]))return null;
    return {subjects:match[1],tail:tail.split(/[，,]/u).slice(1)};
  };
  const emptyDomains=[];
  for(const part of parts){
    const clauses=part.text.replace(/[。！？]$/u,'').split(/[，,]/u);
    const domainClauses=declarationParts(part.text)?.tail||clauses;
    const match=empty.exec(domainClauses[0]||'');
    if(match&&domainClauses.slice(1).every(clause=>/^(?:不要|不得|禁止|不)(?:生成|提供|补充)(?:示例|演示)?候选$/u.test(clause))){
      emptyDomains.push({subject:match[1],...locator(part.start,part.end)});
    }
  }
  return parts.flatMap((part,index)=>{
    const parsed=declarationParts(part.text);
    if(!parsed||!parsed.tail.every(clause=>empty.test(clause)||/^(?:(?:默认)?支持按(?:名称和稳定编码|名称和编码|名称及编码|名称|编码)搜索|选择后显示名称并保存编码|取消不改原值|(?:不要|不得|禁止|不)(?:生成|提供|补充)(?:示例|演示)?候选)$/u.test(clause)))return [];
    const labels=parsed.subjects.split(/[、，,]|(?:和|与|及)/u).map(value=>value.trim());
    if(labels.some(label=>!label||label.length>30||/[：:；;（(]/u.test(label)))return [];
    const next=parts[index+1];
    const requested=next&&/^每项(?:至少)?提供\s*A\s*\/\s*B\s*两组可区分候选(?:[，,](?:名称与编码都不同|另有可查无结果的编码))*[。！？]?$/u.test(next.text);
    const local=next&&/^(?:以下是|以下为)?本地(?:虚构)?(?:模拟|演示)候选(?:数据)?[：:]([^。！？]+)。?$/u.exec(next.text);
    const supplied=new Map();
    if(local&&!source.slice(part.end,next.start).trim()){
      for(const group of local[1].split(/[；;]/u)){
        const parsed=/^\s*(\S+)\s+(.+)$/u.exec(group),object=parsed&&Object.hasOwn(objectNames,parsed[1])&&objectNames[parsed[1]];
        const entries=parsed?.[2].split('、').map(pair=>/^\s*([A-Za-z0-9][\w.-]*)\s+([^、；;，,：:]+?)\s*$/u.exec(pair));
        if(!object||supplied.has(object)||!entries?.every(Boolean)||new Set(entries.map(entry=>entry[1])).size!==entries.length){supplied.clear();break;}
        supplied.set(object,entries.map(([,value,label])=>({value,label})));
      }
    }
    return [{labels,emptyDomains,...locator(part.start,part.end),...(requested?{demoRequest:locator(next.start,next.end)}:{}),...(supplied.size?{localCandidates:{...locator(next.start,next.end),groups:Object.fromEntries(supplied)}}:{})}];
  });
}

// Resolve the candidate domain only after the actual fields are known. A short
// object name is insufficient when two fields share the same archive.
export function suppliedListDomain(field,fields,declaration){
  const unique=fields.filter(other=>other.referenceObject===field.referenceObject).length===1;
  const empty=declaration.emptyDomains?.find(item=>item.subject===field.label||unique&&objectNames[item.subject]===field.referenceObject);
  const local=declaration.localCandidates,entries=unique&&local?.groups[field.referenceObject];
  if(empty)return {entries:[],evidence:empty,conflict:Array.isArray(entries)&&entries.length>0};
  return Array.isArray(entries)?{entries,evidence:local}:null;
}
