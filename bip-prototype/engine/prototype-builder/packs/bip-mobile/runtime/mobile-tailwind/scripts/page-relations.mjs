import {validateWorkbench, workbenchMode} from './workbench.mjs';
import {validateMobileDashboard} from './mobile-dashboard.mjs';

/** Shared by semantic review and legacy/current builds; this does not change rendering. */
export function validatePageRelations(pages) {
  for (const page of pages) {
    if(page.mode==='mobile-dashboard')validateMobileDashboard(page,pages);
    if (page.mode === workbenchMode) validateWorkbench(page.home, pages, page.key, page.requiredActions);
    if (Object.hasOwn(page,'editPage')) throw new Error(`Page relations: editPage is not supported by standard mobile pages: ${page.key}; use detailPage for list browse/create/edit/copy`);
    for (const [relation,mode] of [['detailPage','mobile-detail-edit'],['listPage','mobile-list-card']]) {
      if (!Object.hasOwn(page,relation)) continue;
      const key=page[relation];
      const target=typeof key==='string' && key ? pages.find(item=>item.key===key) : null;
      if (!target) throw new Error(`Page relations: missing target: ${page.key}.${relation} -> ${String(key)}`);
      const browseTarget = relation === 'detailPage' && ['mobile-detail-browse','mobile-detail-flow-browse'].includes(target.mode);
      if (target.mode!==mode && !browseTarget) throw new Error(`Page relations: ${page.key}.${relation} must target ${mode}, received ${target.mode}`);
      if (browseTarget && [...(page.requiredActions || []), ...(page.actions || [])].some(action => ['create','edit','copy'].includes(action))) throw new Error(`Page relations: browse-only detail cannot receive create/edit/copy: ${page.key}.${relation}`);
      if (target.dataset!==page.dataset) throw new Error(`Page relations: Linked pages must share the record dataset: ${page.key}.${relation} (${page.dataset} -> ${target.dataset})`);
    }
  }
}
