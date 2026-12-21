(function (root) {
  'use strict';
  // Local copy of the AI dashboard palette and ECharts defaults from the reference project.
  // Keep the generated runtime offline; do not load the reference project at runtime.
  const palette=['#3293FB','#737CFD','#82DF2B','#32C4FA','#FCB530','#FB6832','#1CD46B','#B972FC','#77D83F','#FBA344','#F6BD4C'];
  const axisLineColor='#E5E7EB';
  const splitLineColor='#F1F5F9';
  const fallbackLabelColor='#667085';
  const fallbackLabelSize=12;
  const targetColor='#FB6832';
  function labelTypography() {
    try {
      const board=root.document?.querySelector('.db-board');
      const css=board&&root.getComputedStyle?.(board);
      const color=css?.getPropertyValue('--db-chart-label-color').trim();
      const size=Number.parseFloat(css?.getPropertyValue('--db-chart-label-size'));
      return {color:color||fallbackLabelColor,fontSize:Number.isFinite(size)?size:fallbackLabelSize};
    } catch { return {color:fallbackLabelColor,fontSize:fallbackLabelSize}; }
  }
  const hexToRgba=(hex,alpha)=>{
    const value=String(hex).replace('#','');
    return `rgba(${parseInt(value.slice(0,2),16)},${parseInt(value.slice(2,4),16)},${parseInt(value.slice(4,6),16)},${alpha})`;
  };
  function barGradient(color,horizontal) {
    const light=hexToRgba(color,.7);
    return {
      type:'linear',x:0,y:0,x2:horizontal?1:0,y2:horizontal?0:1,
      colorStops:horizontal
        ?[{offset:0,color:light},{offset:1,color}]
        :[{offset:0,color},{offset:1,color:light}]
    };
  }
  let textMeasureContext;
  function textWidth(value,fontSize=12) {
    const text=String(value??'');
    if(!text)return 0;
    try {
      if(!textMeasureContext&&root.document)textMeasureContext=root.document.createElement('canvas').getContext('2d');
      if(textMeasureContext){textMeasureContext.font=`${fontSize}px Arial,Microsoft YaHei,sans-serif`;return textMeasureContext.measureText(text).width;}
    } catch {}
    return Array.from(text).reduce((width,char)=>width+(/[^\u0000-\u00ff]/.test(char)?fontSize:fontSize*.56),0);
  }
  function axisNameGap(values,fontSize=12) {
    const tickWidth=Math.max(0,...values.map(value=>{
      const number=Number(value);
      return textWidth(Number.isFinite(number)?number.toLocaleString('en-US',{maximumFractionDigits:2}):String(value??''),fontSize);
    }));
    return Math.ceil(tickWidth+8+fontSize/2+4);
  }
  function extent(values) {
    const finite=values.map(Number).filter(Number.isFinite);
    const min=finite.length?Math.min(...finite):0;
    const max=finite.length?Math.max(...finite):1;
    return {min,span:max-min||Math.max(Math.abs(min)*.1,1)};
  }
  function scatterLabelPosition(x,y,xExtent,yExtent) {
    const xRatio=(x-xExtent.min)/xExtent.span;
    const yRatio=(y-yExtent.min)/yExtent.span;
    if(xRatio>=.84)return 'left';
    if(xRatio<=.08)return 'right';
    if(yRatio>=.84)return 'bottom';
    return 'top';
  }
  function cartesianGrid({xAxisName='',yAxisName='',y2AxisName='',xAxisNameGap=30,axisNameFontSize=12,legend=true,topLabelHeight=0,leftLabelWidth=0,rightLabelWidth=0}) {
    const edge=8,legendRow=20,axisNameSpace=16;
    const axisLegendGap=16;
    const xAxisTitleSpace=xAxisName?xAxisNameGap+axisNameFontSize:0;
    return {
      left:edge+(yAxisName?axisNameSpace:0)+leftLabelWidth,
      right:edge+(y2AxisName?axisNameSpace:0)+rightLabelWidth,
      top:edge+Math.max(0,topLabelHeight),
      bottom:edge+(legend?legendRow+axisLegendGap:0)+xAxisTitleSpace,
      containLabel:true
    };
  }
  function option(chart,rows,thresholds,dimensions={}) {
    const format=root.DashboardData.format;
    const labels=labelTypography();
    const labelColor=labels.color;
    const labelSize=labels.fontSize;
    const series=chart.series;
    const horizontal=!!chart.horizontal;
    const unitFor=spec=>spec.unit||(/[%％]\s*$/.test(spec.label||'')?'%':'');
    const tooltip={trigger:'axis',renderMode:'richText',confine:true,formatter:params=>{
      const list=Array.isArray(params)?params:[params];
      return list.map(p=>{const spec=series.find(s=>s.label===p.seriesName)||{};return String(p.name??'')+' · '+p.seriesName+': '+format(Array.isArray(p.value)?p.value[1]:p.value,{precision:spec.precision??1})+unitFor(spec);}).join('\n');
    }};
    const target=chart.target?thresholds[chart.target]:null;
    const singleBar=series.length===1&&['bar','stacked'].includes(chart.type);
    const dual=chart.type==='pareto'||series.some(s=>s.axis===1);
    const values=rows.map(r=>r[chart.x]);
    const rightAxisName=!horizontal&&dual?(chart.type==='pareto'?'累计占比 %':chart.y2Label||''):'';
    const valueTickValues=rows.map(row=>{
      const item=series.find(spec=>spec.axis!==1)||series[0];
      return row[item.field]==null?null:Number(row[item.field])/(item.scale||1);
    }).filter(value=>Number.isFinite(value));
    const secondarySpec=series.find(spec=>spec.axis===1)||series[1];
    let secondaryTickValues=[];
    if(chart.type==='pareto') {
      const total=rows.reduce((sum,row)=>sum+(Number(row[series[0].field])||0),0);
      let cumulative=0;
      secondaryTickValues=rows.map(row=>total?(cumulative+=(Number(row[series[0].field])||0))/total*100:0);
    } else if(secondarySpec)secondaryTickValues=rows.map(row=>Number(row[secondarySpec.field])/(secondarySpec.scale||1)).filter(Number.isFinite);
    const xNameGap=30;
    const yNameGap=axisNameGap(horizontal?values:valueTickValues,labelSize);
    const y2NameGap=axisNameGap(secondaryTickValues,labelSize);
    const externalBarLabels=horizontal&&singleBar&&chart.type!=='stacked'
      ?Math.max(0,...rows.map(row=>row[series[0].field]==null?0:textWidth(format(Number(row[series[0].field])/(series[0].scale||1),{precision:series[0].precision??1})+unitFor(series[0]),labelSize)+5))
      :0;
    const targetLabelWidth=target!=null&&!horizontal
      ?textWidth('目标 '+format(target,{precision:Number.isInteger(target)?0:1})+unitFor(series[0]),labelSize)+5
      :0;
    const grid=cartesianGrid({
      xAxisName:horizontal?chart.yLabel:chart.xLabel,
      yAxisName:horizontal?chart.xLabel:chart.yLabel,
      y2AxisName:rightAxisName,
      xAxisNameGap:xNameGap,
      axisNameFontSize:labelSize,
      legend:true,
      topLabelHeight:(horizontal&&target!=null)||(!horizontal&&singleBar&&chart.type!=='stacked')?17:0,
      rightLabelWidth:Math.max(externalBarLabels,targetLabelWidth)
    });
    const categoryLabelWidth=rows.reduce((max,row)=>Math.max(max,textWidth(row[chart.x],labelSize)),0);
    const availableCategoryWidth=Math.max(1,(dimensions.width||640)-grid.left-grid.right);
    const availableCategoryHeight=Math.max(1,(dimensions.height||320)-grid.top-grid.bottom);
    const categoryValues=rows.map(row=>row[chart.x]);
    const hasDateCategory=categoryValues.some(value=>/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/.test(String(value??'')));
    const categoryCapacity=horizontal
      ?Math.max(5,Math.min(7,Math.floor(availableCategoryHeight/32)))
      :Math.max(5,Math.floor(availableCategoryWidth/Math.max(40,categoryLabelWidth+12)));
    let categoryZoom=null;
    if(rows.length>categoryCapacity&&!hasDateCategory) {
      const last=rows.length-1;
      categoryZoom={
        type:'slider',filterMode:'filter',zoomLock:true,showDetail:false,showDataShadow:false,brushSelect:false,
        borderRadius:5,borderColor:'transparent',backgroundColor:'rgba(148,163,184,.08)',fillerColor:'rgba(50,146,251,.16)',
        handleStyle:{color:'#3293fb',borderColor:'#3293fb'},
        ...(horizontal
          ?{yAxisIndex:0,startValue:0,endValue:Math.min(categoryCapacity-1,last),right:8,top:14,bottom:44,width:10}
          :{xAxisIndex:0,startValue:Math.max(last-categoryCapacity+1,0),endValue:last,left:8,right:8,bottom:28,height:8})
      };
      if(horizontal)grid.right=Math.max(Number(grid.right)||0,48);
      else grid.bottom=Math.max(Number(grid.bottom)||0,66);
    }
    const base={
      animation:false,backgroundColor:'transparent',color:palette,
      textStyle:{fontFamily:'Arial,Microsoft YaHei,sans-serif',fontSize:labelSize,color:labelColor},
      aria:{enabled:true},tooltip,
      legend:{type:'scroll',show:true,orient:'horizontal',bottom:8,left:'center',itemWidth:12,itemHeight:12,itemGap:16,textStyle:{fontSize:labelSize,color:labelColor}},
      grid
    };
    const nonCartesianBase={...base};delete nonCartesianBase.grid;
    if(['pie','donut'].includes(chart.type))return {
      ...nonCartesianBase,
      tooltip:{trigger:'item',renderMode:'richText',confine:true},
      series:[{
        name:series[0].label,type:'pie',
        radius:chart.type==='donut'?['40%','62%']:'65%',center:['50%','46%'],avoidLabelOverlap:true,
        label:{show:true,position:'outside',formatter:'{b}\n{d}%',fontSize:labelSize,color:labelColor},labelLayout:{hideOverlap:true},
        labelLine:{show:true,length:10,length2:10},
        itemStyle:{borderColor:'#fff',borderWidth:2,borderRadius:3},
        data:rows.map((r,i)=>({name:String(r[chart.x]??'—'),value:r[series[0].field],rowIndex:i}))
      }]
    };
    if(chart.type==='scatter') {
      const scatterHasLabels=!!chart.labelField||rows.some(r=>r.name!=null||r.label!=null);
      const points=rows.flatMap((r,i)=>{
        const x=r[chart.x],y=r[series[0].field],size=chart.size?r[chart.size]:1;
        if(x==null||y==null||!Number.isFinite(Number(x))||!Number.isFinite(Number(y))||chart.size&&(!Number.isFinite(Number(size))||Number(size)<=0))return [];
        return [{name:String(chart.labelField?r[chart.labelField]??'':r.name??r.label??''),x:Number(x),y:Number(y),size:Number(size),rowIndex:i}];
      });
      const xExtent=extent(points.map(point=>point.x));
      const yExtent=extent(points.map(point=>point.y));
      const labeledPoints=points.map(point=>({...point,labelPosition:scatterLabelPosition(point.x,point.y,xExtent,yExtent)}));
      return {
        ...base,grid:cartesianGrid({xAxisName:chart.xLabel||chart.x,yAxisName:chart.yLabel||series[0].label,xAxisNameGap:xNameGap,axisNameFontSize:labelSize,legend:true,topLabelHeight:scatterHasLabels&&labeledPoints.some(point=>point.labelPosition==='top')?18:0}),
        tooltip:{trigger:'item',renderMode:'richText',confine:true},
        xAxis:{type:'value',name:chart.xLabel||chart.x,nameLocation:'middle',nameGap:30,nameTextStyle:{color:labelColor,fontSize:labelSize},scale:!!chart.scaleAxes,axisLine:{lineStyle:{color:axisLineColor}},axisTick:{show:false},axisLabel:{color:labelColor,fontSize:labelSize,hideOverlap:true},splitLine:{lineStyle:{color:splitLineColor}}},
        yAxis:{type:'value',name:chart.yLabel||series[0].label,nameLocation:'middle',nameGap:axisNameGap(points.map(point=>point.y),labelSize),nameTextStyle:{color:labelColor,fontSize:labelSize},scale:!!chart.scaleAxes,axisLine:{show:false},axisTick:{show:false},axisLabel:{color:labelColor,fontSize:labelSize,hideOverlap:true},splitLine:{lineStyle:{color:splitLineColor}}},
        series:[{
          name:series[0].label,type:'scatter',symbolSize:v=>chart.size?Math.max(8,Math.min(32,Math.sqrt(Math.max(0,v[2]))/2.2)):12,
          itemStyle:{color:palette[0],opacity:.7},
          data:labeledPoints.map(point=>({name:point.name,value:[point.x,point.y,point.size],rowIndex:point.rowIndex,...(scatterHasLabels?{label:{position:point.labelPosition}}:{})})),
          ...(scatterHasLabels?{label:{show:true,formatter:p=>p.name,position:'top',distance:5,fontSize:labelSize,color:labelColor},labelLayout:{moveOverlap:'shiftY',hideOverlap:true}}:{}),
          ...((chart.xTarget&&thresholds[chart.xTarget]!=null||chart.yTarget&&thresholds[chart.yTarget]!=null||target!=null)?{markLine:{symbol:'none',silent:true,label:{show:false},lineStyle:{color:'#E5E7EB',type:'dashed'},data:[...(chart.xTarget&&thresholds[chart.xTarget]!=null?[{xAxis:thresholds[chart.xTarget]}]:target!=null?[{xAxis:target}]:[]),...(chart.yTarget&&thresholds[chart.yTarget]!=null?[{yAxis:thresholds[chart.yTarget]}]:[])]}}:{})
        }]
      };
    }
    let list=series.map((s,i)=>{
      const type=s.kind||(chart.type==='combo'?(i?'line':'bar'):['bar','stacked','pareto'].includes(chart.type)?'bar':'line');
      const color=palette[i%palette.length];
      const bar=type==='bar';
      const barLabel={
        show:bar&&singleBar&&chart.type!=='stacked',position:horizontal?'right':'top',distance:5,fontSize:labelSize,color:labelColor,
        formatter:p=>format(p.value,{precision:s.precision??1})+unitFor(s)
      };
      const itemStyle=bar
        ?{color:barGradient(color,horizontal),borderRadius:horizontal?[0,3,3,0]:[3,3,0,0]}
        :{color};
      return {
        name:s.label,type,yAxisIndex:horizontal?undefined:s.axis||0,
        data:rows.map((r,index)=>({value:r[s.field]==null?null:r[s.field]/(s.scale||1),rowIndex:index})),
        ...(bar?{barMaxWidth:horizontal?18:40,barCategoryGap:'70%',itemStyle,label:barLabel,labelLayout:{hideOverlap:true}}:{}),
        ...(type==='line'?{smooth:true,symbol:'emptyCircle',symbolSize:4,lineStyle:{width:1,color},itemStyle:{color}}:{}),
        ...(chart.type==='stacked'?{stack:'total'}:{}),
        ...(chart.type==='area'?{areaStyle:{opacity:.3}}:{}),
        ...(i===0&&target!=null?{markLine:{
          symbol:'none',
          label:{formatter:'目标 '+format(target,{precision:Number.isInteger(target)?0:1})+unitFor(s),color:labelColor,fontSize:labelSize},
          lineStyle:{color:targetColor,type:'dashed'},
          data:[{[horizontal?'xAxis':'yAxis']:target}]
        }}:{})
      };
    });
    if(chart.type==='pareto') {
      let cumulative=0;const total=rows.reduce((sum,r)=>sum+(r[series[0].field]||0),0);
      list.push({name:'累计占比',type:'line',yAxisIndex:1,data:rows.map((r,i)=>({value:total?(cumulative+=(r[series[0].field]||0))/total*100:null,rowIndex:i})),smooth:true,symbol:'emptyCircle',symbolSize:4,lineStyle:{width:1,color:palette[1]},itemStyle:{color:palette[1]}});
    }
    const category={
      type:'category',data:values,name:chart.xLabel||'',nameLocation:'middle',nameGap:horizontal?yNameGap:xNameGap,nameTextStyle:{color:labelColor,fontSize:labelSize},axisTick:{show:false},
      axisLabel:{color:labelColor,fontSize:labelSize,hideOverlap:true},
      axisLine:{show:!horizontal,lineStyle:{color:axisLineColor}},splitLine:{show:false}
    };
    const value={
      type:'value',name:chart.yLabel||'',nameLocation:'middle',nameGap:horizontal?xNameGap:yNameGap,nameTextStyle:{color:labelColor,fontSize:labelSize},scale:!!chart.scaleAxes,
      axisLine:{show:horizontal,lineStyle:{color:axisLineColor}},axisTick:{show:false},
      splitLine:{lineStyle:{color:splitLineColor}},axisLabel:{color:labelColor,fontSize:labelSize,hideOverlap:true}
    };
    return {
      ...base,tooltip:{...base.tooltip,axisPointer:{lineStyle:{color:'#ccc',width:0},crossStyle:{color:'#ccc',width:0}}},
      xAxis:horizontal?value:category,
      yAxis:horizontal?{...category,inverse:true}:dual?[value,{type:'value',name:rightAxisName,nameLocation:'middle',nameGap:y2NameGap,nameTextStyle:{color:labelColor,fontSize:labelSize},position:'right',scale:!!chart.scaleAxes,axisLine:{show:false},axisTick:{show:false},splitLine:{show:false},axisLabel:{color:labelColor,fontSize:labelSize,hideOverlap:true}}]:value,
      series:list,
      ...(categoryZoom?{dataZoom:[categoryZoom]}:{})
    };
  }
  root.DashboardCharts={option,palette};
})(globalThis);
