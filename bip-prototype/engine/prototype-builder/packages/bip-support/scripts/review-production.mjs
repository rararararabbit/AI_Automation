#!/usr/bin/env node
// 为 agent 已完成的审查绑定材料指纹；不自动生成“语义审查完成”结论。
import fs from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import crypto from 'node:crypto';
import {productRuntime} from '../lib/product-runtime.mjs';
import {resolveStructureContext,stageStructureParent} from '../lib/source-structure-context.mjs';
import {resolveDeliveryReviewContext,stageDeliveryReviewParent,deliveryReviewSummary} from '../lib/delivery-review-context.mjs';
import {classifySaveNavigationQuote,confirmedTarget} from '../lib/save-navigation-quote.mjs';
import {assertSupportedLayout} from '../lib/layout-support-policy.mjs';
import {validateUsageIntent} from '../lib/usage-intent.mjs';
// Same digest helper the other modules in this chain define locally: importing it from
// ./production-contract.mjs at module scope used to pull the *mobile* production contract - with its
// terminal==='mobile' and mobile-list-card rules - into every PC review.
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

export async function sealProductionReview({instanceFile, reviewFile, outFile}) {
  const location=path.resolve(instanceFile), out=path.resolve(outFile), draftFile=path.resolve(reviewFile);
  const bytes=await fs.readFile(location), instance=JSON.parse(bytes), contract=JSON.parse(await fs.readFile(draftFile));
  if (instance.version !== 2 || !instance.productionContract || path.resolve(path.dirname(location),instance.productionContract)!==out) {
    throw new Error('Version 2 instance.productionContract must point to --out');
  }
  if (out===location || out===draftFile) throw new Error('Output must be separate from the instance and review draft');
  async function material(item) {
    if (!item?.file) throw new Error('Review material file is required');
    const file=path.resolve(path.dirname(draftFile),item.file);
    if (file===out) throw new Error('Review output cannot overwrite a requirement');
    const text=await fs.readFile(file,'utf8');
    return {text,source:{file:path.relative(path.dirname(out),file),sha256:sha256(text)}};
  }
  const source=await material(contract.requirement), cleaned=await material(contract.cleanedRequirement);
  const terminal=instance.terminal ?? 'mobile';
  const layoutSupport=assertSupportedLayout({source:source.text,plan:instance,terminal,stage:'review-production'});
  if(layoutSupport.status==='LAYOUT_SWITCH_ACCEPTED')validateUsageIntent(instance.usageIntent,{source:source.text,required:true});
  // 直接封存入口的语义门禁：materialize 之外，review-production 也能被直接调用。
  // saveScope 的引语若不能明确支持 target，就必须有绑定本页 save 动作的用户确认记录（带 id），
  // 否则拒绝封存——不能只靠计划阶段的校验。
  async function verifySaveScopes(){
    for(const page of contract.pages||[]){
      const scope=page.saveScope;if(!scope)continue;
      const verdict=classifySaveNavigationQuote(scope.sourceQuote);
      if(verdict.state==='explicit'){
        if(verdict.target!==scope.target)throw new Error('saveScope.target='+scope.target+' contradicts its sourceQuote（该句写明'+verdict.target+'）：'+page.key+' — 封存期拒绝语义不一致的保存去向');
        continue;
      }
      if(!scope.confirmationId)throw new Error('saveScope 引语不能作为明确依据（'+verdict.state+'：'+verdict.reasons.join('；')+'）：'+page.key+' — 需要 saveScope.confirmationId 指向绑定本页 save 动作的用户确认');
      const confirmation=(contract.userConfirmations||[]).find(c=>c.id===scope.confirmationId);
      if(!confirmation)throw new Error('saveScope.confirmationId 指向不存在的用户确认：'+page.key+' -> '+String(scope.confirmationId));
      if(confirmation.page!==page.key)throw new Error('用户确认未绑定本页（confirmation.page='+JSON.stringify(confirmation.page)+'，页面='+page.key+'）：'+scope.confirmationId);
      if(confirmation.action!=='save')throw new Error('用户确认未绑定 save 动作（confirmation.action='+JSON.stringify(confirmation.action)+'）：'+scope.confirmationId);
      if(!confirmedTarget([confirmation],{target:scope.target,page:page.key}))throw new Error('用户确认的引语没有明确指向 '+scope.target+'：'+scope.confirmationId);
      // 确认必须绑定到真实材料字节：file+sha256 且原文逐字包含该句。
      // 这证明“材料确实存在且写了这句话”，不等于证明说话人身份——身份真实性问题不在本层承担。
      if(typeof confirmation.file!=='string'||!confirmation.file.trim()||typeof confirmation.sha256!=='string'||!confirmation.sha256.trim())throw new Error('用户确认缺少材料绑定（file+sha256），封存期拒绝手填确认：'+scope.confirmationId);
      const confirmationFile=path.resolve(path.dirname(draftFile),confirmation.file);
      if(confirmationFile===out)throw new Error('Review output cannot overwrite a user confirmation');
      let confirmationText;try{confirmationText=await fs.readFile(confirmationFile,'utf8');}catch{throw new Error('用户确认材料不可读：'+scope.confirmationId+' -> '+confirmation.file);}
      if(sha256(confirmationText)!==confirmation.sha256)throw new Error('用户确认材料已变更（sha256 不符）：'+scope.confirmationId+' -> '+confirmation.file);
      if(!confirmationText.includes(confirmation.quote))throw new Error('用户确认引文不在材料中：'+scope.confirmationId+' -> '+confirmation.file);
    }
  }
  // Each terminal's contract validator lives in the closure that owns that product - a Pack once it ships
  // one, otherwise the runtime mount - so the family sealer carries no product rules of its own and a PC
  // review never needs the mobile tree (or the reverse).
  // The mobile v2 instance contract has never carried a `terminal` field (only the PC one does), so an
  // absent value keeps meaning mobile exactly as the previous branch did; anything else is refused rather
  // than quietly routed into a product's rules.
  if(!['pc','mobile'].includes(terminal)) throw new Error('实例终端不可识别：'+JSON.stringify(instance.terminal));
  const closure=productRuntime(terminal);
  let returnScopeAudit=null;
  if(terminal==='pc'){
    if(['STRICT','POC_PREVIEW'].includes(contract.coverageAudit))contract.sourceStructurePolicy='STRUCTURE_V2';
    const {validatePcReview}=await import(pathToFileURL(path.join(closure.root,'bip-tailwind/scripts/business-instance.mjs')).href);
    returnScopeAudit=await validatePcReview(contract,instance,source.text,cleaned.text,{baseDir:path.dirname(draftFile),ownerFile:draftFile});
    await verifySaveScopes();
  }else{
    const capabilities=JSON.parse(await fs.readFile(path.join(closure.root,'mobile-tailwind/references/runtime-capabilities.json')));
    const {validateProductionContract}=await import(pathToFileURL(path.join(closure.root,'scripts/production-contract.mjs')).href);
    validateProductionContract(contract,instance,source.text,cleaned.text,capabilities);
  }
  const confirmations=contract.userConfirmations?.map(item=>item.file?{...item,file:path.relative(path.dirname(out),path.resolve(path.dirname(draftFile),item.file))}:item);
  const structureContext=resolveStructureContext({source:source.text,contract,instance,baseDir:path.dirname(draftFile),ownerFile:draftFile});
  const deliveryContext=await resolveDeliveryReviewContext({source:source.text,cleaned:cleaned.text,contract,instance,baseDir:path.dirname(draftFile),ownerFile:draftFile});
  await fs.mkdir(path.dirname(out),{recursive:true});
  const structureParent=stageStructureParent(structureContext,path.dirname(out));
  const deliveryParent=deliveryContext?stageDeliveryReviewParent(deliveryContext,path.dirname(out)):null;
  const deliveryScope=deliveryContext?deliveryReviewSummary(deliveryContext):null;
  const sealed={...contract,...(deliveryParent?{deliveryReviewParent:deliveryParent,deliveryReviewScope:deliveryScope}:{}),...(structureParent?{sourceStructureParent:structureParent}:{}),...(returnScopeAudit?{returnScopeAudit}:{}) ,...(confirmations?{userConfirmations:confirmations}:{}),requirement:source.source,cleanedRequirement:cleaned.source,instanceSha256:sha256(bytes)};
  await fs.mkdir(path.dirname(out),{recursive:true});
  await fs.writeFile(out,JSON.stringify(sealed,null,2)+'\n');
  return {status:'READY_FOR_BUILD',...(deliveryScope?{deliveryReviewScope:deliveryScope}:{}),...(returnScopeAudit?{returnScopeAudit,deliveryStatus:(returnScopeAudit.unresolvedPages.length||returnScopeAudit.declaredPages.length)?'INCOMPLETE':'NOT_ASSESSED'}:{}),semanticReview:'agent-provided',parityStatus:'NOT_RUN',sourceAuthentication:{status:'UNVERIFIED',note:'材料字节与引文可核验不等于用户身份已认证'},contract:out,instanceSha256:sealed.instanceSha256};
}

// Realpath on both sides: under a symlinked temp mount the literal comparison says "not the main file",
// and this tool then exits 0 having printed nothing - a green result with no check behind it.
const realPath = value => { try { return realpathSync(value); } catch { return path.resolve(value); } };
const runAsSelf = entry => realPath(entry) === realPath(fileURLToPath(import.meta.url));
if (process.argv[1] && runAsSelf(process.argv[1])) {
  const args=process.argv.slice(2), options={},names={'--instance':'instanceFile','--review':'reviewFile','--out':'outFile'};
  for (let i=0;i<args.length;i+=2) {
    if (!names[args[i]] || !args[i+1] || args[i+1].startsWith('--')) throw new Error('Use --instance <file> --review <draft.json> --out <contract.json>');
    options[names[args[i]]]=args[i+1];
  }
  if (Object.keys(options).length!==3) throw new Error('Use --instance <file> --review <draft.json> --out <contract.json>');
  console.log(JSON.stringify(await sealProductionReview(options),null,2));
}
