/* 当前模板实验室 StandardListCard 的查询规则；不依赖 DOM 或框架。 */
(function (scope) {
  const statuses = ['开立','审批中','已驳回','已审核','已取消'];
  const emptyAdvanced = () => ({billNo:'',customer:'',tradeType:'',shippingStatus:'',materialCode:'',materialName:'',status:'',startDate:'',endDate:''});
  const allDates = () => ['2000-01-01 00:00:00','2099-12-31 23:59:59'];
  const includesText = (value, query) => !query.trim() || value.includes(query.trim());
  const endOfDay = date => new Date(date.getFullYear(),date.getMonth(),date.getDate(),23,59,59,999);

  function normalize(item, orgs = [], fieldMap = {}, recordKey = 'OrderNo', production = false) {
    const original = item;
    item = {...item};
    for (const [role,key] of Object.entries(fieldMap)) {
      const value=Object.prototype.hasOwnProperty.call(original,key) ? original[key] : undefined;
      item[role]=value==null || ['amount','attachmentCount'].includes(role) ? value : String(value);
    }
    const orderNo = original?.[recordKey] || item?.billNo || item?.id || '';
    const status = item?.billStatus || item?.status;
    if(production){const value=role=>{const key=fieldMap[role];return key&&original[key]!=null?String(original[key]):'';};const date=original[fieldMap.billDate],dateRange=Array.isArray(date)?date.slice():undefined;return {id:item.id||orderNo,orderNo,billNo:value('billNo')||orderNo,customer:value('customer'),billDate:dateRange?dateRange.join(' – '):value('billDate'),...(dateRange?{billDateRange:dateRange}:{}),tradeType:value('tradeType'),billStatus:value('billStatus'),shippingStatus:value('shippingStatus'),materialCode:value('materialCode'),materialName:value('materialName'),amount:Number(value('amount')||0),attachmentCount:Number(value('attachmentCount')||0)};}
    return {
      id:item?.id || orderNo, orderNo, billNo:item?.billNo || orderNo,
      customer:item?.customer || orgs.find(org => org.value === item?.VenderName)?.text || item?.VenderName || '--',
      billDate:item?.billDate || (item?.CreateTime ? String(item.CreateTime).slice(0,10) : ''),
      tradeType:item?.tradeType || '普通交易', billStatus:statuses.includes(status) ? status : '开立',
      shippingStatus:item?.shippingStatus || '待发货', attachmentCount:Number(item?.attachmentCount ?? 0),
      materialCode:item?.materialCode || '--', materialName:item?.materialName || item?.Remark || '--',
      amount:Number(item?.amount ?? 0),
    };
  }

  // Explicit calendar ranges overlap inclusively; month ends include the whole month.
  // Pure clock times are not calendar dates. Source values remain unchanged.
  function calendarBounds(item) {
    if (!Array.isArray(item.billDateRange)) { const time=item.billDate?new Date(item.billDate).getTime():0;return [time,time]; }
    if (item.billDateRange.length!==2) return [NaN,NaN];
    const edge=(value,end)=>{
      if (typeof value!=='string') return NaN;
      if (/^\d{4}-\d{2}$/.test(value)) { const date=new Date(value+'-01T00:00:00');if(end){date.setMonth(date.getMonth()+1,0);date.setHours(23,59,59,999);}return date.getTime(); }
      if (/^\d{4}-\d{2}-\d{2}$/.test(value)) { const date=new Date(value+'T00:00:00');return (end?endOfDay(date):date).getTime(); }
      return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2})?$/.test(value)?new Date(value.replace(' ','T')).getTime():NaN;
    };
    const start=edge(item.billDateRange[0],false),end=edge(item.billDateRange[1],true);
    return start<=end?[start,end]:[NaN,NaN];
  }

  function matchesAdvanced(item, filters) {
    const [billStart,billEnd] = calendarBounds(item);
    const startTime = filters.startDate ? new Date(filters.startDate).getTime() : undefined;
    const endTime = filters.endDate ? endOfDay(new Date(filters.endDate)).getTime() : undefined;
    return includesText(item.billNo,filters.billNo) && includesText(item.customer,filters.customer)
      && includesText(item.tradeType,filters.tradeType) && includesText(item.shippingStatus,filters.shippingStatus)
      && includesText(item.materialCode,filters.materialCode) && includesText(item.materialName,filters.materialName)
      && (!filters.status || item.billStatus === filters.status)
      && (startTime === undefined || billEnd >= startTime) && (endTime === undefined || billStart <= endTime);
  }

  function query(rows, {searchText = '', statusFilter = 'all', sortKey = 'billDateDesc', timeRangeValue = allDates(), advancedFilters = emptyAdvanced(), production = false} = {}) {
    const text = searchText.trim();
    return rows.filter(item => {
      if(production&&timeRangeValue.every((value,i)=>value===allDates()[i]))return true;
      const [billStart,billEnd] = calendarBounds(item);
      return billEnd >= new Date(timeRangeValue[0]).getTime() && billStart <= new Date(timeRangeValue[1]).getTime();
    }).filter(item => statusFilter === 'all' || item.billStatus === statusFilter)
      .filter(item => !text || [item.billNo,item.customer,item.tradeType,item.shippingStatus,item.materialCode,item.materialName].some(value => value.includes(text)))
      .filter(item => matchesAdvanced(item,advancedFilters))
      .sort((left,right) => {
        if (sortKey === 'billDateAsc') return left.billDate.localeCompare(right.billDate);
        if (sortKey === 'billNoAsc') return left.billNo.localeCompare(right.billNo);
        if (sortKey === 'customerAsc') return left.customer.localeCompare(right.customer,'zh-CN');
        return right.billDate.localeCompare(left.billDate);
      });
  }

  scope.MobileListQuery = {normalize,query,matchesAdvanced,emptyAdvanced,allDates,statuses};
})(typeof window === 'undefined' ? globalThis : window);
