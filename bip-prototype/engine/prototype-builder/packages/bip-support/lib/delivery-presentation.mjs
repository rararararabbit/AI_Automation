import path from 'node:path';
import {isSmartDelivery,workspaceFileLink} from './smart-delivery-presentation.mjs';
import {readTimeline} from './delivery-timing.mjs';
import {verificationScopeFor} from './timing-qualification.mjs';

// These native hosts require a live HTTP bridge for interactive HTML and downloads.
// The standalone export remains the byte-identical offline deliverable.
export function boundDeliveryHost(host) {
  const value=String(host||'').trim().toLowerCase();
  if(['workbuddy','com.tencent.workbuddy.mac'].includes(value))return 'workbuddy';
  if(['kimi','kimi-code','kimicode','kimi code','com.kimi.code.desktop'].includes(value))return 'kimi-code';
  return null;
}

export function pendingBoundDeliveryReply({host,command,artifact,handoffPackage,qualification}) {
  if(!boundDeliveryHost(host)||artifact?.format!=='single-html')return handoffPackage.finalReply;
  return {
    status:'WAITING_FOR_BOUND_SERVICE',markdown:null,
    offlineFiles:{
      html:{path:artifact.path,sha256:artifact.sha256},
      archive:{path:handoffPackage.path,sha256:handoffPackage.sha256}
    },
    qualification,command,
    nextAction:'Run this exact command as one host-managed background task and keep it alive. Wait for its READY_TO_SHARE finalReply, then immediately send that finalReply.markdown in the current chat before any optional native checks. Do not share the local file URI as the native preview or invent an HTTP URL. Keep all existing production, coverage, offline and native statuses.',
    nativeAcceptance:'NOT_RUN',milestonesRegistered:false
  };
}

/** The host task cwd is an explicit presentation argument, never the delivery directory. */
export function presentationWorkingDirectory(cwd = process.cwd()) {
  if (typeof cwd !== 'string' || !cwd || cwd !== cwd.trim() || !path.isAbsolute(cwd)) {
    throw Error('WorkBuddy presentation requires an absolute host task cwd');
  }
  return path.normalize(cwd);
}

function unobservedNativeReopenEntry() {
  return {
    status:'NOT_COVERED', requiredLocation:'current-task-right-pane', observation:null,
    ordinaryUrl:{destination:'UNVERIFIED',nativeReopenEvidence:false},
    reason:'No reusable native entry has been observed. A URL or queued/previewed response does not establish one.',
    instruction:'Observe and record a real native preview card, history entry or other supported control bound to this artifact. Close the business tab and click that same control; verify the same host, delivery and saved values. Keep this item NOT_COVERED when no such entry is available. An external-browser link, typed URL or repeated presentation call cannot pass the reopening check.'
  };
}

export function buildWorkBuddyPresentation({href, cwd = process.cwd()}) {
  const url = new URL(href);
  if (!['http:', 'https:'].includes(url.protocol) || url.href !== href || url.username || url.password) {
    throw Error('WorkBuddy primary preview must be the exact bound HTTP entry');
  }
  return {
    toolCall:{name:'present_files', arguments:{
      cwd:presentationWorkingDirectory(cwd), explanation:'在右侧打开本次业务原型', files:[href]
    }},
    resultExpectation:{previewed:[href], files:[]},
    reopenEntry:unobservedNativeReopenEntry(),
    status:'NOT_RUN', nativeAcceptance:'NOT_RUN', milestonesRegistered:false,
    lastPresentationCall:true, secondaryArtifacts:'chat-download-links-only'
  };
}

/** Check only the reported tool call/result, never native visibility or persistence. */
export function validateWorkBuddyPresentationResult({normalEntry, toolCall, result}) {
  const expected = normalEntry?.presentation?.workbuddy, actual = toolCall?.arguments;
  if (!expected || expected.toolCall?.arguments?.files?.length !== 1 ||
      expected.toolCall.arguments.files[0] !== normalEntry.href ||
      !['http:', 'https:'].includes(new URL(normalEntry.href).protocol)) {
    throw Error('Missing exact bound WorkBuddy presentation contract');
  }
  if (toolCall?.name !== 'present_files' || !actual ||
      JSON.stringify(Object.keys(actual).sort()) !== JSON.stringify(['cwd','explanation','files']) ||
      actual.cwd !== expected.toolCall.arguments.cwd ||
      typeof actual.explanation !== 'string' ||
      !Array.isArray(actual.files) || actual.files.length !== 1 || actual.files[0] !== normalEntry.href) {
    throw Error('WorkBuddy presentation must use the exact single-URL toolCall and host cwd');
  }
  const files = result?.files ?? [], previewed = result?.previewed;
  if (!Array.isArray(files) || files.length) throw Error('WorkBuddy presentation result must not include local files');
  const queued = result?.queued === true || result?.status === 'queued';
  if (queued && (previewed === undefined || Array.isArray(previewed) && previewed.length === 0)) {
    return {status:'QUEUED_UNCONFIRMED', nativeAcceptance:'NOT_RUN', milestonesRegistered:false};
  }
  if (!Array.isArray(previewed) || previewed.length !== 1 || previewed[0] !== normalEntry.href) {
    throw Error('WorkBuddy result must report exactly the single bound previewed URL');
  }
  return {status:'SINGLE_PREVIEW_REPORTED', nativeAcceptance:'NOT_RUN', milestonesRegistered:false};
}


// A presentation plan is an instruction bound to the completed export, never
// evidence that a host has opened or accepted it.
export function buildPresentationPlan({root, nativeDelivery, exported, host = null, executable = process.execPath, hostCwd = process.cwd(), workspaceRoot}) {
  const replica=exported?.status==='GENERATED_REPLAY_REQUIRED'&&isSmartDelivery(host);
  const split = exported?.status === 'EXPORTED_SPLIT_FILES';
  if (!replica && !split && exported?.status !== 'EXPORTED_STATIC_HTML') throw Error('Presentation requires a completed export');
  if (!/^[a-f0-9]{64}$/.test((replica?exported.receiptSha256:exported.sourceManifestSha256) || '')) throw Error('Presentation requires the source manifest binding');
  if (!/^[a-f0-9]{64}$/.test(exported.sha256 || '')) throw Error('Presentation requires the completed export artifact digest');
  const directory = path.resolve(split ? exported.directory : nativeDelivery);
  const args = [path.join(path.resolve(root), 'scripts', 'serve-delivery.mjs'), '--delivery', directory,
    replica?'--expected-replica-receipt-sha256':'--expected-source-manifest-sha256', replica?exported.receiptSha256:exported.sourceManifestSha256];
  if (split) args.push('--expected-split-manifest-sha256', exported.sha256);
  else if(replica)args.push('--expected-html-sha256',exported.sha256);
  else args.push('--exported-html', path.resolve(exported.html), '--expected-html-sha256', exported.sha256);
  const boundHost=boundDeliveryHost(host),workbuddy=boundHost==='workbuddy';
  if (workbuddy) args.push('--host', 'workbuddy', '--host-cwd', presentationWorkingDirectory(hostCwd));
  else if(boundHost)args.push('--host',boundHost);
  const smart=isSmartDelivery(host);
  if(smart){
    args.push('--host','smart-delivery');
    if(workspaceRoot!==undefined)args.push('--workspace-root',workspaceRoot);
  }
  const fileLink=smart&&!split?workspaceFileLink(workspaceRoot,exported.html,exported.sha256):null;
  const preferPreview = split || !!boundHost;
  return {
    schemaVersion:'prototype-builder.delivery-presentation/v1',
    status:'NOT_RUN',
    host,
    preferredEntry:smart ? (split ? 'handoff-package' : 'workspace-file') : (preferPreview ? 'bound-delivery-preview' : 'single-html'),
    ...(smart?{workspaceFile:fileLink}:{}),
    artifact:split
      ? {format:'split-files', directory, manifest:exported.manifestFile, sha256:exported.sha256}
      : {format:'single-html', path:path.resolve(exported.html), ...(replica?{replicaReceipt:exported.receipt,receiptSha256:exported.receiptSha256}:{exportManifest:exported.exportManifest}), sha256:exported.sha256},
    preview:{
      status:'NOT_STARTED', directory, ...(replica?{replicaReceiptSha256:exported.receiptSha256}:{sourceManifestSha256:exported.sourceManifestSha256}),
      command:{executable, args},
      url:null,
      instruction:smart?'Use the verified file and ZIP in the final reply. Start this preview only for a live demonstration or a required interaction check. Its URL expires when the process stops.':'Run this exact command with its expected digests in a host-managed background task, keep it alive during preview, and open the returned deliveryPreview URL alone in the current native right pane. When finalReply is READY_TO_SHARE, immediately send its markdown, including the preview and both downloads, before optional native checks. For single-html, that entry must serve the exact verified HTML bytes; do not substitute a source-directory page. If the verified revision changed, obtain a new verified presentation plan. Do not invent a URL or replace the template-lab tab.' + (workbuddy ? ' After startup, execute the returned normalEntry.presentation.workbuddy.toolCall as the last presentation call. Keep its cwd and files array unchanged, with only the bound URL; explanation may name the business prototype. Offline HTML and Markdown belong only in chat download links; never present them afterward. Check the actual result against resultExpectation. queued or previewed never establishes native acceptance.' : '')
    },
    reason:smart?'The workspace file and the verified handoff archive remain accessible after the preview process exits. Download the HTML or extract the complete directory to open it in a browser.':split ? 'The complete directory and its relative resources require the verified preview entry.'
      : preferPreview ? 'Use an HTTP preview of the exact verified standalone HTML to avoid unsupported file embedding or storage in this native host. The same HTML remains the offline deliverable with independent storage.'
      : 'Open the standalone HTML first; use the bound preview command if the native host blocks storage, resources, scripts, or the visible business page.',
    normalEntry:{
      status:'NOT_SELECTED',href:null,nativeAcceptance:'NOT_RUN',
      selection:smart ? 'Select the exported workspace file, or the complete ZIP for a directory delivery.' : preferPreview ? 'Use the normalEntry returned by the bound preview command.'
        : 'Try the complete HTML in the current native host first. Retain a concrete file-opening, storage, script, resource or capability failure before selecting the bound preview fallback.',
      ...(workbuddy ? {reopenEntry:unobservedNativeReopenEntry()} : {}),
      reply:smart?'For a complete delivery, copy handoffPackage.finalReply.markdown into the final answer. For an independent reference replica, copy workspaceFile.markdown. These files remain available offline.':workbuddy
        ? 'Use normalEntry.presentation.workbuddy.toolCall as the final presentation call. A normal URL link is an access address, not evidence of a reusable right-pane entry. Describe only the actually observed destination and any verified native reopening control. Send the service finalReply.markdown with its clickable HTTP preview and both verified downloads; local paths are offline references only.'
        : boundHost ? 'Wait for the managed service finalReply to become READY_TO_SHARE, then send its clickable HTTP preview and both downloads immediately. Local file URIs are offline references, not a usable native preview.'
        : 'Make the selected entry the first clickable primary preview in the latest reply. A URL in code formatting is not a clickable entry. Use that same entry for the native operation and reopening checks.',
      ...(split&&!smart?{reply:'Use this exact directory preview as the clickable access link and the existing handoffPackage.finalReply for its complete archive. Native visibility and reopening remain unverified.'}:{}),
      fallback:'When bound preview is selected, provide its exact returned normalEntry.href with its actually observed opening behavior; a URL alone does not establish a reusable native entry. For single-html, confirm normalEntry.servedArtifact matches the exported HTML path and digest. Source-directory pages cannot substitute for that artifact. List the same HTML separately as an offline download with independent storage.',
      reopen:smart?'Observe where the link opens. Closing and reopening in an external browser does not qualify a native-host check.':workbuddy
        ? 'First observe and record an actual reusable native entry for this artifact. Close the actual business tab and click that same native entry, then check the current-task right pane, same native host, delivery identity and saved values. If no entry is available, keep reopenEntry NOT_COVERED. A normal URL opening an external browser, typed URL, navigate call, repeated presentation call or different file card does not pass this check.'
        : 'Close the actual business tab, click that primary entry in the latest reply, then check the same native host, delivery identity and saved values. A typed URL, navigate call or different file card does not pass this check.',
      storage:'HTTP preview and file/about:srcdoc embedding have separate storage. Saved edits are not copied into the HTML or transferred between these entries.'
    },
    requiredObservations:['actual-business-visible','required-native-operations','close-and-reopen-from-normal-host-entry'],
    nativeAcceptance:'NOT_RUN',
    milestonesRegistered:false,
    limits:['A plan, URL, HTTP 200, queued or previewed response is not a native PASS.',
      'Keep the original file-embedding failure and all PARTIAL, INCOMPLETE and uncovered states.',
      'Offline file verification and native host verification remain separate.']
  };
}

/** Read-only next-step guidance from the existing frozen gate. Never records tool
 * availability, an operation result, or a timing milestone on the caller's behalf. */
export function buildNativeVerificationNext({timingFile,artifactId}={}) {
  if (!timingFile) return null;
  const timeline=readTimeline(path.resolve(timingFile));
  if (verificationScopeFor(timeline)!=='native-host') return null;
  const gates=timeline.requirements?.filter(row=>row.artifactId===artifactId);
  if (gates?.length!==1 || !Array.isArray(gates[0].checks) || !gates[0].checks.length) {
    throw Error('Native next steps require the existing timeline and its declared artifact gate');
  }
  return {
    schemaVersion:'prototype-builder.native-verification-next/v1',
    status:'CAPABILITY_DECISION_REQUIRED',nativeAcceptance:'NOT_RUN',milestonesRegistered:false,
    source:{timingFile:path.resolve(timingFile),requestId:timeline.requestId,T0:timeline.T0??null,
      host:timeline.origin,verificationScope:'native-host'},
    requiredGate:structuredClone(gates[0]),
    toolCheck:{status:'UNASSESSED',reuse:'Use the actual tools checked at task start; check the currently exposed tools once if not yet known.',
      observe:'Current native screenshot plus image viewing, or native UI observation. Before passing any formal or extra Playwright screenshot to a host viewer, run scripts/stage-image-preview.mjs with the client displayed workspace root, never shell cwd. Outside images require an explicit workspace-contained output. Use only returned viewImagePath or markdownImage; original provenance paths are not viewing targets. Staging does not confirm visibility.',
      operate:'The native click, text entry and reopening controls required by this gate. Opening a URL alone does not establish these capabilities.'},
    routes:{
      available:'Present the bound artifact, perform the required gate actions, retain real native evidence, then use the timing workflow only to register actual results.',
      unavailable:'If opening is available, present the bound artifact. Report the checked tool names, missing operation capability and only unexecuted native checks as NOT_COVERED; hand the same artifact, gate and timeline to a capable coordinator immediately.',
      unknown:'Report capability UNKNOWN after one check of exposed tools; hand off unresolved operations without inventing tool availability or absence.'
    },
    firstOpen:'Check native capture/view separately. Missing click or text tools does not mean screenshots cannot be viewed; never skip required first-open capture/view or substitute previewed/HTTP.',
    readPolicy:'Reuse this receipt, gate and existing structured verification/offline/document issues. Read detailed workflows only for an operation you can perform, timing registration, a concrete diagnostic, or unresolved document content; do not reread them merely to confirm missing tools.',
    handoffRefs:['artifact','presentation','verificationReport','offline','deliveryDescription','businessObjectRequirements','reportFile']
  };
}
