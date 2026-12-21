const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const ensure=(ok,message)=>{if(!ok)throw new Error('PC workbench: '+message)};
function only(value,keys,label){ensure(object(value),label+' must be an object');for(const key of Object.keys(value))ensure(keys.includes(key),'Unsupported '+label+' option: '+key)}
const text=(v,label)=>{ensure(typeof v==='string',label+' must be text');return v;};
const scalar=(v,label)=>{ensure(typeof v==='string'||typeof v==='number'&&Number.isFinite(v),label+' must be text/number');return v;};
const array=(v,label)=>{ensure(Array.isArray(v),label+' must be an array');return v;};
const percent=(v,label)=>{ensure(Number.isFinite(v)&&v>=0&&v<=100,label+' must be 0..100');return v;};
const icon=v=>{const code=v===undefined?'a1':v;ensure(typeof code==='string'&&/^[a-d][1-4]$/.test(code),'Unknown standard icon');return 'assets/workbench/ty/ty_'+code+'.svg';};
const standardIconColors={'1':'#FF4040','2':'#FFB806','3':'#00BF7F','4':'#2C8CF9'};
const serviceIcons={
 StandardWorkbenchTinperTemplate:['a1','#1677ff'],
 StandardListTinperTemplate:['a2','#19a974'],
 DetailPageTinperTemplate:['a4','#722ed1'],
 DetailPageTinperTemplateEdit:['b1','#13a8a8'],
 ApiSupportPublish:['a3','#fa8c16'],
 DetailPageFlowTinperTemplate:['b3','#00BF7F'],
 DetailPageLayoutSwitchTinperTemplate:['b4','#2C8CF9'],
 StandardDashboardTinperTemplate:['c4','#2C8CF9'],
};
// A service has one graphic/color identity, shared by the rail, shortcuts and
// recent usage. Unknown page types still receive a real standard graphic.
export function workbenchServiceIcon(value={}){
 const standardAsset=/^assets\/workbench\/ty\/ty_([a-d][1-4])\.svg$/;
 const declared=standardAsset.exec(value.iconAsset||'')||standardAsset.exec(value.iconSource||'');
 const fallback=serviceIcons[value.templateKey||value.template||value.key]
  ||(value.kind==='dashboard'?['c4','#2C8CF9']:['a4','#2C8CF9']);
 const code=declared?.[1]||fallback[0];
 const color=typeof value.iconColor==='string'&&/^#[0-9a-f]{6}$/i.test(value.iconColor)
  ?value.iconColor:(declared?standardIconColors[code[1]]:fallback[1]);
 const asset=icon(code);
 return{iconSource:asset,iconAsset:asset,iconColor:color};
}
export function homeFieldKeys(value,prefix='home'){return object(value)||Array.isArray(value)?Object.entries(value).flatMap(([key,v])=>homeFieldKeys(v,prefix+'.'+key)):[prefix];}
const AGGREGATES=['count','sum','groupCount'];
// Metrics and chart series are computed from the plan's own records, so the home
// page can be checked against the list page instead of carrying a literal that
// nobody can falsify. `value` stays available as an explicit override, but a
// metric must choose one of the two: declaring both would render one number while
// the other silently disagrees with the data.
function derived(source,instance,where){
 ensure(source!==null&&typeof source==='object'&&!Array.isArray(source),where+'.source must be an object');
 only(source,['dataset','fn','field','where'],where+'.source');
 const dataset=instance.datasets[source.dataset];
 ensure(dataset,where+'.source.dataset "'+source.dataset+'" is outside the plan');
 const fn=source.fn||'count';
 ensure(AGGREGATES.includes(fn),where+'.source.fn must be one of '+AGGREGATES.join('/')+'; got '+fn);
 if('where'in source){only(source.where,['field','equals'],where+'.source.where');ensure('equals'in source.where,where+'.source.where needs equals');}
 const rows=source.where?instance.datasets[source.dataset].records.filter(row=>String(row[source.where.field]??'')===String(source.where.equals)):dataset.records;
 if(fn==='count')return rows.length;
 ensure(typeof source.field==='string'&&source.field.trim(),where+'.source.field is required for '+fn);
 if(fn==='sum')return Math.round(rows.reduce((total,row)=>total+Number(row[source.field]||0),0)*100)/100;
 return new Set(rows.map(row=>String(row[source.field]??''))).size;
}
function metric(item,instance,where,extra=[]){
 only(item,['label','value','source',...extra],where);
 ensure(typeof item.label==='string'&&item.label.trim(),where+' needs a label');
 ensure(!('value'in item&&'source'in item),where+' declares both value and source; pick one so the page cannot disagree with the records');
 if('source'in item)return{label:item.label,value:derived(item.source,instance,where),metricSource:'derived'};
 return{label:item.label,value:scalar(item.value,where+'.value'),metricSource:'manual'};
}
// The trend chart used to demand hand-placed [x,y] coordinates inside a 360x120
// box, which no plan author can keep in sync with the records. A series is
// grouped and aggregated here, and the same renderer consumes the geometry.
function series(source,instance,where){
 ensure(source!==null&&typeof source==='object'&&!Array.isArray(source),where+' must be an object');
 only(source,['dataset','groupField','fn','field','limit'],where);
 const dataset=instance.datasets[source.dataset];
 ensure(dataset,where+'.dataset "'+source.dataset+'" is outside the plan');
 const fn=source.fn||'count';
 ensure(['count','sum'].includes(fn),where+'.fn must be count or sum; got '+fn);
 if(fn==='sum')ensure(typeof source.field==='string'&&source.field.trim(),where+'.field is required for sum');
 ensure(typeof source.groupField==='string'&&source.groupField.trim(),where+'.groupField required');
 const limit=source.limit===undefined?12:source.limit;
 ensure(Number.isInteger(limit)&&limit>0,where+'.limit must be a positive whole number');
 const buckets=new Map();
 for(const row of dataset.records){
  const key=String(row[source.groupField]??'');
  const bucket=buckets.get(key)||{count:0,total:0};
  bucket.count++;bucket.total+=Number(row[source.field]||0);
  buckets.set(key,bucket);
 }
 const labels=[...buckets.keys()].sort().slice(-limit);
 return{labels,values:labels.map(label=>fn==='count'?buckets.get(label).count:Math.round(buckets.get(label).total*100)/100)};
}
function chart(values){
 const max=Math.max(...values,0);
 const bars=values.map(value=>max?Math.round(value/max*100):0);
 const points=values.map((value,index)=>{
  const x=values.length>1?Math.round(index*360/(values.length-1)):180;
  const y=Math.min(120,Math.max(0,Math.round(114-(value/(max||1))*108)));
  return x+','+y;
 }).join(' ');
 return{bars,points};
}
export function prepareWorkbenchHome(input,page,instance){
 const keys=['hello','profile','messageMetrics','focusTitle','focusMetrics','regionalTitle','regionalKpis','regions','regionalLegend','trendTitle','trendFilters','trendKpis','trendBars','trendPoints','trendMonths','trendSeries','serviceGroups','quickApps','topMenus','scheduleTitle','scheduleDate','weekDays','activeDay','scheduleEmpty','noticeTitle','noticeEmpty','helpTitle','helpText','helpAction'];only(input,keys,'workbenchHome');
 function link(value){only(value,['title','target','recordId','mode'],'home link');ensure(typeof value.title==='string'&&value.title.trim(),'Link title required');const target=instance.pages.find(p=>p.key===value.target);ensure(target,'Link target is outside page scope');const result={title:value.title,target:value.target};
  const edit=target.template==='DetailPageTinperTemplateEdit',browse=['DetailPageTinperTemplate','DetailPageFlowTinperTemplate','DetailPageLayoutSwitchTinperTemplate'].includes(target.template);
  if(value.recordId!=null){ensure((edit||browse)&&typeof value.recordId==='string'&&instance.datasets[target.dataset]?.records.some(row=>row.id===value.recordId),'Link record is outside target dataset');result.recordId=value.recordId;}
  if(browse)ensure(result.recordId,'Browse link needs recordId');
  if(edit){result.mode=value.mode||(result.recordId?'edit':'create');ensure(['create','edit','copy'].includes(result.mode),'Unknown editor link mode');ensure(result.mode==='create'?!result.recordId:!!result.recordId,'Editor link mode and record differ');}
  else ensure(value.mode==null,'Only editor links accept mode');return result;
 }
 const h={configuredFields:Object.keys(input),hello:input.hello??page.title,profile:{name:'当前用户',org:'',date:'',entry:''},messageMetrics:[],focusTitle:'业务概况',focusMetrics:[],regionalTitle:'区域统计',regionalKpis:[],regions:[],regionalLegend:['指标一','指标二'],trendTitle:'趋势',trendFilters:[],trendKpis:[],trendBars:[],trendPoints:'',trendMonths:[],serviceGroups:[],quickTabs:['快捷应用','最近常用'],quickApps:[],topMenus:[],scheduleTitle:'日程',scheduleDate:'',weekDays:[],activeDay:'',scheduleEmpty:'暂无日程',scheduleAction:false,noticeTitle:'公告',noticeEmpty:'暂无公告',helpTitle:'帮助中心',helpText:'暂无帮助信息',helpButton:'',helpAction:null,homeKey:page.key,homeTitle:page.title};
 for(const key of ['hello','focusTitle','regionalTitle','trendTitle','scheduleTitle','scheduleDate','activeDay','scheduleEmpty','noticeTitle','noticeEmpty','helpTitle','helpText'])if(key in input)h[key]=text(input[key],key);
 if('profile'in input){only(input.profile,['name','org','date','entry','target','recordId','mode'],'profile');for(const key of ['name','org','date'])if(key in input.profile)h.profile[key]=text(input.profile[key],'profile.'+key);if(['entry','target','recordId','mode'].some(k=>k in input.profile)){const action=link({title:input.profile.entry,target:input.profile.target,...('recordId'in input.profile?{recordId:input.profile.recordId}:{}),...('mode'in input.profile?{mode:input.profile.mode}:{})});Object.assign(h.profile,action,{entry:action.title});}}
 for(const key of ['messageMetrics','focusMetrics'])if(key in input)h[key]=array(input[key],key).map(item=>{
  const made=metric(item,instance,key,key==='focusMetrics'?['icon']:[]);
  if(key==='focusMetrics')made.icon=icon(item.icon);
  return made;
 });
 const kpis=(items,label)=>array(items,label).map(item=>{
  ensure(['kpiBlue','kpiGreen',undefined].includes(item.tone),'Invalid KPI tone');
  const made=metric(item,instance,label,['tone','meta']);
  made.tone=item.tone||'kpiBlue';
  made.meta=array(item.meta||[],label+'.meta').map(m=>metric(m,instance,label+'.meta'));
  return made;
 });
 for(const key of ['regionalKpis','trendKpis'])if(key in input)h[key]=kpis(input[key],key);
 if('regions'in input)h.regions=array(input.regions,'regions').map(r=>{only(r,['name','sales','stock'],'region');return{name:text(r.name,'region name'),sales:percent(r.sales,'region sales'),stock:percent(r.stock,'region stock')};});
 for(const key of ['regionalLegend','trendFilters','trendMonths'])if(key in input)h[key]=array(input[key],key).map(x=>text(x,key));ensure(h.regionalLegend.length===2,'regionalLegend requires two labels');
 if('trendSeries'in input){const grouped=series(input.trendSeries,instance,'trendSeries');const geometry=chart(grouped.values);h.trendMonths=grouped.labels;h.trendBars=geometry.bars;h.trendPoints=geometry.points}
 else if('trendBars'in input)h.trendBars=array(input.trendBars,'trendBars').map(v=>percent(v,'trend bar'));
 if('trendPoints'in input)h.trendPoints=array(input.trendPoints,'trendPoints').map(pair=>{ensure(Array.isArray(pair)&&pair.length===2&&Number.isFinite(pair[0])&&Number.isFinite(pair[1])&&pair[0]>=0&&pair[0]<=360&&pair[1]>=0&&pair[1]<=120,'Trend points require [x,y] in 360x120');return pair.join(',')}).join(' ');
 if('serviceGroups'in input)h.serviceGroups=array(input.serviceGroups,'serviceGroups').map(g=>{only(g,['title','tone','items'],'service group');ensure(['collabService','financeService','humanService','assetService',undefined].includes(g.tone),'Invalid service tone');return{title:text(g.title,'service title'),tone:g.tone||'collabService',items:array(g.items,'service items').map(link)};});
 if('quickApps'in input)h.quickApps=array(input.quickApps,'quickApps').map(app=>{only(app,['title','target','recordId','mode','icon'],'quick app');const {icon:code,...action}=app;return{...link(action),...workbenchServiceIcon({iconAsset:icon(code)})};});
 if('topMenus'in input)h.topMenus=array(input.topMenus,'topMenus').map((item,index)=>{only(item,['label','target'],'top menu');ensure(typeof item.label==='string'&&item.label.trim(),'topMenus['+index+'] needs a label');ensure(typeof item.target==='string'&&item.target.trim(),'topMenus['+index+'] needs a target');ensure(instance.pages.some(page=>page.key===item.target),'topMenus['+index+'] target is outside page scope');return{label:item.label,target:item.target};});
 if('weekDays'in input)h.weekDays=array(input.weekDays,'weekDays').map(day=>{only(day,['week','date','lunar'],'week day');return{week:text(day.week,'week'),date:text(day.date,'day'),lunar:text(day.lunar??'','lunar')};});
 ensure(new Set(h.weekDays.map(d=>d.date)).size===h.weekDays.length,'Duplicate displayed days');if(h.activeDay)ensure(h.weekDays.some(d=>d.date===h.activeDay),'activeDay outside weekDays');
 if('helpAction'in input&&input.helpAction!==null)h.helpAction=link(input.helpAction);const links=[...(h.profile.target?[h.profile]:[]),...h.quickApps,...h.serviceGroups.flatMap(g=>g.items),...(h.helpAction?[h.helpAction]:[])];if(page.requiredActions.includes('open-page'))ensure(links.some(x=>x.target!==page.key),'open-page needs a non-home target');if(page.requiredActions.includes('recent'))ensure(h.quickApps.some(x=>x.target!==page.key),'recent needs configured quick apps');if(page.requiredActions.some(x=>['switch-tab','close-tab'].includes(x)))ensure(instance.pages.some(x=>x.key!==page.key),'Tab actions need content pages');if(page.requiredActions.includes('select-day'))ensure(h.weekDays.length>0,'select-day needs displayed days');return h;
}
