(function(UI){
 UI.inlineAlertRegions=new WeakSet();
 // UI.renderInlineAlerts is injected by build from the shared Node renderer.
 // Closing affects this component instance only; no business state or storage is written.
 UI.on('inline-alert-close',target=>{
  const alert=target.closest('[data-ui="inline-alert"]');
  if(alert?.dataset.alertClosable==='true')alert.remove();
 });
})(window.DeliveryUI);
