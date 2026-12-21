import {INTERACTION_PROBE as PROBE} from './contract.mjs';
import {result,STATUS} from './judgements.mjs';

const label=(target,action)=>({...target,sequence:action,action});
const message=error=>String(error.message||error).split('\n')[0];
const readState=page=>page.locator(PROBE.dashboardRoot).evaluate(node=>{
  if(typeof node.dashboardSnapshot!=='function')throw Error('Dashboard snapshot is unavailable');
  return node.dashboardSnapshot();
});
const visibleValues=page=>page.locator(PROBE.dashboardResultValues).evaluateAll(nodes=>nodes.filter(node=>{
  const bounds=node.getBoundingClientRect();
  if(!bounds.width||!bounds.height)return false;
  for(let parent=node;parent;parent=parent.parentElement){
    const style=getComputedStyle(parent);
    if(parent.hidden||style.display==='none'||style.visibility==='hidden'||style.opacity==='0')return false;
  }
  return true;
}).map(node=>(node.innerText||'').replace(/\s+/g,' ').trim()));
const stableState=state=>JSON.stringify({view:state.view,filters:state.filters,results:state.results,thresholds:state.thresholds});

// Choose a value that partitions real input rows. Do not invent a value or call the
// dashboard's aggregation implementation to manufacture an expected result.
export function dashboardFilterWitness(config,datasets,currentFilters){
  for(const filter of config.filters||[]){
    if(filter.scope||filter.type==='dateRange'||filter.optionsPending)continue;
    for(const option of filter.options||[]){
      if(String(option.value)===String(currentFilters[filter.key]??''))continue;
      const accepted=new Set([String(option.value)]);
      if(filter.type==='organization'){
        let changed=true;
        while(changed){
          changed=false;
          for(const child of filter.options||[])if(accepted.has(String(child.parent))&&!accepted.has(String(child.value))){
            accepted.add(String(child.value));changed=true;
          }
        }
      }
      for(const query of config.queries||[]){
        const field=query.filters?.[filter.key],rows=datasets[query.dataset]?.records;
        if(typeof field!=='string'||!Array.isArray(rows))continue;
        const matched=rows.filter(row=>accepted.has(String(row[field]))).length;
        if(matched>0&&matched<rows.length)return {key:filter.key,option:{value:option.value,label:option.label},
          sourceQuery:query.key,sourceField:field,sourceRows:rows.length,matchingSourceRows:matched};
      }
    }
  }
  return null;
}

export async function dashboardRefreshSequence({page,target}){
  const id='sequence-dashboard-refresh',out=label(target,'refresh');
  let previousNode;
  try{
    const button=page.locator(PROBE.dashboardRefreshAction);
    if(!await button.isVisible()||!await button.isEnabled())throw Error('Declared dashboard refresh control is not visible and enabled');
    const before=await readState(page),valuesBefore=await visibleValues(page);
    previousNode=await page.locator(PROBE.dashboardRenderedContent).first().elementHandle();
    if(!previousNode||!valuesBefore.length)return [result(id,out,STATUS.NOT_COVERED,{reason:'No visible dashboard data can witness a refresh'},'NO_DASHBOARD_REFRESH_WITNESS')];
    await button.click();
    // The current dashboard renderer replaces its data content on refresh. Observe that
    // real repaint and preserved values; an inert button or status-only handler fails.
    await page.waitForFunction(node=>!node.isConnected,previousNode,{timeout:5000});
    const after=await readState(page),valuesAfter=await visibleValues(page);
    const status=await page.locator(PROBE.dashboardStatus).innerText();
    const ok=stableState(before)===stableState(after)&&JSON.stringify(valuesBefore)===JSON.stringify(valuesAfter)&&status.includes('刷新');
    return [result(id,out,ok?STATUS.PASS:STATUS.FAIL,{before,after,valuesBefore,valuesAfter,status,
      visibleContentReplaced:true},ok?undefined:'DASHBOARD_REFRESH_CHANGED_STATE')];
  }catch(error){
    return [result(id,out,STATUS.FAIL,{reason:message(error)},'DASHBOARD_REFRESH_FAILED')];
  }finally{await previousNode?.dispose();}
}

/** Exercise each declared ratio's actual operand fields using independent arithmetic expectations.
 * This checks sum-of-facts vs. average-of-ratios. Business filters and deduplication have separate probes. */
export async function dashboardRatioChecks(page){
  return page.locator(PROBE.dashboardRoot).evaluate(()=>{
    const config=JSON.parse(document.getElementById('delivery-data').textContent).model.dashboard,report=[];
    for(const q of config.queries)for(const calc of q.calculate||[]){
      if(calc.expression.op!=='divide')continue;
      const [numerator,denominator]=calc.expression.args.map(key=>(q.metrics||[]).find(metric=>metric.key===key));
      const id=q.key+'.'+calc.key;
      if(!numerator||!denominator||numerator.op!=='sum'||denominator.op!=='sum'||numerator.where?.length||denominator.where?.length||numerator.field===denominator.field){
        report.push({id,status:'NOT_COVERED',reason:'Ratio needs independent expectations for its actual conditional or composite operands'});continue;
      }
      const policy=q.factPolicy?.missingValues||'ignore';
      const query={key:q.key,dataset:q.dataset,groupBy:[],filters:{},metrics:[numerator,denominator],calculate:[calc],factPolicy:{missingValues:policy}};
      const cases=[
        ['weighted total',[[10,2],[6,6]],2],
        ['zero numerator',[[0,2],[0,6]],0],
        ['zero denominator',[[10,0],[6,0]],null],
        ['one missing numerator',[[10,2],[null,6]],policy==='propagate'?null:1.25],
        ['one missing denominator',[[10,2],[6,null]],policy==='propagate'?null:8],
        ['no facts',[],null],
      ].map(([name,pairs,expected])=>{
        const records=pairs.map(([a,b])=>({[numerator.field]:a,[denominator.field]:b}));
        const output=window.DashboardData.execute(query,{[q.dataset]:{records}},{},[]);
        const actual=output[0]?.[calc.key]??null,expectedRows=pairs.length?1:0;
        return {name,expected,actual,expectedRows,actualRows:output.length,pass:actual===expected&&output.length===expectedRows};
      });
      report.push({id,numerator:numerator.field,denominator:denominator.field,policy,cases,status:cases.every(c=>c.pass)?'PASS':'FAIL'});
    }
    return report;
  });
}

/** A local filter must change its actual subscribing cards and leave sibling cards alone. */
export async function dashboardScopedFilterChecks(page){
  const before=await readState(page);
  const boot=await page.locator(PROBE.dashboardBoot).evaluate(node=>JSON.parse(node.textContent));
  const config=boot.model.dashboard,active=config.views?.find(v=>v.key===before.view);
  if(!active)return [];
  const checks=[];
  for(const f of config.filters.filter(f=>f.scope?.blocks.some(id=>active.blocks.some(b=>b.key===id)))){
    const ctl=page.locator('[data-db-view="'+active.key+'"] [data-db-local-filter="'+f.key+'"]');
    const affected=active.blocks.filter(b=>f.scope.blocks.includes(b.key)),independent=active.blocks.filter(b=>!f.scope.blocks.includes(b.key));
    const original=before.filters[f.key];
    const dates=f.type==='dateRange'?[...new Set(config.queries.flatMap(q=>typeof q.filters[f.key]==='string'?
      (boot.mock.datasets[q.dataset]?.records||[]).map(row=>row[q.filters[f.key]]):[]).filter(Boolean))]:[];
    const values=f.type==='dateRange'?dates.map(date=>[date,date]):(f.options||[]).map(o=>o.value);
    const alternatives=values.filter(value=>JSON.stringify(value)!==JSON.stringify(original));
    async function apply(value){
      if(f.type!=='dateRange'){await ctl.selectOption(value);return;}
      const last=await ctl.nth(1).inputValue(),order=value[0]>last?[1,0]:[0,1];
      for(const i of order){await ctl.nth(i).fill(value[i]);await ctl.nth(i).press('Tab');}
    }
    if(!alternatives.length||!before.blockResults){
      checks.push({key:f.key,status:'NOT_COVERED',reason:'No source-backed alternative with baseline card results'});continue;
    }
    let evidence=null;
    try{
      for(const value of alternatives){
        await apply(value);
        const after=await readState(page);
        const changed=affected.filter(b=>JSON.stringify(before.blockResults[b.key])!==JSON.stringify(after.blockResults[b.key])).map(b=>b.key);
        const unexpected=independent.filter(b=>JSON.stringify(before.blockResults[b.key])!==JSON.stringify(after.blockResults[b.key])).map(b=>b.key);
        if(changed.length||unexpected.length){evidence={value,changed,unexpected};break;}
      }
      checks.push({key:f.key,status:evidence?(evidence.unexpected.length?'FAIL':'PASS'):'NOT_COVERED',evidence,independent:independent.map(b=>b.key)});
    }finally{
      await apply(original);
      if(JSON.stringify((await readState(page)).blockResults)!==JSON.stringify(before.blockResults))checks.push({key:f.key,status:'FAIL',reason:'Local filter restoration failed'});
    }
  }
  return checks;
}

export async function dashboardSequences({page,pageSpec,target}){
  const declared=new Set(pageSpec.required||[]),results=[];
  let refreshObserved=false;
  for(const check of await dashboardRatioChecks(page)){
    results.push(result('dashboard-ratio-'+check.id,label(target,'metric'),STATUS[check.status],check,check.status==='PASS'?undefined:'DASHBOARD_RATIO_'+check.status));
  }
  for(const check of await dashboardScopedFilterChecks(page)){
    results.push(result('dashboard-local-filter-'+check.key,label(target,'search'),STATUS[check.status],check,check.status==='PASS'?undefined:'DASHBOARD_LOCAL_FILTER_'+check.status));
  }
  const bootFilters=await page.locator(PROBE.dashboardBoot).evaluate(node=>JSON.parse(node.textContent).model.dashboard.filters);
  if(declared.has('search')&&bootFilters.some(f=>!f.scope)){
    let before,valuesBefore,witness,selectionAttempted=false;
    try{
      const boot=await page.locator(PROBE.dashboardBoot).evaluate(node=>JSON.parse(node.textContent));
      const button=page.locator(PROBE.dashboardQueryAction);
      if(!await button.isVisible()||!await button.isEnabled())throw Error('Declared Tinper query control is not visible and enabled');
      before=await readState(page);valuesBefore=await visibleValues(page);
      witness=dashboardFilterWitness(boot.model.dashboard,boot.mock.datasets,before.filters);
      if(!witness||!valuesBefore.length){
        results.push(result('sequence-search',label(target,'search'),STATUS.NOT_COVERED,{
          reason:'No input-backed selectable filter with distinguishable visible data'},'NO_DASHBOARD_FILTER_WITNESS'));
      }else{
        const control=page.locator(PROBE.dashboardFilter(witness.key));
        if(!await control.isVisible()||!await control.isEnabled())throw Error('Input-backed Tinper filter is unavailable');
        selectionAttempted=true;
        await control.click();
        await page.locator(PROBE.dashboardOption).filter({has:page.getByText(String(witness.option.label),{exact:true})}).first().click();
        await button.click();
        await page.waitForFunction(({root,key,value,beforeResults})=>{
          const state=document.querySelector(root)?.dashboardSnapshot?.();
          return state&&String(state.filters[key])===String(value)&&JSON.stringify(state.results)!==beforeResults;
        },{root:PROBE.dashboardRoot,key:witness.key,value:witness.option.value,beforeResults:JSON.stringify(before.results)},{timeout:8000});
        const after=await readState(page),valuesAfter=await visibleValues(page);
        const changed=JSON.stringify(valuesBefore)!==JSON.stringify(valuesAfter);
        results.push(result('sequence-search',label(target,'search'),changed?STATUS.PASS:STATUS.FAIL,{
          witness,before,after,valuesBefore,valuesAfter,visibleValuesChanged:changed},changed?undefined:'DASHBOARD_VISIBLE_VALUES_UNCHANGED'));
        if(declared.has('refresh')){
          results.push(...await dashboardRefreshSequence({page,target}));
          refreshObserved=true;
        }
      }
    }catch(error){
      results.push(result('sequence-search',label(target,'search'),STATUS.FAIL,{reason:message(error),witness},'DASHBOARD_QUERY_FAILED'));
    }finally{
      if(selectionAttempted&&before){
        try{
          await page.locator(PROBE.dashboardQueryMount).getByRole('button',{name:PROBE.dashboardResetLabel,exact:true}).click();
          await page.waitForFunction(({root,expected})=>{
            const state=document.querySelector(root)?.dashboardSnapshot?.();
            return state&&JSON.stringify({view:state.view,filters:state.filters,results:state.results,thresholds:state.thresholds})===expected;
          },{root:PROBE.dashboardRoot,expected:stableState(before)},{timeout:8000});
          const valuesAfterReset=await visibleValues(page),restored=JSON.stringify(valuesBefore)===JSON.stringify(valuesAfterReset);
          results.push(result('sequence-dashboard-query-reset',label(target,'search-reset'),restored?STATUS.PASS:STATUS.FAIL,{
            valuesBefore,valuesAfterReset,restored},restored?undefined:'DASHBOARD_QUERY_RESET_FAILED'));
        }catch(error){
          results.push(result('sequence-dashboard-query-reset',label(target,'search-reset'),STATUS.FAIL,{
            reason:message(error)},'DASHBOARD_QUERY_RESET_FAILED'));
        }
      }
    }
  }
  if(declared.has('refresh')&&!refreshObserved)results.push(...await dashboardRefreshSequence({page,target}));
  return results;
}
