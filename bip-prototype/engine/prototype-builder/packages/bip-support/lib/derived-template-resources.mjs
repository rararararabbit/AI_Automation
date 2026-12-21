import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {brotliDecompressSync} from 'node:zlib';

// Exact derived copies are omitted from distribution, while their originals
// remain in source control. Recovery never authors or changes template bytes.
export const MOBILE_WATERMARK = Object.freeze({
  runtime: 'packs/bip-mobile/runtime/mobile-tailwind',
  source: 'packs/bip-mobile/runtime/mobile-tailwind/src/img/detail-browse/watermark.svg',
  destination: 'packs/bip-mobile/runtime/mobile-tailwind/assets/img/detail-browse/watermark.svg',
  sha256: 'c85f8829bbfcb454dd64e6401f83c960f9581063c9ae84fdcc46d0c7575a09e7',
  bytes: 267408,
});
export const PC_RUNTIME = 'packs/bip-web/runtime/bip-tailwind';
// The existing licensed vendor is shared with the historical offline exports.
export const STORED_PC_VENDOR = Object.freeze({
  source:'assets/runtime/static-demo-resources/resources/7d9dfc101673ccf6c4e19ebd2fbeb90ca754cbda2115676d819e90db84b13595.js',
  destination:PC_RUNTIME+'/vendor/tinper-query/tinper-next.min.js',
  bytes:2042718,sha256:'7d9dfc101673ccf6c4e19ebd2fbeb90ca754cbda2115676d819e90db84b13595',mode:0o644,
});
// Same-Pack encoded originals preserve the standalone Web dependency closure.
export const PC_ENCODED_ASSETS = Object.freeze([
  {source:'vendor/echarts/echarts.min.js.br',destination:'vendor/echarts/echarts.min.js',
    bytes:1121887,sha256:'c0240eca11d0143636dd70401686952cb37ba468cd3de04eeb29f1623a12f52a',mode:0o644,
    encoded:Object.freeze({bytes:298704,sha256:'adc24e3aa20c7649e04bde00b8f2ea1d9ba0bdf5a4a77eb30f3573ca20b8161c',mode:0o644})},
  {source:'vendor/tinper-next.css.br',destination:'vendor/tinper-query/tinper-next.css',
    bytes:958922,sha256:'4080961287b6bb8629280acf8d3e98d7a1bb4b260c1ce620838e55f37a7edb24',mode:0o644,
    encoded:Object.freeze({bytes:86216,sha256:'7fef0b1dd5059731745217071bdc55405151fd12545784a9f1a09b0878e10a1e',mode:0o644})},
].map(Object.freeze));
export const PC_DERIVED_ASSETS = Object.freeze([
  {source:'src/card-empty.png',destination:'assets/img/card-empty.png',bytes:3540,sha256:'277788da3e41ea7d2930aaee873003fc1800d596d134473e6c0925604d5c826e',mode:0o644},
  {source:'src/query-controls.svg',destination:'assets/img/query-controls.svg',bytes:3632,sha256:'75a4949875b62d2a3fbfb61a82292886baa7e53d7d7165fdbbfcc793ad16a2c9',mode:0o644},
  {source:'src/scheme-editor-custom.svg',destination:'assets/img/scheme-editor-custom.svg',bytes:1751,sha256:'0d8a53a29fe524ada6db6742f5787a6921d541f36d5acd4becd7147205725a67',mode:0o644},
  {source:'CREATIVE_HANDOFF.md',destination:'ref/40-creative-handoff.md',bytes:4464,sha256:'7ba83200f303218552eee4d6f09aab3b3a9d412f032de45ffb135d0bcaae3b9d',mode:0o644},
  {source:'src/ai-mark.svg',destination:'src/approval/assets/AI标识.svg',bytes:1340,sha256:'d92f47d541093b950b37b9b06bbc2ff2f20583171ff88a45330681d576e0021b',mode:0o644},
  {source:'src/approval/assets/demo-avatar-a.svg',destination:'src/portable-assets/assets/workbench/message-tile/demo-avatar-a.svg',bytes:591,sha256:'c964db3167069ae4c9c92be667cb1e6dd3938e3560ef0aab5c4f1af99b4ef395',mode:0o644},
  {source:'src/card-empty.png',destination:'vendor/tinper-query/images/noData.db22d826.png',bytes:3540,sha256:'277788da3e41ea7d2930aaee873003fc1800d596d134473e6c0925604d5c826e',mode:0o644},
  {source:'src/card-empty.png',destination:'src/portable-assets/assets/workbench/shared/noData.png',bytes:3540,sha256:'277788da3e41ea7d2930aaee873003fc1800d596d134473e6c0925604d5c826e',mode:0o644},
  {source:'templates/OverDebtRiskOverviewTemplate/index.html',destination:'templates/TinperAgenticEChartsShowcase/index.html',bytes:132,sha256:'a69b40e5eab8b0385271b996ab9c547c09deb41c41b6e35f7122ac031dc8ce37',mode:0o644},
  {source:'templates/OverDebtRiskOverviewTemplate/index.html',destination:'templates/PurchaseRiskAnalysisDashboard/index.html',bytes:132,sha256:'a69b40e5eab8b0385271b996ab9c547c09deb41c41b6e35f7122ac031dc8ce37',mode:0o644},
  {source:'templates/OverDebtRiskOverviewTemplate/index.html',destination:'templates/EnterpriseRiskPanoramaTemplate/index.html',bytes:132,sha256:'a69b40e5eab8b0385271b996ab9c547c09deb41c41b6e35f7122ac031dc8ce37',mode:0o644},
  {source:'templates/OverDebtRiskOverviewTemplate/index.html',destination:'templates/OrganizationRiskListReportTemplate/index.html',bytes:132,sha256:'a69b40e5eab8b0385271b996ab9c547c09deb41c41b6e35f7122ac031dc8ce37',mode:0o644},
  {source:'templates/OverDebtRiskOverviewTemplate/index.html',destination:'templates/FinancialComprehensiveOverviewTemplate/index.html',bytes:132,sha256:'a69b40e5eab8b0385271b996ab9c547c09deb41c41b6e35f7122ac031dc8ce37',mode:0o644},
  {source:'vendor/tinper-query/images/next-ltr.9dcb7256.svg',destination:'vendor/tinper-query/images/prev-rtl.9dcb7256.svg',bytes:623,sha256:'652273ad77178b8aa630c9f8497119344850abc9dd49bfb667557e2d39ab492a',mode:0o644},
  {source:'vendor/tinper-query/images/next-rtl.97c80788.svg',destination:'vendor/tinper-query/images/prev-ltr.97c80788.svg',bytes:631,sha256:'dda58fe976fcbc869157a6a0ff16c082a02fb5678c13176468e19adadfd79c8f',mode:0o644},
  {source:'vendor/tinper-query/LICENSE-REACT',destination:'vendor/tinper-query/LICENSE-REACT-DOM',bytes:1086,sha256:'52412d7bc7ce4157ea628bbaacb8829e0a9cb3c58f57f99176126bc8cf2bfc85',mode:0o644},
].map(Object.freeze));
// These original paths also have exact aliases outside either product runtime.
export const RUNTIME_DERIVED_ASSETS = Object.freeze([
  {"source":"assets/runtime/examples/template-demos/dashboard-current/catalog.html","destination":"assets/runtime/examples/template-demos/dashboard-current/index.html","bytes":2604,"sha256":"10a8eabf90b58bc39bbde6fbd672b23a6175b419be39d0e742da2c381d863cc9","mode":0o644},
  {"source":"assets/runtime/creative-studio/assets/design-tokens.json","destination":"assets/runtime/creative-studio/tokens/templates/design-tokens-starter.json","bytes":7184,"sha256":"5444f477b06bab9c72e2cc289d4a9104efef653391c9639972bcb712d5f2d81e","mode":0o644},
  {"source":"assets/runtime/examples/purchase-order-minimal/input/PRD-mini.md","destination":"assets/runtime/examples/purchase-order-minimal/prd/PRD-mini.md","bytes":1508,"sha256":"34081f61c793bf660062a0bced65b3ba5396d5f075286904c3159bd6ec428f7c","mode":0o644},
  {"source":"assets/runtime/examples/expense-report-minimal/input/PRD-mini.md","destination":"assets/runtime/examples/expense-report-minimal/prd/PRD-mini.md","bytes":1477,"sha256":"24ecab0e051894a04f9175637c59e4efbeda760c77ec09d5e6168f99fb19a828","mode":0o644},
].map(Object.freeze));
const SUPPORT_ROOT = fileURLToPath(new URL('../', import.meta.url));
export const WORKBENCH_MEDIA = Object.freeze([
  {name:'service-assets-bg.png',bytes:147101,sha256:'6867f966dd82edb245569198b7a0482fba97c772d5546dee5da566a48e72317f'},
  {name:'service-collab-bg.png',bytes:139636,sha256:'d44141b7c73c530f20a87562c5d76b7c0992a009eeef339d92d038616ea60b90'},
  {name:'service-finance-bg.webp',bytes:133436,sha256:'e3c83324916c12f92a2675e3351fafa2b60560b4f0bb5c455b4f8bc8d2634523'},
  {name:'service-human-bg.webp',bytes:139606,sha256:'fbb5c53be50d4d7b4abaa2f0b9f8a746d6592e5785e7eb9bff5875365a47a922'},
].map(row=>Object.freeze({...row,source:'resources/workbench-media/'+row.name,
  pc:'src/portable-assets/assets/workbench/mastergo/'+row.name,mobile:'workbench/media/'+row.name})));
export const MOBILE_DERIVED_ASSETS = Object.freeze([
  {source:'src/js/core/mobile-analysis.js',destination:'assets/js/core/mobile-analysis.js',bytes:804,sha256:'87b48e18bced6aaf30dcf307ebe81f54173dd08fbe5ef0b3b70d701cdee55a75'},
  {source:'src/js/components/mobile-dashboard.js',destination:'assets/js/components/mobile-dashboard.js',bytes:6345,sha256:'56eebc98e3becfdf876f0d7f45434629a45dbeba7b6e2a14f35ec36a03b544dc'},
  {source:'src/js/components/list-context.js',destination:'assets/js/components/list-context.js',bytes:8681,sha256:'01598543f58d42bdaa9f6043282377afd426ac879ed082d3a23febe3981da19a'},
  {source:'src/img/detail-browse/robot.webp',destination:'assets/img/detail-browse/robot.webp',bytes:29824,sha256:'9803c88f9a756286ea9e3f04a8e8206d734d341761f6b0d829eac1e94f1b83b6'},
  {source:'src/img/icons.svg',destination:'assets/img/icons.svg',bytes:71134,sha256:'65c1fef6ace9ad2f740216b0eaaef97754e13b7c39f31e8d2e39b473fa85f82b'},
  {source:'src/img/icon-glyphs.json',destination:'assets/img/icon-glyphs.json',bytes:59371,sha256:'1c22baf28660e2593bb6f25ab1c243aac8ab2cd4454c062cc74825859af08d86'},
  {source:'src/js/app.js',destination:'assets/js/app.js',bytes:54451,sha256:'167580d3a41f42865fccb44569cb52ebc2b578b3da209a5e3b33d61a073f3691'},
  {source:'src/js/record-actions.js',destination:'assets/js/record-actions.js',bytes:51091,sha256:'096b24c76f1f383fa96b3d67ec8fd7779cf4cf15021b017ddee9606fc59853ed'},
  {source:'src/css/app.css',destination:'assets/css/app.css',bytes:27921,sha256:'c48964f1d0dd7abc25df22d77b79d8176b06921dc7d31a49be6d3bda9423072d'},
  {source:'src/js/components/list-query.js',destination:'assets/js/components/list-query.js',bytes:17622,sha256:'05453489f7334a6fc5c0e39556dd0bf1cb73260d37bff818109dbd5c0c19c107'},
  {source:'src/js/components/reference.js',destination:'assets/js/components/reference.js',bytes:21992,sha256:'ad6bb31590a597bfe646479ebd649c34daa4101164277ce82162e9a7ec47784b'},
  {source:'src/img/empty-no-data.svg',destination:'assets/img/empty-no-data.svg',bytes:15489,sha256:'1f1c73d39137f29f93733b78543807d309d6a2748500408070e70aef3ce7ab3d'},
  // Remaining same-terminal build copies; the named 0644 originals stay in Git.
  {source:'src/css/attachments.css',destination:'assets/css/attachments.css',bytes:2285,sha256:'0bca392b5b3c1e23ab76d06a9beb0afaa45d1e7ef0138f22d1ca4c1eea549f21'},
  {source:'src/css/detail-browse.css',destination:'assets/css/detail-browse.css',bytes:10543,sha256:'4388ad42b53171ce180400bf6917aa3302054481a796b5cdcc8ee647395b48a7'},
  {source:'src/css/detail-edit.css',destination:'assets/css/detail-edit.css',bytes:11779,sha256:'d358ebc29c4717796f798956d626bd1d84e1cca477ba6213d1146fe65e1d709c'},
  {source:'src/css/detail-flow-browse.css',destination:'assets/css/detail-flow-browse.css',bytes:14012,sha256:'83cadba64d3e6d6ef5875a9e3ceba5ad7fdc08147e1f71a2f4005f81ede4c5dd'},
  {source:'src/css/material-picker.css',destination:'assets/css/material-picker.css',bytes:4984,sha256:'db2243ae0f91ffb5213c40885ccfa006620810e8247beb71b035759d919f9136'},
  {source:'src/css/reference.css',destination:'assets/css/reference.css',bytes:7791,sha256:'ff328782f61d182826f9e629ad69e9122c25cc5075fe3935033e1e0923387093'},
  {source:'src/img/attachments/add.png',destination:'assets/img/attachments/add.png',bytes:814,sha256:'c97f9ade79de10d5d7626bf0005a0452839962dcffff35658f0ef8f16e687681'},
  {source:'src/img/detail-edit/line-placeholder.svg',destination:'assets/img/detail-edit/line-placeholder.svg',bytes:991,sha256:'1a463d0af4e4a64c1844a4f622891805bd9f6023ab1b104dd50193d9c3458318'},
  {source:'src/img/detail-edit/material-latte.jpg',destination:'assets/img/detail-edit/material-latte.jpg',bytes:1777,sha256:'dfcdce5959468371dbe861deb7788f00083e993f15f310d97e5a39ff402aaaaa'},
  {source:'src/img/detail-flow-browse/approval-avatar.jpg',destination:'assets/img/detail-flow-browse/approval-avatar.jpg',bytes:3192,sha256:'3c642156a713eb3f9807b527bd520baf12783d2cb0c60488bb5c9823a9dd80bc'},
  {source:'src/img/detail-flow-browse/approval-icons.svg',destination:'assets/img/detail-flow-browse/approval-icons.svg',bytes:5697,sha256:'f5b87bf761ecd6b3c7342eac16a9dca4e9a7b96d26df8c8de2221286826ae55b'},
  {source:'src/js/components/attachments.js',destination:'assets/js/components/attachments.js',bytes:4869,sha256:'6b4212bdbf3276dd741f5413eeeb583ab451c9a351bc67a795b55fe86cafca83'},
  {source:'src/js/components/detail-edit.js',destination:'assets/js/components/detail-edit.js',bytes:2362,sha256:'a5595371cf5e41acda0a458c9bf54bec79e145d5875ada2b14282b8a980b6f5d'},
  {source:'src/js/components/material-picker.js',destination:'assets/js/components/material-picker.js',bytes:4900,sha256:'ffcc1f705cd7c84f264e72c9e1454f77162cfebf8e19e9c6cd68a88f478e6204'},
  {source:'src/js/components/mobile-detail-browse.js',destination:'assets/js/components/mobile-detail-browse.js',bytes:6403,sha256:'42c9d0cdeceb78be2db2ee24abe8ce6d6d5e27d69fc2b22a989417d228cb8875'},
  {source:'src/js/components/mobile-detail-edit.js',destination:'assets/js/components/mobile-detail-edit.js',bytes:5083,sha256:'a15a000340e849ae226c09812c3f540b3dc3deae813a56ad96fcaa689b1a5818'},
  {source:'src/js/components/mobile-detail-flow-browse.js',destination:'assets/js/components/mobile-detail-flow-browse.js',bytes:5418,sha256:'a3c561a340649aab9fe74aa6190a693c6c11d41b11db492749959bcb80a44dd8'},
  {source:'src/js/components/mobile-frame.js',destination:'assets/js/components/mobile-frame.js',bytes:7295,sha256:'0c9c43c52f77cd51c149397b1a802d7b32e4fa59fd7d07699e9df30888c07129'},
  {source:'src/js/components/mobile-list-card.js',destination:'assets/js/components/mobile-list-card.js',bytes:6561,sha256:'71d48c33ff9b68f5bae2349f188a2c9bde79ea78f1ae70f58c6794ba340b674a'},
  {source:'src/js/core/datetime.js',destination:'assets/js/core/datetime.js',bytes:9584,sha256:'951a052d2dbc94e17df1fba59f3efe0eb705af8e1fba29259e1950be566b6126'},
  {source:'src/js/core/delegate.js',destination:'assets/js/core/delegate.js',bytes:7416,sha256:'08634cf6920283784dc16417fe4c67d85afeeff595837267f5741209377d8dd3'},
  {source:'src/js/core/list-query.js',destination:'assets/js/core/list-query.js',bytes:5680,sha256:'51bb908a7c474d38cf57df7637d245402d6d0d857b557f411ac12f74f076bcab'},
  {source:'src/js/core/records.js',destination:'assets/js/core/records.js',bytes:4812,sha256:'24ca1551eecb389829117fcb537c727d814e471e0ef334151820a1793747651b'},
].map(Object.freeze));
// The writer and verifier import this exact list; no filename/prefix guessing.
export const DERIVED_TEMPLATE_EXCLUSIONS = Object.freeze([
  ...WORKBENCH_MEDIA.flatMap(row=>[PC_RUNTIME+'/'+row.pc,MOBILE_WATERMARK.runtime+'/'+row.mobile]),
  ...MOBILE_DERIVED_ASSETS.map(row=>MOBILE_WATERMARK.runtime+'/'+row.destination),
  ...PC_DERIVED_ASSETS.map(row=>PC_RUNTIME+'/'+row.destination),
  ...PC_ENCODED_ASSETS.map(row=>PC_RUNTIME+'/'+row.destination),
  ...RUNTIME_DERIVED_ASSETS.map(row=>row.destination),
]);
const source = MOBILE_WATERMARK.source.slice(MOBILE_WATERMARK.runtime.length + 1);
const destination = MOBILE_WATERMARK.destination.slice(MOBILE_WATERMARK.runtime.length + 1);
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const inside = (root, file) => file === root || file.startsWith(root + path.sep);
function reject(code, message) {
  const error = new Error('DERIVED_TEMPLATE_RESOURCE_' + code + ': ' + message);
  error.code = 'DERIVED_TEMPLATE_RESOURCE_' + code;
  throw error;
}
function optionalStat(file) {
  try { return fs.lstatSync(file); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
function boundary(value) {
  if (typeof value !== 'string' || !path.isAbsolute(value)) reject('BOUNDARY', 'an absolute owned root is required');
  const root = path.resolve(value), stat = optionalStat(root);
  if (!stat || !stat.isDirectory() || stat.isSymbolicLink()) reject('BOUNDARY', root);
  return fs.realpathSync(root);
}
function directory(root, relative, optional = false) {
  let current = root;
  for (const part of relative.split('/')) {
    if (!part || part === '.' || part === '..') reject('PATH', relative);
    current = path.join(current, part);
    const stat = optionalStat(current);
    if (!stat && optional) return null;
    if (!stat || !stat.isDirectory() || stat.isSymbolicLink()) reject('DIRECTORY', relative);
    if (!inside(root, fs.realpathSync(current))) reject('OUTSIDE', relative);
  }
  return current;
}
function filePath(root, relative) {
  // A declared root-level filename has no child directory; never normalize dot segments.
  const rootFile = typeof relative === 'string' && relative.length > 0 && relative !== '.' && relative !== '..' && !relative.includes('/') && !relative.includes('\\');
  if (!rootFile) directory(root, path.posix.dirname(relative));
  const file = path.resolve(root, relative);
  if (!inside(root, file)) reject('OUTSIDE', relative);
  return file;
}
function exactFile(root, relative, contract = MOBILE_WATERMARK) {
  const file = filePath(root, relative), stat = optionalStat(file);
  if (!stat) reject('MISSING', relative);
  if (!stat.isFile() || stat.isSymbolicLink()) reject('FILE', relative);
  if (!inside(root, fs.realpathSync(file))) reject('OUTSIDE', relative);
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    const opened = fs.fstatSync(fd);
    if (!opened.isFile() || opened.dev !== stat.dev || opened.ino !== stat.ino) reject('CHANGED', relative);
    // Windows exposes owner read/write bits, not POSIX group/other permissions or ACLs.
    const modeMask = process.platform === 'win32' ? 0o600 : 0o7777;
    if (contract.mode !== undefined && (opened.mode & modeMask) !== (contract.mode & modeMask)) reject('MODE', relative);
    const bytes = fs.readFileSync(fd);
    if (bytes.length !== contract.bytes || hash(bytes) !== contract.sha256) reject('IDENTITY', relative);
    return bytes;
  } finally { fs.closeSync(fd); }
}

/** Existing content is never repaired, including a failed earlier write. */
export function restoreMobileWatermark(mobileRoot) {
  const root = boundary(mobileRoot);
  const result = restoreExact(root, root, {...MOBILE_WATERMARK, source}, destination);
  return {status: result.status, ...MOBILE_WATERMARK};
}

// A file-only ZIP omits an entirely empty media directory. Create only the
// exact declared parent path inside its already verified product boundary.
function ensureDirectory(root, relative) {
  let current = root;
  for (const part of relative.split('/')) {
    if (!part || part === '.' || part === '..') reject('PATH', relative);
    current = path.join(current, part);
    if (!optionalStat(current)) {
      try { fs.mkdirSync(current, {mode:0o755}); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
    }
    const stat = fs.lstatSync(current);
    if (!stat.isDirectory() || stat.isSymbolicLink()) reject('DIRECTORY', relative);
    if (!inside(root, fs.realpathSync(current))) reject('OUTSIDE', relative);
  }
  return current;
}
function sourceBytes(root, row) {
  if(!row.encoded)return exactFile(root,row.source,row);
  const encoded=exactFile(root,row.source,row.encoded);
  let decoded;
  try{decoded=brotliDecompressSync(encoded,{info:true,maxOutputLength:row.bytes});}
  catch(error){reject('DECODE',row.source+': '+error.message);}
  if(decoded.engine.bytesWritten!==encoded.length)reject('TRAILING',row.source);
  if(decoded.buffer.length!==row.bytes||hash(decoded.buffer)!==row.sha256)reject('IDENTITY',row.source);
  return decoded.buffer;
}
function restoreExact(sourceRoot, targetRoot, row, relative) {
  // Always verify the canonical source, even if the target already exists.
  const bytes = sourceBytes(sourceRoot,row);
  ensureDirectory(targetRoot, path.posix.dirname(relative));
  const target = filePath(targetRoot, relative);
  if (optionalStat(target)) {
    exactFile(targetRoot, relative, row);
    const cached='.prototype-builder/derived-resources/'+row.sha256+'/content';
    if(optionalStat(path.join(targetRoot,cached)))exactFile(targetRoot,cached,row);
    return {path:relative,status:'VERIFIED_EXISTING',sha256:row.sha256,bytes:row.bytes};
  }
  const cache=ensureDirectory(targetRoot,'.prototype-builder/derived-resources');
  const slot=path.join(cache,row.sha256),member=row.sha256+'/content';
  if(!optionalStat(slot)){
    const pending=fs.mkdtempSync(path.join(cache,'pending-'));
    const ownedDirectory=fs.lstatSync(pending);
    const file=path.join(pending,'content');
    const fd=fs.openSync(file,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL|(fs.constants.O_NOFOLLOW||0),0o644);
    let ownedFile;
    try{
      fs.writeFileSync(fd,bytes);
      if(row.mode!==undefined&&process.platform!=='win32')fs.fchmodSync(fd,row.mode);
      fs.fsyncSync(fd);ownedFile=fs.fstatSync(fd);
    }finally{fs.closeSync(fd);}
    exactFile(cache,path.basename(pending)+'/content',row);
    try{fs.renameSync(pending,slot);}
    catch(error){
      if(!['EEXIST','ENOTEMPTY'].includes(error.code))throw error;
      exactFile(cache,member,row);
      exactFile(cache,path.basename(pending)+'/content',row);
      const currentDirectory=fs.lstatSync(pending),currentFile=fs.lstatSync(file);
      if(currentDirectory.dev!==ownedDirectory.dev||currentDirectory.ino!==ownedDirectory.ino||
        currentFile.dev!==ownedFile.dev||currentFile.ino!==ownedFile.ino)reject('CHANGED',relative);
      fs.unlinkSync(file);fs.rmdirSync(pending);
    }
  }
  exactFile(cache,member,row);
  filePath(targetRoot,relative);
  try{fs.linkSync(filePath(cache,member),target);}
  catch(error){if(error.code!=='EEXIST')throw error;}
  exactFile(targetRoot,relative,row);
  return {path:relative,status:'RESTORED_MISSING',sha256:row.sha256,bytes:row.bytes};
}

/** Both terminals use their declared family package; neither reads the other
 * terminal's tree. Original media remains in Git and hashes remain unchanged. */
export function restoreWorkbenchMedia(productRoot, terminal, {familyRoot=SUPPORT_ROOT}={}) {
  if(!['pc','mobile'].includes(terminal))reject('TERMINAL',String(terminal));
  const root=boundary(productRoot),family=boundary(familyRoot);
  return WORKBENCH_MEDIA.map(row=>restoreExact(family,root,row,row[terminal]));
}
export function restoreMobileDerivedResources(mobileRoot, options={}) {
  const root=boundary(mobileRoot),watermark=restoreMobileWatermark(root);
  const assets=MOBILE_DERIVED_ASSETS.map(row=>restoreExact(root,root,row,row.destination));
  const media=restoreWorkbenchMedia(root,'mobile',options);
  return {status:[watermark,...assets,...media].some(row=>row.status==='RESTORED_MISSING')?'RESTORED_MISSING':'VERIFIED_EXISTING',watermark,assets,media};
}
/** Minimal product fixtures omit both paths; a represented asset always verifies its encoded source. */
export function restorePCEncodedResources(pcRoot) {
  const root=boundary(pcRoot);
  return PC_ENCODED_ASSETS.filter(row=>optionalStat(path.join(root,row.source))||optionalStat(path.join(root,row.destination)))
    .map(row=>restoreExact(root,root,row,row.destination));
}
export function restorePCDerivedResources(pcRoot, options={}) {
  const root=boundary(pcRoot);
  const assets=[...PC_DERIVED_ASSETS.map(row=>restoreExact(root,root,row,row.destination)),...restorePCEncodedResources(root)];
  const media=restoreWorkbenchMedia(root,'pc',options);
  return {status:[...assets,...media].some(row=>row.status==='RESTORED_MISSING')?'RESTORED_MISSING':'VERIFIED_EXISTING',assets,media};
}

/** Storage-aware distribution may omit the vendor only when the represented original still matches. */
export function checkStoredPCVendor(installationRoot) {
  const root=boundary(installationRoot);
  if(optionalStat(path.join(root,STORED_PC_VENDOR.destination)))
    exactFile(root,STORED_PC_VENDOR.destination,STORED_PC_VENDOR);
}

/** Single-product builds with their own original vendor need no full-installation resource store. */
export async function restoreStoredPCVendor(installationRoot) {
  const root=boundary(installationRoot);
  const pcRoot=directory(root,PC_RUNTIME,true);
  if(!pcRoot)return;
  restorePCEncodedResources(pcRoot);
  const storage='assets/runtime/static-demo-resources/';
  if(!optionalStat(path.join(root,storage+'encoded-storage.json'))&&!optionalStat(path.join(root,storage+'resources.br')))return;
  const {restoreStaticDemoResourceMember}=await import('./static-demo-resource-storage.mjs');
  if(restoreStaticDemoResourceMember(root,STORED_PC_VENDOR.source))
    restoreExact(root,root,STORED_PC_VENDOR,STORED_PC_VENDOR.destination);
}

/** Public documents must exist immediately after bootstrap, before any adapter or Lab call.
 * Product-only fixtures prepare only aliases whose canonical source or target is present. */
export function restoreRuntimeDerivedResources(installationRoot) {
  const root=boundary(installationRoot);
  return RUNTIME_DERIVED_ASSETS.filter(row=>optionalStat(path.join(root,row.source))||optionalStat(path.join(root,row.destination)))
    .map(row=>restoreExact(root,root,row,row.destination));
}

/** The Lab prepares the terminals present inside its own install boundary.
 * Legacy/minimal runtimes without workbench content retain watermark behavior. */
export function prepareTemplateDerivedResources(installationRoot) {
  const root=boundary(installationRoot),aliases=restoreRuntimeDerivedResources(root);
  const ownedFamily=()=>directory(root,'packages/bip-support');
  let mobile=null,pc=null;
  if(directory(root,'packs/bip-mobile',true)){
    const mobileRoot=directory(root,MOBILE_WATERMARK.runtime);
    mobile=directory(mobileRoot,'workbench',true)
      ?restoreMobileDerivedResources(mobileRoot,{familyRoot:ownedFamily()}):restoreMobileWatermark(mobileRoot);
  }
  if(directory(root,'packs/bip-web',true)){
    const pcRoot=directory(root,PC_RUNTIME);
    if(optionalStat(path.join(root,STORED_PC_VENDOR.source)))
      aliases.push(restoreExact(root,root,STORED_PC_VENDOR,STORED_PC_VENDOR.destination));
    if(directory(pcRoot,'src/portable-assets/assets/workbench',true))pc=restorePCDerivedResources(pcRoot,{familyRoot:ownedFamily()});
  }
  if(!mobile&&!pc&&!aliases.length)return {status:'MOBILE_NOT_INSTALLED'};
  return {...(mobile||{}),...(pc?{pc}:{}),...(aliases.length?{aliases}:{}),status:[mobile,pc,...aliases].some(row=>row?.status==='RESTORED_MISSING')?'RESTORED_MISSING':'VERIFIED_EXISTING'};
}
