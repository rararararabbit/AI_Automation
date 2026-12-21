/* Local wall-clock picker rules. Legacy withTime remains separate from explicit temporal controls. */
(function (scope) {
  'use strict';
  const names = ['year','month','day','hour','minute','second'];
  const labels = ['年','月','日','时','分','秒'];
  const parts = date => [date.getFullYear(),date.getMonth()+1,date.getDate(),date.getHours(),date.getMinutes(),date.getSeconds()];
  const pad = (value,width=2) => String(value).padStart(width,'0');
  const days = (year,month) => [31,year%4===0&&(year%100!==0||year%400===0)?29:28,31,30,31,30,31,31,30,31,30,31][month-1];
  function parse(value, temporal) {
    if(typeof value!=='string'||!temporal)return null;
    const {kind}=temporal,seconds=temporal.precision==='second';let match;
    if(kind==='month')match=/^(\d{4})-(\d{2})$/.exec(value);
    else if(kind==='date')match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    else if(kind==='datetime')match=(seconds?/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/:/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/).exec(value);
    else if(kind==='time')match=(seconds?/^(\d{2}):(\d{2}):(\d{2})$/:/^(\d{2}):(\d{2})$/).exec(value);
    if(!match)return null;
    const values=match.slice(1).map(Number),clock=kind==='time'?values:values.slice(3);
    if(kind!=='time'&&(values[0]<1||values[0]>9999||values[1]<1||values[1]>12||kind!=='month'&&(values[2]<1||values[2]>days(values[0],values[1]))))return null;
    if(clock.length&&(clock[0]>23||clock[1]>59||(clock[2]??0)>59))return null;
    return {value,parts:values,hour:clock[0],minute:clock[1],second:clock[2]??0};
  }
  function validateConfig(t) {
    if(!t||!['date','month','time','datetime'].includes(t.kind))throw Error('不支持的日期时间类型');
    if(t.range!=null&&typeof t.range!=='boolean')throw Error('日期时间范围标记不正确');
    if(t.precision!=null&&(!['time','datetime'].includes(t.kind)||!['minute','second'].includes(t.precision)))throw Error('日期时间精度不匹配');
    for(const key of ['min','max'])if(t[key]!=null&&!parse(t[key],t))throw Error('日期时间边界格式或精度不匹配');
    if(t.min!=null&&t.max!=null&&t.min>t.max)throw Error('开始边界不能晚于结束边界');
    for(const key of ['minuteStep','secondStep'])if(t[key]!=null&&(!['time','datetime'].includes(t.kind)||!Number.isInteger(t[key])||t[key]<1||t[key]>60||key==='secondStep'&&t.precision!=='second'))throw Error('日期时间步长不匹配');
    return t;
  }
  function validate(value,t) {
    validateConfig(t);
    if(t.range ? !Array.isArray(value)||![0,2].includes(value.length) : typeof value!=='string')throw Error('日期时间值形状不正确');
    const values=t.range?value:value===''?[]:[value];
    for(const item of values){
      const parsed=parse(item,t);if(!parsed)throw Error('日期时间值或精度不正确');
      if(t.min!=null&&item<t.min||t.max!=null&&item>t.max)throw Error('日期时间超出可选范围');
      if(t.minuteStep!=null&&parsed.minute%t.minuteStep!==0)throw Error('分钟不符合选择步长');
      if(t.secondStep!=null&&parsed.second%t.secondStep!==0)throw Error('秒数不符合选择步长');
    }
    if(t.range&&values.length&&values[0]>values[1])throw Error('开始值不能晚于结束值');
    return true;
  }
  function serialize(values,t) {
    if(t.kind==='time')return values.map(value=>pad(value)).join(':');
    const date=pad(values[0],4)+'-'+pad(values[1])+(t.kind==='month'?'':'-'+pad(values[2]));
    return t.kind==='datetime'?date+' '+values.slice(3).map(value=>pad(value)).join(':'):date;
  }
  function fromDate(date,t) {
    const values=parts(date);
    return serialize(t.kind==='time'?values.slice(3,t.precision==='second'?6:5):values.slice(0,t.kind==='month'?2:t.kind==='date'?3:t.precision==='second'?6:5),t);
  }
  function title(t) {
    return ({date:'日期',month:'月份',time:'时间',datetime:'日期时间'}[t.kind]||'日期时间')+(t.range?'范围选择':'选择');
  }
  function createTemporal(options) {
    const t=validateConfig(options.temporal),now=new Date(options.now||Date.now());
    if(!Number.isFinite(now.getTime()))throw Error('Invalid picker clock');
    if(options.value!=null&&options.value!=='')validate(options.value,{...t,range:false});
    const value=options.value||fromDate(now,t),initial=parse(value,t);
    const year=initial.parts[0],lowYear=Math.max(1,Math.min(now.getFullYear()-10,t.kind==='time'?now.getFullYear():year)),highYear=Math.min(9999,Math.max(now.getFullYear()+10,t.kind==='time'?now.getFullYear():year));
    const start=t.kind==='time'?'00:00'+(t.precision==='second'?':00':''):pad(lowYear,4)+'-01'+(t.kind==='month'?'':'-01')+(t.kind==='datetime'?' 00:00'+(t.precision==='second'?':00':''):'');
    const end=t.kind==='time'?'23:59'+(t.precision==='second'?':59':''):pad(highYear,4)+'-12'+(t.kind==='month'?'':'-31')+(t.kind==='datetime'?' 23:59'+(t.precision==='second'?':59':''):'');
    const lo=parse(t.min??start,t).parts,hi=parse(t.max??end,t).parts;
    const clamped=value<(t.min??start)?t.min:value>(t.max??end)?t.max:value;
    let selected=parse(clamped||value,t).parts;
    const columnsNames=t.kind==='time'?names.slice(3,t.precision==='second'?6:5):names.slice(0,t.kind==='month'?2:t.kind==='date'?3:t.precision==='second'?6:5);
    if(!options.value)selected=selected.map((value,index)=>{const name=columnsNames[index],step=name==='minute'?t.minuteStep:name==='second'?t.secondStep:null;return step?Math.floor(value/step)*step:value;});
    function candidates(index,prefix){
      const name=columnsNames[index],limits=name==='year'?[lo[0],hi[0]]:name==='month'?[1,12]:name==='day'?[1,days(prefix[0],prefix[1])]:name==='hour'?[0,23]:[0,59];
      let [start,end]=limits;
      if(prefix.every((value,i)=>value===lo[i]))start=Math.max(start,lo[index]);
      if(prefix.every((value,i)=>value===hi[i]))end=Math.min(end,hi[index]);
      const step=name==='minute'?(t.minuteStep||1):name==='second'?(t.secondStep||1):1;
      return Array.from({length:Math.max(0,end-start+1)},(_,i)=>start+i).filter(value=>value%step===0);
    }
    function hasCompletion(prefix){
      return prefix.length===columnsNames.length||candidates(prefix.length,prefix).some(value=>hasCompletion([...prefix,value]));
    }
    function columns(){
      return columnsNames.map((name,index)=>({
        name,label:labels[names.indexOf(name)],value:selected[index],
        items:candidates(index,selected.slice(0,index)).filter(value=>hasCompletion([...selected.slice(0,index),value])).map(value=>({value,label:String(value)+labels[names.indexOf(name)]}))
      }));
    }
    function normalize(){
      for(let index=0;index<columnsNames.length;index++){
        const column=columns()[index];if(!column.items.length)throw Error('可选范围内没有符合步长的值');
        if(!column.items.some(item=>item.value===selected[index]))selected[index]=column.items[0].value;
      }
    }
    normalize();
    return {columns,select(name,value){const index=columnsNames.indexOf(name),column=columns()[index];if(!column||!column.items.some(item=>item.value===Number(value)))throw Error('Date part outside allowed range');selected[index]=Number(value);normalize();},value(){return serialize(selected,t);}};
  }
  function createLegacy(options = {}) {
    const now = new Date(options.now || Date.now());
    const lower = new Date(now), upper = new Date(now);
    lower.setFullYear(now.getFullYear()-10); upper.setFullYear(now.getFullYear()+10);
    const min = options.min ? new Date(options.min) : lower;
    const max = options.max ? new Date(options.max) : upper;
    if (![now,min,max].every(value => Number.isFinite(value.getTime())) || min > max) throw new Error('Invalid date range');
    const precision = options.withTime ? 6 : 3;
    let initial = options.value ? new Date(options.value) : now;
    if (!Number.isFinite(initial.getTime())) initial = now;
    let selected = parts(new Date(Math.max(min.getTime(),Math.min(max.getTime(),initial.getTime()))));
    function normalize() {
      for (let index=0; index<precision; index++) {
        const column = columns()[index];
        if (!column.items.some(item => item.value === selected[index])) selected[index] = column.items[0].value;
      }
    }
    function columns() {
      const lo = parts(min), hi = parts(max);
      const limits = [[lo[0],hi[0]],[1,12],[1,new Date(selected[0],selected[1],0).getDate()],[0,23],[0,59],[0,59]];
      return names.slice(0,precision).map((name,index) => {
        let [start,end] = limits[index];
        if (selected.slice(0,index).every((value,i) => value === lo[i])) start = Math.max(start,lo[index]);
        if (selected.slice(0,index).every((value,i) => value === hi[i])) end = Math.min(end,hi[index]);
        return {name,label:labels[index],value:selected[index],items:Array.from({length:end-start+1},(_,i) => ({value:start+i,label:String(start+i)+labels[index]}))};
      });
    }
    return {columns,select(name,value) {
      const index=names.indexOf(name),column=columns()[index];
      if(!column||!column.items.some(item=>item.value===Number(value)))throw Error('Date part outside allowed range');
      selected[index]=Number(value);normalize();
    },value() {
      const date=selected[0]+'-'+pad(selected[1])+'-'+pad(selected[2]);
      return precision===6?date+' '+selected.slice(3).map(value=>pad(value)).join(':'):date;
    }};
  }
  scope.MobileDateTime={create:options=>options?.temporal?createTemporal(options):createLegacy(options),parse,validate,fromDate,title};
})(typeof window==='undefined'?globalThis:window);
