// Frame dimensions are the WEB MDF presets. Insets and the 832px fold point are
// implementation responsiveness tokens, not claimed as additional official dimensions.
export const BUSINESS_DIALOG_PRESETS=Object.freeze({'mdf-400':[400,252],'mdf-600':[600,480],'mdf-800':[800,560],'mdf-1100':[1100,640]});
export function measureBusinessDialogGeometry(selectors){
 const root=document.querySelector(selectors.root);if(!root)return null;
 const rect=node=>{const r=node.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom};};
 const header=root.querySelector(selectors.header),body=root.querySelector(selectors.body),footer=root.querySelector(selectors.footer);
 if(!header||!body||!footer)return null;
 const button=selector=>{const node=root.querySelector(selector);if(!node)return null;const r=rect(node),style=getComputedStyle(node);return {...r,padding:[parseFloat(style.paddingLeft),parseFloat(style.paddingRight)],hit:node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};};
 const controls=[...body.querySelectorAll(selectors.controls)].map(node=>{const style=getComputedStyle(node);return {rect:rect(node),borders:['Top','Right','Bottom','Left'].map(edge=>parseFloat(style['border'+edge+'Width'])),radius:parseFloat(style.borderTopLeftRadius)};});
 const template=document.querySelector(selectors.checkboxTemplate)?.content?.querySelector(selectors.checkboxInput);
 const checkboxes=(selectors.checkboxes||[]).map(field=>{
  const rows=[...body.querySelectorAll(field.row)],inputs=[...body.querySelectorAll(field.input)],input=inputs[0],row=rows[0];
  const value={key:field.key,rowCount:rows.length,inputCount:inputs.length};
  if(!input||!row)return value;
  const label=[...(input.labels||[])].find(node=>row.contains(node)),style=getComputedStyle(input),r=rect(input),rr=rect(row);
  return {...value,tag:input.tagName,type:input.type,name:input.name,checked:input.checked,disabled:input.disabled,
   labelAssociated:Boolean(label?.contains(input)),labelText:label?.textContent?.trim(),
   standard:Boolean(template&&input.className===template.className&&input.type===template.type),
   visible:style.display!=='none'&&style.visibility==='visible'&&Number(style.opacity)>0&&r.width>0&&r.height>0,
   contained:r.x>=rr.x-.5&&r.right<=rr.right+.5&&r.y>=rr.y-.5&&r.bottom<=rr.bottom+.5,rect:r,rowRect:rr};
 });
 const grid=getComputedStyle(body).gridTemplateColumns,close=header.querySelector('[data-standard-icon="close"]');
 return {dialog:rect(root),header:rect(header),body:rect(body),footer:rect(footer),close:close?rect(close):null,
  scroll:[body.scrollHeight,body.clientHeight,body.scrollWidth,body.clientWidth],
  columns:grid==='none'?0:grid.split(' ').filter(Boolean).length,controls,checkboxes,
  cancel:button(selectors.cancel),confirm:button(selectors.confirm),viewport:[innerWidth,innerHeight]};
}
export function businessDialogGeometryValid(g,{preset,columns,appearance='linear',controlCount,checkboxFields=[]}={}){
 const size=BUSINESS_DIALOG_PRESETS[preset];if(!size||!g?.dialog||!g.viewport?.every(Number.isFinite))return false;
 const [width,height]=g.viewport,near=(a,b,tolerance=1.1)=>Number.isFinite(a)&&Math.abs(a-b)<=tolerance;
 if(!near(g.dialog.width,Math.min(size[0],width-32))||!near(g.dialog.height,Math.min(size[1],height-48)))return false;
 if(g.dialog.x<15||g.dialog.y<23||g.dialog.right>width-15||g.dialog.bottom>height-23)return false;
 if(!near(g.header?.height,40,.1)||!near(g.footer?.height,48,.1)||!near(g.close?.width,16,.1)||!near(g.close?.height,16,.1))return false;
 if(![g.cancel,g.confirm].every(button=>button?.width>=59.9&&button.padding?.length===2&&button.padding.every(value=>near(value,12,.1))))return false;
 if(g.body.y<g.header.bottom-.5||g.body.bottom>g.footer.y+.5||g.scroll[2]>g.scroll[3]+1)return false;
 if(!g.cancel?.hit||!g.confirm?.hit||g.cancel.x>=g.confirm.x||g.footer.bottom>g.dialog.bottom+.5)return false;
 if(g.columns!==(columns===2&&width>=832?2:1))return false;
 if(!Array.isArray(g.controls)||!Number.isInteger(controlCount)||g.controls.length!==controlCount)return false;
 if(checkboxFields.length){
  if(!Array.isArray(g.checkboxes)||g.checkboxes.length!==checkboxFields.length)return false;
  // These bounds only reject invisible/tiny/oversized controls; the original template defines its native box.
  if(!checkboxFields.every((field,index)=>{const c=g.checkboxes[index];return c?.key===field.key&&c.rowCount===1&&c.inputCount===1&&c.tag==='INPUT'&&c.type==='checkbox'&&c.name===field.key&&typeof c.checked==='boolean'&&c.disabled===field.disabled&&c.standard===true&&c.labelAssociated===true&&c.labelText?.includes(field.label)&&c.visible===true&&c.contained===true&&c.rect?.width>=10&&c.rect.width<=24&&c.rect.height>=10&&c.rect.height<=24&&Math.abs(c.rect.width-c.rect.height)<=1.1&&c.rowRect?.width>c.rect.width&&c.rowRect.height>=c.rect.height;}))return false;
 }else if(g.checkboxes?.length)return false;
 const expected=appearance==='boxed'?[1,1,1,1]:[0,0,1,0],radius=appearance==='boxed'?4:0;
 return g.controls.every(control=>control.borders.every((value,index)=>Number.isFinite(value)&&Math.abs(value-expected[index])<=0.1)&&Number.isFinite(control.radius)&&Math.abs(control.radius-radius)<=0.1);
}
export const businessDialogRegionsStable=(a,b)=>Boolean(a&&b)&&['header','footer'].every(part=>['y','height'].every(key=>Math.abs(a[part][key]-b[part][key])<=1.1));
