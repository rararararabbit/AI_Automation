// A missing/blocked engine never grants export permission or native acceptance.
export const ENGINE_BLOCKED_NEXT_ACTION='当前执行环境无法启动浏览器，本次浏览器验收未执行。保留本次失败回执；不得自动申请沙箱外 Chrome/zsh、切换其他驱动或复用旧 PASS，不得声明 FULL 已验证或原生 T1。环境可用后须在新证据目录重跑正式校验。';

export function createEngineFailureReport({status,error=null,contract,environment,runId,matrixVersion,totalMs=0}){
 const code=error?.code==='ENGINE_CLEANUP_FAILED'?'ENGINE_CLEANUP_FAILED':'ENGINE_UNAVAILABLE';
 const attempts=Array.isArray(error?.attempts)?error.attempts.map(item=>({channel:item.channel,message:item.message})):[];
 const reason=error?'launch-failed':status.reason||'unavailable';
 const summary=error?.message||'浏览器引擎不可用：'+reason;
 return {
  schemaVersion:'v1',runId,status:'FAIL',code,
  generator:'yondesign/browser-acceptance@'+matrixVersion,
  checks:[{name:'engine',status:'FAIL',code}],
  failures:[{id:'engine',page:null,code,summary}],
  engine:{reason,expected:status.expected||environment.pinned,found:status.version||null,message:summary,attempts},
  environment:{...environment,executionBoundary:'CURRENT_PROCESS_ENVIRONMENT',privilegeEscalationRequested:false},
  target:{delivery:contract.root,platform:contract.platform,entry:contract.entry,manifestSha256:contract.manifestSha256,pages:contract.pages.map(page=>page.key)},
  static:{status:'NOT_RUN'},
  browser:{status:'NOT_RUN',summary:{status:'NOT_RUN',assertions:0,pass:0,fail:0,notCovered:0},results:[]},
  parity:{status:'NOT_RUN'},notCovered:[],
  verificationStatus:'NOT_RUN',exportPermission:null,nativeAcceptance:'NOT_RUN',T1:null,T2:null,
  recovery:{automaticRetry:false,privilegeEscalation:false,alternateDriver:false,oldReportReuse:false},
  nextAction:ENGINE_BLOCKED_NEXT_ACTION,guidance:ENGINE_BLOCKED_NEXT_ACTION,
  timing:{totalMs},
 };
}

// Production and verification expose the same blocked outcome. This is a
// recovery instruction only: it cannot certify a browser or grant an export.
export function browserUnavailableBlocker(browser){
  if(!browser||!(['ENGINE_UNAVAILABLE','ENGINE_CLEANUP_FAILED'].includes(browser.code)||browser.exitCode===2||browser.outcome?.status===2))return null;
  return {code:'BROWSER_VERIFICATION_UNAVAILABLE',browserStatus:browser.executionStatus||'NOT_RUN',
    action:ENGINE_BLOCKED_NEXT_ACTION,recovery:{automaticRetry:false,privilegeEscalation:false,alternateDriver:false,oldReportReuse:false}};
}
