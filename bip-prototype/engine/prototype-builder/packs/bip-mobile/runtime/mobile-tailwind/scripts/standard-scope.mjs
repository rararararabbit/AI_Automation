import fs from 'node:fs/promises';
import path from 'node:path';

export async function assertStandardScope(root) {
  const expected=['mobile-dashboard','mobile-detail-browse','mobile-detail-edit','mobile-detail-flow-browse','mobile-list-card','mobile-workbench'];
  const catalog=JSON.parse(await fs.readFile(path.join(root,'references/template-catalog.json'),'utf8'));
  if(catalog.coreTemplates?.length!==1 || catalog.coreTemplates[0].key!=='TinpermStandardListCard' || catalog.coreTemplates[0].mode!=='mobile-list-card' || catalog.supportingPages?.length!==1 || catalog.supportingPages[0].mode!=='mobile-detail-edit')throw new Error('实验室目录必须区分唯一核心列表模板与必要详情支撑页');
  if(JSON.stringify(catalog.browseTemplates?.map(item=>item.mode).sort())!==JSON.stringify(['mobile-detail-browse','mobile-detail-flow-browse']))throw new Error('标准移动浏览态模板未登记');
  if (catalog.workbenchTemplate?.mode !== 'mobile-workbench' || catalog.workbenchTemplate.generation !== true) throw new Error('标准移动工作台模板未登记');
  if(catalog.dashboardTemplate?.mode!=='mobile-dashboard')throw Error('移动仪表板模板未登记');
  const profiles=JSON.parse(await fs.readFile(path.join(root,'references/runtime-capabilities.json'),'utf8'));
  if(JSON.stringify(Object.keys(profiles.modes).sort())!==JSON.stringify(expected) || Object.values(profiles.modes).some(mode=>JSON.stringify(mode.variants)!=='["standard"]') || Object.keys(profiles.variants || {}).length)throw new Error('当前移动生产线包含标准列表、详情编辑支撑页和只读详情浏览态；场景能力应保存在外部验证实验室');
  for(const directory of ['templates/business','templates/mobile-workbench','src/js/variants','src/css/variants','src/img/workbench-banners','src/img/workbench-apps']) {
    let entries;
    try {entries=await fs.readdir(path.join(root,directory));}catch(error){if(error.code==='ENOENT')continue;throw error;}
    if(entries.some(name=>!name.startsWith('.')))throw new Error(`场景专用目录不能进入标准生产包：${directory}`);
  }
  for(const file of ['src/js/components/mobile-workbench.js','assets/js/components/mobile-workbench.js']) {
    try {await fs.access(path.join(root,file));}catch(error){if(error.code==='ENOENT')continue;throw error;}
    throw new Error(`工作台专用脚本不能进入标准生产包：${file}`);
  }
}
