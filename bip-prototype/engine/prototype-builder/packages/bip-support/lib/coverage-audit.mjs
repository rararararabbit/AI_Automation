import {verifyDocumentFieldTableStructure,ownsDocumentFieldTableStructure} from './document-markdown-structure.mjs';
import {validateTitleSourceQuote} from './source-title-ownership.mjs';
import {pageSourceQuotes} from './page-source-evidence.mjs';
import {validatedUsageOwnership} from './usage-intent.mjs';
import {resolveStructureContext} from './source-structure-context.mjs';
import {ownsProvenFactValue} from './source-structure-bindings.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {businessDialogQuotes,validateBusinessDialogSpecs} from './business-dialogs.mjs';
import {inlineAlertQuotes,validateInlineAlerts} from './inline-alerts.mjs';
import { ownsLeadingSkillClause } from './skill-invocation-ownership.mjs';
import { simpleDiagramScope, compoundDiagramScope, hasCompoundDiagramOccurrence, nodeChainDiagramScope } from './diagram-scope-quote.mjs';
import { requiredNarrative } from './required-rule-review.mjs';
import { sourceParts } from './source-disposition.mjs';
import {loadParsedRequirementInput,inputSourceMetadata} from './requirement-input.mjs';
import {verifyInputSourceOwnership} from './input-source-ownership.mjs';
import {verifyWorkflowObligations} from './workflow-obligations.mjs';
import {worksheetOwnership} from './requirement-input-planning.mjs';
import {isDeepStrictEqual} from 'node:util';
import {resolveDeliveryReviewContext,assertDeliveryEvidence,deliveryReviewSummary} from './delivery-review-context.mjs';

// 需求归属认证：必须绑在"这一份交付 + 这一次成功的回执 + 对应指纹"上。
// 只看档位是不够的——别人（或另一次失败/未审计的运行）的回执不能替这份交付背书。
const sha = text => crypto.createHash('sha256').update(text).digest('hex');

function receiptCandidates(target) {
  if (!fs.existsSync(target)) throw new Error('coverage-audit 目标不存在：' + target);
  if (fs.statSync(target).isFile()) return [target];
  const found = [path.join(target, 'receipt.json'), ...fs.readdirSync(target).map(name => path.join(target, name, 'receipt.json'))];
  return found.filter(file => fs.existsSync(file) && fs.statSync(file).isFile());
}

function samePath(a, b) {
  const real = file => { try { return fs.realpathSync(file); } catch { return path.resolve(file); } };
  return real(a) === real(b);
}

export function readCoverageAuditMode(target, { deliveryDir } = {}) {
  const files = receiptCandidates(target);
  if(!files.length) return {files:[],matched:[]};
  const parsed = files.map(file => { try { return { file, receipt: JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { return null; } }).filter(Boolean);
  // 目录里可能有几十次运行的回执：只有 output 指向本次待验交付的那一份才算数，
  // 拿别次运行（哪怕是 STRICT）来认证就是认证漏洞。
  const matched = deliveryDir ? parsed.filter(item => typeof item.receipt.output === 'string' && samePath(item.receipt.output, deliveryDir)) : parsed;
  return { files, parsed, matched };
}

// A page-only verification must not turn an explicitly requested but failed
// flow handoff into a successful whole-delivery verdict.
export function assessFlowDelivery(target, { deliveryDir, allowIncompleteReceiptForFlowOnly = false } = {}) {
  const { matched } = readCoverageAuditMode(target, { deliveryDir });
  if (!matched.length) return { status: 'NOT_RUN', reason: '没有匹配本交付的流程回执' };
  const { receipt, file } = matched.sort((a, b) => fs.statSync(b.file).mtimeMs - fs.statSync(a.file).mtimeMs)[0];
  try {
    const intent = JSON.parse(fs.readFileSync(path.join(deliveryDir, 'delivery-manifest.json'), 'utf8')).businessFlowIntent;
    if (intent != null && (intent.schemaVersion !== 1 || !['generate', 'skip'].includes(intent.choice) || intent.choice !== receipt.diagramStage?.choice)) return { status: 'FAIL', receiptFile: file, reason: '交付清单的流程图选择与回执不一致' };
  } catch { return { status: 'FAIL', receiptFile: file, reason: '无法读取交付清单以核对流程图选择' }; }
  if (receipt.diagramStage?.choice !== 'generate') return { status: 'NOT_APPLICABLE', receiptFile: file, receiptStatus: receipt.status };
  if ((receipt.status !== 'PASS' && !(allowIncompleteReceiptForFlowOnly && receipt.status === 'INCOMPLETE')) || receipt.diagramStage?.status !== 'COMPLETED' || receipt.navigationDelivery?.status !== 'DELIVERED') {
    return { status: 'FAIL', receiptFile: file, reason: receipt.navigationDelivery?.reason || receipt.diagramStage?.reason || '已要求生成流程图，但流程导航未交付' };
  }
  try {
    const manifest = fs.readFileSync(path.join(deliveryDir, 'delivery-manifest.json'));
    const nav = receipt.navigationDelivery;
    const handoff = fs.readFileSync(path.join(nav.output, 'handoff-manifest.json'));
    if (sha(manifest) !== receipt.manifestSha256 || !/^[a-f0-9]{64}$/.test(String(nav.handoffManifestSha256)) || sha(handoff) !== nav.handoffManifestSha256) throw new Error('交付清单或流程导航清单与回执不一致');
    const declared = JSON.parse(handoff), files = declared.files;
    if (!Array.isArray(files) || !files.includes('index.html') || !files.includes('navigation.json') || new Set(files).size !== files.length) throw new Error('流程导航清单不完整');
    const actual = [];
    const visit = dir => { for (const item of fs.readdirSync(dir, { withFileTypes: true })) { const file = path.join(dir, item.name); if (item.isSymbolicLink()) throw new Error('流程导航不允许符号链接'); if (item.isDirectory()) visit(file); else if (item.isFile()) actual.push(path.relative(nav.output, file).split(path.sep).join('/')); else throw new Error('流程导航包含非常规文件'); } };
    visit(nav.output);
    if (JSON.stringify(actual.filter(name => name !== 'handoff-manifest.json').sort()) !== JSON.stringify([...files].sort())) throw new Error('流程导航文件集合不一致');
    for (const name of files) {
      if (typeof name !== 'string' || !name || name.startsWith('/') || name.includes('\\') || name.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('流程导航文件路径无效');
      if (sha(fs.readFileSync(path.join(nav.output, name))) !== declared.hashes?.[name]) throw new Error('流程导航文件摘要不一致：' + name);
    }
  } catch (error) {
    return { status: 'FAIL', receiptFile: file, reason: '流程导航产物无法核对：' + error.message };
  }
  return { status: 'PASS', receiptFile: file, receiptStatus: receipt.status, handoff: receipt.navigationDelivery.output };
}

// 逐句归属登记表在封存的合同里。合同摘要由交付清单登记，而清单字节又被回执的
// manifestSha256 绑死，所以这条链传递可信；任何一环缺字段或对不上，都按核不了处理。
// 拆句口径与出包侧（business-instance.mjs）同构，漂移由 tests/strict-requirement-attribution.test.mjs
// 的 splitter 对照用例钉住——两侧必须对同一份需求拆出同一组句子。
const sentences = text => sourceParts(text).required;
const flatten = text => String(text || '').replace(/[。；;，,、：:\s]/g, '');
export const coverageSplitter = { sentences, flatten };

function owns(quotes, sentence, source) {
  const a = flatten(sentence);
  return quotes.some(quote => { const b = flatten(quote); return Boolean(a) && Boolean(b) && (a.includes(b) || b.includes(a) || ownsLeadingSkillClause(source, sentence, quote)); });
}

// 主人分三档，机器只判得了「谁被点名」这一层：
//   named    —— 字段/动作/范围/展示/保存去向/壳决策的具名承诺（引文不是页面级引文）
//   pageOnly —— 只有页面级 sourceQuote 兜底，没点名任何具体控件
//   attested —— 只有「引用存在」的登记，语义完全靠人判
const usesDeliveryScope=contract=>Object.hasOwn(contract,'deliveryReviewParent')||Object.hasOwn(contract,'deliveryReviewScope');
const needsWorksheetReplay=(contract,source)=>contract.terminal==='pc'&&contract.coverageAudit==='STRICT'&&contract.requirementAttestation?.delivered==='FULL'&&/【工作表：/u.test(source);
export function requirementOwnership(contract, requirementText, context={}) {
  if(usesDeliveryScope(contract))throw Error('Scoped artifact ownership requires requirementOwnershipAsync to reread current parent materials');
  if(needsWorksheetReplay(contract,requirementText))throw Error('Worksheet ownership requires requirementOwnershipAsync to reread current workbook materials');
  if(contract.requirementCoverage?.sourceBindings)throw Error('Input source bindings require requirementOwnershipAsync to reread current original materials');
  return calculateRequirementOwnership(contract,requirementText,context,null);
}
function calculateRequirementOwnership(contract, requirementText, context, deliveryContext, inputContext) {
  const parsedInput=inputContext?.parsedInput;
  const usageOwnership = validatedUsageOwnership(contract.usageIntent, {source:requirementText,instance:context.instance});
  const semanticSource=requiredNarrative(requirementText), pages = contract.pages || [];
  const supplemental=pages.some(page=>Object.hasOwn(page,'sourceQuotes'));
  if(supplemental&&contract.terminal!=='pc')throw Error('page sourceQuotes is PC-only');
  if(supplemental&&(!Array.isArray(context.instance?.pages)||pages.length!==context.instance.pages.length||new Set(pages.map(page=>page.key)).size!==pages.length))throw Error('supplemental sourceQuotes require the exact current actual page scope');
  const pageEvidence=new Map(pages.map(page=>[page.key,pageSourceQuotes({source:requirementText,page,actualPage:context.instance?.pages?.find(actual=>actual.key===page.key),requireActual:supplemental,inputContext})]));
  const pageQuotes = new Set([...pageEvidence.values()].flat().map(flatten));
  const structureContext=resolveStructureContext({source:requirementText,contract,instance:context.instance,baseDir:context.baseDir,ownerFile:context.ownerFile});
  const fieldTableStructure=verifyDocumentFieldTableStructure({source:requirementText,contract,instance:context.instance});
  const tableOwned=sentence=>ownsDocumentFieldTableStructure({source:requirementText,sentence,verification:fieldTableStructure});
  const named = (structureContext?.verification.headings||[]).map(item=>item.sourceQuote);
  const pageLevel = [];
  const push = (bucket, quote) => { if (quote && String(quote).trim()) bucket.push(quote); };
  const route = bucket => quote => push(pageQuotes.has(flatten(quote)) ? pageLevel : bucket, quote);
  const toNamed = route(named);
  for (const page of pages) {
    for(const quote of pageEvidence.get(page.key))push(pageLevel,quote);
    if(Object.hasOwn(page,'titleSourceQuote'))named.push(validateTitleSourceQuote({source:requirementText,page:{key:page.key,title:page.definition?.title,titleSourceQuote:page.titleSourceQuote}}));
    for (const item of page.fieldEvidence || []) toNamed(item.sourceQuote);
    for (const item of page.actionEvidence || []) toNamed(item.sourceQuote);
    for (const scope of page.actionScopes || []) toNamed(scope.sourceQuote);
    if(page.definition?.inlineAlerts){
      const actual=context.instance?.pages?.find(item=>item.key===page.key);
      if(!actual||JSON.stringify(actual.inlineAlerts)!==JSON.stringify(page.definition.inlineAlerts))throw Error('Inline alert ownership requires the exact current instance');
      validateInlineAlerts(actual.inlineAlerts,{source:requirementText,scope:'page'});
      inlineAlertQuotes(actual).forEach(toNamed);
    }
    if(page.definition?.businessDialogs){
      const actual=context.instance?.pages?.find(item=>item.key===page.key);
      if(!actual||JSON.stringify(actual.businessDialogs)!==JSON.stringify(page.definition.businessDialogs))throw Error('Business dialog ownership requires the exact current instance');
      validateBusinessDialogSpecs(actual.businessDialogs,{page:actual,source:requirementText});
      businessDialogQuotes(actual).forEach(toNamed);
    }
    for (const scope of page.displayScopes || []) toNamed(scope.sourceQuote);
    toNamed(page.saveScope?.sourceQuote);
  }
  toNamed(contract.shellScope?.sourceQuote);
  const scope = contract.diagramScope;
  if (['skip', 'generate'].includes(scope?.choice) && typeof scope.sourceQuote === 'string' && requirementText.includes(scope.sourceQuote)) {
    const compound = compoundDiagramScope(scope, semanticSource);
    const simple = simpleDiagramScope(scope, semanticSource);
    if (compound) { toNamed(compound.diagram); toNamed(compound.navigation); }
    else if (!hasCompoundDiagramOccurrence(scope, semanticSource) && (simple || nodeChainDiagramScope(scope, semanticSource)) && (simple || sentences(semanticSource).some(sentence => flatten(sentence) === flatten(scope.sourceQuote)) || requirementText.includes('（' + scope.sourceQuote + '）') || requirementText.includes('(' + scope.sourceQuote + ')'))) toNamed(scope.sourceQuote);
  }
  const coverage = contract.requirementCoverage || {};
  const attested = (coverage.attested || []).map(item => item.sourceQuote).filter(Boolean);
  const declined = [...(coverage.unimplemented || []), ...(coverage.approximated || [])].map(item => item.sourceQuote).filter(Boolean);
  const partition = sourceParts(semanticSource, coverage.contextDeclarations || [], {strictStructure:contract.sourceStructurePolicy==='STRUCTURE_V2',structureVerification:structureContext?.verification,includeOccurrences:!!parsedInput});
  const worksheet=parsedInput&&worksheetOwnership(requirementText,parsedInput,context.instance,partition.requiredOccurrences);
  const metadata=!deliveryContext&&semanticSource===requirementText?inputSourceMetadata(inputContext,requirementText,partition.requiredOccurrences):{indices:new Set(),sourceProvenance:[]};
  const inputOwnership=verifyInputSourceOwnership({source:requirementText,inputContext,occurrences:partition.requiredOccurrences,contract,instance:context.instance});
  const workflow=verifyWorkflowObligations({source:requirementText,bindings:coverage.sourceBindings?.workflowObligations,inputContext,occurrences:partition.requiredOccurrences,stage:'produce',instance:context.instance});
  const typedIndices=new Set([...metadata.indices,...inputOwnership.indices,...workflow.indices]);
  if(deliveryContext)for(const quote of [...named,...pageLevel,...attested,...declined,...usageOwnership.evidence.map(item=>item.sourceQuote)])assertDeliveryEvidence(deliveryContext,quote,'certification evidence');
  const list = deliveryContext?deliveryContext.required.map(row=>row.sourceQuote):partition.required;
  const structural = new Set(partition.structural);
  const matches = (quotes, sentence) => structural.has(sentence) ? quotes.some(q => flatten(q) === flatten(sentence)) : owns(quotes, sentence, semanticSource);
  // Only this freshly recomputed typed proof can supply named fact ownership.
  // Fact strings are never inserted into the general quote matching buckets.
  const factOwned=sentence=>ownsProvenFactValue({source:requirementText,sentence,verification:structureContext?.verification});
  const requiredIndicator=/(?:必填|必输|不能为空|不得为空|不可为空|不为空|非空|必须填写|强制填写|不可缺少|不得缺少)/;
  let structuredRequired=0;if(semanticSource!==requirementText)try{structuredRequired=JSON.parse(requirementText).requiredRules.length||0;}catch{}
  const requiredReviewCount=semanticSource.split(/\r?\n/).filter(line=>requiredIndicator.test(line)).length+structuredRequired;
  return {
    total: list.length-typedIndices.size,requiredReviewCount,pendingContext: partition.pending,sourceProvenance:[...partition.sourceProvenance,...metadata.sourceProvenance,...inputOwnership.sourceProvenance,...workflow.sourceProvenance],
    ...(inputOwnership.documentScope?{documentScope:inputOwnership.documentScope}:{}),...(inputOwnership.wordStructure?{wordStructure:inputOwnership.wordStructure}:{}),
    ...(workflow.obligations.length?{workflowObligations:workflow.obligations}:{}),
    ...(worksheet?{worksheetOwnership:worksheet.summary}:{}),
    ...(fieldTableStructure.tables.length?{fieldTableStructure}:{}),
    ...(deliveryContext?{deliveryReviewScope:deliveryReviewSummary(deliveryContext)}:{}),
    unowned: list.filter((sentence,index) => !typedIndices.has(index) && !worksheet?.owned.has(index) && !usageOwnership.owns(sentence) && !tableOwned(sentence) && !factOwned(sentence) && !matches([...named, ...pageLevel, ...attested, ...declined], sentence)),
    pageOnly: list.filter((sentence,index) => !typedIndices.has(index) && !worksheet?.owned.has(index) && matches(pageLevel, sentence) && !usageOwnership.owns(sentence) && !tableOwned(sentence) && !factOwned(sentence) && !matches([...named, ...declined], sentence)),
    attestedOnly: list.filter((sentence,index) => !typedIndices.has(index) && !worksheet?.owned.has(index) && matches(attested, sentence) && !usageOwnership.owns(sentence) && !tableOwned(sentence) && !factOwned(sentence) && !matches([...named, ...pageLevel, ...declined], sentence)),
    attested,
  };
}

export async function requirementOwnershipAsync(contract,requirementText,context={}){
  if(usesDeliveryScope(contract)&&contract.requirementCoverage?.sourceBindings)throw Error('Input source bindings cannot be mixed with an artifact-scoped cleaned source');
  if(!usesDeliveryScope(contract)){
    const worksheet=needsWorksheetReplay(contract,requirementText);
    const metadata=contract.terminal==='pc'&&contract.coverageAudit==='STRICT'&&contract.requirementAttestation?.delivered==='FULL'&&requirementText.includes('【来源：');
    if(worksheet&&(!context.baseDir||!context.instance||contract.requirement?.file!=='requirement.md'))throw Error('Worksheet certification requires the current instance and staged requirement.md');
    const bound=Boolean(contract.requirementCoverage?.sourceBindings);
    if(worksheet||metadata||bound){
      const requirementFile=context.baseDir&&contract.requirement?.file?path.resolve(context.baseDir,contract.requirement.file):undefined;
      const input=await loadParsedRequirementInput({requirementFile,source:requirementText,required:worksheet||bound});
      return calculateRequirementOwnership(contract,requirementText,context,null,input);
    }
    return requirementOwnership(contract,requirementText,context);
  }
  const reference=contract.cleanedRequirement?.file;
  if(typeof context.baseDir!=='string'||typeof reference!=='string'||path.isAbsolute(reference)||reference.includes('\\\\')||reference.split('/').includes('..'))throw Error('Scoped certification needs a contained current cleaned material');
  const root=fs.realpathSync(context.baseDir),candidate=path.resolve(root,reference),stat=fs.lstatSync(candidate),file=fs.realpathSync(candidate);
  if(!stat.isFile()||stat.isSymbolicLink()||!file.startsWith(root+path.sep))throw Error('Scoped cleaned material must be a contained regular file');
  const cleaned=fs.readFileSync(file,'utf8');
  if(contract.cleanedRequirement.sha256&&sha(cleaned)!==contract.cleanedRequirement.sha256)throw Error('Current cleaned material changed since review');
  const deliveryContext=await resolveDeliveryReviewContext({source:requirementText,cleaned,contract,instance:context.instance,baseDir:context.baseDir,ownerFile:context.ownerFile});
  return calculateRequirementOwnership(contract,requirementText,context,deliveryContext);
}
function sealedOwnership(runDir, manifest, asynchronous=false) {
  const contractFile = path.join(runDir, 'input', 'production-contract.json');
  const registered = manifest?.production?.contractSha256 ?? null;
  if (!/^[a-f0-9]{64}$/.test(String(registered))) return { error: '交付清单没有登记 production-contract.json 的摘要，无法核对逐句归属登记表。' };
  if (!fs.existsSync(contractFile)) return { error: '找不到本次运行的 production-contract.json，无法核对逐句归属登记表：' + contractFile };
  const bytes = fs.readFileSync(contractFile, 'utf8');
  if (sha(bytes) !== registered) return { error: '本次运行的合同摘要 ' + sha(bytes).slice(0, 12) + '… 与交付清单登记的 ' + registered.slice(0, 12) + '… 不符：逐句归属登记表被改过，不能签发认证。' };
  let contract = null;
  try { contract = JSON.parse(bytes); } catch { return { error: 'production-contract.json 不是合法 JSON，无法核对逐句归属登记表。' }; }
  if(!asynchronous&&usesDeliveryScope(contract))return {error:'Scoped artifact certification requires certifyCoverageAsync to reread current parent materials'};
  const registeredRequirement = contract.requirement?.sha256 ?? null;
  if (!/^[a-f0-9]{64}$/.test(String(registeredRequirement))) return { error: '封存合同没有登记需求原文摘要，无法逐句核对归属。' };
  if (registeredRequirement !== manifest.production.requirementSha256) return { error: '封存合同登记的需求摘要与交付清单不一致，逐句归属的对象不唯一。' };
  const requirementFile = path.join(runDir, 'input', String(contract.requirement.file || 'requirement.md'));
  if (!fs.existsSync(requirementFile)) return { error: '找不到本次运行封存的需求原文，无法逐句核对归属：' + requirementFile };
  const requirementText = fs.readFileSync(requirementFile, 'utf8');
  if (sha(requirementText) !== registeredRequirement) return { error: '封存的需求原文与合同登记摘要不符，无法逐句核对归属。' };
  try {
    let instance;
    if(Object.hasOwn(contract,'usageIntent')||usesDeliveryScope(contract)||needsWorksheetReplay(contract,requirementText)||contract.requirementCoverage?.sourceBindings||contract.requirementCoverage?.structureBindings?.length||Object.hasOwn(contract,'sourceStructureParent')||(contract.pages||[]).some(page=>Object.hasOwn(page,'sourceQuotes'))){
      const instanceFile=path.join(runDir,'input','instance.json'),instanceBytes=fs.readFileSync(instanceFile);
      if(!/^[a-f0-9]{64}$/.test(String(contract.instanceSha256))||contract.instanceSha256!==manifest.production.instanceSha256||sha(instanceBytes)!==contract.instanceSha256)throw Error('封存实例与合同、交付清单摘要不一致');
      instance=JSON.parse(instanceBytes);
    }
    const context={instance,baseDir:path.dirname(contractFile),ownerFile:contractFile};
    if(asynchronous)return requirementOwnershipAsync(contract,requirementText,context).then(ownership=>({contract,requirementText,ownership})).catch(error=>({error:'封存的正文范围无法重新核验：'+error.message}));
    return {contract,requirementText,ownership:requirementOwnership(contract,requirementText,context)};
  }catch(error){return {error:'封存的来源结构无法重新核验：'+error.message};}
}

const quoted = list => list.map(sentence => '「' + sentence + '」').join('');

export function certifyCoverage(target, options={}){return certifyCoverageWithMode(target,options,false);}
export async function certifyCoverageAsync(target,options={}){return certifyCoverageWithMode(target,options,true);}
function certifyCoverageWithMode(target, { deliveryDir } = {}, asynchronous=false) {
  if (!deliveryDir) throw new Error('certifyCoverage 需要 deliveryDir：认证必须绑定到具体待验交付');
  const { files, matched } = readCoverageAuditMode(target, { deliveryDir });
  // 归属认证只核对交付和材料的一致性；回执里的自报也不能证明用户身份。
  const base = { target, deliveryDir, receiptsScanned: files.length, sourceAuthentication: {status:'UNVERIFIED',note:'未认证输入及追加确认是否来自用户；材料字节一致不等于身份可信'} };
  if (!matched.length) {
    return { ...base, status: 'REFUSED', mode: 'NO_RECEIPT_FOR_THIS_DELIVERY',
      reason: '在这些回执里没有一份的 output 指向本次待验交付，不能用别次运行的档位为它背书：' + (files.length ? files.map(item => path.basename(item)).join(', ') : target) };
  }
  const chosen = matched.sort((a, b) => fs.statSync(b.file).mtimeMs - fs.statSync(a.file).mtimeMs)[0];
  const receipt = chosen.receipt;
  const verdict = { ...base, status: 'REFUSED', mode: receipt.coverageAudit ?? 'ABSENT', receiptFile: chosen.file, runId: receipt.runId ?? null };

  if (receipt.status !== 'PASS') return { ...verdict, code: 'RECEIPT_NOT_PASS', receiptStatus: receipt.status, reason: receipt.coverageAuditOrigin==='UNVERIFIED_LEGACY_SHAPE' ? '回执为 INCOMPLETE；计划未经审计，仅凭字段形态不能证明历史来源，只能预览，不能认证。' : `回执状态是 ${receipt.status}，失败或半成品交付不能签发需求归属认证。` };
  if (receipt.diagramStage?.choice === 'generate') {
    const flow = assessFlowDelivery(target, { deliveryDir });
    if (flow.status !== 'PASS') return { ...verdict, reason: '流程图交付未完成：' + (flow.reason || flow.status) };
  }
  const manifestFile = path.join(deliveryDir, 'delivery-manifest.json');
  if (!fs.existsSync(manifestFile)) return { ...verdict, reason: '待验交付里没有 delivery-manifest.json，无法核对指纹。' };
  const actualManifestSha = sha(fs.readFileSync(manifestFile, 'utf8'));
  // 缺指纹不等于指纹通过：任何一侧少了绑定字段都必须拒，否则认证可以靠"少写一个字段"蒙过去。
  if (typeof receipt.manifestSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(receipt.manifestSha256)) {
    return { ...verdict, reason: '回执没有登记 delivery-manifest.json 的摘要，无法证明认证对象就是这份交付。' };
  }
  if (receipt.manifestSha256 !== actualManifestSha) {
    return { ...verdict, reason: `回执登记的清单摘要 ${receipt.manifestSha256.slice(0, 12)}… 与盘上实测 ${actualManifestSha.slice(0, 12)}… 不符：这份交付在出包后被改过，或回执不属于它。` };
  }
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  const receiptRequirement = receipt.materialization?.requirementSha256 ?? null;
  const manifestRequirement = manifest.production?.requirementSha256 ?? null;
  if (!/^[a-f0-9]{64}$/.test(String(receiptRequirement)) || !/^[a-f0-9]{64}$/.test(String(manifestRequirement))) {
    return { ...verdict, reason: `需求指纹绑定字段缺失（回执 ${String(receiptRequirement).slice(0, 12) || '无'}，清单 ${String(manifestRequirement).slice(0, 12) || '无'}），认证对象不唯一。` };
  }
  if (receiptRequirement !== manifestRequirement) {
    return { ...verdict, reason: '回执与交付清单记录的原始需求摘要不一致，认证对象不唯一。' };
  }
  const registeredContract=manifest.production?.contractSha256;let currentContract=null;
  {
    try{
      if(!/^[a-f0-9]{64}$/.test(registeredContract))throw Error('交付清单合同摘要无效');
      const bytes=fs.readFileSync(path.join(path.dirname(chosen.file),'input','production-contract.json'));
      if(sha(bytes)!==registeredContract)throw Error('当前封存合同与交付清单摘要不符');
      currentContract=JSON.parse(bytes);
    }catch(error){return {...verdict,reason:'无法重读交付绑定合同：'+error.message};}
  }
  if(currentContract&&usesDeliveryScope(currentContract)){
    if(receipt.coverageAudit!=='STRICT'||currentContract.coverageAudit!=='STRICT')return {...verdict,reason:'Scoped artifact certification requires STRICT; receipt mode cannot waive current parent verification'};
    if(!asynchronous)return {...verdict,reason:'Scoped artifact certification requires certifyCoverageAsync to reread current parent materials'};
  }else if(receipt.deliveryReviewScope||receipt.materialization?.deliveryReviewScope)return {...verdict,reason:'回执范围没有当前清单绑定合同，不得认证。'};
  if (receipt.coverageAudit === 'STRICT') {
    const checked = sealedOwnership(path.dirname(chosen.file), manifest, asynchronous);
    const finish=sealed=>{
    if (sealed.error) return { ...verdict, reason: sealed.error };
    const { ownership, contract, requirementText } = sealed;
    if(ownership.sourceProvenance.length)verdict.sourceProvenance=ownership.sourceProvenance;
    for(const key of ['documentScope','wordStructure','workflowObligations'])if(ownership[key])verdict[key]=ownership[key];
    if(ownership.deliveryReviewScope){
      if(!isDeepStrictEqual(receipt.deliveryReviewScope,ownership.deliveryReviewScope)||!isDeepStrictEqual(receipt.materialization?.deliveryReviewScope,ownership.deliveryReviewScope))return {...verdict,reason:'回执范围摘要与当前母件重验结果不一致。'};
      Object.assign(verdict,{deliveryReviewScope:ownership.deliveryReviewScope,attestationScope:'ARTIFACT',batchCompletion:'NOT_ASSESSED'});
    }else if(receipt.deliveryReviewScope)return {...verdict,reason:'回执自填范围没有对应当前封存母件，拒绝认证。'};
    if(contract.sourceStructurePolicy==null)return {...verdict,status:'LEGACY_V1_NEEDS_REVIEW',reason:'历史已封存合同未声明 STRUCTURE_V2，完整性已核对但旧拆句可能遗漏标题或表头；只允许只读审查，不能升级认证。'};
    if(contract.sourceStructurePolicy!=='STRUCTURE_V2')return {...verdict,reason:'来源审核策略未知，不得按旧版或新版认证。'};
    if (contract.diagramScope && (receipt.diagramStage?.choice !== contract.diagramScope.choice || receipt.diagramStage?.status !== (contract.diagramScope.choice === 'skip' ? 'SKIPPED' : 'COMPLETED')))  return { ...verdict, reason: '流程图范围依据与实际图阶段回执不一致。' };
    if (compoundDiagramScope(contract.diagramScope, requirementText) && receipt.navigationDelivery?.status !== 'DELIVERED') return { ...verdict, reason: '流程图节点导航尚未交付，不能签发需求归属认证。' };
    if (ownership.unowned.length) return { ...verdict, reason: '封存合同里有 ' + ownership.unowned.length + ' 句需求找不到任何归属登记（' + quoted(ownership.unowned) + '）：出包判据与认证判据对不上，不能签发认证。' };
    const attested = (contract.requirementCoverage?.attested || []).filter(item => item?.sourceQuote);
    if (attested.length || ownership.requiredReviewCount || ownership.pendingContext.length) return { ...verdict, status: 'CERTIFIED-DECLARED', manifestSha256: actualManifestSha, declaredQuotes: attested.map(item => item.sourceQuote), weakPageOnly: ownership.pageOnly, requirementSentences: ownership.total, ...(ownership.requiredReviewCount?{requiredRuleAudit:'NOT_VERIFIABLE'}:{}), reason: (ownership.pendingContext.length ? '另有 '+ownership.pendingContext.length+' 个声明为背景的片段未经人工审核，不能视为已实现。 ' : '') + (attested.length ? '结构核对通过，但登记表里仍有 ' + attested.length + ' 句只写了引用（机器只能证明引用存在，判不了语义与页面效果）：' + quoted(ownership.attestedOnly.length ? ownership.attestedOnly : attested.map(item => item.sourceQuote)) + '。这些句子需人工引文核对与真实浏览器验收；本认证只核对结构，不判断语义。' : '结构归属可核对；语义、来源身份和页面效果须独立核对及真实浏览器验收。') + (ownership.requiredReviewCount ? '另有 '+ownership.requiredReviewCount+' 项潜在或结构化必填规则，页面级引文不能证明字段约束、适用范围或真实保存行为。' : '') };
    return { ...verdict, status: 'CERTIFIED', manifestSha256: actualManifestSha, weakPageOnly: ownership.pageOnly, requirementSentences: ownership.total, reason: (ownership.deliveryReviewScope?'仅本产物范围，外部职责不计作已交付，批次整体完成度 NOT_ASSESSED。':'')+'结构核对通过：' + ownership.total + ' 句需求都登记了交付内控件承担' + (ownership.pageOnly.length ? '，其中 ' + ownership.pageOnly.length + ' 句只由页面级引文兜底、未点名具体控件：' + quoted(ownership.pageOnly) : '') + '；语义与页面效果需人工引文核对与真实浏览器验收，本认证只核对结构，不判断语义。' };
    };
    return asynchronous?Promise.resolve(checked).then(finish):finish(checked);
  }
  if (receipt.coverageAudit === 'WAIVED') return { ...verdict, status: 'CERTIFIED-WAIVED', manifestSha256: actualManifestSha, reason: '豁免的既往交付已核验属于同一需求与同一计划实例；本次未逐句登记归属，交付说明必须标注，且本认证只核对指纹与豁免链，不判断需求语义与页面效果。' };
  if (receipt.coverageAudit === 'UNAUDITED') return { ...verdict, reason: receipt.coverageAuditOrigin === 'LEGACY_UNREGISTERED' || receipt.coverageAuditOrigin === 'UNVERIFIED_LEGACY_SHAPE'
    ? '计划未登记逐句归属，仅凭字段形态不能证明历史来源，不能签发认证，也不得读成需求已完整。'
    : '本次显式跳过逐句归属（--coverage-audit-unaudited），不能签发需求归属认证。' };
  return { ...verdict, reason: '回执里没有 coverageAudit 档位（未经 produce 或早于本契约），不能签发认证。' };
}

// 豁免只能用于"同一需求 + 同一计划实例"的旧重跑，不能随手拿一个旧包当挡箭牌。
export function priorDeliveryEvidence(priorFile) {
  const manifestFile = path.join(priorFile, 'delivery-manifest.json');
  if (!fs.existsSync(manifestFile)) return null;
  const bytes = fs.readFileSync(manifestFile, 'utf8');
  let parsed = null;
  try { parsed = JSON.parse(bytes); } catch { return null; }
  return { manifestFile, bytes, sha256: sha(bytes), production: parsed.production || null, platform: parsed.platform || null };
}

export function assertWaiverIdentity({ evidence, requirementSha256, instanceSha256, priorFile }) {
  if (!evidence?.production?.requirementSha256) throw new Error('coverageWaiver 指向的包没有记录原始需求摘要，无法证明它属于同一需求：' + priorFile);
  if (evidence.production.requirementSha256 !== requirementSha256) throw new Error('coverageWaiver 的既往交付属于另一份需求（登记 ' + String(evidence.production.requirementSha256).slice(0, 12) + '…，本次 ' + String(requirementSha256).slice(0, 12) + '…）：豁免只能用于同一需求的旧计划重跑，否则请跑 recommend 走严格归属。');
  // 两侧计划指纹都必须存在且相等，才算"同一个计划"；少一侧就不能拿"无法比对"当通过。
  const hex = value => /^[a-f0-9]{64}$/.test(String(value ?? ''));
  if (!hex(evidence.production.instanceSha256) || !hex(instanceSha256)) {
    throw new Error('无法证明既往交付与本次是同一计划：' + (!hex(evidence.production.instanceSha256) ? '旧包清单缺少 production.instanceSha256' : '本次物化没有产出实例摘要') + '（priorFile ' + priorFile + '）。证明不了就不能按 WAIVED 放行，请跑 recommend，或显式 --coverage-audit-unaudited 按未审计出包。');
  }
  if (evidence.production.instanceSha256 !== instanceSha256) {
    throw new Error('coverageWaiver 的既往交付与本次物化出的计划实例不一致（登记 ' + String(evidence.production.instanceSha256).slice(0, 12) + '…，本次 ' + String(instanceSha256).slice(0, 12) + '…）：改过的计划不能借旧包免归属，请跑 recommend 或显式标注未审计。');
  }
  return { priorRequirementSha256: evidence.production.requirementSha256, priorInstanceSha256: evidence.production.instanceSha256 };
}
