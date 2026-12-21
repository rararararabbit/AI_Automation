import crypto from 'node:crypto';
import {isFindingControlKey} from './review-mechanics.mjs';
import {assertDashboardShell} from './dashboard-shell-scope.mjs';
import {validateUsageIntent} from './usage-intent.mjs';

const own = (o, key) => Object.hasOwn(o, key);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const key = value => typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_-]*$/.test(value) && !['constructor','prototype','__proto__'].includes(value);
const copy = value => structuredClone(value);
const canonical = value => JSON.stringify(value, (_key, item) => object(item) ? Object.fromEntries(Object.keys(item).sort().map(name => [name, item[name]])) : item);
const hash = value => crypto.createHash('sha256').update(typeof value === 'string' ? value : canonical(value)).digest('hex');
const requireValue = (ok, message) => { if (!ok) throw Error('Dashboard planning: ' + message); };
const scalar = value => value === null || ['string','boolean'].includes(typeof value) || typeof value === 'number' && Number.isFinite(value);

// Referenced records and a dashboard's input controls are not additional page requests.
// Keep the original clause for evidence; inspect only its actual delivery portion.
function requestsDocumentPage(text) {
  let delivery = text;
  if (/^(?:根据|基于|使用|读取|汇总|分析|我有|已有|现有|此前|原来)/u.test(text)) {
    const candidates = text.matchAll(/(?:生成|制作|提供|交付|创建|新建|新增|增加|需要|另需|需(?!求)|希望|想|请)/gu);
    const request = [...candidates].find(match => {
      const before = text.slice(0, match.index), after = text.slice(match.index + match[0].length);
      // "已生成的录入页数据" is a source description, not a new request.
      return !/(?:已|已经|曾|曾经|此前|先前|以前|原来)$/u.test(before) && !/^的/u.test(after);
    });
    // After a source clause, keep the request's named subject as well as its
    // predicate ("费用录入页需要..."). Without a request, it stays source-only.
    const boundary = request ? Math.max(text.lastIndexOf('，', request.index), text.lastIndexOf(',', request.index)) : -1;
    delivery = request ? text.slice(boundary < 0 ? request.index : boundary + 1) : '';
  }
  const listDelivery=!/(?:^|[：:，,])\s*(?:如果|假如|假设|历史|旧版|示例|例如|此前)/u.test(delivery)&&(
    /(?:生成|制作|创建|设计|提供|交付|需要|请|帮我)[^。；;\r\n]{0,60}?(?:列表|台账)(?:页面|页)?(?=[，,。；;：:\s]|$)/u.test(delivery)
    || /(?:生成|制作|创建|设计|提供|交付)(?:一(?:个|张|份))?[ \t]*[【“「"][^】”」"\r\n]+[】”」"][ \t]*(?:页面|页|界面)/u.test(delivery)&&/(?:列表|台账)(?:字段|列)/u.test(delivery));
  if(listDelivery)return true;
  const page = /(?:录入|填写)[】」”’"')）]{0,2}(?:页面|页|界面)|编辑页|编辑页面|新增页|新增页面|表单|单据页面/u;
  if (page.test(delivery)
    || /(?:生成|制作|提供|交付).{0,16}单据(?:[，,、和与及]|$)/u.test(delivery)
    || /单据(?:和|与|及|、)看板.{0,8}(?:都|两者)/u.test(delivery)) return true;
  const control = /阈值|目标值|参数|筛选|查询(?:条件|参数|字段|值|项|框)|搜索|输入框/u;
  const continuation = /^(?:(?:否则|此时|那么|然后|再|仍|也|还|并|且|请)\s*)*(?:(?:允许|可以|可|支持|必须|应当|应|需要|需|要求)\s*)*$/u;
  // Split coordinated predicates before assigning their objects. A later control
  // configuration cannot erase an earlier, independent document-entry request.
  const parts = delivery.split(/[，,、：:]|(?:并且|并|而且|且|和|以及|同时)(?=\s*(?:(?:允许|可以|可|需要|需|必须|要求|支持)\s*)?(?:设置|配置|生成|制作|提供|交付|创建|新建|增加|录入|填写))/u);
  let controlContext = false;
  for (const raw of parts) {
    const part = raw.trim(), action = /录入|填写/u.exec(part);
    if (!action) {
      if (control.test(part)) controlContext = true;
      continue;
    }
    const before = part.slice(0, action.index).trim();
    const target = part.slice(action.index + action[0].length).trim();
    // These are document noun forms, not a list of allowed business names.
    // A control's own subject ("在筛选条件中...") still owns its input action.
    const controlObject = control.test(target) && /(?:菜单|条件|项|框)[】」”’"')）]{0,2}$/u.test(target);
    if (!control.test(before) && !controlObject && /^[^，,、：:。；;]*(?:单据|订单|单|表单)[】」”’"')）]{0,2}$/u.test(target)) return true;
    if (control.test(part)) {
      controlContext = true;
      continue;
    }
    // Only an omitted-subject continuation inherits the current sentence's
    // control. A new named subject such as "需费用录入" remains independent.
    if (controlContext && continuation.test(before) && !/(?:数据|明细|记录|信息)[】」”’"')）]{0,2}$/u.test(target)) continue;
    return true;
  }
  return false;
}

/** Page intent is a suggestion with original evidence, not a semantic review attestation. */
export function resolveDeliveryScope(source) {
  requireValue(typeof source === 'string', 'source must be text');
  const requests = [], rejected = [];
  const clauses = source.split(/[。！？!?；;\n]|[，,](?=\s*(?:同时|并且|另外|还要|不需要|无需|不要|只要|仅需))/u).map(s => s.trim()).filter(Boolean);
  const negative = /(?:不需要|无需|不要|不含|不做|不生成|不包含|禁止)(?:生成|制作|提供|交付|一个|一张)?(?:(?:数据|运营|经营|独立|费用|业务|原生|PC|pc|的){0,3})?(看板|仪表板|数据大屏|dashboard|经营分析|(?:单据|表单)(?:(?:录入|填写|编辑)(?:页面|页)?|页面|页)?|(?:录入|填写|编辑)(?:页面|页)?|(?:列表|台账)(?:页面|页)?)/gi;
  // Named business pages can be excluded without requiring a business-name
  // allowlist. Do not cross a contrast, another request, or a relative modifier
  // such as "生成不需要审批的费用录入页" (which still requests that page).
  const negativePage = /(?:不需要|无需|不要|不含|不做|不生成|不包含|禁止|不提供|不支持)(?:生成|制作|提供|交付)?(?:(?!但|而|另|还需|还要|同时|并且|只要|仅需|却|不过|仍需)[^的，,、：:。；;！？!?\n]){0,24}?(?:录入|填写|编辑|新增|列表|台账)(?:页面|页|界面)/gu;
  for (const clause of clauses) {
    const negated = [];
    const exclude = match => { negated.push(match); return ''; };
    const text = clause.replace(negativePage, exclude).replace(negative, exclude);
    const documentIntent = requestsDocumentPage(text);
    const dashboardIntent = /看板|仪表板|数据大屏|dashboard|经营分析|统计分析|分析页/iu.test(text)
      || /按.{0,60}(?:公司|组织|部门|期间|月份|月度).{0,80}(?:查看|统计|分析|比较|汇总)/u.test(text)
        && /用量|费用|成本|金额|销量|收入|利润|数量|总额|指标/u.test(text);
    for (const [kind, yes] of [['document', documentIntent], ['dashboard', dashboardIntent]]) {
      if (yes && !requests.some(item => item.kind === kind)) requests.push({kind, sourceQuote:clause});
    }
    rejected.push(...negated.map(sourceQuote => ({sourceQuote, reason:'explicit-exclusion'})));
  }
  const kinds = ['document','dashboard'].filter(kind => requests.some(item => item.kind === kind));
  return {version:1, scope:kinds.length === 2 ? 'both' : kinds[0] || 'unresolved', kinds, requests, rejected,
    explicitCombined:kinds.length === 2,
    pending:kinds.length ? [] : [{code:'DELIVERY_SCOPE_UNRESOLVED', sourceQuote:source}]};
}


/** Only explicit analysis/filter clauses can suggest a dimension; declarations and facts cannot. */
export function suggestDashboardFilters(source, fields = []) {
  requireValue(typeof source === 'string' && Array.isArray(fields), 'filter suggestions require source text and fields');
  const result={filters:[],pending:[]},requested=new Map();
  const compact=value=>String(value||'').replace(/[（(][^）)]*[）)]/gu,'').replace(/\s/g,'');
  const available=fields.filter(field=>key(field.key)&&typeof field.label==='string'&&field.label.trim());
  const categories=[
    {name:'company',pattern:/公司|^(?:company|companyId|companyName)$/iu,aliases:['公司']},
    {name:'department',pattern:/部门|^(?:department|departmentId|departmentName)$/iu,aliases:['部门']},
    {name:'organization',pattern:/组织|^(?:organization|org|orgId)$/iu,aliases:['组织']},
    {name:'period',pattern:/期间|月份|年月|账期|^(?:period|month)$/iu,aliases:['所属期间','期间','月份','年月','账期','月度']},
    {name:'region',pattern:/区域|地区|^(?:region|area)$/iu,aliases:['区域','地区']},
    {name:'channel',pattern:/渠道|^channel$/iu,aliases:['渠道']},
    {name:'product',pattern:/产品|^product$/iu,aliases:['产品']}
  ];
  const categoryFields=category=>{
    const matching=available.filter(field=>category.pattern.test(compact(field.label))||(category.name==='period'&&field.semantic==='period'));
    return matching.length||category.name!=='period'?matching:available.filter(field=>(field.type||field.proposedType)==='date');
  };
  const escaped=value=>value.replace(/[.*+?^\x24{}()|[\]\\]/g,'\\$&');
  const positions=(text,word)=>{
    const pattern=new RegExp(/^[A-Za-z0-9_-]+$/.test(word)?'(?<![A-Za-z0-9_-])'+escaped(word)+'(?![A-Za-z0-9_-])':escaped(word),'gu');
    return [...text.matchAll(pattern)].map(match=>({start:match.index,end:match.index+match[0].length}));
  };
  let fenced=false,unsafeSection=false;
  for(const raw of source.split(/\r?\n/)){
    const line=raw.trim();
    if(/^(?:\x60{3,}|~{3,})/.test(line)){fenced=!fenced;continue;}
    if(fenced)continue;
    if(/^#{1,6}\s/.test(line)){unsafeSection=/历史|旧版|此前|假设|条件/u.test(line);continue;}
    if(unsafeSection||/^(?:>|历史|旧版|此前|原方案|如果|假如|仅当|除非|参照候选|候选数据|事实数据)/u.test(line))continue;
    for(const quote of line.split(/[。；;！？!?]|[，,](?=\s*(?:不|无需|不要|仅|只|按|同时|另外|提供|显示|支持))/u).map(value=>value.trim()).filter(Boolean)){
      if(/^(?:表头字段|表体字段|明细字段|字段声明|历史|旧版|此前|原方案|如果|假如|仅当|除非|参照候选|候选数据|事实数据)/u.test(quote))continue;
      if(/(?:不需要|无需|不要|不提供|不支持|禁止|不按|不要求|不包含|不含(?!税)|不做|不生成)/u.test(quote))continue;
      if(!/(?:按.{1,80}(?:筛选|查询|查看|统计|分析|比较|汇总|分组)|(?:筛选|查询)(?:条件|维度|项)?[：:]|(?:筛选|查询|过滤|选择).{0,16}(?:维度|条件)|(?:提供|支持|设置|可按|仅按|只按).{1,80}(?:选择|筛选|查询|维度)|.{1,40}(?:维度|选择|筛选)$)/u.test(quote))continue;
      const by=/(?:按)(.{1,80}?)(?:筛选|查询|查看|统计|分析|比较|汇总|分组)/u.exec(quote);
      const control=/(?:提供|支持|设置)(.{1,80}?)(?:选择|筛选|查询|维度)/u.exec(quote);
      const list=/(?:筛选|查询)(?:条件|维度|项)?[：:](.+)$/u.exec(quote);
      const suffix=/^(.{1,40}?)(?:维度|选择|筛选)$/u.exec(quote);
      const dimensionText=(by?.[1]||control?.[1]||list?.[1]||suffix?.[1]||'').trim();
      if(!dimensionText)continue;
      const exact=[];
      for(const field of available){
        const label=compact(field.label);if(label.length<2)continue;
        for(const range of positions(dimensionText,label))exact.push({...range,field});
      }
      const maximal=exact.filter(hit=>!exact.some(other=>other!==hit&&other.start<=hit.start&&other.end>=hit.end&&(other.end-other.start)>(hit.end-hit.start)));
      const groups=new Map();
      for(const hit of maximal){const id=hit.start+':'+hit.end;if(!groups.has(id))groups.set(id,[]);groups.get(id).push(hit);}
      for(const hits of groups.values()){
        if(hits.length===1)requested.set(hits[0].field.key,{field:hits[0].field,quote});
        else result.pending.push({code:'FILTER_FIELD_AMBIGUOUS',dimension:dimensionText.slice(hits[0].start,hits[0].end),sourceQuote:quote,candidates:hits.map(hit=>({key:hit.field.key,label:hit.field.label,scope:hit.field.scope,source:hit.field.source??null}))});
      }
      for(const category of categories){
        const mentioned=category.aliases.some(alias=>positions(dimensionText,alias).some(range=>!maximal.some(hit=>range.start>=hit.start&&range.end<=hit.end)));
        if(!mentioned)continue;
        const candidates=categoryFields(category);
        if(candidates.length===1)requested.set(candidates[0].key,{field:candidates[0],quote});
        else if(candidates.length>1&&!result.pending.some(item=>item.dimension===category.name&&item.sourceQuote===quote))
          result.pending.push({code:'FILTER_FIELD_AMBIGUOUS',dimension:category.name,sourceQuote:quote,candidates:candidates.map(field=>({key:field.key,label:field.label,source:field.source??null}))});
      }
    }
  }
  for(const field of available){
    const match=requested.get(field.key);if(!match)continue;
    result.filters.push({key:'filter-'+field.key,field:field.key,label:field.label,type:(field.type||field.proposedType)==='date'?'dateRange':'select',sourceQuote:match.quote,source:field.source??null,review:'INFERRED'});
  }
  return result;
}

/** Record explicit analysis tasks and interaction bindings for the reviewer. */
export function dashboardAnalysisRequests(source) {
  const rules=[
    ['drill-levels',/(?:逐级|多级|按层级).{0,12}(?:下钻|钻取)|(?:下钻|钻取).{0,14}(?:层级|路径)/u,'绑定各层维度、初始聚合和返回路径'],
    ['scoped-filter',/(?:区域|局部|仅影响|只影响).{0,18}(?:筛选|图表)|(?:筛选).{0,12}(?:区域内|指定图表)/u,'绑定筛选器及订阅此条件的卡片'],
    ['linkage',/(?:联动|点选).{0,14}(?:图表|高亮|置灰)|(?:图表|柱|数据点).{0,18}(?:联动|其他.*更新|其余.*更新)/u,'绑定来源维度、目标卡片和取消联动'],
    ['maximize',/(?:图表|图卡|卡片|图形).{0,12}(?:最大化|单独放大)|(?:最大化|放大).{0,8}(?:单图|图卡|图表)/u,'确认可放大的卡片与原位还原'],
    ['legend-action',/图例.{0,12}(?:跳转|打开|联查)/u,'绑定可操作图例、目标视图和传入条件'],
    ['field-action',/(?:表格字段|表格列|列字段).{0,12}(?:跳转|打开|联查)/u,'绑定可操作列、目标视图和记录维度'],
  ];
  const charts=[
    ['排序','bar',/排名|排序类|排行|排名条形图/u,'按指标排序的类别'],
    ['比较','bar',/对比图|比较图|比较类|柱状图|并列柱/u,'同一业务口径下的维度和可比指标'],
    ['占比','donut',/占比|构成比例|环形图|饼图/u,'互斥类别及统一分母'],
    ['趋势','line',/趋势|折线图/u,'有序时间字段及度量'],
    ['关联','scatter',/散点图|气泡图|关联分析|相关性/u,'连续数值 X/Y；仅有第三个数值度量时映射气泡面积'],
    ['分布','bar',/分布类|直方图|区间分布/u,'明确分箱边界、计数口径，按区间排序'],
  ];
  const interactions=[],tasks=[],lines=[],sections=[];let fence='';
  for(const raw of String(source).split(/\r?\n/u)){
    const line=raw.trim(),marker=/^(?:`{3,}|~{3,})/u.exec(line);
    if(marker){if(!fence)fence=marker[0];else if(marker[0].startsWith(fence))fence='';continue;}
    if(fence)continue;
    const heading=/^(#{1,6})\s+(.+)/u.exec(line);
    if(heading){const depth=heading[1].length;sections.length=depth-1;sections.push(/历史|旧版|示例|引用|假设/u.test(heading[2]));}
    if(sections.some(Boolean)||/^(?:>|历史[：:]|旧版[：:]|示例[：:]|引用[：:]|如果|假如|仅当|除非|候选数据|事实数据)/u.test(line))continue;
    lines.push(line);
  }
  for(const raw of lines.flatMap(line=>line.split(/[。；;！？!?]/u))){
    const quote=raw.trim();if(!quote)continue;
    const positive=pattern=>{const match=pattern.exec(quote);return match&&!/(?:不要|不需要|无需|禁止|不做|不支持)[^，,、]{0,14}$/u.test(quote.slice(0,match.index));};
    for(const [kind,pattern,requirement] of rules)if(positive(pattern)&&!interactions.some(x=>x.kind===kind))interactions.push({kind,sourceQuote:quote,requirement});
    for(const [task,chartType,pattern,binding] of charts)if(positive(pattern)&&!tasks.some(x=>x.task===task))tasks.push({task,chartType,binding,sourceQuote:quote});
  }
  return {interactions,tasks};
}

/** Infer reviewable metric candidates from business intent and stable field semantics. */
export function suggestDashboardMetrics(source, fields = []) {
  const delivery = resolveDeliveryScope(source);
  requireValue(Array.isArray(fields), 'fields must be an array');
  const result = {version:1,scope:delivery.scope,metrics:[],filters:[],pending:[],sourceQuote:source,
    status:'SUGGESTIONS_FOR_SEMANTIC_REVIEW',dataStatus:'NOT_PROVIDED_TO_RECOMMENDER'};
  if (!delivery.kinds.includes('dashboard')) return result;
  const analysis=dashboardAnalysisRequests(source);
  if(analysis.tasks.length)result.chartTasks=analysis.tasks;
  if(analysis.interactions.length){
    result.interactions=analysis.interactions;
    result.pending.push(...analysis.interactions.map(x=>({code:'DASHBOARD_INTERACTION_BINDINGS_REQUIRED',kind:x.kind,sourceQuote:x.sourceQuote,message:x.requirement})));
  }
  const numeric = field => ['quantity','amount'].includes(field.semantic) || ['number','money'].includes(field.type || field.proposedType);
  const candidates = fields.filter(field=>key(field.key) && numeric(field));
  const amount = candidates.filter(field=>field.semantic==='amount' || /金额|费用|价税合计|成本总额|销售额|收入|利润/u.test(field.label) && !/单价|价格|比率|比例|率|单位/u.test(field.label));
  const quantity = candidates.filter(field=>field.semantic==='quantity' || /数量|用量|重量|时长|面积|里程|销量/u.test(field.label));
  const compact = value => String(value||'').replace(/[（(][^）)]*[）)]/gu,'').replace(/\s/g,'');
  const wantsAmount = /费用|金额|总额|成本|销售额|收入|利润/u.test(source);
  const wantsQuantity = /用量|数量|总量|重量|时长|面积|里程|销量/u.test(source);
  const wantsRatio = /单位.{0,12}(?:成本|费用|价格)|加权(?:平均)?单价|平均单价|每.{0,12}(?:成本|费用)/u.test(source);
  const taxMatch=/(?:费用|金额|成本)(?:口径)?(?:为|按|采用|使用)(不含税|未税|含税)|(?:查看|汇总|合计|统计|计算)(不含税|未税|含税)(?:费用|金额)/u.exec(source);
  const requestedTax=taxMatch?(/不含税|未税/u.test(taxMatch[1]||taxMatch[2])?'net':'gross'):null;
  const taxOf=field=>field.taxBasis || (/不含税|未税/u.test(field.label)?'net':/含税/u.test(field.label)?'gross':null);
  function choose(list, role) {
    if (!list.length) {result.pending.push({code:'METRIC_SOURCE_MISSING',role});return null;}
    let selected=list;
    const explicit=list.filter(field=>source.includes(field.label)||source.includes(compact(field.label)));
    if(explicit.length)selected=explicit;
    if(role==='amount'&&requestedTax) {
      const same=selected.filter(field=>taxOf(field)===requestedTax);
      if(same.length)selected=same;
      else {result.pending.push({code:'TAX_BASIS_SOURCE_UNRESOLVED',requestedTax,candidates:selected.map(field=>field.key)});return null;}
    }
    if(selected.length>1) {
      const detail=selected.filter(field=>field.scope==='detail');
      if(detail.length===1&&selected.filter(field=>field!==detail[0]).every(field=>/合计|总计|总额|小计/u.test(field.label)))selected=detail;
    }
    if(selected.length!==1) {result.pending.push({code:'METRIC_SOURCE_AMBIGUOUS',role,candidates:selected.map(field=>({key:field.key,label:field.label,scope:field.scope,source:field.source??null}))});return null;}
    const field=selected[0];
    if(field.conflicts?.length) {result.pending.push({code:'METRIC_SOURCE_CONFLICT',role,field:field.key,conflicts:copy(field.conflicts)});return null;}
    return field;
  }
  const amountField=(wantsAmount||wantsRatio)?choose(amount,'amount'):null;
  const quantityField=(wantsQuantity||wantsRatio)?choose(quantity,'quantity'):null;
  const unitField=fields.find(field=>key(field.key)&&/^(?:计量|用量)?单位$/u.test(compact(field.label)));
  const currencyField=fields.find(field=>key(field.key)&&/^(?:交易|本位|结算)?币种$/u.test(compact(field.label)));
  function aggregate(field, role) {
    if(!field)return null;
    const metric={key:'metric-'+hash(['sum',field.key]).slice(0,12),label:compact(field.label)+'合计',op:'sum',field:field.key,
      precision:role==='quantity'?(field.precision??4):2,sourceQuote:source,source:field.source??null,review:'INFERRED',
      grain:field.scope==='detail'?['document-key','line-key']:['document-key'],basis:'sum-of-provided-field-values'};
    if(role==='quantity'&&unitField)metric.unitFrom=unitField.key;
    else if(role==='amount'&&currencyField)metric.unitFrom=currencyField.key;
    else if(field.unit)metric.unit=field.unit;
    else result.pending.push({code:role==='quantity'?'MEASUREMENT_UNIT_UNDECLARED':'CURRENCY_UNDECLARED',field:field.key});
    if(role==='amount'&&!taxOf(field))result.pending.push({code:'TAX_BASIS_UNDECLARED',field:field.key,
      note:'Only the supplied amount field is summed; no tax conversion or derivation from unit prices is authorized.'});
    if(role==='amount')metric.taxBasis=taxOf(field)||'as-provided-unspecified';
    result.metrics.push(metric);return metric;
  }
  const q=aggregate(quantityField,'quantity'),a=aggregate(amountField,'amount');
  if(wantsRatio) {
    if(q&&a)result.metrics.push({key:'metric-'+hash(['ratio',a.key,q.key]).slice(0,12),label:'单位成本',op:'ratio',
      numerator:a.key,denominator:q.key,precision:4,sourceQuote:source,review:'INFERRED',
      basis:'ratio-of-filtered-aggregate-values',definition:'按同一事实范围和筛选条件，以费用合计除以用量合计；分母为零或费用缺失时保留未定义状态。'});
    else result.pending.push({code:'RATIO_SOURCE_UNRESOLVED',numerator:a?.field??null,denominator:q?.field??null});
  }
  const requestedFilters=suggestDashboardFilters(source,fields);
  result.filters=requestedFilters.filters;
  result.pending.push(...requestedFilters.pending);
  const temporal=fields.find(field=>(field.semantic==='period'||/期间|月份|年月/u.test(field.label))&&key(field.key));
  if(temporal&&/趋势|期间|月份|月度/u.test(source))result.trendField=temporal.key;
  result.factPolicySuggestion={...(unitField||currencyField?{unitFields:[unitField?.key,currencyField?.key].filter(Boolean)}:{}),
    missingValues:'propagate',identityReview:'Declare source-scoped document and line keys before deduplication.'};
  return result;
}

function checkPolicy(policy = {}) {
  requireValue(object(policy), 'factPolicy must be an object');
  for (const name of Object.keys(policy)) requireValue(['identity','kindField','excludeKinds','unitFields','missingValues'].includes(name), 'unsupported factPolicy.' + name);
  for (const name of ['identity','unitFields']) if (policy[name] != null) requireValue(Array.isArray(policy[name]) && policy[name].length > 0 && policy[name].every(key) && new Set(policy[name]).size === policy[name].length, 'invalid factPolicy.' + name);
  if (policy.kindField != null) requireValue(key(policy.kindField) && Array.isArray(policy.excludeKinds) && policy.excludeKinds.length > 0 && policy.excludeKinds.every(value => typeof value === 'string'), 'kindField requires explicit excludeKinds');
  if (policy.excludeKinds != null) requireValue(policy.kindField, 'excludeKinds requires kindField');
  if (policy.missingValues != null) requireValue(['propagate','ignore'].includes(policy.missingValues), 'invalid factPolicy.missingValues');
  return copy(policy);
}

/** Do not guess subtotal rows or convert units. Every exclusion has an explicit declared rule. */
function normalizeFacts(records, policy) {
  const kept = [], excluded = [], duplicates = [], conflicts = [], seen = new Map();
  for (const [index, record] of records.entries()) {
    requireValue(object(record), 'fact row must be an object');
    if (policy.kindField && policy.excludeKinds.includes(record[policy.kindField])) {
      excluded.push({index, id:record.id ?? null, reason:'declared-row-kind', field:policy.kindField, value:record[policy.kindField]});
      continue;
    }
    const identity = policy.identity ? policy.identity.map(field => {
      requireValue(own(record, field) && record[field] !== null && record[field] !== '' && scalar(record[field]), 'missing fact identity ' + field + ' at row ' + index);
      return record[field];
    }) : [index];
    const id = canonical(identity), prior = seen.get(id);
    if (prior) {
      if (canonical(prior.record) === canonical(record)) duplicates.push({index, duplicateOf:prior.index, identity});
      else conflicts.push({index, conflictsWith:prior.index, identity, records:[copy(prior.record),copy(record)]});
      continue;
    }
    seen.set(id, {record, index});
    kept.push(copy(record));
  }
  return {records:kept, excluded, duplicates, conflicts};
}

/** Flat input or declared document/detail input; explicit empty arrays are never replaced by examples. */
export function createSharedSnapshot({
  fields = [], records, dataset = 'facts', specVersion = 1, origin = 'provided',
  factPolicy = {}, detailCollection, documentKey = 'id', lineKey = 'id', source = null
} = {}) {
  requireValue(key(dataset), 'invalid dataset name');
  requireValue(Array.isArray(fields) && fields.every(field => object(field) && key(field.key) && typeof field.label === 'string'), 'fields need stable keys and labels');
  requireValue(new Set(fields.map(field => field.key)).size === fields.length, 'field keys must be unique after scope mapping');
  requireValue(['provided','simulated','missing'].includes(origin), 'origin must be provided, simulated or missing');
  const missing = records == null;
  requireValue(missing || Array.isArray(records), 'records must be an array');
  const policy = checkPolicy(factPolicy), lineage = [], flattened = [];
  for (const [at, record] of (records || []).entries()) {
    if (!detailCollection) {
      const fact = copy(record);
      flattened.push(fact);
      lineage.push({recordIndex:at, sourceRecordId:record[documentKey] ?? null, sourceLineId:record.lineId ?? null, source:record.source ?? source});
      continue;
    }
    requireValue(object(record) && record[documentKey] != null, 'document identity required for detail join');
    const details = record.details?.[detailCollection] ?? record[detailCollection];
    requireValue(Array.isArray(details), 'declared detail collection must be an array: ' + detailCollection);
    const headerKeys = fields.filter(field => field.scope === 'header').map(field => field.key);
    const header = Object.fromEntries(headerKeys.filter(name => own(record, name)).map(name => [name,record[name]]));
    for (const [lineIndex, line] of details.entries()) {
      requireValue(object(line) && line[lineKey] != null, 'line identity required for detail join');
      const sourceRecordId = record[documentKey], sourceLineId = line[lineKey];
      const id = 'fact-' + hash([dataset, sourceRecordId, sourceLineId]).slice(0,24);
      const fact = {...header,...copy(line),id,sourceRecordId:String(sourceRecordId),sourceLineId:String(sourceLineId)};
      flattened.push(fact);
      lineage.push({factId:id, recordIndex:at, lineIndex, sourceRecordId, sourceLineId, source:line.source ?? record.source ?? source});
    }
  }
  for (const record of flattened) {
    // Source locators belong to the immutable sidecar, not business cells or executable templates.
    if (object(record.source)) delete record.source;
  }
  if (detailCollection && !policy.identity) policy.identity = ['sourceRecordId','sourceLineId'];
  const facts = normalizeFacts(flattened, policy);
  const pending = [];
  if (missing) pending.push({code:'MISSING_FACTS',message:'No business facts were provided; explicit demo generation requires a separate supplied snapshot.'});
  if (facts.conflicts.length) pending.push({code:'CONFLICTING_FACT_IDENTITY',message:'Conflicting duplicates require a source decision before generation.'});
  const specSha256 = hash({version:specVersion, fields, dataset, factPolicy:policy, detailCollection:detailCollection ?? null});
  const dataSha256 = hash({records:facts.records,origin:missing?'missing':origin,excluded:facts.excluded,duplicates:facts.duplicates,conflicts:facts.conflicts,lineage});
  return {version:1,specVersion,dataset,specSha256,dataSha256,snapshotId:'snapshot-'+hash({specSha256,dataSha256}).slice(0,24),
    origin:missing?'missing':origin,fields:copy(fields),factPolicy:policy,...facts,lineage,pending};
}

const fieldType = field => ['number','money','percentage','percent'].includes(field.type || field.proposedType) ? 'number' : (field.type || field.proposedType) === 'date' ? 'date' : 'text';
const valueType = values => values.some(v => typeof v === 'number') && values.every(v => v == null || typeof v === 'number') ? 'number' : 'text';

/** Produce the existing renderer's declarations plus a traceability report, without signing review. */
export function planMetrics({snapshot, metrics, filters = [], sourceQuote, title = '经营分析', dataset, trendField} = {}) {
  requireValue(snapshot?.version === 1 && Array.isArray(snapshot.records), 'shared snapshot required');
  requireValue(!snapshot.conflicts.length, 'conflicting facts must be resolved before planning');
  requireValue(Array.isArray(metrics) && metrics.length > 0, 'explicit metric definitions required');
  requireValue(typeof sourceQuote === 'string' && sourceQuote.trim(), 'original sourceQuote required');
  const name = dataset || snapshot.dataset, fields = new Map(snapshot.fields.map(field => [field.key,copy(field)]));
  for (const field of new Set(snapshot.records.flatMap(row => Object.keys(row)))) if (!fields.has(field)) {
    requireValue(key(field), 'unsupported fact field key ' + field);
    fields.set(field,{key:field,label:field,type:valueType(snapshot.records.map(row => row[field])),scope:'detail',sourceQuote});
  }
  if (!fields.has('id')) fields.set('id',{key:'id',label:'记录标识',type:'text',scope:'detail',sourceQuote});
  const records = snapshot.records.map((row,index) => ({...copy(row),id:String(row.id ?? 'fact-'+hash([snapshot.snapshotId,index,row]).slice(0,24))}));
  const types = Object.fromEntries([...fields.values()].map(field => [field.key,fieldType(field)]));
  types.id = 'text';
  for (const row of records) for (const [field,type] of Object.entries(types)) {
    if (row[field] == null) continue;
    requireValue(type === 'number' ? typeof row[field] === 'number' && Number.isFinite(row[field]) : typeof row[field] === 'string', 'typed fact mismatch: '+field);
  }
  const accepted = [], pending = [...snapshot.pending], metricKeys = new Set();
  for (const metric of metrics) {
    requireValue(object(metric) && key(metric.key) && !metricKeys.has(metric.key) && typeof metric.label === 'string', 'metrics need distinct keys and labels');
    metricKeys.add(metric.key);
    if (metric.status === 'pending' || metric.status === 'NEEDS_CONFIRMATION') { pending.push({code:'METRIC_PENDING',metric:copy(metric)}); continue; }
    if (metric.op === 'ratio') {
      if (!accepted.some(m => m.key === metric.numerator) || !accepted.some(m => m.key === metric.denominator)) {pending.push({code:'RATIO_SOURCE_UNRESOLVED',metric:copy(metric)});continue;}
    } else {
      requireValue(['sum','count','distinct','avg','min','max'].includes(metric.op), 'unsupported aggregate '+metric.op);
      if (metric.field != null) requireValue(own(types,metric.field), 'unknown metric source field '+metric.field);
      else requireValue(metric.op === 'count', 'metric field required');
      if (!['count','distinct'].includes(metric.op)) requireValue(types[metric.field] === 'number', 'metric requires a numeric field');
    }
    accepted.push(copy(metric));
  }
  requireValue(accepted.some(m => m.op !== 'ratio'), 'at least one resolved aggregate is required');
  const definitions = accepted.map(metric => ({key:'def-'+metric.key,title:metric.label,text:metric.definition ||
    (metric.op === 'ratio' ? metric.label+' = '+accepted.find(m=>m.key===metric.numerator).label+'合计 / '+accepted.find(m=>m.key===metric.denominator).label+'合计；按当前筛选重新计算，分母为零时不定义。' :
      metric.label+'：按当前筛选范围对“'+(fields.get(metric.field)?.label || '记录')+'”执行'+metric.op+'；缺失值保留，明细依据声明的事实粒度去重。')}));
  const configFilters = [];
  for (const filter of filters) {
    requireValue(key(filter.key) && own(types,filter.field), 'filter requires a known field');
    const type = filter.type || 'select';
    let options = filter.options, optionsPending;
    if (type !== 'dateRange') {
      if (options == null) options = [...new Set(records.map(row=>row[filter.field]).filter(value=>value!=null&&value!==''))].map(value=>({value:String(value),label:String(value)}));
      requireValue(Array.isArray(options) && options.every(option=>object(option) && Object.keys(option).every(name=>['value','label','parent'].includes(name)) && typeof option.value==='string' && typeof option.label==='string' && option.label.trim()), 'filter options require string values and labels');
      requireValue(new Set(options.map(option=>option.value)).size===options.length, 'filter options must have unique values');
      const ignoredAllOptions=options.filter(option=>option.value==='');
      requireValue(ignoredAllOptions.every(option=>!own(option,'parent')), 'all-selection option cannot have an organization parent');
      // Empty string means no filter in the runtime; it is never a business-domain value.
      options=options.filter(option=>option.value!=='');
      if (!options.length) {
        optionsPending={code:'FILTER_OPTIONS_MISSING',field:filter.field,sourceQuote:filter.sourceQuote||sourceQuote,
          source:copy(filter.source??fields.get(filter.field).source??null)};
        pending.push({...copy(optionsPending),filter:filter.key,origin:filter.options==null?'snapshot':'provided-options',
          snapshotId:snapshot.snapshotId,ignoredAllOptions:copy(ignoredAllOptions)});
      }
    }
    configFilters.push({key:filter.key,label:filter.label || fields.get(filter.field).label,type,
      default:filter.default ?? (type==='dateRange'?[]:''),...(type==='dateRange'?{}:{options:copy(options)}),
      ...(optionsPending?{optionsPending}:{}),...(filter.presets?{presets:copy(filter.presets)}:{})});
  }
  const bindings = Object.fromEntries(configFilters.map(filter=>[filter.key,filters.find(input=>input.key===filter.key).field]));
  const unitFields = snapshot.factPolicy.unitFields || [], partitions = new Map();
  for (const row of records) {const values=unitFields.map(field=>row[field] ?? null);partitions.set(canonical(values),values);}
  if (!partitions.size) partitions.set('empty',unitFields.map(()=>null));
  const queries = [], blocks = [], mappings = [];
  const aggregate = accepted.filter(m=>m.op!=='ratio').map(m=>({key:m.key,op:m.op,...(m.field?{field:m.field}:{}),...(m.where?{where:copy(m.where)}:{})}));
  const calculate = accepted.filter(m=>m.op==='ratio').map(m=>({key:m.key,expression:{op:'divide',args:[m.numerator,m.denominator]}}));
  for (const [index,values] of [...partitions.values()].entries()) {
    const suffix = String(index+1), query = 'summary-'+suffix, where = unitFields.map((field,at)=>({field,op:'eq',value:values[at]}));
    const policy = {...copy(snapshot.factPolicy),identity:['id'],missingValues:snapshot.factPolicy.missingValues || 'propagate'};
    const base = {dataset:name,filters:bindings,...(where.length?{where}:{}),factPolicy:policy};
    queries.push({key:query,...base,groupBy:[],metrics:copy(aggregate),calculate:copy(calculate)});
    const unitLabel = values.filter(v=>v!=null&&v!=='').join(' / ');
    for (const metric of accepted) {
      const resolveUnit = item => item.unitFrom ? values[unitFields.indexOf(item.unitFrom)] ?? '' : item.unit || (item.op === 'ratio' ? [resolveUnit(accepted.find(m=>m.key===item.numerator)),resolveUnit(accepted.find(m=>m.key===item.denominator))].filter(Boolean).join('/') : '');
      const unit = resolveUnit(metric);
      blocks.push({key:metric.key+'-'+suffix,type:'metric',title:metric.label+(partitions.size>1?'（'+(unitLabel||'单位待确认')+'）':''),
        query,field:metric.key,unit,precision:metric.precision ?? (metric.op==='ratio'?4:2),sourceQuote:metric.sourceQuote || sourceQuote,definition:'def-'+metric.key});
      mappings.push({metricKey:metric.key,query,partition:Object.fromEntries(unitFields.map((field,at)=>[field,values[at]])),definition:copy(metric),source:metric.source ?? null,grain:snapshot.factPolicy.identity || ['id'],filters:bindings});
    }
    const detailQuery='detail-'+suffix;
    queries.push({key:detailQuery,...base,select:[...fields.keys()]});
    blocks.push({key:'details-'+suffix,type:'table',title:'明细'+(partitions.size>1?'（'+(unitLabel||'单位待确认')+'）':''),query:detailQuery,
      columns:[...fields.values()].filter(field=>!['id','sourceRecordId','sourceLineId'].includes(field.key)).map(field=>({key:field.key,label:field.label,...(types[field.key]==='number'?{precision:field.precision??2}:{}),...(field.unit?{unit:field.unit}:{})})),
      pageSize:10,span:4,height:320,sourceQuote,action:{type:'detail',label:'查看'}});
    if (trendField) {
      requireValue(own(types,trendField),'unknown trend field');
      const trend='trend-'+suffix;
      queries.push({key:trend,...base,groupBy:[trendField],metrics:copy(aggregate),calculate:copy(calculate),orderBy:[{field:trendField,direction:'asc'}]});
      blocks.push({key:'trend-'+suffix,type:'chart',title:'趋势'+(partitions.size>1?'（'+(unitLabel||'单位待确认')+'）':''),query:trend,
        chart:{type:'line',x:trendField,series:accepted.filter(m=>m.op!=='ratio').map(m=>({field:m.key,label:m.label,unit:m.unit||'',precision:m.precision??2}))},span:4,height:300,sourceQuote});
    }
  }
  const config={sources:{[name]:types},filters:configFilters,queries,views:[{key:'overview',title,blocks}],definitions,thresholds:[],initialView:'overview'};
  const actions=['refresh','fullscreen','sort','paginate','detail','definitions',...(configFilters.length?['search']:[])];
  return {config,actions,entity:{identity:'id',fields:[...fields.values()].map(field=>({key:field.key,label:field.label,type:types[field.key],sourceQuote:field.sourceQuote||sourceQuote})),records},
    report:{version:1,snapshotId:snapshot.snapshotId,specSha256:snapshot.specSha256,dataSha256:snapshot.dataSha256,origin:snapshot.origin,
      metrics:mappings,fields:copy(snapshot.fields),lineage:copy(snapshot.lineage),excluded:copy(snapshot.excluded),duplicates:copy(snapshot.duplicates),pending}};
}

function sharedFieldDefinitions(plan) {
  const result=new Map();
  for(const [dataset,entity] of Object.entries(plan.entities||{}))for(const field of entity.fields||[]){
    const mapped={...copy(field),key:dataset+'-'+field.key};result.set(mapped.key,mapped);
  }
  for(const page of plan.pages||[])for(const tab of page.config?.tabs||[]){
    const columns=page.config?.tables?.['detail-'+tab.key]?.columns;
    if(!tab.source||!Array.isArray(columns))continue;
    for(const column of columns){
      const mapped=Object.fromEntries(['label','type','unit','precision','percentage','control','options','backfill','optionSource','min','source','sourceQuote'].filter(key=>own(column,key)).map(key=>[key,copy(column[key])]));
      mapped.key=page.entity+'-'+tab.source+'-'+column.key;
      const existing=result.get(mapped.key);
      requireValue(!existing||canonical(existing)===canonical(mapped),'conflicting shared detail field definition: '+mapped.key);
      result.set(mapped.key,mapped);
    }
  }
  return [...result.values()];
}

function checkedBatchReview(review, label) {
  requireValue(object(review) && review.status==='complete' && review.method==='agent' && typeof review.reviewer==='string' && review.reviewer.trim(), label+' needs its own complete agent review');
  requireValue(Array.isArray(review.unresolved) && !review.unresolved.length, label+' unresolved findings must not be discarded');
  requireValue(Array.isArray(review.rules) && !review.rules.length, label+' conditional rules cannot be discarded or implemented by splitting');
  requireValue(Array.isArray(review.findings), label+' findings must be an array');
  const findings=new Map();
  for(const finding of review.findings){
    requireValue(object(finding) && typeof finding.id==='string' && finding.id.trim() && !findings.has(finding.id), label+' finding IDs must be unique and nonempty');
    requireValue(finding.status==='resolved' && typeof finding.sourceQuote==='string' && finding.sourceQuote.trim(), label+' finding must have a resolved original quotation');
    requireValue(object(finding.resolution) && typeof finding.resolution.decision==='string' && finding.resolution.decision.trim() && typeof finding.resolution.sourceQuote==='string' && finding.resolution.sourceQuote.trim(), label+' finding requires its explicit decision and quotation');
    requireValue(Array.isArray(finding.deliveredBy) && finding.deliveredBy.length && finding.deliveredBy.every(isFindingControlKey) && new Set(finding.deliveredBy).size===finding.deliveredBy.length, label+' finding controls must be nonempty, supported and unique');
    findings.set(finding.id,finding);
  }
  return findings;
}

function belongsToDelivery(control, member) {
  const [prefix,...tail]=control.split(':'), target=tail.join(':');
  if(['page','field','action','display','create-source'].includes(prefix)){
    const pageKey=prefix==='page'?target:target.split('.')[0];
    return member.plan.pages.some(page=>page.key===pageKey);
  }
  if(['lifecycle','audit'].includes(prefix))return member.plan.pages.some(page=>page.entity===target);
  // Shell ownership is shared; its exact identity is checked against each actual registry.
  return prefix==='shell';
}
function explicitDeliveryReviews(plan, groups, requested) {
  const supplied=own(plan,'deliveryReviews');
  requireValue(!supplied || requested==='both','deliveryReviews are supported only for a combined batch');
  requireValue(!own(plan,'deliverySourceScope') || requested==='both'&&supplied,'deliverySourceScope requires a combined batch with explicit deliveryReviews');
  if(requested!=='both')return null;
  if(!supplied){
    requireValue(!plan.semanticReview?.findings?.length,'Combined findings require explicit deliveryReviews.document and deliveryReviews.dashboard; reviews are never automatically projected');
    return null;
  }
  requireValue(plan.terminal==='pc' && object(plan.deliveryReviews) && Object.keys(plan.deliveryReviews).sort().join(',')==='dashboard,document','deliveryReviews must contain exactly document and dashboard reviews for standard PC production');
  requireValue(new Set(plan.pages.map(page=>page.key)).size===plan.pages.length,'Combined page keys must be unique');
  const parent=checkedBatchReview(plan.semanticReview,'parent semanticReview');
  const parentAttestation=plan.requirementAttestation;
  requireValue(object(parentAttestation) && Object.keys(parentAttestation).every(key=>['delivered','reason'].includes(key)) && ['FULL','PARTIAL'].includes(parentAttestation.delivered),'Parent attestation must use the supported delivered/reason shape');
  requireValue(!own(parentAttestation,'reason') || typeof parentAttestation.reason==='string','Parent attestation reason must be a string');
  requireValue(parentAttestation.delivered!=='PARTIAL' || typeof parentAttestation.reason==='string' && parentAttestation.reason.trim(),'Parent PARTIAL attestation needs its original nonempty reason');
  const assignments=new Map([...parent.keys()].map(id=>[id,[]])), children=[];
  for(const member of groups){
    const suppliedReview=plan.deliveryReviews[member.kind], label=member.kind+' delivery review';
    requireValue(object(suppliedReview) && Object.keys(suppliedReview).sort().join(',')==='requirementAttestation,semanticReview',label+' requires exactly semanticReview and requirementAttestation');
    const review=suppliedReview.semanticReview, findings=checkedBatchReview(review,label), attestation=suppliedReview.requirementAttestation;
    requireValue(object(attestation) && Object.keys(attestation).sort().join(',')==='delivered,reason' && attestation.delivered===plan.requirementAttestation.delivered && typeof attestation.reason==='string' && attestation.reason.trim(),label+' must explicitly state its own scope reason and preserve parent FULL/PARTIAL status');
    for(const [id,finding] of findings){
      const original=parent.get(id);requireValue(original,label+' has an unknown parent finding: '+id);
      requireValue(finding.sourceQuote===original.sourceQuote && finding.resolution.sourceQuote===original.resolution.sourceQuote,label+' quotation differs from parent finding: '+id);
      requireValue(finding.deliveredBy.every(control=>belongsToDelivery(control,member)),label+' borrows controls from another delivery: '+id);
      requireValue(finding.deliveredBy.every(control=>original.deliveredBy.includes(control)),label+' adds controls absent from parent finding: '+id);
      assignments.get(id).push({kind:member.kind,deliveredBy:copy(finding.deliveredBy),findingSha256:hash(finding)});
    }
    member.plan.semanticReview=copy(review);member.plan.requirementAttestation=copy(attestation);delete member.plan.deliveryReviews;delete member.plan.deliverySourceScope;
    children.push({kind:member.kind,reviewSha256:hash(review),attestationSha256:hash(attestation),findingIds:[...findings.keys()],pages:member.plan.pages.map(page=>page.key)});
  }
  const mapping=[];
  for(const [id,finding] of parent){
    const assigned=assignments.get(id),actual=[...new Set(assigned.flatMap(item=>item.deliveredBy))].sort();
    requireValue(assigned.length && canonical(actual)===canonical([...finding.deliveredBy].sort()),'Every parent finding control must be explicitly assigned without omission: '+id);
    mapping.push({findingId:id,parentFindingSha256:hash(finding),sourceQuoteSha256:hash(finding.sourceQuote),assignments:assigned});
  }
  return {schemaVersion:'prototype-builder.delivery-review-scopes/v1',method:'explicit-agent-per-artifact',
    parentReviewSha256:hash(plan.semanticReview),parentAttestationSha256:hash(plan.requirementAttestation),
    reviewHashEncoding:'canonical-json-utf8',parentFindingIds:[...parent.keys()],children,mapping,
    sourceCoverage:'ORIGINAL_UNCHANGED',batchCompletion:'NOT_ASSESSED',
    note:'Each artifact uses its independently supplied agent review and scope attestation. Binding and STRICT validation do not establish operation acceptance or whole-batch completion.'};
}

/** A batch is two independent renderer plans with the same declared entities and immutable snapshot. */
export function splitDeliveryPlans(plan, {scope, snapshot, source} = {}) {
  requireValue(object(plan) && Array.isArray(plan.pages) && plan.pages.length, 'plan with pages required');
  const usageIntent=validateUsageIntent(plan.usageIntent,{source});
  if(usageIntent)requireValue(plan.frame===usageIntent.frame,'plan.frame must match the resolved usageIntent');
  const requested = scope?.scope || scope || (plan.pages.some(page=>page.kind==='dashboard') ? (plan.pages.some(page=>page.kind!=='dashboard')?'both':'dashboard') : 'document');
  requireValue(['document','dashboard','both'].includes(requested),'resolved delivery scope required');
  const groups = ['document','dashboard'].filter(kind=>requested==='both'||requested===kind).map(kind=>{
    const pages=plan.pages.filter(page=>(page.kind==='dashboard')===(kind==='dashboard'));
    requireValue(pages.length,'requested '+kind+' plan is missing');
    const pageKeys=new Set(pages.map(page=>page.key));
    for (const page of pages) for (const target of Object.values(page.routes||{})) requireValue(typeof target!=='string'||pageKeys.has(target), 'cross-delivery document route must be resolved before splitting: '+page.key+' -> '+target);
    const entry=pageKeys.has(plan.entry)?plan.entry:pages[0].key;
    const result={...copy(plan),name:plan.name+(requested==='both'?'-'+kind:''),pages:copy(pages),entry};
    if(kind==='dashboard'){
      result.frame=assertDashboardShell(plan,{source,review:plan.semanticReview,requireReview:true});
      requireValue(result.frame!=='none'||usageIntent?.scenario==='code-generation'||requested==='dashboard'&&plan.pages.every(page=>page.kind==='dashboard'),'standalone dashboard requires a dashboard-only plan or verified code-generation intent');
    }
    return {kind,plan:result};
  });
  const reviewScope=explicitDeliveryReviews(plan,groups,requested);
  const shared = snapshot || createSharedSnapshot({fields:sharedFieldDefinitions(plan),
    records:Object.entries(plan.entities||{}).flatMap(([dataset,entity])=>(entity.records||[]).map((record,index)=>({dataset,sourceRecordId:String(record.id??record[entity.identity]??index),record:copy(record)}))),origin:'provided'});
  // Do not claim a freshly inferred snapshot is validated; bind batch manifests to exact source definitions.
  const entitySha256=hash(plan.entities||{});
  return {version:1,scope:requested,plans:groups,snapshot:shared,manifest:{version:1,scope:requested,snapshotId:shared.snapshotId,specSha256:shared.specSha256,dataSha256:shared.dataSha256,entitySha256,
    artifacts:groups.map(({kind,plan:member})=>({kind,planSha256:hash(member),entry:member.entry,pages:member.pages.map(page=>page.key),snapshotId:shared.snapshotId})),
    synchronization:'initial-snapshot-only',...(reviewScope?{reviewScope}:{}),pending:copy(shared.pending||[])}};
}
