# visual-intelligence（可选公共能力制品）

产品无关的视觉基线**校验**：它读一个页面或一个交付目录的字节，回答四个能被核对的问题——
一对声明出来的前景／背景颜色差多少、页面里的标题层级是否可跳转、图片有没有替代文字、
文本控件与链接有没有可编程名称。判定门槛只来自随包的 `data/contrast-baseline.json`
（WCAG 2.2 公布数值，逐条带条款号）。

```
python3 scripts/visuals.py --contrast '#777777' '#ffffff' --json
python3 scripts/visuals.py --check <file.html|交付目录> [--json]
python3 scripts/visuals.py --baseline <palette.json> --json
```

退出码是结论的一部分：`0` 没有 FAIL，`1` 有 FAIL（结论本身），`2` 是拒绝（输入不存在、
目录里没有可解析页面、随包基线表丢失、颜色值无法静态解析）。拒绝永远不给空结果——
空结果会被读成「查过了，没有问题」。

它不做什么，和它做什么同等重要：

- 不渲染、不测像素。层叠之后真正落到屏幕上的前景／背景合成、布局、换行、动效都测不到；
  以 CSS 变量或继承而来的颜色按「未判定」列出，不猜。
- 不带任何产品知识。品牌色、令牌表、模板名、页型与组件名都属于各自 Pack，因此这里的
  FAIL 只说「这页字节与公开门槛的关系」，不说「这页符合某产品规范」。归属见
  `data/data-boundary.json`。
- 不替代 runtime 层门禁。浏览器没跑，交互与视觉还原就仍是 `NOT_RUN`，本能力的结论不能
  被写成浏览器结论。

依赖：只有 `python3` 标准库（`argparse/json/re/html.parser/pathlib`）。不装 pip 包，不联网，
不读凭据。许可与来源逐条见 `references/third-party.json`。
