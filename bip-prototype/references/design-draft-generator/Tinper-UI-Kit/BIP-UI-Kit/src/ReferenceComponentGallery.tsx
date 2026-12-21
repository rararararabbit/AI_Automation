import React, { useMemo, useState } from "react";
import {
  Affix,
  Alert,
  Anchor,
  AutoComplete,
  Avatar,
  BackTop,
  Badge,
  Breadcrumb,
  Button,
  Calendar,
  Card,
  Carousel,
  Cascader,
  Checkbox,
  Collapse,
  ColorPicker,
  ConfigProvider,
  DatePicker,
  Divider,
  Drawer,
  Dropdown,
  Empty,
  Form,
  Icon,
  Image,
  Input,
  InputNumber,
  Layout,
  List,
  Menu,
  Message,
  Modal,
  Notification,
  Pagination,
  Popconfirm,
  Popover,
  Progress,
  Radio,
  Rate,
  Select,
  Skeleton,
  Slider,
  Space,
  Spin,
  Steps,
  Switch,
  Table,
  Tabs,
  Tag,
  Timeline,
  TimePicker,
  Tooltip,
  Transfer,
  Tree,
  TreeSelect,
  Typography,
  Upload
} from "@tinper/next-ui";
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
import { referenceComponents, type ReferenceComponent } from "./referenceComponentRegistry";
import "./standard-runtime.css";

const sampleRows = [
  { id: "1", name: "客户档案", code: "CUST-001", status: "已生效" },
  { id: "2", name: "销售订单", code: "SO-20260522", status: "审批中" }
];

const treeData = [
  {
    title: "销售管理",
    key: "sale",
    children: [
      { title: "销售订单", key: "sale-order" },
      { title: "销售发票", key: "sale-invoice" }
    ]
  }
];

const transferData = Array.from({ length: 5 }, (_, index) => ({
  key: String(index),
  title: `字段 ${index + 1}`,
  description: "可选字段"
}));

class ReferencePreviewBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return <ReferenceFallback reason="运行态预览失败，源码索引仍可查看" />;
    }
    return this.props.children;
  }
}

function ReferenceFallback({ reason = "已收录源码文档，当前包未导出同名运行态" }: { reason?: string }) {
  return <div className="reference-preview-fallback">{reason}</div>;
}

function ReferencePreview({ item }: { item: ReferenceComponent }) {
  return <>{renderReferencePreview(item)}</>;
}

function MiniPageGuide() {
  const [show, setShow] = useState(false);
  return (
    <div className="reference-mini-stage">
      <Button type="primary" onClick={() => setShow(true)}>
        查看引导
      </Button>
      <PageGuide
        show={show}
        callBack={() => setShow(false)}
        data={{ title: "能力升级", guideList: [{ desc: "按页面步骤引导用户完成配置。" }] }}
      />
    </div>
  );
}

function MiniStepGuide() {
  const [show, setShow] = useState(false);
  return (
    <div className="reference-mini-stage">
      <Button type="primary" onClick={() => setShow(true)}>
        查看步骤
      </Button>
      <span className="reference-guide-dot reference-guide-one">1</span>
      <span className="reference-guide-dot reference-guide-two">2</span>
      <StepGuide
        show={show}
        callBack={() => setShow(false)}
        data={[
          { el: ".reference-guide-one", title: "第一步", content: "确认业务对象。" },
          { el: ".reference-guide-two", title: "第二步", content: "完成字段配置。" }
        ]}
      />
    </div>
  );
}

function MiniModal() {
  const [visible, setVisible] = useState(false);

  return (
    <>
      <Button onClick={() => setVisible(true)}>打开模态框</Button>
      <Modal
        title="确认提交"
        visible={visible}
        width={420}
        centered="once"
        onOk={() => setVisible(false)}
        onCancel={() => setVisible(false)}
      >
        <p>提交后进入审批流程。</p>
      </Modal>
    </>
  );
}

function MiniDrawer() {
  const [show, setShow] = useState(false);
  if (!Drawer) return <ReferenceFallback />;

  return (
    <>
      <Button onClick={() => setShow(true)}>打开抽屉</Button>
      <Drawer
        visible={show}
        title="供应商信息"
        placement="right"
        width={360}
        closable
        onClose={() => setShow(false)}
      >
        <div className="reference-drawer-content">
          <p>供应商：浙江云采供应链有限公司</p>
          <p>状态：已生效</p>
          <Button type="primary" onClick={() => setShow(false)}>
            确定
          </Button>
        </div>
      </Drawer>
    </>
  );
}

function MiniDropdown() {
  if (!Dropdown || !Menu) return <ReferenceFallback />;
  const Item = Menu.Item;
  const menu = (
    <Menu>
      {Item ? <Item key="copy">复制新增</Item> : null}
      {Item ? <Item key="import">导入</Item> : null}
      {Item ? <Item key="batch">批量维护</Item> : null}
    </Menu>
  );

  return (
    <Dropdown.Button overlay={menu} type="primary" trigger={["click"]} triggerType="icon">
      新增
    </Dropdown.Button>
  );
}

function MiniCollapse() {
  if (!Collapse?.Panel) return <ReferenceFallback />;
  const Panel = Collapse.Panel;

  return (
    <Collapse defaultActiveKey={["base"]} ghost={false}>
      <Panel header="基本信息" key="base" showArrow>
        供应商、采购组织、业务日期
      </Panel>
      <Panel header="更多信息" key="more" showArrow>
        附件、备注、审批信息
      </Panel>
    </Collapse>
  );
}

function MiniDivider() {
  if (Divider) return <Divider>基本信息</Divider>;
  return (
    <div className="preview-divider-real">
      <span>基本信息</span>
      <i />
      <span>明细信息</span>
    </div>
  );
}

function MiniBackTop() {
  const [target, setTarget] = useState<HTMLDivElement | null>(null);

  if (!BackTop) return <ReferenceFallback />;
  return (
    <div className="reference-backtop-stage" ref={setTarget}>
      <div className="reference-backtop-content">
        <span>页面内容</span>
        <span>继续向下滚动</span>
        <span>底部区域</span>
      </div>
      <BackTop target={() => target || window} visibilityHeight={1} character="↑" />
    </div>
  );
}

function MiniMessage() {
  return (
    <Button
      onClick={() =>
        Message?.success?.({
          content: "保存成功",
          duration: 1.5,
          showIcon: true
        })
      }
    >
      保存成功
    </Button>
  );
}

function MiniPagination() {
  const [current, setCurrent] = useState(1);
  return (
    <Pagination
      current={current}
      total={100}
      pageSize={10}
      maxButtons={5}
      noBorder={false}
      showQuickJumper={false}
      onChange={(next: number) => setCurrent(next)}
    />
  );
}

function MiniRadio() {
  const [value, setValue] = useState("yes");
  return (
    <Radio.Group value={value} onChange={(next: string) => setValue(next)}>
      <Radio value="yes">是</Radio>
      <Radio value="no">否</Radio>
      <Radio value="unknown" disabled>
        待定
      </Radio>
    </Radio.Group>
  );
}

function MiniSteps() {
  const [current, setCurrent] = useState(1);
  if (!Steps?.Step) return <ReferenceFallback />;
  const Step = Steps.Step;
  return (
    <Steps current={current} onChange={(next: number) => setCurrent(next)}>
      <Step title="已完成" description="提交" />
      <Step title="进行中" description="审批" />
      <Step title="未开始" description="归档" />
    </Steps>
  );
}

function renderReferencePreview(item: ReferenceComponent) {
  const Option = Select?.Option;
  const TabPane = Tabs?.TabPane;
  const Panel = Collapse?.Panel;
  const Step = Steps?.Step;
  const TimelineItem = Timeline?.Item;
  const BreadcrumbItem = Breadcrumb?.Item;
  const MenuItem = Menu?.Item;
  const TypographyTitle = Typography?.Title;
  const TypographyText = Typography?.Text;

  switch (item.id) {
    case "DataForm":
      return (
        <DataForm formLayout={1}>
          <DataForm.Item inputType="input" label="客户名称" name="customer" initialValue="云领集团" />
          <DataForm.Item inputType="select" label="状态" name="status" options={[{ label: "已生效", value: "ok" }]} />
        </DataForm>
      );
    case "SearchForm":
      return (
        <SearchForm collapsedNumber={2} submitter={{ submitButtonProps: { type: "primary" } }}>
          <SearchForm.Item inputType="input" label="单据编号" name="billNo" />
          <SearchForm.Item inputType="date" label="业务日期" name="date" />
        </SearchForm>
      );
    case "DataTable":
      return (
        <DataTable data={sampleRows} rowKey="id" borderd pagination={false}>
          <DataTable.Column dataIndex="name" title="名称" />
          <DataTable.Column dataIndex="status" title="状态" />
        </DataTable>
      );
    case "EditTable":
      return EditTable ? (
        <EditTable data={sampleRows} rowKey="id" columns={[{ title: "字段", dataIndex: "name" }, { title: "编码", dataIndex: "code" }]} />
      ) : (
        <ReferenceFallback />
      );
    case "RefTable":
      return RefTable ? <RefTable fieldid="reference-ref-table" /> : <ReferenceFallback />;
    case "InputSelect":
      return InputSelect ? (
        <InputSelect
          value="1"
          dataSource={sampleRows}
          rowKey="id"
          labelKey="name"
          columns={[
            { title: "名称", dataIndex: "name" },
            { title: "编码", dataIndex: "code" }
          ]}
          placeholder="请选择"
        />
      ) : (
        <ReferenceFallback />
      );
    case "GroupCascader":
      return GroupCascader ? <GroupCascader /> : <ReferenceFallback />;
    case "PageGuide":
      return <MiniPageGuide />;
    case "StepGuide":
      return <MiniStepGuide />;
    case "ProConfigProvider":
    case "wui-provider":
      return (
        <ConfigProvider>
          <Space>
            <Button type="primary">主要操作</Button>
            <Tag>zh_CN</Tag>
          </Space>
        </ConfigProvider>
      );
    case "Email":
      return <Input defaultValue="user@yonyou.com" />;
    case "Mobile":
      return <Input defaultValue="13800000000" />;
    case "Phone":
      return <Input defaultValue="010-88886666" />;
    case "Identity":
      return <Input defaultValue="110101199001011234" />;
    case "InputMultilang":
      return <Input defaultValue="客户名称 / Customer Name" />;
    case "Editor":
      return <div className="reference-rich-preview">富文本编辑区域</div>;
    case "LeftMenu":
    case "wui-menu":
      return Menu ? (
        <Menu mode="inline" defaultSelectedKeys={["order"]}>
          {MenuItem ? <MenuItem key="order">销售订单</MenuItem> : null}
          {MenuItem ? <MenuItem key="invoice">销售发票</MenuItem> : null}
        </Menu>
      ) : (
        <ReferenceFallback />
      );
    case "Link":
      return <Button type="link">查看单据详情</Button>;
    case "TableTransfer":
    case "wui-transfer":
      return Transfer ? <Transfer dataSource={transferData} targetKeys={["1"]} render={(row: any) => row.title} /> : <ReferenceFallback />;
    case "wui-affix":
      return Affix ? (
        <Affix offsetTop={0}>
          <Button>固定操作</Button>
        </Affix>
      ) : (
        <Button>固定操作</Button>
      );
    case "wui-alert":
      return Alert ? <Alert message="审批已提交" type="success" /> : <Tag color="green">审批已提交</Tag>;
    case "wui-anchor":
      return Anchor ? <Anchor affix={false} items={[{ key: "base", href: "#overview", title: "基础信息" }]} /> : <Button type="link">基础信息</Button>;
    case "wui-autocomplete":
      return AutoComplete ? <AutoComplete dataSource={["客户档案", "客户分类"]} placeholder="请输入" /> : <Input placeholder="请输入" />;
    case "wui-avatar":
      return Avatar ? <Avatar>王</Avatar> : <span className="reference-avatar">王</span>;
    case "wui-backtop":
      return <MiniBackTop />;
    case "wui-badge":
      return Badge ? (
        <Badge count={8}>
          <Button>待办</Button>
        </Badge>
      ) : (
        <Tag color="red">8</Tag>
      );
    case "wui-breadcrumb":
      return Breadcrumb ? (
        <Breadcrumb>
          {BreadcrumbItem ? <BreadcrumbItem>销售管理</BreadcrumbItem> : null}
          {BreadcrumbItem ? <BreadcrumbItem>销售订单</BreadcrumbItem> : null}
        </Breadcrumb>
      ) : (
        <span>销售管理 / 销售订单</span>
      );
    case "wui-button":
      return (
        <Space>
          <Button type="primary">新增</Button>
          <Button>取消</Button>
        </Space>
      );
    case "wui-button-group":
      return Button?.Group ? (
        <Button.Group>
          <Button>左</Button>
          <Button>右</Button>
        </Button.Group>
      ) : (
        <Space>
          <Button>左</Button>
          <Button>右</Button>
        </Space>
      );
    case "wui-calendar":
      return Calendar ? <Calendar fullscreen={false} /> : <DatePicker />;
    case "wui-card":
      return Card ? <Card title="单据信息">客户、金额、状态</Card> : <div className="reference-card-preview">单据信息</div>;
    case "wui-carousel":
      return Carousel ? (
        <Carousel autoplay={false} arrows>
          <div className="reference-slide">流程 1</div>
          <div className="reference-slide">流程 2</div>
          <div className="reference-slide">流程 3</div>
        </Carousel>
      ) : (
        <ReferenceFallback />
      );
    case "wui-cascader":
      return Cascader ? <Cascader options={[{ value: "sale", label: "销售", children: [{ value: "order", label: "订单" }] }]} /> : <Input />;
    case "wui-checkbox":
      return (
        <Checkbox.Group defaultValue={["a"]}>
          <Checkbox value="a">启用</Checkbox>
          <Checkbox value="b">必填</Checkbox>
        </Checkbox.Group>
      );
    case "wui-clipboard":
      return (
        <Space>
          <Input value="SO20260522001" readOnly />
          <Button>复制</Button>
        </Space>
      );
    case "wui-collapse":
      return <MiniCollapse />;
    case "wui-colorpicker":
      return ColorPicker ? <ColorPicker defaultValue="#e60012" /> : <Tag color="red">#E60012</Tag>;
    case "wui-datepicker":
      return <DatePicker />;
    case "wui-divider":
      return <MiniDivider />;
    case "wui-drawer":
      return <MiniDrawer />;
    case "wui-dropdown":
      return <MiniDropdown />;
    case "wui-empty":
      return <Empty description="暂无数据" />;
    case "wui-error-message":
      return <div className="reference-error-preview">字段校验未通过</div>;
    case "wui-form":
      return Form ? (
        <Form>
          <Form.Item label="客户">
            <Input value="云领集团" />
          </Form.Item>
        </Form>
      ) : (
        <DataForm formLayout={1}><DataForm.Item inputType="input" label="客户" name="customer" /></DataForm>
      );
    case "wui-icon":
    case "wui-svgicon":
      return Icon ? (
        <Space>
          <Icon type="uf-add-c-o" />
          <Icon type="uf-search" />
          <Icon type="uf-setting" />
        </Space>
      ) : (
        <ReferenceFallback />
      );
    case "wui-image":
      return Image ? <Image width={80} src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='80' height='48'%3E%3Crect width='80' height='48' fill='%23f3f4f6'/%3E%3Ctext x='40' y='28' text-anchor='middle' font-size='12'%3EImage%3C/text%3E%3C/svg%3E" /> : <ReferenceFallback />;
    case "wui-input":
      return <Input placeholder="请输入客户名称" />;
    case "wui-input-group":
      return Input?.Group ? (
        <Input.Group compact>
          <Input style={{ width: "55%" }} value="SO" />
          <Input style={{ width: "45%" }} value="001" />
        </Input.Group>
      ) : (
        <Space><Input value="SO" /><Input value="001" /></Space>
      );
    case "wui-input-number":
      return InputNumber ? <InputNumber defaultValue={128000} /> : <Input type="number" value="128000" />;
    case "wui-layout":
      return Layout ? <div className="reference-layout-preview"><span /><span /><span /></div> : <ReferenceFallback />;
    case "wui-list":
      return List ? <List dataSource={sampleRows} renderItem={(row: any) => <List.Item>{row.name}</List.Item>} /> : <ReferenceFallback />;
    case "wui-locale":
      return <Tag>zh_CN / en_US</Tag>;
    case "wui-message":
      return <MiniMessage />;
    case "wui-modal":
      return Modal ? <MiniModal /> : <ReferenceFallback />;
    case "wui-notification":
      return <Button onClick={() => Notification?.success?.({ message: "通知", description: "处理完成" })}>通知</Button>;
    case "wui-pagination":
      return Pagination ? <MiniPagination /> : <ReferenceFallback />;
    case "wui-popconfirm":
      return Popconfirm ? (
        <Popconfirm trigger="click" placement="right" title="提示" content="确认删除这条记录？">
          <Button colors="primary">删除</Button>
        </Popconfirm>
      ) : (
        <Button>删除</Button>
      );
    case "wui-popover":
      return Popover ? (
        <Popover
          trigger="click"
          placement="right"
          title="审批信息"
          content={<div className="reference-popover-content">当前节点：部门负责人审批</div>}
        >
          <Button colors="primary">查看</Button>
        </Popover>
      ) : (
        <Button>查看</Button>
      );
    case "wui-progress":
      return Progress ? <Progress percent={68} /> : <div className="reference-progress"><span style={{ width: "68%" }} /></div>;
    case "wui-radio":
      return <MiniRadio />;
    case "wui-rate":
      return Rate ? <Rate defaultValue={4} /> : <ReferenceFallback />;
    case "wui-select":
      return (
        <Select defaultValue="approved" style={{ width: 160 }}>
          {Option ? <Option value="approved">已审核</Option> : null}
          {Option ? <Option value="draft">待提交</Option> : null}
        </Select>
      );
    case "wui-skeleton":
      return Skeleton ? <Skeleton active paragraph={{ rows: 2 }} /> : <ReferenceFallback />;
    case "wui-slider":
      return Slider ? <Slider defaultValue={40} /> : <ReferenceFallback />;
    case "wui-space":
      return (
        <Space>
          <Button>保存</Button>
          <Button>提交</Button>
        </Space>
      );
    case "wui-spin":
      return (
        <div className="reference-spin-demo">
          <Spin spinning getPopupContainer={() => document.querySelector(".reference-spin-demo")}>
            <div className="reference-spin-box">加载中</div>
          </Spin>
        </div>
      );
    case "wui-steps":
      return <MiniSteps />;
    case "wui-switch":
      return <Switch defaultChecked />;
    case "wui-table":
      return Table?.Column ? (
        <Table data={sampleRows}>
          <Table.Column dataIndex="name" title="名称" />
          <Table.Column dataIndex="status" title="状态" />
        </Table>
      ) : (
        <DataTable data={sampleRows} rowKey="id"><DataTable.Column dataIndex="name" title="名称" /></DataTable>
      );
    case "wui-tabs":
      return Tabs && TabPane ? (
        <Tabs defaultActiveKey="base">
          <TabPane tab="基础信息" key="base" />
          <TabPane tab="明细" key="line" />
        </Tabs>
      ) : (
        <ReferenceFallback />
      );
    case "wui-tag":
      return (
        <Space>
          <Tag color="blue">审批中</Tag>
          <Tag color="green">已审核</Tag>
        </Space>
      );
    case "wui-timeline":
      return Timeline && TimelineItem ? (
        <Timeline>
          <TimelineItem color="green">提交 2026-05-20</TimelineItem>
          <TimelineItem color="info">审核中 2026-05-21</TimelineItem>
          <TimelineItem color="danger">退回修改 2026-05-22</TimelineItem>
        </Timeline>
      ) : (
        <ReferenceFallback />
      );
    case "wui-timepicker":
      return TimePicker ? <TimePicker /> : <Input value="09:30:00" />;
    case "wui-tooltip":
      return Tooltip ? <Tooltip overlay="查看详情"><Button>悬停</Button></Tooltip> : <Button>查看详情</Button>;
    case "wui-tree":
      return Tree ? <Tree treeData={treeData} defaultExpandAll /> : <ReferenceFallback />;
    case "wui-treeselect":
      return TreeSelect ? <TreeSelect treeData={treeData} defaultValue="sale-order" style={{ width: 180 }} /> : <Input value="销售订单" />;
    case "wui-typography":
      return Typography ? (
        <>
          {TypographyTitle ? <TypographyTitle level={5}>单据标题</TypographyTitle> : null}
          {TypographyText ? <TypographyText>辅助说明文本</TypographyText> : null}
        </>
      ) : (
        <ReferenceFallback />
      );
    case "wui-upload":
      return (
        <Upload>
          <Button>上传附件</Button>
        </Upload>
      );
    default:
      return <ReferenceFallback />;
  }
}

export default function ReferenceComponentGallery() {
  const tinperNextComponents = useMemo(
    () => referenceComponents.filter((item) => item.source === "TinperNext"),
    []
  );
  const tinperNextProComponents = useMemo(
    () => referenceComponents.filter((item) => item.source === "TinperNextPro"),
    []
  );
  const totalDemos = useMemo(
    () => referenceComponents.reduce((count, item) => count + item.demoCount, 0),
    []
  );

  const renderSection = (
    id: string,
    eyebrow: string,
    title: string,
    desc: string,
    items: ReferenceComponent[]
  ) => (
    <section id={id} className="component-group runtime-owned">
      <div className="component-group-head">
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h3>{title}</h3>
        </div>
        <span>{items.length} 个组件</span>
      </div>
      <p className="component-group-desc">{desc}</p>
      <div className="component-grid reference-component-grid">
        {items.map((item) => (
          <article className="component-card" key={item.id}>
            <div className="component-card-head">
              <strong>{item.title}</strong>
              <span>{item.source}</span>
            </div>
            <div className="component-preview real-component-preview reference-component-preview">
              <ReferencePreviewBoundary>
                <ReferencePreview item={item} />
              </ReferencePreviewBoundary>
            </div>
            <p>
              源码：<code>references/{item.id}/{item.docFile}</code>
            </p>
            <div className="tag-row">
              <span className="tag">{item.category}</span>
              <span className="tag">{item.demoCount} demos</span>
            </div>
          </article>
        ))}
      </div>
    </section>
  );

  return (
    <>
      <div className="component-summary runtime-owned">
        <article><strong>{tinperNextComponents.length}</strong><span>基础组件</span></article>
        <article><strong>{tinperNextProComponents.length}</strong><span>高级组件</span></article>
        <article><strong>{referenceComponents.length}</strong><span>源码组件</span></article>
        <article><strong>{totalDemos}</strong><span>源码示例</span></article>
      </div>
      {renderSection(
        "components-basic",
        "Basic Components",
        "基础组件",
        "来自 @tinper/next-ui / TinperNext React 源码的全量基础组件。每张卡片直接使用源码导出的组件或同源降级组件渲染，避免静态仿制样式。",
        tinperNextComponents
      )}
      {renderSection(
        "components-advanced",
        "Pro Components",
        "高级组件",
        "来自 tne-tinpernextpro-fe / TinperNextPro React 源码的全量高级组件与业务组件。未导出的组件会显示运行态降级说明，不伪造成真实交互。",
        tinperNextProComponents
      )}
    </>
  );
}
