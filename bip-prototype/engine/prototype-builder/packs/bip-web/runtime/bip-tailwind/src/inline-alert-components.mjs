// Keep this renderer closure-free: build reuses this exact function for dialog rendering.
export function renderInlineAlerts(alerts,standardIcon){
 if(alerts===undefined)return '';
 if(!Array.isArray(alerts)||!alerts.length)throw new Error('INLINE_ALERT_VIEW_INVALID: nonempty alerts required');
 const escape=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
 const keys=new Set(),types=['info','warning','error','success'];
 const body=alerts.map(alert=>{
  if(!alert||typeof alert!=='object'||Array.isArray(alert)||Object.keys(alert).some(key=>!['key','type','text','closable','sourceQuote'].includes(key))||
   typeof alert.key!=='string'||!/^[A-Za-z][A-Za-z0-9_-]*$/.test(alert.key)||keys.has(alert.key)||!types.includes(alert.type)||
   typeof alert.text!=='string'||!alert.text.trim()||alert.closable!==undefined&&typeof alert.closable!=='boolean')throw new Error('INLINE_ALERT_VIEW_INVALID: invalid typed alert');
  keys.add(alert.key);
  const closable=alert.closable===true,role=['error','warning'].includes(alert.type)?'alert':'status';
  return '<section class="bip-inline-alert bip-inline-alert-'+alert.type+'" data-ui="inline-alert" data-inline-alert="'+escape(alert.key)+'" data-alert-type="'+alert.type+'" data-alert-closable="'+closable+'" role="'+role+'">'+
   '<span class="bip-inline-alert-icon">'+standardIcon('alert-'+alert.type)+'</span><div class="bip-inline-alert-content"><div class="bip-inline-alert-message">'+escape(alert.text)+'</div></div>'+
   (closable?'<button type="button" class="bip-inline-alert-close" data-action="inline-alert-close" aria-label="关闭提示">'+standardIcon('close')+'</button>':'')+'</section>';
 }).join('');
 return '<div data-inline-alerts>'+body+'</div>';
}
