/* Pure record semantics from the original StandardMobileExamples and StandardListCardStore. */
(function (scope) {
  'use strict';
  const clone = value => JSON.parse(JSON.stringify(value));
  function validate(records, recordKey = 'OrderNo') {
    if (!Array.isArray(records) || records.some(record => !record || typeof record !== 'object' || Array.isArray(record) || typeof record[recordKey] !== 'string' || !record[recordKey]) || new Set(records.map(record => record[recordKey])).size !== records.length) throw new Error('本地记录格式或编号无效');
    return records;
  }
  const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key,canonical(value[key])])) : value;
  const equal = (a,b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
  function create(seed, clock = () => new Date(), recordKey = 'OrderNo', {production = false} = {}) {
    let records = clone(seed);
    const getAll = () => clone(records).sort((a,b) =>
      (b.CreateTime ? new Date(b.CreateTime).getTime() : 0) - (a.CreateTime ? new Date(a.CreateTime).getTime() : 0));
    const get = id => getAll().find(record => record[recordKey] === id);
    return {
      getAll, get,
      restore(value) { records = clone(value); },
      filter(keyword, keys = ['OrderNo', 'Remark', 'PurchaserPhone'], labels = {}) {
        if (!keyword) return getAll();
        const term = keyword.trim();
        return getAll().filter(record => keys.some(key => {
          const value = record[key];
          if (String(value ?? '').includes(term)) return true;
          const values = Array.isArray(value) ? value : [value];
          return (Array.isArray(labels[key]) ? labels[key] : []).some(option => values.some(item => item != null && String(item) === option.value) && option.label.includes(term));
        }));
      },
      copy(id) {
        const source = id ? get(id) : null;
        if (production) return source ? {...source, [recordKey]:''} : null;
        return source ? {...source, [recordKey]:'', status:'开立', statusTone:'start',
          sceneTags:['复制','待保存'], Remark:`${source.Remark}（复制示例）`} : null;
      },
      remove(id) { if (id) records = records.filter(record => record[recordKey] !== id); },
      save(data, id) {
        const now = clock(), pad = value => String(value).padStart(2, '0');
        const generated = `STD${now.getFullYear()}${pad(now.getMonth()+1)}${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
        if (production) {
          if (id && !get(id)) throw new Error('记录已不存在，请重新打开');
          let key = id || data[recordKey] || generated;
          if (!id && data[recordKey] && get(key)) throw new Error('编号已存在，请使用独立编号');
          if (!id && !data[recordKey]) { let index=1; while (get(key)) key=generated+'-'+(++index); }
          const next={...(id?get(id):{}),...clone(data),[recordKey]:key};
          records=[next,...records.filter(record=>record[recordKey]!==key)];
          return clone(next);
        }
        const next = {...clone(data), [recordKey]:id || data[recordKey] || generated,
          CreateTime:data.CreateTime || '2026-05-20 09:30:00', status:data.status || '开立',
          statusTone:data.statusTone || 'start', sceneTags:Array.isArray(data.sceneTags) ? data.sceneTags : ['高频','标准']};
        records = [next, ...records.filter(record => record[recordKey] !== next[recordKey])];
        return clone(next);
      },
    };
  }
  function route(action, id, detailPage) {
    if (!detailPage) throw new Error('本次页面范围未包含详情页');
    const encoded = encodeURIComponent(id || '');
    if (action === 'browse') return `${detailPage}?orderNo=${encoded}`;
    if (action === 'edit') return `${detailPage}?orderNo=${encoded}&mode=edit`;
    if (action === 'copy') return `${detailPage}?mode=copy&copyFrom=${encoded}`;
    if (action === 'create') return `${detailPage}?mode=create`;
    throw new Error(`未知页面动作：${action}`);
  }
  function validateHierarchy(records,idKey,parentKey) {
    const byId=new Map(records.map(row=>[row[idKey],row])),resolved=new Set();
    for(const row of records){
      let id=row[idKey];const chain=new Set();
      while(id!=null&&id!==''&&!resolved.has(id)){
        if(!byId.has(id)||chain.has(id))throw Error('层级列表存在无效父级或循环：'+id);
        chain.add(id);id=byId.get(id)[parentKey];
      }
      for(const seen of chain)resolved.add(seen);
    }
    return records;
  }
  scope.MobileRecords = {create, route, validate, equal, validateHierarchy};
})(typeof window === 'undefined' ? globalThis : window);
