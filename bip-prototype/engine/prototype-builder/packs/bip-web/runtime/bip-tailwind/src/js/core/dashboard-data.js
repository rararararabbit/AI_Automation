/* Shared by Node build-time rendering and the offline browser runtime. No DOM dependencies. */
(function (root) {
  'use strict';
  const own = (o, k) => Object.hasOwn(o, k) ? o[k] : undefined;
  const number = v => typeof v === 'number' && Number.isFinite(v);
  const day = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00Z')) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
  function thresholdValueAccepted(threshold, value) {
    const {min, max} = threshold;
    if ((min !== undefined && !number(min)) || (max !== undefined && !number(max)) ||
        (min !== undefined && max !== undefined && min > max)) return false;
    if (value === null) return threshold.nullable === true;
    return number(value) && (min === undefined || value >= min) && (max === undefined || value <= max);
  }
  function thresholdIndicator(value, limit, direction) {
    if (!number(value)) return {state:'empty',label:'暂无数据',warning:false,neutral:true};
    if (!number(limit)) return {state:'unconfigured',label:'未配置',warning:false,neutral:true};
    const warning = direction === 'above' ? value >= limit : value < limit;
    return {state:warning?'warning':'healthy',label:warning?'关注':'健康',warning,neutral:false};
  }
  function expression(expr, row) {
    if (number(expr)) return expr;
    if (typeof expr === 'string') return own(row, expr) ?? null;
    const values = expr.args.map(arg => expression(arg, row));
    if (!values.every(number)) return null;
    const [a, b] = values;
    switch (expr.op) {
      case 'add': return a + b;
      case 'subtract': return a - b;
      case 'multiply': return a * b;
      case 'divide': return b === 0 ? null : a / b;
      default: throw Error('Unsupported expression: ' + expr.op);
    }
  }
  function matches(row, rule, parameters) {
    const expected = rule.value && typeof rule.value === 'object' && !Array.isArray(rule.value) ? parameters[rule.value.threshold] : rule.value;
    const value = own(row, rule.field);
    if (rule.op === 'eq') return value === expected;
    if (rule.op === 'in') return expected.includes(value);
    if (rule.op === 'gte') return value != null && value >= expected;
    if (rule.op === 'lte') return value != null && value <= expected;
    throw Error('Unsupported predicate: ' + rule.op);
  }
  function descendants(nodes, selected) {
    const found = nodes.find(n => n.value === selected);
    if (!found) return [selected];
    return [selected, ...nodes.filter(n => n.parent === selected).flatMap(n => descendants(nodes, n.value))];
  }
  function previousRange(range, mode) {
    if (!range?.every(day)) return null;
    const start = Date.parse(range[0] + 'T00:00:00Z'), end = Date.parse(range[1] + 'T00:00:00Z');
    const iso = ms => new Date(ms).toISOString().slice(0, 10);
    if (mode === 'year') {
      const shift = value => {
        const [y,m,d] = value.split('-').map(Number);
        return iso(Date.UTC(y - 1, m - 1, Math.min(d, new Date(Date.UTC(y - 1,m,0)).getUTCDate())));
      };
      return range.map(shift);
    }
    const length = end - start + 86400000;
    return [iso(start - length), iso(end - length)];
  }
  function aggregate(rows, metric, parameters, missingValues) {
    rows = rows.filter(row => (metric.where || []).every(rule => matches(row,rule,parameters)));
    const values = rows.map(row => own(row, metric.field));
    const nums = values.filter(number);
    if (metric.op === 'count') return metric.field ? values.filter(v => v != null).length : rows.length;
    if (metric.op === 'distinct') return new Set(values.filter(v => v != null)).size;
    if (missingValues === 'propagate' && nums.length !== values.length) return null;
    if (!nums.length) return null;
    if (metric.op === 'sum') return nums.reduce((a,b) => a + b, 0);
    if (metric.op === 'avg') return nums.reduce((a,b) => a + b, 0) / nums.length;
    if (metric.op === 'min') return Math.min(...nums);
    if (metric.op === 'max') return Math.max(...nums);
    throw Error('Unsupported aggregate: ' + metric.op);
  }
  function canonical(value) {
    return JSON.stringify(value, (_key,item) => item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])) : item);
  }
  function prepareFacts(input, policy = {}) {
    const seen = new Map(), rows = [];
    for (const row of input) {
      if (policy.kindField && policy.excludeKinds.includes(row[policy.kindField])) continue;
      if (!policy.identity) { rows.push(row); continue; }
      const values = policy.identity.map(field => {
        if (!Object.hasOwn(row,field) || row[field] == null || row[field] === '') throw Error('Dashboard fact identity is missing: '+field);
        return row[field];
      });
      const identity = canonical(values), prior = seen.get(identity);
      if (prior) {
        if (canonical(prior) !== canonical(row)) throw Error('Dashboard facts conflict for identity: '+identity);
        continue;
      }
      seen.set(identity,row); rows.push(row);
    }
    return rows;
  }
  function execute(query, datasets, filters, definitions, comparison = false, parameters = {}) {
    let rows = (datasets[query.dataset]?.records || []).filter(row => (query.where || []).every(rule => matches(row,rule,parameters)));
    for (const definition of definitions) {
      const binding = query.filters?.[definition.key];
      if (!binding || binding === false) continue;
      let value = filters[definition.key];
      if (definition.type === 'dateRange') {
        if (comparison) value = previousRange(value, comparison);
        if (query.lastDays && value?.[1] && day(value[1])) {
          const start = new Date(Date.parse(value[1]+'T00:00:00Z')-(query.lastDays-1)*86400000).toISOString().slice(0,10);
          value = [!value[0] || start > value[0] ? start : value[0],value[1]];
        }
        if(query.windows&&!query.windows.some(w=>w.start===value?.[0]&&w.end===value?.[1]))return [];
        if (query.window) {
          if (value?.[0] !== query.window.start || value?.[1] !== query.window.end) return [];
        } else if (value?.[0] || value?.[1]) {
          rows = rows.filter(row => day(own(row,binding)) && (!value[0] || row[binding] >= value[0]) && (!value[1] || row[binding] <= value[1]));
        }
      } else if (value != null && value !== '') {
        const accepted = definition.type === 'organization' ? descendants(definition.options,value) : [value];
        rows = rows.filter(row => accepted.includes(own(row,binding)));
      }
    }
    if (query.factPolicy) {
      rows = prepareFacts(rows,query.factPolicy);
      for (const field of query.factPolicy.unitFields || []) {
        const values = new Set(rows.map(row => canonical(own(row,field) ?? null)));
        if (values.size > 1 && !query.select && !(query.groupBy || []).includes(field))
          throw Error('Dashboard mixed units require a filter or grouped result: '+field);
      }
    }
    if(query.bucket){
      const b=query.bucket,upper=parameters[b.threshold];
      rows=rows.map(row=>({...row,[b.key]:row[b.field]==null?null:b.labels[row[b.field]<b.minimum?0:row[b.field]<upper?1:2]}));
    }
    let result;
    if (query.select) result = rows.map(row => Object.fromEntries(query.select.map(key => [key,own(row,key) ?? null])));
    else {
      const groups = new Map();
      for (const row of rows) {
        const key = JSON.stringify((query.groupBy || []).map(field => own(row,field) ?? null));
        if (!groups.has(key)) groups.set(key,[]);
        groups.get(key).push(row);
      }
      result = [...groups.values()].map(group => ({
        ...Object.fromEntries((query.groupBy || []).map(key => [key,own(group[0],key) ?? null])),
        ...Object.fromEntries(query.metrics.map(metric => [metric.key,aggregate(group,metric,parameters,query.factPolicy?.missingValues)]))
      }));
    }
    for (const row of result) for (const calc of query.calculate || []) row[calc.key] = expression(calc.expression,row);
    if (query.orderBy) result.sort((a,b) => {
      for (const sort of query.orderBy) {
        const av=own(a,sort.field), bv=own(b,sort.field);
        if (av == null && bv != null) return 1;
        if (bv == null && av != null) return -1;
        const diff=number(av)&&number(bv)?av-bv:String(av??'').localeCompare(String(bv??''),'zh-CN');
        if(diff) return sort.direction === 'desc' ? -diff : diff;
      }
      return 0;
    });
    if (query.cumulative) {
      let total=0, valid=false;
      for (const row of result) { if(number(row[query.cumulative.field])) {total+=row[query.cumulative.field];valid=true;} row[query.cumulative.key]=valid?total:null; }
    }
    if (query.limit) result=result.slice(0,query.limit);
    return result;
  }
  function filtersFor(config,blockKey) {
    return config.filters.filter(filter=>!filter.scope||filter.scope.blocks.includes(blockKey));
  }
  function evaluate(config, datasets, filters, comparison = false, parameters = {}, blockKey) {
    if(!config.filters.some(f=>f.scope))return Object.fromEntries(config.queries.map(q=>[q.key,execute(q,datasets,filters,config.filters,comparison,parameters)]));
    const owners=new Map();
    for(const view of config.views)for(const block of view.blocks){
      const keys=[block.query,block.support?.query,block.sparkline?.query,...(block.variants||[]).map(v=>v.query),...(block.steps||[]).map(s=>s.query),...Object.values(block.bindings||{}).map(b=>b.query)];
      for(const key of new Set(keys.filter(Boolean))){if(!owners.has(key))owners.set(key,[]);owners.get(key).push(block.key);}
    }
    return Object.fromEntries(config.queries.map(q=>{
      const consumers=owners.get(q.key)||[];
      // The API's query-only snapshot prefers an unscoped consumer; a scoped-only query
      // uses its first actual consumer, so unit-restricted sums are never evaluated out of scope.
      const owner=consumers.includes(blockKey)?blockKey:consumers.find(k=>!config.filters.some(f=>f.scope?.blocks.includes(k)&&q.filters[f.key]))||consumers[0];
      return [q.key,execute(q,datasets,filters,filtersFor(config,owner),comparison,parameters)];
    }));
  }
  function blockQuery(query,drillPath=[],level,predicates=[]) {
    if(!drillPath.length&&!level&&!predicates.length)return query;
    const where=[...(query.where||[]),...predicates,...drillPath.map(item=>({field:item.field,op:'eq',value:item.value}))];
    if(!level)return {...query,where};
    const initial=query.groupBy[0];
    return {...query,where,groupBy:[level],orderBy:query.orderBy?.map(sort=>sort.field===initial?{...sort,field:level}:sort)};
  }
  function format(value, spec = {}) {
    if (value == null || typeof value === 'number' && !Number.isFinite(value)) return '—';
    if (typeof value !== 'number') return String(value);
    const scaled=value/(spec.scale||1),normalized=Math.abs(scaled)<.5*10**-(spec.precision??0)?0:scaled;
    return normalized.toLocaleString('zh-CN',{minimumFractionDigits:spec.precision ?? 0,maximumFractionDigits:spec.precision ?? 0});
  }
  function blockRows(block, results, variant = block) {
    const rows=block.steps ? block.steps.map(step => ({label:step.label,value:results[step.query]?.[0]?.[step.field] ?? null})) : results[variant.query] || [];
    return block.steps && rows.every(row=>row.value==null) ? [] : rows;
  }
  function queryNoteVisible(query, placement, blockType) {
    if (blockType === 'metric') return false;
    if (!query?.note) return false;
    const required = Object.values(query.filters || {}).includes(false) || Boolean(query.window) || Boolean(query.windows?.length);
    return required || placement === 'card';
  }
  root.DashboardData = {evaluate,filtersFor,blockQuery,execute,expression,format,day,previousRange,descendants,blockRows,queryNoteVisible,prepareFacts,thresholdValueAccepted,thresholdIndicator};
})(globalThis);
