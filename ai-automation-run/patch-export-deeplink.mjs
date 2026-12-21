// 在已导出的单文件原型上打「直达节点」补丁：首次打开（地址栏没有 #prototype=）时，
// 把地址栏的查询串（或指定的默认查询串）并入挂载地址，让外壳读到 deliveryPage。
// 用法：node patch-export-deeplink.mjs <输入.html> <输出.html> [默认查询串，如 "?deliveryPage=AIWorkflow"]
import fs from 'node:fs';

const [, , input, output, defaultQuery = ''] = process.argv;
if (!input || !output) throw new Error('用法：node patch-export-deeplink.mjs <输入.html> <输出.html> [默认查询串]');

const text = fs.readFileSync(input, 'utf8');
const anchor = 'if (!resolve(selected, virtualBase)) selected = bundle.entry;\n    mount(selected, {replace:true, record});';
const matches = text.split(anchor).length - 1;
if (matches !== 1) throw new Error(`挂载锚点匹配 ${matches} 次，期望 1 次`);

const replacement = [
  'if (!resolve(selected, virtualBase)) selected = bundle.entry;',
  "    if (record && owner.location.hash.indexOf('#prototype=') !== 0 && selected.indexOf('?') < 0) {",
  `      const deepLink = owner.location.search || '${defaultQuery}';`,
  '      if (deepLink) selected += deepLink;',
  '    }',
  '    mount(selected, {replace:true, record});'
].join('\n    ');

fs.writeFileSync(output, text.replace(anchor, replacement));
console.log(`已写入 ${output}（默认查询串：${defaultQuery || '无'}）`);
