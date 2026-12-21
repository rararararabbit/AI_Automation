# PC 平面提示（InlineAlert）

仅在原始需求明确要求页面/表单/标准业务弹窗内的平面提示、内嵌提示、提示条、提示横幅，或持续显示的信息时使用。普通“保存后提示成功”属于操作反馈 Message，不得自创页面横幅。提示占所属内容容器顶部，不生成列表标题区或额外卡片。先完成用途/外壳门禁，不能用提示需求代替用户确认。

## 公开声明

查看 catalog 的 inlineAlerts 能力。page.inlineAlerts 和 page.businessDialogs[].inlineAlerts 使用同一 shape：

~~~json
{
  "key": "guide",
  "type": "info",
  "text": "请核对费用所属期间",
  "sourceQuote": "页面顶部显示常规提示条：请核对费用所属期间"
}
~~~

这里只是 shape 示例，不能把示例文案当业务来源。key 是安全唯一标识；type 只允许 info、warning、error、success。text 必须是原文 sourceQuote 中的连续文字，sourceQuote 必须逐字存在于本次原始需求。info 用于帮助、指南和辅助信息；warning 提醒风险；error 表达错误或失败；success 表达成功。明确指定的类型不能替换。缺少内容/类型含糊时保留疑点并询问，不根据截图臆造业务内容。

设计指南 §4.4 的默认是不可关闭：省略 closable 或传 false。只有原文明示“可关闭/带关闭按钮”等才传 true。renderer 显式落实默认，不采用底层库 closable:true 的实现默认。Alert 持续显示，不自动消失；关闭仅移除当前提示并让后续内容上移，不保存业务记录、不改变字段/父状态。动态条件、链接、折叠、行动按钮暂未声明支持；有此需求应明确标为未实现/待澄清，不能直接渲染常驻条来冒充条件行为。

## 构建与验收

保留 inlineAlerts 在计划、实体页面编译、正式 instance 与浏览器契约中，由统一 Tailwind 组件层及同源 renderer 输出。标准 businessDialogs 内传结构化 inlineAlerts，禁止手写 HTML、bodyHtml、样式或替换 dialog 壳。四态使用已核实的官方 iconfont，warning/error 复用同一官方警示图标，颜色区分；关闭使用同源 close。无边框、无圆角、无阴影。主文案 14px/20px，图标18px，容器 12px 0 12px 8px；不得套成浮层 Message 或卡片。

审查控制键为 alert:<page>.<key> 或 alert:<page>.<dialog>.<key>。逐条核对来源、容器、类型、文案、关闭权限；不自动签署来源审查。正常 source SHA 与完整阅读规则照常保留。

运行公开 browser 验收 interaction/full；每项必须有 sequence-inline-alert：实际 DOM 的文案/四态配色/官方 glyph、无边框阴影、持续显示超过 Message 的自动消失窗口、关闭按钮缺省/明示行为，以及关闭前后表单与记录存储不变。声明未实际测试会产生 INLINE_ALERT_NOT_VERIFIED，不能把其他动作 PASS 当本项覆盖。静态 HTML 验收会追加独立 inline-alert probe；未打开的页面明确 NOT_COVERED，不宣称全绿。独立浏览器结果不代表原生宿主 T1。

## 规范来源

本轮实际读取的官方设计指南：
https://yondesign.yonyoucloud.com/website/#/detail/component/wui-alert/design

实际页面引用的官方 tinper-next CSS/主题 token/JS 映射已核对。设计指南默认不可关闭优先于底层实现的可关闭默认。本能力不发明业务动作或扩展状态机。
