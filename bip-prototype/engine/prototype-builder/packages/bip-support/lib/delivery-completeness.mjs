// Export permission describes technical checks; it never certifies native acceptance.
export function deliveryCompleteness(exportPermission,{unimplementedCount=null}={}) {
  const partial=exportPermission==='EXISTING_PARTIAL_PREVIEW_EXPORT';
  const full=exportPermission==='FULL_VERIFIED_EXPORT';
  const missing=Number.isSafeInteger(unimplementedCount)&&unimplementedCount>0
    ? `计划中仍有 ${unimplementedCount} 项未实现。` : '';
  const nativeNotice='原生主机验收尚未完成，T1 未建立。模型自报、浏览器自动检查及预览打开不能替代用户在授权主机上的真点。';
  return {
    partial,
    nativeAcceptance:'NOT_RUN',T1:null,
    archiveSuffix:partial?'-部分预览.zip':full?'-完整交付.zip':'-未验证.zip',
    downloadLabel:partial?'下载部分预览资料（ZIP）':full?'下载完整交付资料（ZIP）':'下载未验证资料（ZIP）',
    disclosure:partial?'**部分原型预览（未完整交付）**\n\n'+missing+'本次需求完成度为 PARTIAL，生成回执为 INCOMPLETE。请按包内需求完成度说明核对缺项；预览与下载不会升级验收结果。'+nativeNotice+'\n\n'
      :full?'**文件与自动检查已完成，原生主机验收未完成**\n\nFULL 是本次计划的需求完成声明，文件和浏览器检查不认证用户答复或业务语义。'+nativeNotice+'\n\n'
      :'**交付验证未完成**\n\n当前回执没有有效导出资格。不得据此宣称 FULL 或合格。'+nativeNotice+'\n\n'
  };
}
