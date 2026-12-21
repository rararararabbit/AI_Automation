import React, { useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Button,
  ConfigProvider,
  DatePicker,
  Empty,
  Input,
  Radio,
  Select,
  Space,
  Switch,
  Table,
  Tabs,
  Upload
} from "@tinper/next-ui";
import colorPickerLocale from "@tinper/next-ui/es/wui-colorpicker/src/i18n.js";
import formLocale from "@tinper/next-ui/es/wui-form/src/i18n.js";
import zhCNLocale from "@tinper/next-ui/es/wui-locale/src/i18n/zh-cn.js";
import { mapLangFn } from "@tinper/next-ui/es/wui-locale/src/tool.js";
import {
  DataForm,
  DataTable,
  EditTable,
  GroupCascader,
  InputSelect,
  PageGuide,
  ProConfigProvider,
  RefTable,
  SearchForm,
  StepGuide
} from "tne-tinpernextpro-fe";
import "../node_modules/@tinper/next-ui/dist/tinper-next.css";
import "../node_modules/tne-tinpernextpro-fe/dist/styles.css";
import "./runtime-core.css";

const zhCNRuntimeLocale = {
  ...mapLangFn(zhCNLocale),
  locale: "zh-cn",
  form: formLocale["zh-cn"],
  colorpicker: colorPickerLocale["zh-cn"]
};

ConfigProvider.registerLang("zh_CN", zhCNRuntimeLocale);
ProConfigProvider.registerLang("zh_CN", zhCNRuntimeLocale);

const ReferenceComponentGallery = React.lazy(() => import("./ReferenceComponentGallery"));
const StandardListTemplatePage = React.lazy(() =>
  import("./ListTemplatePages").then((module) => ({ default: module.StandardListTemplatePage }))
);
const TreeListTemplatePage = React.lazy(() =>
  import("./ListTemplatePages").then((module) => ({ default: module.TreeListTemplatePage }))
);
const LeftTableRightCardTemplatePage = React.lazy(() =>
  import("./ListTemplatePages").then((module) => ({ default: module.LeftTableRightCardTemplatePage }))
);
const JobWorkbenchTemplatePage = React.lazy(() =>
  import("./ListTemplatePages").then((module) => ({ default: module.JobWorkbenchTemplatePage }))
);
const JobWorkbenchFullWidthTemplatePage = React.lazy(() =>
  import("./ListTemplatePages").then((module) => ({ default: module.JobWorkbenchFullWidthTemplatePage }))
);
const JobWorkbenchAnalysisTemplatePage = React.lazy(() =>
  import("./ListTemplatePages").then((module) => ({ default: module.JobWorkbenchAnalysisTemplatePage }))
);
const JobWorkbenchReconciliationTemplatePage = React.lazy(() =>
  import("./ListTemplatePages").then((module) => ({ default: module.JobWorkbenchReconciliationTemplatePage }))
);
const FlowDetailTemplatePage = React.lazy(() =>
  import("./DetailTemplatePages").then((module) => ({ default: module.FlowDetailTemplatePage }))
);
const MasterDetailBrowseTemplatePage = React.lazy(() =>
  import("./DetailTemplatePages").then((module) => ({ default: module.MasterDetailBrowseTemplatePage }))
);
const MasterDetailEditTemplatePage = React.lazy(() =>
  import("./DetailTemplatePages").then((module) => ({ default: module.MasterDetailEditTemplatePage }))
);
const TreeCardBrowseTemplatePage = React.lazy(() =>
  import("./DetailTemplatePages").then((module) => ({ default: module.TreeCardBrowseTemplatePage }))
);
const TreeCardEditTemplatePage = React.lazy(() =>
  import("./DetailTemplatePages").then((module) => ({ default: module.TreeCardEditTemplatePage }))
);

const services = Array.from({ length: 18 }, (_, index) => ({
  id: `${index + 1}`,
  name: `微服务-${index + 1}`,
  code: `svc_${String(index + 1).padStart(2, "0")}`,
  pipelineName: index % 2 === 0 ? "销售订单流水线" : "客户档案流水线",
  pipelineCode: index % 2 === 0 ? "sale-order-flow" : "customer-flow",
  description: index % 3 === 0 ? "用于标准单据列表与详情联动" : "用于企业级业务页面快速搭建"
}));

const selectOptions = [
  { label: "财务一科", value: "1" },
  { label: "财务二科", value: "2" },
  { label: "销售一部", value: "3" }
];

const pageGuideImg = (label: string, fill: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="560" height="280" viewBox="0 0 560 280"><rect width="560" height="280" rx="18" fill="${fill}"/><rect x="42" y="54" width="476" height="34" rx="8" fill="white" opacity=".92"/><rect x="42" y="112" width="210" height="116" rx="10" fill="white" opacity=".78"/><rect x="276" y="112" width="242" height="116" rx="10" fill="white" opacity=".58"/><text x="280" y="154" text-anchor="middle" font-family="Arial" font-size="30" fill="#1f2937">${label}</text></svg>`
  )}`;

function StandardSearchFormDemo() {
  const formRef = useRef(null);

  return (
    <SearchForm
      ref={formRef}
      key="bip-standard-search-form"
      onReset={(values: unknown) => console.log("SearchForm onReset", values)}
      onSearch={(values: unknown, errors: unknown, formIns: unknown) =>
        console.log("SearchForm onSearch", values, errors, formIns)
      }
      submitter={{
        spaceProps: { size: "small" },
        submitButtonProps: { type: "default" },
        render(_props: unknown, dom: React.ReactNode[]) {
          return [
            ...dom,
            <Button key="custom-1">自定义1</Button>,
            <Button key="custom-2">自定义2</Button>
          ];
        }
      }}
    >
      <SearchForm.Item inputType="input" label="输入框" name="submitter_input" />
      <SearchForm.Item inputType="number" label="数字框" name="submitter_number" />
      <SearchForm.Item inputType="select" label="下拉框" name="submitter_select" options={selectOptions} />
      <SearchForm.Item inputType="date" label="日期选择" name="submitter_date" />
    </SearchForm>
  );
}

function StandardDataFormDemo() {
  const formRef = useRef(null);

  return (
    <DataForm
      ref={formRef}
      key="bip-standard-data-form"
      formLayout={1}
      onValuesChange={(props: unknown, changed: unknown) => console.log("DataForm onValuesChange", props, changed)}
      onFieldsChange={(props: unknown, changed: unknown) => console.log("DataForm onFieldsChange", props, changed)}
    >
      <DataForm.Item inputType="input" label="输入框" name="input" />
      <DataForm.Item inputType="number" label="数字框" name="number" />
      <DataForm.Item
        inputType="inputNumberGroup"
        label="数字框组"
        name="numbergroup"
        placeholder={["请输入最小值", "请输入最大值"]}
        required
        rules={[{ min: 100, max: 200 }]}
      />
      <DataForm.Item inputType="textarea" label="文本域" name="textarea" />
      <DataForm.Item inputType="search" label="搜索框" name="search" />
      <DataForm.Item inputType="select" label="下拉框" name="select" options={selectOptions} />
      <DataForm.Item inputType="password" label="密码框" name="password" />
      <DataForm.Item inputType="date" label="日期选择" name="date" />
      <DataForm.Item inputType="time" label="时间选择" name="time" />
      <DataForm.Item inputType="rangepicker" label="日期范围" name="range" />
      <DataForm.Item inputType="switch" label="开关" name="switch" />
      <DataForm.Item
        inputType="radiogroup"
        label="单选框组"
        name="radio"
        options={[
          { label: "选项1", value: "1" },
          { label: "选项2", value: "2" },
          { label: "选项3", value: "3" }
        ]}
      />
    </DataForm>
  );
}

function StandardDataTableDemo() {
  const data = useMemo(() => services, []);

  return (
    <div className="runtime-table-height">
      <DataTable
        showModeSwitch
        renderToolBar={() => (
          <div className="runtime-table-toolbar">
            <Space>
              <Button type="primary">新增</Button>
            </Space>
          </div>
        )}
        data={data}
        rowKey="id"
        borderd
        sort={{
          mode: "single",
          backSource: false,
          sortFun: (sortCol: unknown, nextData: unknown, oldData: unknown) =>
            console.log("DataTable sort", sortCol, nextData, oldData)
        }}
        pagination
        itemType="horizontal"
        operationTypeProps={{ maxCount: 1 }}
        rowActiveKeys
        operationClick={(record: unknown, event: unknown, e: unknown, index: number) =>
          console.log("DataTable operationClick", record, event, e, index)
        }
        onRowClick={(record: unknown, index: number, e: unknown) =>
          console.log("DataTable onRowClick", record, index, e)
        }
      >
        <DataTable.Column dataIndex="name" title="微服务名称" cardTitle="微服务名称" cardIndex={1} sorter="string" />
        <DataTable.Column dataIndex="code" title="微服务编码" cardTitle="微服务编码" cardIndex={3} sorter="string" />
        <DataTable.Column dataIndex="pipelineName" title="流水线名称" cardTitle="流水线名称" cardIndex={4} />
        <DataTable.Column dataIndex="pipelineCode" title="流水线编码" cardTitle="流水线编码" cardIndex={5} />
        <DataTable.Column dataIndex="description" title="描述" cardTitle="描述" cardIndex={6} />
      </DataTable>
    </div>
  );
}

function StandardPageGuideDemo() {
  const [show, setShow] = useState(false);
  const [dir, setDir] = useState("ltr");
  const data = {
    title: "审批意见升级了",
    guideList: [
      { desc: "新增附言、附件等能力，审批意见更完整。", img: pageGuideImg("PageGuide 1", "#dbeafe") },
      { desc: "支持业务场景差异化说明。", img: pageGuideImg("PageGuide 2", "#dcfce7") },
      { desc: "引导内容可按轮播图方式展示。", img: pageGuideImg("PageGuide 3", "#fee2e2") }
    ]
  };

  return (
    <>
      <Space className="runtime-inline-tools">
        布局方向：
        <Radio.Group value={dir} onChange={(value: string) => setDir(value)}>
          <Radio value="ltr" inverse>
            LTR
          </Radio>
          <Radio value="rtl" inverse>
            RTL
          </Radio>
        </Radio.Group>
      </Space>
      <ConfigProvider dir={dir}>
        <div className="runtime-guide-stage">
          <Button onClick={() => setShow(true)} type="primary">
            查看引导
          </Button>
          <PageGuide data={data} show={show} callBack={() => setShow(false)} gapTime={2} />
        </div>
      </ConfigProvider>
    </>
  );
}

function StandardStepGuideDemo() {
  const [show, setShow] = useState(false);
  const data = [
    { el: ".guide1", title: "工作汇报升级了", content: "您可以点击这里进入写汇报页面。" },
    { el: ".guide2", title: "快捷操作", content: "高频动作保持在页面右上角。" },
    { el: ".guide3", title: "表格设置", content: "列设置、密度、视图切换可集中管理。" },
    { el: ".guide4", title: "业务助手", content: "详情页右侧可承载协作、审核与智能提示。" }
  ];

  return (
    <div className="runtime-step-stage">
      <Button onClick={() => setShow(true)} type="primary">
        查看引导
      </Button>
      <div className="guide-target guide1">新建</div>
      <div className="guide-target guide2">工具栏</div>
      <div className="guide-target guide3">表格</div>
      <div className="guide-target guide4">助手</div>
      <StepGuide data={data} show={show} callBack={() => setShow(false)} />
    </div>
  );
}

const demos = [
  { id: "search-form", title: "SearchForm 查询表单", component: <StandardSearchFormDemo /> },
  { id: "data-form", title: "DataForm 数据表单", component: <StandardDataFormDemo /> },
  { id: "data-table", title: "DataTable 数据表格", component: <StandardDataTableDemo /> },
  { id: "page-guide", title: "PageGuide 页面引导", component: <StandardPageGuideDemo /> },
  { id: "step-guide", title: "StepGuide 步骤引导", component: <StandardStepGuideDemo /> }
];

class PreviewBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return <div className="runtime-fallback">组件运行失败，已降级为静态说明。</div>;
    }
    return this.props.children;
  }
}

function ComponentLibraryRuntime() {
  return (
    <PreviewBoundary>
      <ProConfigProvider size="md" locale={zhCNRuntimeLocale}>
        <ReferenceComponentGallery />
      </ProConfigProvider>
    </PreviewBoundary>
  );
}

function StandardRuntimeApp() {
  const [activeId, setActiveId] = useState(demos[0].id);
  const activeDemo = demos.find((item) => item.id === activeId) || demos[0];

  return (
    <ProConfigProvider size="md" locale={zhCNRuntimeLocale}>
      <div className="runtime-app">
        <div className="runtime-tabs" role="tablist" aria-label="标准组件真实运行态">
          {demos.map((demo) => (
            <button
              key={demo.id}
              className={demo.id === activeId ? "active" : ""}
              onClick={() => setActiveId(demo.id)}
              role="tab"
              aria-selected={demo.id === activeId}
            >
              {demo.title}
            </button>
          ))}
        </div>
        <div className="runtime-panel">
          <div className="runtime-panel-head">
            <h3>{activeDemo.title}</h3>
            <span>真实 React 组件</span>
          </div>
          <div className="runtime-panel-body">{activeDemo.component}</div>
        </div>
      </div>
    </ProConfigProvider>
  );
}

const mountNode = document.querySelector("#standardReactRuntime");
const componentBoardNode = document.querySelector("#componentBoard");
const templateStandardListNode = document.querySelector("#templateStandardListPreview");
const templateTreeListNode = document.querySelector("#templateTreeListPreview");
const templateLeftTableRightCardNode = document.querySelector("#templateLeftTableRightCardPreview");
const templateJobWorkbenchNode = document.querySelector("#templateJobWorkbenchPreview");
const templateJobWorkbenchFullWidthNode = document.querySelector("#templateJobWorkbenchFullWidthPreview");
const templateJobWorkbenchAnalysisNode = document.querySelector("#templateJobWorkbenchAnalysisPreview");
const templateJobWorkbenchReconciliationNode = document.querySelector("#templateJobWorkbenchReconciliationPreview");
const templateMasterDetailBrowseNode = document.querySelector("#templateMasterDetailBrowsePreview");
const templateMasterDetailEditNode = document.querySelector("#templateMasterDetailEditPreview");
const templateFlowDetailNode = document.querySelector("#templateFlowDetailPreview");
const templateTreeCardEditNode = document.querySelector("#templateTreeCardEditPreview");
const templateTreeCardBrowseNode = document.querySelector("#templateTreeCardBrowsePreview");

type RuntimeMount = {
  hashes: string[];
  node: Element | null;
  render: () => React.ReactNode;
  readyAttribute?: [string, string];
};

const runtimeMounts: RuntimeMount[] = [
  { hashes: ["components", "components-basic", "components-advanced"], node: componentBoardNode, render: () => <ComponentLibraryRuntime />, readyAttribute: ["data-component-runtime", "react-ready"] },
  { hashes: ["standard-runtime"], node: mountNode, render: () => <StandardRuntimeApp /> },
  { hashes: ["template-standard-list"], node: templateStandardListNode, render: () => <StandardListTemplatePage /> },
  { hashes: ["template-tree-list"], node: templateTreeListNode, render: () => <TreeListTemplatePage /> },
  { hashes: ["template-left-table-right-card"], node: templateLeftTableRightCardNode, render: () => <LeftTableRightCardTemplatePage /> },
  { hashes: ["template-job-workbench"], node: templateJobWorkbenchNode, render: () => <JobWorkbenchTemplatePage /> },
  { hashes: ["template-job-workbench-full-width"], node: templateJobWorkbenchFullWidthNode, render: () => <JobWorkbenchFullWidthTemplatePage /> },
  { hashes: ["template-job-workbench-analysis"], node: templateJobWorkbenchAnalysisNode, render: () => <JobWorkbenchAnalysisTemplatePage /> },
  {
    hashes: ["template-job-workbench-reconciliation"],
    node: templateJobWorkbenchReconciliationNode,
    render: () => <JobWorkbenchReconciliationTemplatePage />
  },
  { hashes: ["template-master-detail-browse"], node: templateMasterDetailBrowseNode, render: () => <MasterDetailBrowseTemplatePage /> },
  { hashes: ["template-master-detail-edit"], node: templateMasterDetailEditNode, render: () => <MasterDetailEditTemplatePage /> },
  { hashes: ["template-flow-detail"], node: templateFlowDetailNode, render: () => <FlowDetailTemplatePage /> },
  { hashes: ["template-tree-card-edit"], node: templateTreeCardEditNode, render: () => <TreeCardEditTemplatePage /> },
  { hashes: ["template-tree-card-browse"], node: templateTreeCardBrowseNode, render: () => <TreeCardBrowseTemplatePage /> },
];

const mountedRuntimeNodes = new WeakSet<Element>();

function mountCurrentRuntime() {
  const hash = window.location.hash.slice(1);
  const runtime = runtimeMounts.find((entry) => entry.hashes.includes(hash));
  if (!runtime?.node || mountedRuntimeNodes.has(runtime.node)) return;
  runtime.readyAttribute
    ? runtime.node.setAttribute(...runtime.readyAttribute)
    : runtime.node.setAttribute("data-source-runtime", "react-components");
  createRoot(runtime.node).render(
    <React.StrictMode>
      <React.Suspense fallback={<div className="runtime-loading">正在加载真实组件运行态...</div>}>
        {runtime.render()}
      </React.Suspense>
    </React.StrictMode>
  );
  mountedRuntimeNodes.add(runtime.node);
}

mountCurrentRuntime();
window.addEventListener("hashchange", mountCurrentRuntime);
