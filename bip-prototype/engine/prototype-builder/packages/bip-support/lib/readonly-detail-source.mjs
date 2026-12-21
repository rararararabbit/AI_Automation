// Read-only remains an explicit exception to the template default. A generic
// detail subject is usable only when the plan has one unambiguous detail view;
// quotations, inactive sections and conditional prose cannot supply evidence.
export function directReadonlyDetail(source,quote,title,detailTitles=[title]){
 if(![source,quote,title].every(value=>typeof value==='string'&&value.trim())||!source.includes(quote))return false;
 if(!Array.isArray(detailTitles)||!detailTitles.length||detailTitles.some(value=>typeof value!=='string'||!value.trim())||detailTitles.filter(value=>value===title).length!==1)return false;
 const clean=value=>value.trim().replace(/[。；;！？!?]+$/u,'').trim(),sentence=clean(quote);
 const escape=value=>value.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&');
 // Only the terminal standard detail-page suffix varies; the business name stays exact.
 // Two declared views with this same canonical name remain ambiguous, even if their suffixes differ.
 const detailName=value=>value.replace(/详情(?:页面|页)$/u,'详情'),name=detailName(title),isTarget=value=>detailName(value)===name;
 if(detailTitles.filter(isTarget).length!==1)return false;
 const namedSubject=escape(name)+(/详情$/u.test(name)?'(?:页面|页)?':'');
 const predicate='(?:为|是)?(?:只读|仅供查看|仅供浏览|只能浏览|只允许浏览|禁止编辑|禁用编辑|不可编辑|不能编辑|不允许编辑|不支持编辑|无需编辑|不需要编辑)(?:[，,](?:仅供查看|仅供浏览|只能浏览|禁止编辑|不允许编辑))?';
 const navigationTarget='保存(?:成功)?后(?:进入|跳转到|跳转至)(?:同一|当前)(?:记录|单据)(?:的)?';
 const navigationTail='详情(?:页面|页)?(?:[，,](?:刷新重开|刷新及重开|刷新和重开)(?:后)?(?:保持|保留)已保存数据)?';
 const navigationSentence=new RegExp('^'+navigationTarget+'只读'+navigationTail+'$','u').test(sentence);
 const generic=/^详情(?:页面|页)?$/u,genericSentence=navigationSentence||new RegExp('^详情(?:页面|页)?'+predicate+'$','u').test(sentence);
 if(genericSentence?detailTitles.length!==1:!new RegExp('^'+namedSubject+predicate+'$','u').test(sentence))return false;
 const risk=/历史|旧版|旧方案|旧规则|原方案|此前|以前|曾经|之前|未来|备选|示例|举例|例如|假设|如果|假如|仅当|仅在|只有|除非|条件|待确认|尚未确认|暂不实施|暂不采用|仅供参考|引用|引文|转述|(?:^|[，,:：])若/u;
 const sections=[],parts=[],pairs={'“':'”','‘':'’','"':'"',"'":"'","\x60":"\x60"};
 let fence=null,quoted=null,inactiveProse=false;
 for(const raw of source.split(/\r?\n/u)){
  const mark=/^[ \t]{0,3}(\x60{3,}|~{3,})(.*)$/u.exec(raw);
  if(fence){if(mark&&mark[1][0]===fence[0]&&mark[1].length>=fence.length&&!mark[2].trim())fence=null;continue;}
  if(mark&&!quoted){fence=mark[1];continue;}
  let visible='';
  for(const char of raw){if(quoted){if(char===quoted)quoted=null;visible+=' ';}else if(pairs[char]){quoted=pairs[char];visible+=' ';}else visible+=char;}
  const heading=/^[ \t]{0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/u.exec(visible);
  if(heading){
   while(sections.length&&sections.at(-1).level>=heading[1].length)sections.pop();
   const pagePrefix=/^(?:页面|page)\s*[:：]\s*/iu.exec(heading[2]);
   const name=pagePrefix?heading[2].slice(pagePrefix[0].length):heading[2];
   sections.push({level:heading[1].length,name,explicitPage:!!pagePrefix,inactive:risk.test(name)});
   inactiveProse=false;continue;
  }
  if(/^[ \t]*(?:本次|当前|现行|现在)(?:的)?(?:需求|规则|方案)(?:如下)?[：:]?[ \t]*$/u.test(visible))inactiveProse=false;
  else if(/^[ \t]*(?:历史|旧版|旧方案|旧规则|原方案|此前|以前|曾经|之前|未来|备选|示例|举例|例如|假设|如果|假如|仅当|仅在|只有|除非|引用|引文|转述)/u.test(visible)||risk.test(visible)&&/[：:][ \t]*$/u.test(visible))inactiveProse=true;
  // An explicit foreign page owns its whole section, regardless of whether it is a list, editor or detail.
  const blocked=inactiveProse||sections.some(section=>section.inactive||(section.explicitPage&&!isTarget(section.name))||(/详情/u.test(section.name)&&!generic.test(section.name)&&!isTarget(section.name))||(detailTitles.some(value=>detailName(value)===detailName(section.name))&&!isTarget(section.name)));
  // The same page cannot hide a later editable override by spelling its heading with another suffix.
  for(const text of visible.split(/[。；;！？!?\n]/u).map(clean).filter(Boolean))parts.push({text,blocked:blocked||/^[ \t]*>/u.test(raw),section:sections.map(section=>detailName(section.name)).join('\0')});
 }
 const subject='(?:'+namedSubject+'|详情(?:页面|页)?)',change='(?:不再只读|取消只读|允许编辑|可编辑|改为可编辑|为可编辑|是可编辑|不是只读|并非只读)';
 const override=new RegExp('^(?:(?:本次|当前|现行|现在|但|但是|实际)[，,:：]?)?(?:'+subject+change+'|'+change+'|(?:该规则|此规则)(?:不采用|暂不实施|不生效))','u');
 const navigationOverride=new RegExp('^(?:(?:本次|当前|现行|现在|但|但是|实际)[，,:：]?)?'+navigationTarget+'(?:可编辑|非只读|不是只读)详情','u');
 return parts.some((part,index)=>{
  const previous=parts[index-1],unsafePrevious=previous&&!previous.blocked&&previous.section===part.section&&risk.test(previous.text);
  return part.text===sentence&&!part.blocked&&!unsafePrevious&&!parts.some(other=>!other.blocked&&other.section===part.section&&(override.test(other.text)||(navigationSentence&&navigationOverride.test(other.text))));
 });
}
