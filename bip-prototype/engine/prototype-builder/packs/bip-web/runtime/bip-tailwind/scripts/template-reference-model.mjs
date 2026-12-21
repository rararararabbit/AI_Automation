import crypto from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {familyFile as supportFile} from '../../resolve-support.mjs';
const {documentReferenceObjectDefaults}=await import(pathToFileURL(supportFile('lib','document-reference-objects.mjs')).href);

// The laboratory has its own explicit business-object mapping. Do not infer a
// production field's type from a caption or borrow another object's candidates.
const copy = value => JSON.parse(JSON.stringify(value));
const text = value => typeof value === 'string' && !['', '--', '—'].includes(value.trim()) ? value.trim() : '';
const demoId = (object, identity) => `demo-${object}-${crypto.createHash('sha256').update(identity).digest('hex').slice(0, 12)}`;
const flatten = options => (options || []).flatMap(option => [option, ...flatten(option.children)]);
const source = {kind: 'demo', label: 'PC 官方模板现有演示数据；不是实际业务档案'};
const tableColumns = (object, extra = []) => [{key: 'code', label: object + '编码', width: 180}, {key: 'label', label: object + '名称', width: 240}, ...extra];
const mappings = {
  StandardListTinperTemplate: {businessOrg:'organization', handler:'person', department:'department', counterpart:'supplier', invoiceTarget:'supplier', agreementCode:'agreement'},
  DetailPageTinperTemplate: {businessOrg:'organization', handler:'person', department:'department', counterpart:'supplier', invoiceTarget:'supplier', agreementCode:'agreement'},
  DetailPageTinperTemplateEdit: {businessOrg:'organization', purchaser:'person', purchaseDept:'department', supplier:'supplier', invoiceSupplier:'supplier', agreementCode:'agreement'},
  DetailPageLayoutSwitchTinperTemplate: {businessOrg:'organization', handler:'person', department:'department', counterpart:'supplier', invoiceTarget:'supplier', agreementCode:'agreement'},
  DetailPageFlowTinperTemplate: {ownerOrg:'organization', ownerUser:'person'},
  DepartmentTreeDetailTinperTemplate: {parentDept:'departmentArchive', owner:'person', manager:'person', businessOwner:'organization'},
  TreeListRecipePilot: {businessOrg:'organization', handler:'person', department:'department', counterpart:'supplier', invoiceTarget:'supplier', agreementCode:'agreement'},
  PurchaseOrderLeftListDetailDryRun: {org:'organization', department:'department', owner:'person', partner:'supplier'},
  SalesOrderLeftListDetailDryRun: {org:'organization', department:'department', owner:'person', partner:'customer'},
};
const names = {organization:'组织',department:'部门',departmentArchive:'部门',person:'人员',supplier:'供应商',customer:'客户',agreement:'协议',material:'物料',settlement:'结算方式',salesOrganization:'销售组织',purchaseOrganization:'采购组织',project:'项目',product:'商品',invoiceOrganization:'开票组织',stockOrganization:'库存组织',warehouse:'仓库',creator:'创建人',partner:'伙伴',salesArea:'销售区域',shippingCustomer:'收货客户',sku:'SKU',tradeType:'交易类型',salesperson:'销售业务员',salesDepartment:'销售部门',submitter:'提交人',approver:'当前审批人',customerCategory:'客户分类'};
// These keys are stable source schema identifiers, not the editable captions.
const queryDefinitions = {
  '55332512':['customer',['customer']], customer:['customer',['customer']],
  '55332515':['settlement',['settlement']], settlement:['settlement',['settlement']],
  '55332521':['salesOrganization',['salesOrg']], '55332522':['project',['project']],
  '55332523':['product',['productCode']], '55332524':['invoiceOrganization',['invoiceOrg']],
  '55332525':['stockOrganization',['stockOrg']], '55332526':['warehouse',['warehouse']],
  '55973690':['creator',['creator']], '1505742923635621896':['partner',['partner']],
  '1505742923635621897':['salesArea',['salesArea']], '1505742923635621898':['shippingCustomer',['shippingCustomer']],
  '1703197267605585926':['sku',['sku']], '2020107570975080488':['tradeType',['tradeType']],
  '2092867752943157255':['salesperson',['salesperson']], '2092867752943157257':['salesDepartment',['salesDepartment']],
  '2176005091663545453':['submitter',['submitter']], '2007337980737880066':['material',['materialCode']],
  '2388874691769008134':['approver',['approver']], '2539269310993924100':['customerCategory',['customerCategory']],
  '2603532046182645769':['salesDepartment',['salesDepartmentId']],
  '2603535069839622156':['salesDepartment',['salesDepartmentId11']],
  '2603539175858241537':['salesDepartment',['salesDepartmentId22']],
  material:['material',['materialCode']],tradeType:['tradeType',['tradeType']],
  projectName:['project',['projectName']],product:['product',['productCode']],
  salesOrg:['salesOrganization',['org']],purchaseOrg:['purchaseOrganization',['org']],
};

export function applyTemplateReferences(models, mock) {
  const native = models.filter(model => !model.businessProduction && model.meta?.previewAudience === 'template-lab');
  if (!native.length) return;
  const rows = Object.values(mock.datasets).flatMap(dataset => dataset.records || []);
  const sampleRows = [...rows, ...Object.values(mock.datasets).map(dataset=>dataset.recordDefaults).filter(Boolean), ...native.flatMap(model => [model.sampleRecord, model.recordDefaults].filter(Boolean))];
  const buckets = new Map();
  const add = (object, label, {identity, code, data = {}, legacy = label} = {}) => {
    label = text(label); if (!label) return null;
    const key = identity || label, id = code || demoId(object, key);
    if (!buckets.has(object)) buckets.set(object, new Map());
    const values = buckets.get(object);
    if (!values.has(id)) values.set(id, {value:id,label,code:code || `DEMO-${object.toUpperCase()}-${id.slice(-6).toUpperCase()}`,data:{legacyValue:legacy, ...data}});
    return values.get(id);
  };
  const values = object => [...(buckets.get(object)?.values() || [])];
  for (const model of native) {
    const map = mappings[model.templateKey || model.key] || {};
    for (const field of (model.groups || []).flatMap(group => group.fields || [])) {
      const object = map[field.key];
      if (object && object !== 'departmentArchive') for (const option of field.options || []) if (typeof option === 'string') add(object, option);
    }
    const dataset=mock.datasets[model.dataset] || {};
    for(const record of [model.sampleRecord,model.recordDefaults,dataset.recordDefaults,...(dataset.records || [])].filter(Boolean)) {
      for(const [key,object] of Object.entries(map)) {
        if(['department','departmentArchive','agreement'].includes(object))continue;
        // In particular owner/manager and purchase/sales partner are resolved
        // against this template's declared object, not a global name heuristic.
        add(object,record[key]);
      }
    }
  }
  for (const row of sampleRows) {
    for (const key of ['businessOrg','ownerOrg','org','businessOwner']) add('organization',row[key]);
    for (const key of ['handler','purchaser','ownerUser']) add('person',row[key]);
    for (const key of ['supplier','counterpart','invoiceSupplier','invoiceTarget']) add('supplier',row[key]);
    add('customer',row.customer);
    if (text(row.agreementCode)) add('agreement',row.agreementCode,{code:row.agreementCode,data:{name:text(row.agreementName)}});
    const organization=text(row.businessOrg || row.org);
    for (const key of ['purchaseDept','department']) if (text(row[key])) add('department',row[key],{identity:organization+'\u0000'+row[key],data:{organization,organizationId:organization?demoId('organization',organization):''}});
    if (text(row.materialCode)) add('material',row.materialCode,{code:row.materialCode,data:{name:text(row.materialName),unit:text(row.unit)}});
    for (const line of Object.values(row.details || {}).flat()) {
      if (text(line.itemCode)) add('material',line.itemCode,{code:line.itemCode,data:{name:text(line.itemName),unit:text(line.mainUnit || line.purchaseUnitName || line.unit)}});
      add('organization',line.receiveOrg);add('person',line.handler);add('person',line.uploader);
    }
  }
  for (const dataset of Object.values(mock.datasets)) for (const line of Object.values(dataset.defaultDetails || {}).flat()) {
    if (text(line.itemCode)) add('material',line.itemCode,{code:line.itemCode,data:{name:text(line.itemName),unit:text(line.mainUnit || line.purchaseUnitName || line.unit)}});
    add('organization',line.receiveOrg);add('person',line.handler);add('person',line.uploader);
  }
  const archiveTree = nodes => (nodes || []).map(node => ({value:String(node.id),label:node.name || node.label,code:node.code || String(node.id),data:{legacyValue:node.name || node.label},children:archiveTree(node.children)}));
  const departmentArchive = archiveTree(mock.datasets.departments?.tree);
  const archiveNames=new Set(flatten(departmentArchive).map(option=>option.label));
  for(const record of mock.datasets.departments?.records || []) {
    const parent=text(record.parentDept);
    if(parent&&!archiveNames.has(parent)) {
      departmentArchive.push({value:demoId('departmentArchive',parent),label:parent,code:'',data:{legacyValue:parent},children:[]});archiveNames.add(parent);
    }
  }
  // Parent links below come from existing rows, never from similar names.
  const departmentOptions = () => {
    const departments=values('department'),groups=new Map(),orphans=[];
    for (const option of departments) {
      const organization=option.data.organization;
      if (!organization) { if (!departments.some(other=>other !== option && other.label===option.label && other.data.organization)) orphans.push(option); continue; }
      if (!groups.has(organization)) groups.set(organization,{value:demoId('department-parent',organization),label:organization,code:'',disabled:true,data:{groupOnly:true},children:[]});
      groups.get(organization).children.push(option);
    }
    return [...groups.values(),...orphans];
  };
  const definition = object => {
    const label=names[object],organizationRole=['salesOrganization','purchaseOrganization','invoiceOrganization','stockOrganization'].includes(object),tree=['organization','department','departmentArchive','salesOrganization','purchaseOrganization','invoiceOrganization','stockOrganization','salesDepartment','salesArea','customerCategory'].includes(object);
    const options=object==='department'?departmentOptions():object==='departmentArchive'?departmentArchive:values(organizationRole?'organization':object);
    const columns=object==='material'?[{key:'code',label:'物料编码',width:180},{key:'name',label:'物料名称',width:240},{key:'unit',label:'计量单位',width:100}]:object==='agreement'?[{key:'code',label:'协议编码',width:180},{key:'name',label:'协议名称',width:280}]:tableColumns(label);
    return {control:'reference',reference:documentReferenceObjectDefaults(object)?.reference||{kind:tree?'tree':'table',multiple:false,...(tree?{checkStrictly:true,checkedStrategy:'all'}:{pageSize:10,columns})},referenceObject:object,options:copy(options),optionSource:{...source,label:source.label+'（'+label+'）'},emptyMessage:'暂无'+label+'演示候选；此模板未提供该对象的档案数据'};
  };
  const patchFields=(fields,map)=>{
    for (const field of fields || []) {
      const object=map[field.key];if(!object)continue;
      // A browse-only code link already has the correct stable code and its
      // navigation contract. It is not an editable reference trigger.
      if(field.type==='link'&&field.editable!==true)continue;
      Object.assign(field,definition(object));
      if(object==='agreement')field.backfill=[{from:'name',to:'agreementName',policy:'preserve-manual'}];
      if(object==='material')field.backfill=[{from:'name',to:'itemName',policy:'preserve-manual'},{from:'unit',to:'purchaseUnitName',policy:'preserve-manual'},{from:'unit',to:'mainUnit',policy:'preserve-manual'}].filter(rule=>fields.some(target=>target.key===rule.to));
    }
  };
  const normalize=(record,fields)=>{
    if(!record)return;
    const original={...record};
    for(const field of fields || []) {
      if(field.control!=='reference'||record[field.key]==null||record[field.key]==='')continue;
      const options=flatten(field.options).filter(option=>!option.data?.groupOnly);
      if(options.some(option=>option.value===record[field.key]))continue;
      let matches=options.filter(option=>option.data?.legacyValue===record[field.key]);
      if(field.referenceObject==='department'&&matches.length>1){const org=original.businessOrg || original.org;matches=matches.filter(option=>option.data.organization===org||option.data.organizationId===org);}
      if(matches.length===1)record[field.key]=matches[0].value;
      // Missing or ambiguous identities remain explicit unknown values; never
      // silently choose the first same-name candidate or fabricate an option.
    }
  };
  for(const model of native) {
    const map=mappings[model.templateKey || model.key] || {}, fields=(model.groups || []).flatMap(group=>group.fields || []);
    patchFields(fields,map);
    for(const [id,table] of Object.entries(model.tables || {})) {
      if(id==='main-table')continue;
      patchFields(table.columns,{itemCode:'material',receiveOrg:'organization',handler:'person',uploader:'person'});
      normalize(table.defaultRow,table.columns);
    }
    // All pages of one dataset receive compatible field definitions and IDs.
    for(const record of [model.sampleRecord,model.recordDefaults,mock.datasets[model.dataset]?.recordDefaults,...Object.values(mock.datasets[model.dataset]?.nodeDetails || {}),...(mock.datasets[model.dataset]?.records || [])].filter(Boolean)) {
      normalize(record,fields);
      for(const tab of model.tabs || []) {
        const columns=model.tables?.['detail-'+tab.key]?.columns || [];
        for(const line of record.details?.[tab.source || tab.key] || [])normalize(line,columns);
      }
    }
    const defaults=mock.datasets[model.dataset]?.defaultDetails || {};
    for(const tab of model.tabs || [])for(const line of defaults[tab.source || tab.key] || [])normalize(line,model.tables?.['detail-'+tab.key]?.columns || []);
    if(mock.datasets[model.dataset]?.schemeEditor) {
      model.templateReferences={version:1,query:{}};
      const datasetRows=(mock.datasets[model.dataset].records || []).map(record=>({...mock.datasets[model.dataset].recordDefaults,...record}));
      const requiredKeys=new Set();
      const visit=value=>{if(Array.isArray(value))value.forEach(visit);else if(value&&typeof value==='object'){if(value.selector)requiredKeys.add(String(value.candidateKey||value.key));Object.values(value).forEach(visit);}};
      visit(mock.datasets[model.dataset].schemeEditor);
      for(const key of requiredKeys) {
        const mapping=queryDefinitions[key];
        if(!mapping)throw new Error('PC template reference selector has no explicit object mapping: '+model.key+'/'+key);
        const [object,queryKeys]=mapping;
        const field={key,label:names[object],...definition(object),queryKeys};
        // Query candidates must be backed by that query's record keys. A field
        // with no matching source data is an informative empty picker.
        field.options=[];
        const seen=new Set();
        for(const record of datasetRows)for(const queryKey of queryKeys) {
          const raw=text(record[queryKey]);if(!raw)continue;
          const existing=flatten(definition(object).options).find(option=>option.value===raw||option.data?.legacyValue===raw);
          const id=existing?.value || demoId('query-'+object,raw);if(seen.has(id))continue;seen.add(id);
          field.options.push(existing?{...copy(existing),data:{...existing.data,queryValue:raw}}:{value:id,label:raw,code:`DEMO-${object.toUpperCase()}-${id.slice(-6).toUpperCase()}`,data:{queryValue:raw}});
        }
        model.templateReferences.query[key]=field;
      }
    }
    model.templateReferenceContract={version:1,source:copy(source),scope:'official-pc-template-only'};
  }
}
