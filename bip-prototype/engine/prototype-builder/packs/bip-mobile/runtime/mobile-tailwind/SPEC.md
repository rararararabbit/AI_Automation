# 当前目录范围说明

标准移动页型包括 `mobile-workbench`、`mobile-list-card`、`mobile-detail-edit`、`mobile-detail-browse` 和 `mobile-detail-flow-browse`。原实验室列表及详情的历史验收按原输入保留。移动工作台入口、组件和站内路由规则见 [组件合同](references/workbench-components.md)。

# 移动 Tailwind 交付契约

当前输入、输出、字段和动作契约见 `INSTANCE-CONTRACT.md`，使用流程见 `SKILL.md`。本文件是生成与运行边界索引，不保存历史临时截图作为通过基线。

## 层次

1. 需求审查：明确终端、页面和模式，Review 绑定需求内容哈希。
2. 组件与令牌：使用包内映射、组件 API 与预编译 Tailwind 资产。
3. 构建：实例 JSON 仅在构建期读取，生成静态内容、惰性初值和必要关联入口。
4. 行为：delegate / app / records / record-actions 在本地维护状态、校验和 DOM 反馈，不运行框架或组件 schema。
5. 验证：资源与结构、业务结果、像素分别判定，整体不能以其中一项替代其余项。

## 输出

index.html、声明的业务页、preview.html、assets 和带哈希的 delivery-manifest.json 为交付结构。有应用壳时另含 frame.html。未请求页面不得因页型齐全要求强制生成。初始记录身份唯一；保存、复制与删除按原版记录语义执行；存储失败必须可见。

## 原版布局

list-card和detail-edit保留原版实际加载的flex全局壳和页面样式；工作台不在当前生产范围。参考入口必须包括 TinpermPreviewRouter、global.less 和组件样式，不以缺失全局样式的临时页面为标准。当前静态结构检查不能证明几何已经逐像素相同。

## 严格验收

移动视口为 390×844、430×932、375×812，配对环境、DPR 和状态一致。只有完整用例覆盖、业务断言通过且每张截图 RGBA 差异像素数为 0，才允许签核完全一致。无基线、未测、错误尺寸、缺资源或非零差异均不得通过。当前 parityStatus 为 NOT_RUN。

## 参考完整性

用户原始目录是原始基准。状态订阅、路由、组件代理等运行层补丁必须逐项披露；带补丁副本的零差异不能替代未经修补原目录的验收。当前原始同入口36状态：15一致、21不同，双参考稳定。原始完全一致任务保持未完成。
