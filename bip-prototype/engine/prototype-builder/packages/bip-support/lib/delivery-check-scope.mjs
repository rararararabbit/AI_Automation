import {readonlyDocumentPlanScope,ReadonlyDocumentScopeError} from './readonly-document-scope.mjs';

// Necessary declarations of the existing fixed static-document probe. This
// does not execute it, certify the final export, or add business permissions.
function documentProfileCompatibility(plan,pages) {
  const missing=[],edits=pages.filter(page=>page.kind==='edit'),entities=Object.keys(plan.entities||{});
  const edit=edits.length===1?edits[0]:null;
  if(!edit||entities.length!==1||!plan.entities?.[edit.entity]||
      pages.filter(page=>page.kind==='detail'&&page.entity===edit.entity).length!==1)
    missing.push('one declared entity and one matching detail/edit pair');
  const actions=edit?.actions||[];
  for(const action of ['save','add-row','delete-row'])if(!actions.includes(action))missing.push('declared '+action+' capability');
  // The standard editor derives draft capability from save/save-next. The
  // fixed probe additionally needs a writable optional numeric detail field.
  const tabs=edit?.config?.tabs||[],owned=tabs.filter(tab=>tab.source&&!tab.relatedRecords);
  if(owned.length!==1||tabs.some(tab=>tab.relatedRecords))missing.push('one owned, non-related detail table');
  const tab=owned.length===1?owned[0]:null,tables=edit?.config?.tables||{};
  const keys=tab?[...new Set([tab.tableKey,tab.table,tab.key,'detail-'+tab.key,'detail-'+tab.source].filter(key=>typeof key==='string'&&Object.hasOwn(tables,key)))]:[];
  const table=keys.length===1?tables[keys[0]]:null;
  if(!table)missing.push('one unambiguous declared detail table');
  if(table&&(table.required||table.minRows>0||tab.minRows>0))missing.push('permission to save explicitly empty detail rows');
  const mutable=field=>field.readonly!==true&&field.readOnly!==true&&field.editable!==false&&field.disabled!==true&&!field.formula;
  const numeric=new Set(['number','money','integer','int','long','short','score']);
  if(table&&!(table.columns||[]).some(field=>mutable(field)&&numeric.has(field.type)&&!field.percentage&&!field.required))
    missing.push('one writable optional numeric detail field for the fixed draft-isolation probe');
  return {status:missing.length?'OUTSIDE_FIXED_PROFILE':'DECLARED_CAPABILITIES_COMPATIBLE',missingCapabilities:missing,
    certification:'NOT_ASSESSED',requiredProbeCapabilities:['save','add-row','delete-row','save-empty-details','draft-isolation-numeric-witness']};
}

function readonlyProfileCompatibility(plan,source) {
  const requiredProbeCapabilities=['direct-scoped-readonly-source','standard-list-detail-routes','declared-readonly-query','explicit-bounded-records'];
  try {
    readonlyDocumentPlanScope({plan,requirement:source});
    return {profile:'readonly',status:'DECLARED_CAPABILITIES_COMPATIBLE',missingCapabilities:[],
      certification:'NOT_ASSESSED',requiredProbeCapabilities};
  } catch(error) {
    if(!(error instanceof ReadonlyDocumentScopeError)&&!error.code?.startsWith('BIP_DETAIL_LIST_'))throw error;
    return {profile:'readonly',status:'OUTSIDE_FIXED_PROFILE',missingCapabilities:[error.code],
      certification:'NOT_ASSESSED',requiredProbeCapabilities};
  }
}

/** Advisory routing only. Normal delivery validation and every operation gate still run. */
export function describeDeliveryChecks(plan,{source}={}) {
  const pages = Array.isArray(plan?.pages) ? plan.pages : [];
  const format = plan?.usageIntent?.deliveryFormat ?? null, frame = plan?.frame ?? null;
  const dashboard = pages.some(page => page.kind === 'dashboard');
  const combined = dashboard && pages.some(page => page.kind !== 'dashboard');
  const pipelineSupported = plan?.terminal === 'pc' && pages.length > 0 && !combined &&
    ['single-html','split-files'].includes(format);
  let recommendedOfflineCheck = null, reason, documentProfile=null;
  if (!pipelineSupported) reason = 'Use the existing produce entry for mobile, combined or incomplete plans; this single-PC delivery coordinator does not support the current scope.';
  else if (format === 'single-html' && frame === 'workbench' && !dashboard) {
    documentProfile=pages.some(page=>page.kind==='edit')?documentProfileCompatibility(plan,pages):readonlyProfileCompatibility(plan,source);
    if(documentProfile.missingCapabilities.length){
      recommendedOfflineCheck='manual';
      reason='The fixed document checker requires '+documentProfile.missingCapabilities.join('; ')+'. Do not add these capabilities to a narrower business scope. manual records NOT_RUN; the actual final export still needs independent and native verification.';
    }else{
      recommendedOfflineCheck = 'document'; reason = documentProfile.profile==='readonly'
        ?'The explicit scoped readonly source and declarations fit the existing document checker; reviewed production, actual manifest and browser operation checks still must run.'
        :'The declared capabilities fit the existing fixed document checker; its actual operation checks still must run.';
    }
  } else if (frame === 'workbench' && dashboard) {
    recommendedOfflineCheck = 'dashboard'; reason = 'The bundled dashboard checker supports this dashboard-only workbench scope.';
  } else {
    recommendedOfflineCheck = 'manual'; reason = 'The bundled offline checkers do not support this frame/format. manual records NOT_RUN; it does not verify the final export.';
  }
  return {
    schemaVersion:'prototype-builder.delivery-check-scope/v1', status:'ADVISORY_NOT_VERIFICATION',
    pipelineSupported, terminal:plan?.terminal ?? null, frame, format, recommendedOfflineCheck,
    supportedOfflineChecks:recommendedOfflineCheck ? [...(recommendedOfflineCheck === 'manual' ? [] : [recommendedOfflineCheck]), 'manual'] : [],
    offlineCheckArgs:recommendedOfflineCheck ? ['--offline-check',recommendedOfflineCheck] : [],
    ...(documentProfile?{documentProfile}:{}),
    ...(recommendedOfflineCheck==='manual'?{manualVerificationRequired:['Independently exercise the final export against its actual declared operations, explicit prohibitions, data and calculations.','Execute the original native-host operation gate on this artifact; preserve the existing T0 and all NOT_RUN/NOT_COVERED states.']}:{}),
    reason, verificationStatus:'NOT_RUN', nativeAcceptance:'NOT_RUN', T1:null, T2:null,
    requiredNextAction:'After actual review, use the matching offline-check argument with the existing deliver entry. Independently exercise the current final artifact in the native host; retain the original T0 and all declared operation gates.'
  };
}
