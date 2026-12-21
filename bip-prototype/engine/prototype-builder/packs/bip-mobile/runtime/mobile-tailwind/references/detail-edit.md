# 标准详情编辑页

公共骨架位于 templates/mobile-detail-edit/index.html，样式位于 src/css/detail-edit.css，字段使用现有 mt-form / mt-input / mt-selector / mt-switch / 日期选择器，附件复用 attachments。所有尺寸随公共 rem 缩放，颜色、字号、间距和圆角引用 mui/ynfm Token，无手机宽度专属断点。

示例的采购字段、供应商演示字典和三个明细分组来自 examples/template-lab/instance.json；业务生成仍只渲染实例声明的数据。正式生产图片附件继续走原有 data-production-attachments 与 __bipImages 保存契约。

公共参照由 MobileUI.reference 提供，支持编码/名称搜索、单选、多选，以及按数据集保存的本地收藏和历史。供应商示例包含原页读取到的 40 条记录，旧演示编码保留标签映射。

公共物料选择由 MobileUI.materialPicker 提供，复用搜索、列表、Stepper 与底栏，包含原页首批 20 条物料样例。选中回填后可修改数量、复制、删除明细并随主单本地保存；数量显示四位小数、合计八位。保存新增清空明细并退出旧记录编辑上下文；样例数字编号递增，正式生产编号策略不受此演示配置影响。

采购明细“更多”使用公共 mt-popup 与 ActionSheet 样式，底部显示“存量查询、最新价查询、价表查询、删除”，无取消项，点击蒙层或菜单项可收起；按用户要求仅复刻展开效果，菜单项通过 collection-menu-action 事件交付业务适配层，不实现查询或删除业务功能。高级参照设置、分类、批改、批量选择和取价继续通过 reference-* / material-* / collection-* DOM 事件交付业务适配层，预览明确提示未接入，不调用采购服务。来源及测量见 detail-edit-source.json。
