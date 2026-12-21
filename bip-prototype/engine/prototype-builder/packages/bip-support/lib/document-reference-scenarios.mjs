import {DOCUMENT_REFERENCE_OBJECTS,namedDocumentReferenceObject,explicitDocumentReferenceObject} from './document-reference-objects.mjs';
import {resolveDocumentInputType,isGenericDocumentReferenceDeclaration} from './document-field-semantics.mjs';
export const REFERENCE_SCENARIO_KINDS=Object.freeze(['list','tree','table','tree-table','hierarchical-table','tree-card','transfer','multi-dimensional']);
export const REFERENCE_SCENARIO_PRESENTATIONS=Object.freeze(['dropdown','dialog']);
export const REFERENCE_SCENARIO_TARGETS=Object.freeze(['node','record']);
export const REFERENCE_SCENARIO_TREE_ROLES=Object.freeze(['selection','classification-filter','verification']);
export const REFERENCE_SCENARIO_FEATURES=Object.freeze(['classification-filter','tree-table','hierarchical-table','tree-card','transfer','multi-dimensional','cascade','upstream-dependency','search-first','history-favorites','quick-create','dropdown-tree','selected-panel']);
export const REFERENCE_SCENARIO_EVIDENCE=Object.freeze(['object','kind','multiple','presentation','selectionTarget','treeRole','feature']);
const supported=new Set(['list','tree','table','tree-table']);
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const fail=(ok,message)=>{if(!ok)throw Error(message);};
const cleanLabel=value=>String(value||'').replace(/[（(][^）)]*[）)]$/u,'').trim();
const escaped=value=>value.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&');
const stable=value=>JSON.stringify(value,(_,v)=>object(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
function maskFences(source){
 let fence=null;
 return source.split(/(\r\n|\n|\r)/u).map(line=>{
  if(/^(?:\r\n|\n|\r)$/u.test(line))return line;
  const delimiter=/^[ \t]{0,3}(\x60{3,}|~{3,})(.*)$/u.exec(line);
  if(fence){if(delimiter&&delimiter[1][0]===fence[0]&&delimiter[1].length>=fence.length&&!delimiter[2].trim())fence=null;return line.replace(/[^\r\n]/g,' ');}
  if(delimiter){fence=delimiter[1];return line.replace(/[^\r\n]/g,' ');}
  return line;
 }).join('');
}
function wrappedSourceSections(source){
  const parts=[...String(source).matchAll(/【来源：([^】]+)】/gu)];
  if(!parts.length)return null;
  return parts.map((m,i)=>({name:m[1].trim(),start:m.index+m[0].length,end:parts[i+1]?.index??source.length}));
}
function businessDefinitionSource(source){
  const parts=wrappedSourceSections(source);
  if(!parts)return source;
  const preferred=parts.filter(p=>/(?:^|[\\/])(?:requirements\.md|原文|需求)$/iu.test(p.name)||/requirements\.md$/iu.test(p.name));
  const usable=preferred.length?preferred:parts.filter(p=>!/(?:^|[\\/])prompt\.md$/iu.test(p.name));
  if(!usable.length)return source;
  // Mask excluded wrappers in place so every field offset still locates the
  // exact declaration in the complete normalized input, including merged files.
  let cursor=0;const chunks=[];
  for(const part of usable){chunks.push(source.slice(cursor,part.start).replace(/[^\r\n]/g,' '),source.slice(part.start,part.end));cursor=part.end;}
  chunks.push(source.slice(cursor).replace(/[^\r\n]/g,' '));
  return chunks.join('');
}
export function documentScenarioDefinitionSource(source,{preserveFences=false}={}){
 const business=businessDefinitionSource(String(source??''));
 return preserveFences?business:maskFences(business);
}
function explicitScope(text){
 if(/^(?:#{1,6}\s*)?(?:查询|筛选)(?:页|区|字段|条件|[ \t]*$)|^(?:在)?查询页/u.test(text))return 'query';
 if(/^(?:#{1,6}\s*)?(?:明细|表体|子表|行内)(?:字段|区|表|行)?/u.test(text))return 'detail';
 if(/^(?:#{1,6}\s*)?(?:表头|主表|基本信息)(?:字段|区)?/u.test(text))return 'header';
 if(/^(?:#{1,6}\s*)?(?:弹窗|对话框)(?:内|中|字段)?/u.test(text))return 'dialog';
 return null;
}
// Parse only a complete, field-owned table reference declaration. Column
// names are labels, not permission to manufacture archive data or server IDs.
function directTableColumnLabels(value,label){
 const separator='\\s*[，,]\\s*';
 const control='(?:可搜索(?:分页|[、，,]\\s*(?:支持)?分页)?的?|可分页的?|弹窗)?(?:表格|单表)参照';
 const selection='(?:单选(?:人员|记录|一项)?'+separator+')?';
 const emptyCandidates='(?:'+separator+'候选(?:保持空态|为空|保持为空))?';
 const pattern=new RegExp('^'+escaped(label)+'(?:字段)?\\s*[:：]?\\s*(?:使用|采用|用|为|是)'+control+separator+selection+'(?:识别列|候选列|展示列)(?:明确)?(?:为|是|[:：])\\s*([^。；;，,]+?)'+emptyCandidates+'[。；;]?$','u');
 const match=pattern.exec(value);
 if(!match)return null;
 const names=match[1].split(/、|和|及|与/u).map(name=>name.trim());
 return names.length&&names.length<=8&&names.every(name=>/^[\p{L}\p{N}]{1,16}$/u.test(name))?names:null;
}
const standardDisplayColumnKeys=new Map([['工号','code'],['编码','code'],['人员编码','code'],['姓名','label'],['名称','label'],['人员姓名','label'],['部门','department'],['所属部门','department']]);
function deferredClause(text){
 return /^(?:旧版本?|历史(?:方案|设计)|以前|原先|过去|未来版本|后续版本|将来|以后|(?:如果|若|假如)(?:以后|后续|未来|将来)|(?:仅|只)(?:在|当)?(?:以后|后续|未来|将来)|示例说明|组件说明|说明[:：])/u.test(text);
}
function clauseParts(value,{enumeration=false,label=''}={}){
 // A display/field enumeration names siblings, not one shared control. Keep
 // conjunctions inside the current field's literal name and annotations intact.
 const names=enumeration&&label?[...value.matchAll(new RegExp(escaped(label),'gu'))].map(match=>({start:match.index,end:match.index+label.length})):[];
 const result=[];let depth=0,start=0;
 for(let i=0;i<=value.length;i++){
  const ch=value[i];if(/[（(\[【]/u.test(ch||''))depth++;if(/[）)\]】]/u.test(ch||''))depth=Math.max(0,depth-1);
  const conjunction=enumeration&&!names.some(name=>i>=name.start&&i<name.end)?value.startsWith('以及',i)?2:/[和与及]/u.test(ch||'')?1:0:0;
  if(i===value.length||!depth&&(/[，,、]/u.test(ch||'')||conjunction)){
   if(i>start)result.push({0:value.slice(start,i),index:start});
   const width=conjunction||1;start=i+width;i+=width-1;
  }
 }
 return result;
}
// Office cells are not prose lines. Only the actual parser result supplied by
// intake or the verified manifest loader may establish their field ownership.
// Nothing in authored field/source/scenario metadata supplies this context.
function officeFieldSource(field,{source,scope,parsedInput}){
 if(!parsedInput)return null;
 if(parsedInput.normalizedText!==source)return {clauses:[],ranges:[],sourceIssue:'Office 原格上下文与本次规范化原文不一致。'};
 const label=cleanLabel(field.label),id=field.inputFieldId||field.sourceRef?.split('#')[1]?.split('.properties.')[0],section=scope==='dialog'?'header':scope;
 const fields=parsedInput.fields||[],office=item=>['docx','xlsx'].includes(item.source?.kind);
 const named=fields.filter(item=>office(item)&&cleanLabel(item.name)===label&&(!section||item.scope?.section===section));
 const selected=id?fields.find(item=>item.id===id):named.length===1?named[0]:null;
 if(selected&&!office(selected)){
  if(['docx','xlsx'].includes(field.source?.kind)||cleanLabel(selected.name)!==label||section&&selected.scope?.section!==section)return {clauses:[],ranges:[],sourceIssue:'字段标识与本次原始字段名称、作用域或 Office 定位不匹配。'};
  return null;
 }
 if(!selected){
  if(named.length||['docx','xlsx'].includes(field.source?.kind))return {clauses:[],ranges:[],sourceIssue:'Office 字段不能唯一绑定到本次已验证的原始字段定义。'};
  return null;
 }
 if(cleanLabel(selected.name)!==label)return {clauses:[],ranges:[],sourceIssue:'Office 字段标识与原始字段名单元格不匹配。'};
 // Existing business dialogs project entity header fields; detail/query never borrow that source row.
 if(section&&selected.scope?.section!==section)return {clauses:[],ranges:[],sourceIssue:'Office 字段标识指向了不同作用域的原始字段定义。'};
 const related=fields.filter(item=>office(item)&&cleanLabel(item.name)===label&&stable(item.scope)===stable(selected.scope));
 const originalLocations=related.flatMap(item=>item.sources||[]).map(item=>item.source);
 if(['docx','xlsx'].includes(field.source?.kind)&&!originalLocations.some(loc=>['kind','documentSha256','inputId','part','table','row','cell','sheet','address','cellSha256'].every(key=>field.source[key]==null||field.source[key]===loc[key])))return {clauses:[],ranges:[],sourceIssue:'Office 字段定位不属于本次原始字段的任何声明。'};
 const mappings=parsedInput.sourceMap||[],clauses=[],ranges=mappings.filter(item=>item.source?.kind==='docx'&&item.source.table!=null||item.source?.kind==='xlsx'&&item.source.sheet!=null).map(({start,end})=>({start,end}));
 let sourceIssue=null;const policyConstraints=[];
 for(const item of related)for(const property of ['name','type','rule','selectionMode','reference','temporal']){
  const definition=item.properties?.[property],decision=definition?.decision;
  const corrected=definition?.status==='confirmed'&&['type','selectionMode','reference','temporal'].includes(property)&&decision?.kind==='user-correction'&&decision.entityId===item.id&&decision.property===property&&stable(decision.value)===stable(definition.value)&&!!decision.reason&&!!decision.source;
  const prioritized=definition?.status==='confirmed'&&['type','selectionMode','reference','temporal'].includes(property)&&decision?.kind==='declared-document-priority'&&Array.isArray(decision.priority)&&decision.priority.length>0;
  const selected=prioritized?(definition.alternatives||[]).filter(alternative=>stable(alternative.value)===stable(definition.value)).flatMap(alternative=>alternative.sources||[]):[];
  if(prioritized&&!selected.length)sourceIssue='Office 优先级裁决缺少与已确认值一致的原始来源。';
  if(corrected||prioritized)policyConstraints.push({entityId:item.id,property,value:structuredClone(definition.value),decision:structuredClone(decision),sources:structuredClone(definition.sources||[])});
  if(definition?.status==='pending')sourceIssue='Office 原始字段属性仍有未裁决冲突：'+property+'。';
  for(const evidence of definition?.sources||[]){
   const matches=mappings.filter(mapping=>mapping.evidenceId&&mapping.evidenceId===evidence.evidenceId&&stable(mapping.source)===stable(evidence.source));
   if(matches.length!==1||!Number.isInteger(matches[0].start)||!Number.isInteger(matches[0].end)||matches[0].start<0||matches[0].end>source.length||source.slice(matches[0].start,matches[0].end)!==evidence.quote){sourceIssue='Office 原格来源定位或原文引句无法核对。';continue;}
   const {start,end}=matches[0];if(end<=start)continue;
   if(corrected||prioritized&&!selected.some(item=>item.evidenceId===evidence.evidenceId&&stable(item.source)===stable(evidence.source)))continue;
   if(!clauses.some(clause=>clause.start===start&&clause.end===end))clauses.push({text:source.slice(start,end),start,end,officeProperty:property,officeEntityId:item.id});
  }
 }
 if(!clauses.some(clause=>clause.officeProperty==='name'&&cleanLabel(clause.text)===label))sourceIssue='Office 字段缺少可核对的原始字段名单元格。';
 if(ranges.some(({start,end})=>!Number.isInteger(start)||!Number.isInteger(end)||start<0||end<start||end>source.length))return {clauses:[],ranges:[],sourceIssue:'Office 单元格来源范围无效。'};
 return {clauses,ranges,sourceIssue,policyConstraints};
}
function maskSourceRanges(source,ranges){
 const merged=[];
 for(const range of [...ranges].sort((a,b)=>a.start-b.start)){const last=merged.at(-1);if(last&&range.start<=last.end)last.end=Math.max(last.end,range.end);else merged.push({...range});}
 let cursor=0;const chunks=[];
 for(const {start,end}of merged){chunks.push(source.slice(cursor,start),source.slice(start,end).replace(/[^\r\n]/g,' '));cursor=end;}
 chunks.push(source.slice(cursor));return chunks.join('');
}
function fieldClauses(field,{source='',scope,parsedInput,requireExplicitScope=false}={}){
 const text=String(source||field.sourceQuote||''),label=cleanLabel(field.label);
 if(!label)return {source:text,clauses:[]};
 const office=officeFieldSource(field,{source:text,scope,parsedInput}),clauses=office?.clauses||[];
 const definitions=office?maskSourceRanges(documentScenarioDefinitionSource(text),office.ranges):documentScenarioDefinitionSource(text);
 let section=null,activeOwner=false,paragraphEnd=-1;const phases=[];
 let lower=0,upper=text.length;
 const loc=field.source,quote=field.sourceQuote;
 let located=loc?.kind==='text'&&Number.isInteger(loc.start)&&Number.isInteger(loc.end)&&loc.start>=0&&(text.slice(loc.start,loc.end)===quote||text.slice(loc.start,loc.end)===label)?loc.start:null;
 if(located!=null&&scope){let ownerScope=null;for(const match of documentScenarioDefinitionSource(text).slice(0,located+label.length).matchAll(/[^\r\n。！？；;]+/gu)){ownerScope=explicitScope(match[0].trim())||ownerScope;}if(ownerScope&&ownerScope!==scope)located=null;}
 if(located!=null){const headings=[...text.matchAll(/^#{1,3}[ \t]+[^\r\n]+/gmu)];const before=headings.filter(h=>h.index<=located).at(-1);if(before){lower=before.index;const level=before[0].match(/^#+/)[0].length;upper=headings.find(h=>h.index>located&&h[0].match(/^#+/)[0].length<=level)?.index??text.length;}}
 const boundary=new RegExp(escaped(label)+'(?=$|[\\s（(）)、，,:：。；;|”"」’]|字段|参照|展示(?:结构|方式)|以|单位|采用|使用|用(?=[^，,。；;]{0,20}(?:树|表格|单表|列表)参照)|需要|必须|支持|按|从|无|只|为|是|在|选择|不|需|可|应|默认|联动|依赖|改变|切换|历史|候选|仅|当前|本次|和|及|与)','u');
 const enumerationLead=/(?:字段|列)(?:包含|包括|为|是|有|[：:])|(?:列表|表格|表头|主表|明细|表体|子表|查询)(?:页(?:面)?)?(?:中)?(?:显示|展示|包含|包括|有|[：:])/u;
 const enumerationOwner=new RegExp('(?:'+enumerationLead.source+')\\s*$','u');
 const owns=value=>percentLimit(value,label)!=null||[...value.matchAll(new RegExp(boundary.source,'gu'))].some(match=>{
  const prefix=value.slice(0,match.index);
  return !prefix||enumerationOwner.test(prefix)||/^(?:该|此|上述)$/u.test(prefix)||/[\s“"'「（(:：，,、]$/u.test(prefix)||/(?:表头|主表|明细|表体|子表|行内|查询|筛选|弹窗|对话框|本次|当前|现在|字段)(?:字段|区|内|中|的)?$/u.test(prefix);
 });
 const newSubject=/^(?!(?:["“'‘]|该参照|此参照|上述参照|该字段|此字段|上述字段|其候选|其中|(?:该|此|上述)(?:操作员|操作者|用户|使用者|角色)(?:实际)?可选(?:的)?(?:完整)?集合|使用|采用|需要|必须|支持|按|从|只|仅|显示|保存|选择|选中|提供|允许|过滤|筛选|选项|候选|左侧|右侧|不是|而是|不使用|不采用|本次))[^，,:：|（）()]{1,28}(?:为|是|使用|采用|参照|字段)/u;
 for(const match of definitions.matchAll(/[^\r\n。！？；;]+[。！？；;]?/gu)){
  const leading=match[0].search(/\S/u);if(leading<0||match.index<lower||match.index>=upper)continue;
  const base=match.index+leading,value=text.slice(base,match.index+match[0].trimEnd().length),declaredScope=explicitScope(value);
  const heading=/^(#{1,6})\s+(.+)$/u.exec(value);
  if(heading){const level=heading[1].length;while(phases.length&&phases.at(-1).level>=level)phases.pop();const deferred=/历史|旧版|以往|未来|后续|将来/u.test(heading[2]);phases.push({level,deferred:deferred||phases.at(-1)?.deferred===true});activeOwner=false;paragraphEnd=-1;}
  if(phases.at(-1)?.deferred)continue;
  const mixed=/(?:表头|主表)(?:字段|列)(?:包含|包括|为|是|有|[：:])/u.test(value)&&/(?:表体|明细|子表)(?:字段|列)(?:包含|包括|为|是|有|[：:])/u.test(value);
  if(mixed){section=null;activeOwner=false;paragraphEnd=-1;}
  else if(declaredScope){if(section&&declaredScope!==section)activeOwner=false;section=declaredScope;}
  if(scope&&(section&&scope!==section||requireExplicitScope&&!section))continue;
  if(deferredClause(value)){activeOwner=false;paragraphEnd=-1;continue;}
  if(scope!=='query'&&/(?:查询|列表)页.*(?:左侧|导航)/u.test(value)&&!/(?:字段|参照)/u.test(value))continue;
  if(base>=paragraphEnd)paragraphEnd=-1;
  const lineStart=Math.max(definitions.lastIndexOf('\n',base-1),definitions.lastIndexOf('\r',base-1))+1;
  const fieldHeading=new RegExp('^(?:(?:\\d+[.、)]|[-*+])\\s*)?'+escaped(label)+'(?:\\s*[:：]|字段|$)','u');
  // A declared field owns subsequent sentences only inside its physical
  // paragraph. Sibling declarations and scope/deferred boundaries still stop it.
  if(!definitions.slice(lineStart,base).trim()&&fieldHeading.test(value)){
   const end=definitions.slice(base).search(/[\r\n]/u);paragraphEnd=end<0?definitions.length:base+end;
  }
  if(directTableColumnLabels(value,label)){
   clauses.push({text:value,start:base,end:base+value.length});activeOwner=false;paragraphEnd=-1;continue;
  }
  const shared=/^(.+?)(?:均|都)?(?:是|为|采用|使用)(.+)$/u.exec(value);
  if(shared){const labels=shared[1].replace(/^(?:表头|明细|查询|弹窗)(?:字段)?[:：]?/u,'').split(/[、]|(?:和|与|及)/u).map(x=>x.trim());if(labels.length>1&&labels.includes(label)&&labels.every(x=>x&&x.length<=30&&!/[（(:：]/u.test(x))){clauses.push({text:value,start:base,end:base+value.length});activeOwner=true;continue;}}
  // A field/column enumeration owns each item separately; following labels are not properties of this field.
  const declarationList=enumerationLead.test(value);
  let active=activeOwner&&(base<paragraphEnd||/^(?:该参照|此参照|上述参照|该字段|其候选|其中|左侧|右侧)/u.test(value)),start=null,end=null;
  if(/^\s*(?:\d+[.、)]|#{1,6})/u.test(value)&&!owns(value))activeOwner=false;
  const flush=()=>{if(start!=null){clauses.push({text:text.slice(start,end),start,end});start=null;end=null;}};
  for(const part of clauseParts(value,{enumeration:declarationList,label})){
   const partText=part[0].trim(),own=owns(partText);
   if(deferredClause(partText)||/^(?:未来|后续)/u.test(partText)||/(?:仅|只)(?:在|当)?(?:以后|后续|未来|将来)/u.test(partText)){flush();active=false;continue;}
   if(own){if(!active)flush();active=true;}
   else if(declarationList||newSubject.test(partText.replace(/^本次/u,''))||/^[^（(]{1,24}[（(]/u.test(partText)||base>=paragraphEnd&&namedDocumentReferenceObject(partText)||/^(?:说明|提示|注释)[:：]/u.test(partText)||/^[^：:，,|]{1,28}[:：]/u.test(partText)||/^\s*\d+[.、)]/u.test(partText)){flush();active=false;activeOwner=false;paragraphEnd=-1;}
   if(active){const offset=part[0].search(/\S/u);start??=base+part.index+Math.max(0,offset);end=base+part.index+part[0].trimEnd().length;}
  }
  flush();if(owns(value)||active)activeOwner=active;
 }
 return {source:text,clauses,sourceIssue:office?.sourceIssue,policyConstraints:office?.policyConstraints||[]};
}
function affirmative(text,pattern){
 const matches=[];
 for(const match of text.matchAll(new RegExp(pattern.source,pattern.flags.replace('g','')+'g'))){
  const preceding=text.slice(0,match.index).split(/[，,:：]/u).at(-1);
  if(/(?:不(?:需要|使用|采用|要求|支持|是|做|用|要)?|无需|无须|不要|不得|禁止|取消|并非|而非|非)[^，,:：]{0,10}$/u.test(preceding))continue;
  matches.push(match);
 }
 return matches;
}
function factsFor({text,officeProperty}){
 const facts=[],add=(feature,value,pattern)=>{if(affirmative(text,pattern).length)facts.push({feature,value});};
 if(officeProperty==='type'&&!isGenericDocumentReferenceDeclaration(text)){const declared=resolveDocumentInputType(text.trim()).declared;if(declared?.control==='reference'&&declared.reference?.kind)facts.push({feature:'kind',value:declared.reference.kind});}
 const selectedObjects=affirmative(text,/(?:选择|选取|选中|引用|关联|来自)(?:已有|企业|业务)?(组织|部门|公司|人员|员工|经办人|负责人|供应商|客户|物料|仓库|币种|项目|合同|协议)(?:档案|记录|对象|ID|参照)/iu);
 const objects=selectedObjects.length?selectedObjects:affirmative(text,/(组织|部门|公司|人员|员工|经办人|负责人|供应商|客户|物料|仓库|币种|项目|合同|协议)(?:树形?|列表|表格|单表)?参照/u);
 for(const match of objects){const identity=explicitDocumentReferenceObject(match[1]+'参照')?.referenceObject;if(identity)facts.push({feature:'object',value:identity});}

 add('feature','classification-filter',/(?:左侧?[^，。；;]{0,10}|分类)树[^。；;]{0,35}(?:过滤|筛选|筛出|筛记录|筛右侧)|按[^，。；;]{0,15}(?:年份|分类)[^。；;]{0,30}(?:过滤|筛选|筛记录)/u);
 add('feature','classification-filter',/左侧?[^，。；;]{0,18}(?:分类|组织|部门)?树[^。；;]{0,45}右侧[^。；;]{0,20}(?:该|所选|当前)(?:分类|节点|组织|部门)(?:下|内)[^。；;]{0,20}(?:记录|员工|人员|物料|客户|供应商|候选)/u);
 add('feature','tree-table',/左树右表(?:格)?|树表(?:格)?(?:参照|档案)?|RefTableTree/iu);
 add('feature','tree-table',/左侧?[^。；;]{0,20}树[^。；;]{0,35}(?:过滤|筛选)[^。；;]{0,15}右侧?[^。；;]{0,15}(?:表格|表)/u);
 add('feature','hierarchical-table',/树状表(?:格)?(?:参照)?|层级表格参照/u);
 add('feature','tree-card',/左树右卡(?:片)?|树卡(?:片)?(?:参照)?|树节点[^。；;]{0,35}(?:右侧|详情)[^。；;]{0,15}(?:核验|查看详情)/u);
 add('feature','transfer',/穿梭参照|穿梭[^。；;]{0,35}(?:移入|移出|移动|迁移|目标集合)|(?:移入|移出|迁移)[^。；;]{0,25}(?:源|目标)集合/u);
 add('feature','multi-dimensional',/多(?:个)?维(?:度)?[^。；;]{0,20}(?:批量|选择|参照)/u);
 add('feature','cascade',/级联(?:选择|参照|候选|控件)|级联[^。；;]{0,12}(?:省|市|区)/u);
 add('feature','upstream-dependency',/(?:根据(?:所选|已选|选中的)|根据[^，。；;]{0,12}(?:组织|部门|公司|上游字段|前置字段)|依赖|按所选)[^，。；;]{1,25}(?:过滤|筛选|联动|候选)|(?:改变|切换|变更)后[^。；;]{0,25}(?:清除|清空|失效|重新加载)/u);
 add('feature','search-first',/(?:必须|需要|要求)?先(?:输入[^，。；;]{0,12})?(?:搜索|检索)[^。；;]{0,20}(?:再|才)(?:显示|加载|查出|返回)?(?:候选|结果|档案)?/u);
 if(affirmative(text,/(?:首次|初次)打开不(?:查询|加载|显示)(?:全部|所有)/u).length&&affirmative(text,/(?:选择(?:分类|节点)|输入(?:关键词|关键字|搜索词))[^。；;]{0,20}后(?:再|才)?(?:查询|加载|显示)/u).length)facts.push({feature:'feature',value:'search-first'});
 add('feature','history-favorites',/(?:支持|需要|提供|显示|启用)[^，。；;]{0,12}(?:历史记录|历史选择|最近使用|收藏)/u);
 add('feature','quick-create',/(?:支持|需要|提供|允许)[^，。；;]{0,12}(?:快速新增|快捷新增|快速新建)(?:档案|对象)?/u);
 add('feature','dropdown-tree',/下拉树(?:形)?(?:参照|选择)/u);
 add('feature','selected-panel',/(?:常驻|始终|一直|固定)(?:显示|展示|可见)?已选[^。；;，,]{0,8}(?:区域|区|面板)|独立已选(?:区域|区|面板)/u);
 add('presentation','dropdown',/下拉树(?:形)?(?:参照|选择)|轻量下拉|下拉列表参照/u);
 add('presentation','dialog',/弹窗(?:列表|表格|单表|树)(?:参照)?|模态(?:列表|表格|树)参照/u);
 if(affirmative(text,/弹窗列表参照|模态列表参照/u).length)facts.push({feature:'kind',value:'table'});
 else add('kind','list',/(?:业务)?列表参照|RefList/iu);
 add('kind','tree',/(?:树|树形)参照|RefTree(?!Table)/iu);
 add('kind','table',/(?:表格|单表|普通表)参照|RefTable(?!Tree)/iu);
 if(affirmative(text,/(?:无|没有)(?:层级|上下级|父子关系)|平面(?:档案|候选|数据)/u).length&&affirmative(text,/轻量下拉|轻量选择|只需(?:名称|标签)|只显示(?:名称|标签)/u).length&&affirmative(text,/仅供.*角色|全部可选|完整可选|完整集合|完整候选|名称和稳定ID|名称与ID|只需名称/u).length)facts.push({feature:'kind',value:'list'});
 if(affirmative(text,/(?:真实)?(?:上下级|父子|节点)层级[^。；;]{0,25}(?:选择|选中)[^。；;]{0,15}节点|按真实[^。；;]{0,15}层级选择[^。；;]{0,15}节点/u).length)facts.push({feature:'kind',value:'tree'},{feature:'selectionTarget',value:'node'},{feature:'treeRole',value:'selection'});
 if(/真实(?:父子关系|上下级)/u.test(text)&&/选中[^。；;]{0,15}(?:本身|节点)/u.test(text))facts.push({feature:'kind',value:'tree'},{feature:'selectionTarget',value:'node'},{feature:'treeRole',value:'selection'});
 add('multiple',true,/多选|选择多个|可选多个/u);
 add('multiple',false,/单选|选择一条记录|选择一个节点|候选选择一个|(?:只(?:允许|能)?|仅(?:允许|能)?)(?:选择|选)(?:一条|一个)/u);
 if(officeProperty==='selectionMode'&&/^(?:single|multiple)$/iu.test(text.trim()))facts.push({feature:'multiple',value:/^multiple$/iu.test(text.trim())});
 if(/按[^。；;]{0,45}(?:两|三|四|多|\d+)列(?:识别|展示|显示)|展示[^。；;]{0,35}(?:两|三|四|多|\d+)列/u.test(text)&&/(?:识别|选择)[^。；;]{0,12}记录/u.test(text))facts.push({feature:'kind',value:'table'},{feature:'selectionTarget',value:'record'});
 const namedColumns=affirmative(text,/(?:选择|选取|识别|区分)时[^，。；;]{0,12}(?:查看|显示|展示)([^，。；;]+)/u).some(match=>{
  const names=match[1].split(/[、]|(?:和|及|与)/u).map(name=>name.trim());
  return names.length>=2&&names.every(name=>name&&name.length<=24&&!/(?:按钮|操作|列表|图表|详情|弹窗|结果|表格|记录)$/u.test(name));
 });
 if(namedColumns)facts.push({feature:'kind',value:'table'},{feature:'selectionTarget',value:'record'});
 for(const f of facts.filter(f=>f.feature==='feature')){
  if(['tree-table','hierarchical-table','tree-card','transfer','multi-dimensional'].includes(f.value))facts.push({feature:'kind',value:f.value});
  if(f.value==='classification-filter')facts.push({feature:'treeRole',value:'classification-filter'},{feature:'selectionTarget',value:'record'});
  if(f.value==='tree-card')facts.push({feature:'treeRole',value:'verification'},{feature:'selectionTarget',value:'node'});
 }
 return facts;
}
// Boolean controls, finite enums and temporal granularity are independent of archive references.
function checkboxChoice(clause){
  const text=clause.text,source={kind:'text',start:clause.start,end:clause.end};
  if(!/多选|勾选组|复选框组|checkbox[\s-]*group/iu.test(text)&&affirmative(text,/勾选(?:框|控件)?|复选框|checkbox/iu).length)return {declaredControl:'type:checkbox',field:{semantic:'boolean',proposedType:'checkbox'},sourceQuote:text,source};
  return null;
}
function clauseChoice(clause,options){
  const text=clause.text,source={kind:'text',start:clause.start,end:clause.end};
  if(affirmative(text,/普通文本|单行文本|文本输入/u).length||clause.officeProperty==='type'&&/^(?:text|文本|字符串)$/iu.test(text.trim()))return {declaredControl:'text',field:{semantic:'text',proposedType:'text'},sourceQuote:text,source};
  if(affirmative(text,/普通下拉|普通Select|固定下拉|固定枚举|有限枚举/iu).length||clause.officeProperty==='type'&&/^(?:select|枚举|下拉)$/iu.test(text.trim())){
   let values=null;
   const after=/固定(?:枚举|下拉)[，,:：]\s*([^。；;]+)/u.exec(text),before=/为\s*(.+?)的固定枚举/u.exec(text);
   // Only a complete comma-delimited reference disclaimer ends the enum.
   // Quoted labels, longer words and enumeration continuations remain candidates.
   const trailingReferenceNote=/[，,]\s*不(?:使用|采用)(?:业务)?(?:档案(?:参照)?(?:控件)?|参照(?:控件)?|控件)(?=\s*(?:[，,。；;]|$))/u;
   const raw=(after?.[1]||before?.[1]||'').split(/[，,](?:不是|不属于|无需|不需要)/u)[0].split(trailingReferenceNote)[0].replace(/[。；;]$/u,'').trim();
   if(raw){const labels=raw.split(/[、，,]|(?:或)/u).map(x=>x.trim()).filter(Boolean);if(labels.length>1&&labels.every(x=>x.length<=30&&!/[：:。；;]/u.test(x)))values=labels.map(value=>({value,label:value}));}
   return {declaredControl:'select',field:{semantic:'category',proposedType:'select',...(values?{options:values,optionSource:{kind:'provided',label:'原文明确固定枚举',sourceQuote:text,source}}:{})},sourceQuote:text,source};
  }
  if(affirmative(text,/(?:会计|核算|财务)期间/u).length)return {declaredControl:'period',field:{semantic:'period',proposedType:'select',control:'period'},sourceQuote:text,source};
  const monthChoices=/(?:普通年月选择|月份选择器)[，,]\s*(?:仅可选|可选)\s*(\d{4}-(?:0[1-9]|1[0-2])(?:\s*(?:或|、)\s*\d{4}-(?:0[1-9]|1[0-2]))*)(?:[，,]无关账限制)?[。；;]?$/u.exec(text);
  if((options.scope||options.context)!=='query'&&monthChoices&&affirmative(text,/普通年月选择|月份选择器/u).length){
   const months=[...new Set(monthChoices[1].split(/\s*(?:或|、)\s*/u))].sort();
   const index=month=>Number(month.slice(0,4))*12+Number(month.slice(5));
   if(index(months.at(-1))-index(months[0])+1===months.length)return {declaredControl:'temporal:month',field:{semantic:'temporal',proposedType:'text',control:'temporal',temporal:{kind:'month',min:months[0],max:months.at(-1)}},sourceQuote:text,source};
   return {declaredControl:'select',field:{semantic:'category',proposedType:'select',options:months.map(value=>({value,label:value})),optionSource:{kind:'provided',label:'原文明示可选月份',sourceQuote:text,source}},sourceQuote:text,source};
  }
  if((options.scope||options.context)!=='query'&&affirmative(text,/任意(?:年月|月份)|月份选择器|自由选择月份/u).length)return {declaredControl:'temporal:month',field:{semantic:'temporal',proposedType:'text',control:'temporal',temporal:{kind:'month'}},sourceQuote:text,source};
 return null;
}
function fieldChoiceEntries(clauses,options){
 const entries=clauses.flatMap(clause=>[checkboxChoice(clause),clauseChoice(clause,options)].filter(Boolean).map(choice=>({clause,choice})));
 return entries.some(entry=>entry.clause.officeProperty==='type')?entries.filter(entry=>entry.clause.officeProperty!=='name'):entries;
}
// Read the same scoped original-source binding used by the validator. A generic
// or undecided declaration still belongs to that scope, even without shape facts.
// A read-only import bound must be declared for this field in an active detail clause.
const minimumPageName=value=>String(value||'').trim().replace(/详情(?:页面|页)$/u,'详情');
// Clause offsets use UTF-16 code units; masking must preserve surrogate-pair length.
const maskMinimumSource=text=>text.replace(/[^\r\n]/g,' ');
function minimumSourceVisibility(source,{pageTitle,pageTitles=[]}={}){
 const definitions=documentScenarioDefinitionSource(source).replace(/<!--[\s\S]*?(?:-->|$)/gu,maskMinimumSource);
 const names=pageTitles.map(minimumPageName),wanted=minimumPageName(pageTitle);
 const heading=line=>{
  const markdown=/^ {0,3}(#{1,6})[ \t]+(.+?)[ \t]*$/u.exec(line);
  const text=(markdown?markdown[2].replace(/[ \t]+#+[ \t]*$/u,''):line.trim());
  const explicit=/^(?:页面|page)[ \t]*[:：][ \t]*(.+)$/iu.exec(text);
  if(!markdown&&!explicit)return null;
  const name=minimumPageName(explicit?explicit[1]:text);
  const generic=/^(?:明细|表体|子表|字段|详情|列表|编辑|查询|看板)(?:字段|列表|页面|页)?$/u.test(name);
  return {level:markdown?markdown[1].length:0,name,page:!!explicit||names.includes(name)||!generic&&/(?:详情|列表|编辑|查询|看板|工作台)(?:页面|页)?$/u.test(name),inactive:/历史|旧版|以往|未来|后续|将来|假设|示例|如果|仅当|仅在/u.test(text)};
 };
 const lines=definitions.split(/(\r\n|\n|\r)/u),hasPages=lines.some(line=>heading(line)?.page);
 const ambiguous=!!wanted&&names.filter(name=>name===wanted).length>1;
 const sections=[];let currentPage=null;
 const visible=lines.map(line=>{
  if(/^(?:\r\n|\n|\r)$/u.test(line))return line;
  const next=heading(line);
  if(next){while(sections.length&&sections.at(-1).level>=next.level)sections.pop();sections.push(next);if(next.page)currentPage=next.name;}
  const allowed=!ambiguous&&!sections.some(section=>section.inactive)&&(!wanted||!hasPages||currentPage===wanted);
  return allowed?line:maskMinimumSource(line);
 }).join('');
 return {visible,sourceIssue:ambiguous?'Readonly minimum page title is ambiguous':null};
}
function readonlyMinimumDeclarations(field,source,parsedInput,context={}){
 if(typeof source!=='string')return {declarations:[],sourceIssue:null};
 if(!parsedInput&&(['docx','xlsx'].includes(field.source?.kind)||/【(?:第\d+表|工作表：[^】]+)】/u.test(source)))return {declarations:[],sourceIssue:'Readonly minimum requires verified Office cell ownership'};
 const bound=fieldClauses(field,{source,scope:'detail',parsedInput}),scope=minimumSourceVisibility(source,context),declarations=[];
 if(bound.sourceIssue||scope.sourceIssue)return {declarations,sourceIssue:bound.sourceIssue||scope.sourceIssue};
 const prefix=field.label+'为非负数字';
 for(const clause of bound.clauses){
  if(!clause.text.startsWith(prefix)||scope.visible.slice(clause.start,clause.end)!==clause.text)continue;
  const suffix=/^([，,]保留([0-9]+)位小数)?[。；;]?$/u.exec(clause.text.slice(prefix.length));
  if(!suffix)continue;
  const before=source.slice(0,clause.start).split(/[。！？!?；;\r\n]/u).at(-1);
  if(!clause.officeProperty&&/(?:如果|假如|仅当|仅在|(?:^|[，,:：])\s*若|当[^，,]*时)/u.test(before))continue;
  declarations.push({sourceQuote:clause.text,...(suffix[2]!==undefined?{precision:Number(suffix[2])}:{})});
 }
 return {declarations,sourceIssue:null};
}
export function hasReadonlyNonnegativeDetailQuote(field,source,parsedInput,context={}){
 const quote=field.minimumSourceQuote;
 if(typeof quote!=='string'||!quote.trim())return false;
 const audit=readonlyMinimumDeclarations(field,source,parsedInput,context);
 return !audit.sourceIssue&&audit.declarations.some(item=>item.sourceQuote===quote&&(item.precision===undefined||item.precision===field.precision));
}

// Shared by public materialization and acceptance: an omitted bound is a source
// mismatch even when records are empty. Never invent a minimum, quote or review.
export function assertReadonlyDetailMinimumSources(pages,{source,parsedInput}={}){
 const detail=page=>page?.kind==='detail'||page?.template==='DetailPageTinperTemplate';
 const details=(Array.isArray(pages)?pages:[]).filter(detail),pageTitles=details.map(page=>page.reviewPage||page.title);
 for(const page of details){
  const context={pageTitle:page.reviewPage||page.title,pageTitles};
  for(const [key,table]of Object.entries(page.config?.tables||{})){
   const tab=page.config?.tabs?.find(item=>'detail-'+item.key===key);
   if(!key.startsWith('detail-')||!tab||tab.relatedRecords)continue;
   for(const col of table.columns||[]){
    if(col?.type!=='number'||col.editable!==false||col.formula||col.visibleWhen||col.control||col.protectedDisplay)continue;
    const where=page.key+'.'+key+'.'+col.key,audit=readonlyMinimumDeclarations(col,source,parsedInput,context);
    fail(!audit.sourceIssue,where+': '+audit.sourceIssue);
    const declared=col.min!=null||col.exclusiveMin!=null||col.minimumSourceQuote!=null;
    if(!audit.declarations.length&&!declared)continue;
    fail(col.min===0&&col.exclusiveMin==null,where+' requires min:0 for its original nonnegative detail declaration');
    fail(hasReadonlyNonnegativeDetailQuote(col,source,parsedInput,context),where+' requires the same-field current-page minimumSourceQuote and matching precision');
   }
  }
 }
}

// A query declaration vetoes inherited header controls; this supplies no positive evidence.
export function hasIndependentDocumentQuerySource(field,{source,parsedInput}={}){
 if(parsedInput?.fields?.some(item=>item.scope?.section==='query'&&cleanLabel(item.name)===cleanLabel(field.label)))return true;
 return fieldClauses({label:field.label},{source,scope:'query',requireExplicitScope:true}).clauses.length>0;
}
export function hasDocumentFieldSourceDeclaration(field,options={}){
 const bound=fieldClauses(field,{...options,scope:options.scope||options.context||field.scope});
 return Boolean(bound.clauses.length||bound.policyConstraints?.length||bound.sourceIssue);
}
export function analyzeDocumentFieldChoice(field,options={}){
 const {clauses,sourceIssue}=fieldClauses(field,{...options,scope:options.scope||options.context||field.scope});
 return sourceIssue?null:fieldChoiceEntries(clauses,options)[0]?.choice||null;
}
// Only use a source-bound flat domain to supply an editor when its field has
// no explicit input contract. Field ownership is shared with control inference.
export function hasDeclaredDocumentEditor(field,options){
 const {clauses,sourceIssue}=fieldClauses(field,options);
 if(sourceIssue||fieldChoiceEntries(clauses,options).length)return true;
 const descriptions=[field.source?.cells?.description?.raw,...clauses.map(clause=>clause.text)];
 return descriptions.some(text=>text&&(affirmative(text,/自由(?:文本|输入|填写|录入)|手工(?:输入|录入)|文本框/u).length||
  /(?:禁止|不用|不使用|不允许|不要)(?:固定)?(?:下拉|枚举)/u.test(text)));
}
function percentLimit(value,label){
 const match=/^([^：:，,。；;]+?)(?:均|都)?最多(?:保留)?\s*([0-8零一二两三四五六七八])\s*位小数[。；;]?$/u.exec(value.trim());
 if(!match||/如果|若|假如|历史|旧版|以后|不要求/u.test(match[1]))return null;
 const names=match[1].split(/和|与|及|、/u);
 if(!names.some(name=>name.trim().replace(/[%％]$/u,'')===label))return null;
 return Number(match[2].replace('两','二').replace(/[零一二三四五六七八]/u,value=>'零一二三四五六七八'.indexOf(value)));
}
export function declaredPercentDecimals(field,source){
 const label=field.label.replace(/[%％]$/u,'');
 const {clauses}=fieldClauses({...field,label},{source,scope:field.scope});
 const limits=new Set();
 for(const clause of clauses)for(const part of clause.text.split(/[，,；;。]/u)){
  const limit=percentLimit(part,label);
  if(limit!=null)limits.add(limit);
 }
 return [...limits];
}
export function declaredCurrencyUnits(field,source){
 const label=cleanLabel(field.label),units=new Set();
 const rule=new RegExp('^'+escaped(label)+'(?:字段)?\\s*(?:以(人民币元|万元|美元|欧元|元)为单位|单位(?:为|是|[：:])\\s*(人民币元|万元|美元|欧元|元))(?=$|[\\s。；;，,]|最多|保留)','u');
 for(const clause of fieldClauses({...field,label},{source,scope:field.scope}).clauses){
  for(const part of clause.text.split(/[，,；;]/u)){
   const match=rule.exec(part.trim());
   if(match)units.add(match[1]||match[2]);
  }
 }
 return [...units];
}
function policyField(constraint,field,clauses,options){
 const {property,value}=constraint;
 if(property==='type'){
  const {declared,type}=resolveDocumentInputType(value);
  if(declared)return structuredClone(declared);
  if(value==='期间'){
   const accounting=/(?:会计|核算|财务)期间$/u.test(cleanLabel(field.label))||fieldChoiceEntries(clauses,options).some(entry=>entry.choice.declaredControl==='period');
   return accounting?{proposedType:'select',control:'period'}:{proposedType:'text'};
  }
  return type?{proposedType:type}:null;
 }
 if(property==='selectionMode')return ['single','multiple'].includes(value)?{proposedType:'select',control:'reference',reference:{multiple:value==='multiple'}}:null;
 if(property==='reference'&&object(value))return {proposedType:'select',control:'reference',reference:structuredClone(value)};
 if(property==='temporal'&&object(value))return {proposedType:'text',control:'temporal',temporal:structuredClone(value)};
 return null;
}
const choiceKind=field=>field.control==='period'?'period':field.control==='temporal'?'temporal:'+field.temporal?.kind:field.proposedType==='select'?'select':field.proposedType==='text'?'text':'type:'+field.proposedType;
const policyCardinality=constraint=>constraint.property==='selectionMode'||constraint.property==='reference'&&typeof constraint.value?.multiple==='boolean'||constraint.property==='type'&&/单选|多选|single|multiple/iu.test(constraint.value);
export function analyzeDocumentReferenceScenario(field,options={}){
 const bound=fieldClauses(field,{...options,scope:options.scope||options.context||field.scope}),{source,sourceIssue}=bound,evidence=[];
 const policyConstraints=(bound.policyConstraints||[]).map(constraint=>({...constraint,field:policyField(constraint,field,bound.clauses,options)}));
 const policyFields=policyConstraints.filter(constraint=>constraint.property!=='selectionMode'&&constraint.field).map(constraint=>constraint.field);
 const policyRefs=policyConstraints.filter(constraint=>constraint.field?.control==='reference');
 const policyPlain=policyFields.filter(value=>value.control!=='reference');
 const plainEntities=new Set(policyConstraints.filter(constraint=>constraint.property==='type'&&constraint.field&&constraint.field.control!=='reference').map(constraint=>constraint.entityId));
 const clauses=bound.clauses.filter(clause=>clause.officeProperty!=='name'||!plainEntities.has(clause.officeEntityId));
 const unresolved=clauses.find(({text})=>/(?:展示(?:结构|方式)|参照(?:类型|形态|结构)|控件(?:类型|结构)|选型)[^。；;]{0,16}(?:尚待|仍待|尚未|仍未|未(?:能)?确定|待(?:业务)?确认|未明确)|(?:等待|待)(?:业务)?确认[^。；;]{0,15}(?:再选型|确定参照)|或者(?:使用|采用)?(?:表格|树|列表|文本|日期|期间)/u.test(text));
 const resolvedTypes=new Map(policyConstraints.filter(constraint=>constraint.property==='type').map(constraint=>[constraint.entityId,constraint]));
 const choices=fieldChoiceEntries(clauses,options).filter(entry=>entry.clause.officeProperty!=='name'||!resolvedTypes.has(entry.clause.officeEntityId)),choice=choices[0]?.choice,explicitOfficeChoice=choices.some(entry=>entry.clause.officeProperty==='type');
 for(const clause of clauses.filter(clause=>!explicitOfficeChoice||clause.officeProperty!=='name'))for(const fact of factsFor(clause)){
  const resolved=clause.officeProperty==='name'?resolvedTypes.get(clause.officeEntityId):null;
  // A resolved type replaces name-based control hints. Generic references still
  // inherit an explicit name structure; an undecided count remains independent.
  if(resolved&&fact.feature!=='object'&&!(fact.feature==='multiple'&&!policyCardinality(resolved))&&!isGenericDocumentReferenceDeclaration(resolved.value))continue;
  const row={...fact,sourceQuote:clause.text,source:{kind:'text',start:clause.start,end:clause.end}};
  if(!evidence.some(e=>stable(e)===stable(row)))evidence.push(row);
 }
 // A confirmed generic UI type keeps its legacy list default only when no
 // independent source declaration supplies a more specific supported structure.
 if(!evidence.some(item=>item.feature==='kind'))for(const clause of clauses.filter(clause=>clause.officeProperty==='type'&&isGenericDocumentReferenceDeclaration(clause.text)))
  evidence.push({feature:'kind',value:'list',sourceQuote:clause.text,source:{kind:'text',start:clause.start,end:clause.end}});
 const sourceKinds=[...new Set(evidence.filter(e=>e.feature==='kind').map(e=>e.value))],complex=sourceKinds.filter(k=>!supported.has(k)||k==='tree-table'),simple=sourceKinds.filter(k=>supported.has(k)&&k!=='tree-table');
 for(const constraint of policyConstraints)if(constraint.property==='type'&&isGenericDocumentReferenceDeclaration(constraint.value)&&sourceKinds.length===1&&supported.has(sourceKinds[0]))constraint.field.reference.kind=sourceKinds[0];
 const policyKinds=[...new Set(policyRefs.map(item=>item.field.reference?.kind).filter(Boolean))];
 const policyObjects=[...new Set(policyRefs.map(item=>item.field.referenceObject).filter(Boolean))];
 const policyInvalid=policyConstraints.some(constraint=>!constraint.field),policyConflict=policyKinds.length>1||policyObjects.length>1||policyPlain.length>0&&policyRefs.length>0||new Set(policyPlain.map(choiceKind)).size>1||policyKinds.some(kind=>sourceKinds.some(sourceKind=>sourceKind!==kind));
 const choiceConflict=policyConflict||choice&&(new Set(choices.map(entry=>entry.choice.declaredControl)).size>1||evidence.some(e=>['kind','feature'].includes(e.feature))||policyRefs.length>0||policyPlain.some(value=>choiceKind(value)!==choice.declaredControl))||policyPlain.length>0&&evidence.some(e=>['kind','feature'].includes(e.feature));
 const noReference={status:'NOT_REFERENCE',scenario:{version:1,requiredFeatures:[],evidence:[]},pending:[],...(policyConstraints.length?{policyConstraints}:{})};
 if(choice&&!unresolved&&!sourceIssue&&!policyInvalid&&!choiceConflict)return {...noReference,...choice};
 if(policyPlain.length&&!unresolved&&!sourceIssue&&!policyInvalid&&!choiceConflict)return noReference;
 const sourceObjects=[...new Set(evidence.filter(e=>e.feature==='object').map(e=>e.value))];
 const identity=policyObjects.length===1?policyObjects[0]:sourceObjects.length===1?sourceObjects[0]:namedDocumentReferenceObject(cleanLabel(field.label))?.referenceObject;
 const scenario={version:1,...(identity?{object:identity}:{}),requiredFeatures:[...new Set(evidence.filter(e=>e.feature==='feature').map(e=>e.value))].sort(),evidence};
 const requestedKind=complex.length===1?complex[0]:sourceKinds.length===1?sourceKinds[0]:null;
 if(requestedKind)scenario.requestedKind=requestedKind;
 for(const prop of ['presentation','selectionTarget','treeRole']){const values=[...new Set(evidence.filter(e=>e.feature===prop).map(e=>e.value))];if(values.length===1)scenario[prop]=values[0];}
 if(!(field.control==='reference'||field.reference!=null||field.referenceObject!=null||sourceObjects.length||sourceKinds.length||scenario.requiredFeatures.length||unresolved||sourceIssue||choiceConflict||policyInvalid||policyRefs.length))return {status:'NOT_REFERENCE',scenario,pending:[],...(policyConstraints.length?{policyConstraints}:{})};
 const pending=[];
 if(sourceIssue)pending.push({code:'REFERENCE_SCENARIO_NEEDS_REVIEW',message:sourceIssue});
 if(policyInvalid)pending.push({code:'REFERENCE_SCENARIO_NEEDS_REVIEW',message:cleanLabel(field.label)+'已有输入策略裁决包含当前未支持的控件属性，需完成映射。'});
 if(choiceConflict)pending.push({code:'REFERENCE_SCENARIO_NEEDS_REVIEW',message:cleanLabel(field.label)+'当前原文或独立属性仍声明了不同控件或参照展示，必须裁决后再构建。'});
 if(unresolved)pending.push({code:'REFERENCE_SCENARIO_NEEDS_REVIEW',message:cleanLabel(field.label)+'原文明确展示结构仍待确认，不能由草案控件配置代替该决定。',sourceQuote:unresolved.text,source:{kind:'text',start:unresolved.start,end:unresolved.end}});
 if(sourceObjects.length>1||policyObjects.length&&sourceObjects.some(value=>!policyObjects.includes(value)))pending.push({code:'REFERENCE_SCENARIO_NEEDS_REVIEW',message:cleanLabel(field.label)+'来源声明了冲突的档案对象。'});
 const unfulfilled=scenario.requiredFeatures.filter(feature=>{
  if(feature==='tree-table'||feature==='classification-filter')return field.reference?.kind!=='tree-table'||!field.reference.categories?.length||!field.reference.columns?.length;
  if(feature==='selected-panel')return !field.reference?.selectedPanel||field.reference.multiple!==true;
  return true;
 });
 if(unfulfilled.length)pending.push({code:'REFERENCE_SCENARIO_NEEDS_REVIEW',message:cleanLabel(field.label)+'明确要求的参照能力尚未配置或未实现：'+unfulfilled.join('、'),features:unfulfilled});
 if(complex.length>1||!complex.length&&simple.length>1)pending.push({code:'REFERENCE_SCENARIO_NEEDS_REVIEW',message:cleanLabel(field.label)+'存在互相冲突的展示结构声明。'});
 const reference=structuredClone(field.reference||{});
 for(const constraint of policyRefs)Object.assign(reference,structuredClone(constraint.field.reference||{}));
 if(requestedKind&&supported.has(requestedKind)){reference.kind=requestedKind;if(requestedKind!=='tree'){delete reference.checkStrictly;delete reference.checkedStrategy;}if(!['table','tree-table'].includes(requestedKind)){delete reference.columns;delete reference.pageSize;}}
 const columnDeclarations=[...new Set(clauses.map(clause=>directTableColumnLabels(clause.text,cleanLabel(field.label))).filter(Boolean).map(names=>JSON.stringify(names)))].map(item=>JSON.parse(item));
 let declaredColumns;
 if(reference.kind==='table'&&columnDeclarations.length){
  const labels=columnDeclarations[0],keys=labels.map(label=>standardDisplayColumnKeys.get(label));
  if(columnDeclarations.length!==1||keys.some(key=>!key)||new Set(keys).size!==keys.length){
   pending.push({code:'REFERENCE_SCENARIO_NEEDS_REVIEW',message:cleanLabel(field.label)+'的识别列声明冲突或仍缺明确字段映射。'});
  }else{
   declaredColumns=labels.map((label,index)=>({key:keys[index],label}));
   if(!reference.columns?.length)reference.columns=declaredColumns;
  }
 }
 const selections=[...new Set([...evidence.filter(e=>e.feature==='multiple').map(e=>e.value),...policyConstraints.filter(policyCardinality).map(item=>item.field?.reference?.multiple).filter(value=>typeof value==='boolean')])];
 if(selections.length===1)reference.multiple=selections[0];
 if(selections.length>1)pending.push({code:'REFERENCE_SCENARIO_NEEDS_REVIEW',message:cleanLabel(field.label)+'存在互相冲突的单选/多选声明。'});
 // Author configuration and candidate samples cannot establish archive structure.
 // Only field-bound source facts or verified input-policy decisions can resolve it.
 const hasStructureEvidence=supported.has(reference.kind)&&(sourceKinds.includes(reference.kind)||policyKinds.includes(reference.kind));
 if(!hasStructureEvidence&&!scenario.requiredFeatures.length)pending.push({code:'REFERENCE_SCENARIO_NEEDS_REVIEW',message:cleanLabel(field.label)+'尚缺展示结构依据（明确轻量选择、真实选中层级或识别列）；样例行数不能代替该依据。'});
 if(['table','tree-table'].includes(reference.kind)&&!(Array.isArray(reference.columns)&&reference.columns.length))pending.push({code:'REFERENCE_SCENARIO_NEEDS_REVIEW',message:cleanLabel(field.label)+'已明确表格参照，仍缺实际识别列定义。'});
 return {status:pending.length?'NEEDS_REVIEW':'SUPPORTED',scenario,reference,...(declaredColumns?{declaredColumns}:{}),...(identity?{referenceObject:identity}:{}),pending,...(policyConstraints.length?{policyConstraints}:{})};
}
function validatePolicyConstraints(field,constraints,ensure){
 for(const constraint of constraints||[]){
  const expected=constraint.field,message='REFERENCE_SCENARIO_MISMATCH: configured field contradicts verified input policy '+constraint.property+': '+field.label;
  if(!expected)continue;
  if(expected.control==='reference'){
   ensure(field.control==='reference',message);
   if(expected.reference?.kind)ensure(field.reference?.kind===expected.reference.kind,message);
   if(expected.referenceObject)ensure(field.referenceObject===expected.referenceObject,message);
   if(policyCardinality(constraint))ensure((field.reference?.multiple===true)===(expected.reference?.multiple===true),message);
   if(constraint.property==='reference')for(const [key,value]of Object.entries(expected.reference||{}))ensure(stable(field.reference?.[key])===stable(value),message);
  }else if(expected.control==='period')ensure(field.control==='period',message);
  else if(expected.control==='temporal')ensure(field.control==='temporal'&&stable(field.temporal)===stable(expected.temporal),message);
  else if(expected.proposedType==='select')ensure(field.control==null&&['select','text'].includes(field.type)&&Array.isArray(field.options),message);
  else ensure(field.control==null&&field.type===expected.proposedType,message);
 }
}
export function validateReferenceScenarioMetadata(value,ensure=fail){
 ensure(object(value),'REFERENCE_SCENARIO_MISMATCH: metadata must be an object');
 ensure(Object.keys(value).every(k=>['version','object','requestedKind','presentation','selectionTarget','treeRole','requiredFeatures','evidence'].includes(k))&&value.version===1,'REFERENCE_SCENARIO_MISMATCH: unsupported metadata shape/version');
 if(value.object!=null)ensure(DOCUMENT_REFERENCE_OBJECTS.includes(value.object),'REFERENCE_SCENARIO_MISMATCH: unknown object');
 if(value.requestedKind!=null)ensure(REFERENCE_SCENARIO_KINDS.includes(value.requestedKind),'REFERENCE_SCENARIO_MISMATCH: unknown kind');
 if(value.presentation!=null)ensure(REFERENCE_SCENARIO_PRESENTATIONS.includes(value.presentation),'REFERENCE_SCENARIO_MISMATCH: unknown presentation');
 if(value.selectionTarget!=null)ensure(REFERENCE_SCENARIO_TARGETS.includes(value.selectionTarget),'REFERENCE_SCENARIO_MISMATCH: unknown selection target');
 if(value.treeRole!=null)ensure(REFERENCE_SCENARIO_TREE_ROLES.includes(value.treeRole),'REFERENCE_SCENARIO_MISMATCH: unknown tree role');
 ensure(Array.isArray(value.requiredFeatures)&&value.requiredFeatures.every(f=>REFERENCE_SCENARIO_FEATURES.includes(f))&&new Set(value.requiredFeatures).size===value.requiredFeatures.length,'REFERENCE_SCENARIO_MISMATCH: unknown/duplicate feature');
 ensure(Array.isArray(value.evidence)&&value.evidence.length<=128,'REFERENCE_SCENARIO_MISMATCH: invalid evidence');
 for(const e of value.evidence||[]){
  ensure(object(e)&&Object.keys(e).every(k=>['feature','value','sourceQuote','source'].includes(k))&&REFERENCE_SCENARIO_EVIDENCE.includes(e.feature),'REFERENCE_SCENARIO_MISMATCH: unknown evidence feature');
  ensure((typeof e.value==='string'||typeof e.value==='boolean')&&typeof e.sourceQuote==='string'&&e.sourceQuote.trim(),'REFERENCE_SCENARIO_MISMATCH: invalid evidence value/quote');
  const allowedValues={object:DOCUMENT_REFERENCE_OBJECTS,kind:REFERENCE_SCENARIO_KINDS,presentation:REFERENCE_SCENARIO_PRESENTATIONS,selectionTarget:REFERENCE_SCENARIO_TARGETS,treeRole:REFERENCE_SCENARIO_TREE_ROLES,feature:REFERENCE_SCENARIO_FEATURES};
  ensure(e.feature==='multiple'?typeof e.value==='boolean':allowedValues[e.feature]?.includes(e.value),'REFERENCE_SCENARIO_MISMATCH: unsupported evidence value');
  ensure(object(e.source)&&Object.keys(e.source).every(k=>['kind','start','end'].includes(k))&&e.source.kind==='text'&&Number.isInteger(e.source.start)&&Number.isInteger(e.source.end)&&e.source.start>=0&&e.source.end>e.source.start,'REFERENCE_SCENARIO_MISMATCH: invalid evidence locator');
 }
 return value;
}
export function validateDocumentReferenceScenario(field,options={}){
 const ensure=options.ensure||fail,result=analyzeDocumentReferenceScenario(field,options);
 if(result.declaredControl){
  const expected=result.declaredControl;
  ensure(expected==='type:checkbox'?field.control==null&&field.type==='checkbox'&&field.options===undefined:expected==='text'?field.control==null&&[undefined,'text'].includes(field.type):expected==='select'?field.control==null&&['select','text'].includes(field.type):expected==='period'?field.control==='period':field.control==='temporal'&&field.temporal?.kind==='month','REFERENCE_SCENARIO_MISMATCH: configured control contradicts original checkbox/enum/period/temporal evidence: '+field.label);
  if(expected==='select')ensure(Array.isArray(field.options),'REFERENCE_SCENARIO_MISMATCH: ordinary Select requires an explicit candidate array (empty is allowed): '+field.label);
  if(expected==='temporal:month'&&result.field.temporal.min)ensure(field.temporal.min===result.field.temporal.min&&field.temporal.max===result.field.temporal.max&&!field.temporal.range,'REFERENCE_SCENARIO_MISMATCH: month selection differs from original source: '+field.label);
  if(expected==='select'&&result.field.options){
   const labels=(field.options||[]).map(o=>String(typeof o==='object'?(o.label??o.text??o.value):o)).sort();
   ensure(stable(labels)===stable(result.field.options.map(o=>o.label).sort()),'REFERENCE_SCENARIO_MISMATCH: fixed enum candidates differ from original source: '+field.label);
  }
 }

 if(field.referenceScenario!=null){validateReferenceScenarioMetadata(field.referenceScenario,ensure);ensure(stable(field.referenceScenario)===stable(result.scenario),'REFERENCE_SCENARIO_MISMATCH: stored scenario differs from original field-bound source: '+field.label);}
 if(result.scenario.requiredFeatures.length===0&&supported.has(result.scenario.requestedKind)){
  ensure(field.control==='reference'&&field.reference?.kind===result.scenario.requestedKind,'REFERENCE_SCENARIO_MISMATCH: configured presentation differs from the source: '+field.label);
 }
 ensure(result.status!=='NEEDS_REVIEW','REFERENCE_SCENARIO_NEEDS_REVIEW: '+result.pending.map(p=>p.message).join(' '));
 validatePolicyConstraints(field,result.policyConstraints,ensure);
 if(result.status==='SUPPORTED'){
  const sourceObjects=[...new Set(result.scenario.evidence.filter(e=>e.feature==='object').map(e=>e.value))];
  if(sourceObjects.length===1&&field.referenceObject!=null)ensure(field.referenceObject===sourceObjects[0],'REFERENCE_SCENARIO_MISMATCH: archive identity differs from original source: '+field.label);
  ensure(field.control==='reference','REFERENCE_SCENARIO_MISMATCH: source reference was downgraded: '+field.label);
  if(result.scenario.requestedKind)ensure(field.reference?.kind===result.scenario.requestedKind,'REFERENCE_SCENARIO_MISMATCH: presentation differs from original source: '+field.label);
  if(result.declaredColumns)ensure(stable(field.reference?.columns?.map(({key,label})=>({key,label})))===stable(result.declaredColumns),'REFERENCE_SCENARIO_MISMATCH: identifying columns differ from the source: '+field.label);
  const cardinality=[...new Set(result.scenario.evidence.filter(e=>e.feature==='multiple').map(e=>e.value))];
  if(cardinality.length===1)ensure((field.reference?.multiple===true)===cardinality[0],'REFERENCE_SCENARIO_MISMATCH: cardinality differs from original source: '+field.label);
 }
 return result;
}
