# 静态页型契约

当前契约见 `../INSTANCE-CONTRACT.md`，当前结构真源见 `shell-baseline.json`。

- 页面由构建器在生成期成形，模板中的 slot 不能直接交付。
- 原生业务脚本负责操作后的状态与 DOM 更新；惰性 template 初值不等于运行时组件 schema。
- 交付 manifest 决定需要检查的页面，不再无条件要求三个固定文件名。
- 工作台根为 standard-workbench-page，列表/详情保留原版 tma-app 和既有壳层；不得用 block 补丁代替真实全局样式。
- L10 仅检查静态结构与行为引用，像素必须由独立成对截图验收。

旧版本引用 temp/ref-run/dist 并报告 0.33% / 0.00% / 0.19% 的临时结果，不是本次验收基线，也不能证明对用户指定的完整旧包达到零差异。
