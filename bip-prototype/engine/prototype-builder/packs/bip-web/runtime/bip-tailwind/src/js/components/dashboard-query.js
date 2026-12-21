(function(){
  'use strict';
  const React=window.React,TN=window.TinperNext,SearchForm=window.TinperSearchForm;
  const ReactDOM=window.ReactDOM;
  if(!React||!ReactDOM||!TN||!SearchForm)throw new Error('Tinper SearchForm runtime is unavailable');
  const e=React.createElement,SearchItem=SearchForm.Item;
  const moment=window.moment||TN.moment;
  if(!SearchItem||!moment)throw new Error('Tinper SearchForm.Item or moment runtime is unavailable');
  moment.locale?.('zh-cn');

  const clone=value=>structuredClone(value);
  const toMoment=value=>Array.isArray(value)?value.map(date=>date?moment(date,'YYYY-MM-DD',true):null):null;
  const toDate=value=>!value?'':typeof value.format==='function'?value.format('YYYY-MM-DD'):String(value);

  window.DashboardQuery={mount({formNode,config,initialFilters,initialComparison,onValuesChange,onSearch,onReset}){
    let formApi=null,formRoot=null,readyResolve;
    let draft={filters:clone(initialFilters),comparison:initialComparison};
    const ready=new Promise(resolve=>{readyResolve=resolve;});

    function serialize(raw){
      const filters={};
      for(const filter of config.filters){
        const value=raw?.[filter.key];
        filters[filter.key]=filter.type==='dateRange'?[toDate(value?.[0]),toDate(value?.[1])]:value??'';
      }
      return {filters,comparison:raw?.comparison??draft.comparison};
    }
    function formValues(values){
      const result={comparison:values.comparison};
      for(const filter of config.filters)result[filter.key]=filter.type==='dateRange'?toMoment(values.filters[filter.key]):values.filters[filter.key];
      return result;
    }
    function currentValues(){
      if(!formApi)return clone(draft);
      return serialize(formApi.getFieldsValue(true));
    }
    function setValues(filters,comparison=draft.comparison){
      draft={filters:clone(filters),comparison};
      if(formApi)formApi.setFieldsValue(formValues(draft));
    }
    function QueryForm(){
      const formRef=React.useRef(null);
      React.useEffect(()=>{
        formApi=formRef.current;
        if(formApi)formApi.setFieldsValue(formValues(draft));
        readyResolve(controller);
      },[]);
      const fields=config.filters.map(filter=>{
        const common={
          key:filter.key,name:filter.key,label:filter.label,htmlFor:false,
          className:'db-query-item db-query-item-'+filter.key,
          allowClear:false
        };
        if(filter.type==='dateRange')return e(SearchItem,Object.assign({},common,{
          inputType:'rangepicker',format:'YYYY-MM-DD',allowClear:true,
          placeholder:['开始日期','结束日期'],
          selectedRender:value=>Array.isArray(value)&&value.length===2?value.map(toDate).join(' ~ '):'',
          presets:(filter.presets||[]).map(preset=>({label:preset.label,value:toMoment(preset.value)}))
        }));
        const pending=!!filter.optionsPending;
        const options=[{value:'',label:pending?'候选范围待提供':'全部'},...(filter.options||[]).map(option=>({value:option.value,label:option.label}))];
        return e(SearchItem,Object.assign({},common,{
          inputType:'select',options,showSearch:filter.type==='organization',
          optionFilterProp:'label',allowClear:false,disabled:pending,
          title:pending?filter.label+'候选范围待提供':undefined
        }));
      });
      const comparisonOptions=[{value:'period',label:'环比'},{value:'year',label:'同比'},{value:'off',label:'关闭'}];
      if(config.comparison)fields.push(e(SearchItem,{
        key:'comparison',name:'comparison',label:'对比',htmlFor:false,
        className:'db-query-item db-query-item-comparison',
        inputType:'select',allowClear:false,
        options:comparisonOptions,
        selectedRender:value=>value===initialComparison?'':(comparisonOptions.find(option=>option.value===value)?.label||'')
      }));
      const initial=formValues(draft);
      return e(TN.ConfigProvider,{locale:'zh-cn',layout:'horizontal'},e(SearchForm,{
        ref:formRef,initialValues:initial,size:'sm',labelWidth:68,
        formLayout:'auto',collapsedNumber:1,defaultCollapsed:false,showSelected:true,
        submitter:{searchConfig:{submitText:'查询',resetText:'重置'}},
        onValuesChange:(_changed,values)=>{
          draft=serialize(values);
          onValuesChange?.(clone(draft));
        },
        onReset:()=>{
          draft={filters:clone(initialFilters),comparison:initialComparison};
          onReset?.(clone(draft));
        },
        onSearch:values=>{
          draft=serialize(values);
          onSearch?.(clone(draft));
        }
      },fields));
    }

    const controller={ready,getValues:currentValues,setValues};
    formRoot=ReactDOM.createRoot(formNode);
    formRoot.render(e(QueryForm));
    return controller;
  }};
})();
