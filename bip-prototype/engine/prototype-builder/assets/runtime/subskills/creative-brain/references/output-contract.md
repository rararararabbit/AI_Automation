# 输出契约

creative-brain 输入 2-5 个关键词，输出结构化视觉方向建议。

## 输出六段

```
🎯 方向判定
🎨 配色（pattern / style）
🔤 字体
📐 间距与密度
🖼 图表与图标
⚠️ anti-patterns（明确不要做什么）
```

## 落地约束

方向建议最终要落到 **BIP 标准令牌**（红 / 蓝主题），不硬编码泛化配色。

| 输出项 | 落到哪里 |
|---|---|
| 主色 | `bip-tailwind/tokens.json` 的 brand 令牌 |
| 字阶 | tokens 的 fontSize / lineHeight |
| 间距 | tokens 的 spacing |
| 密度 | compact / default / loose |

## 与相邻 Skill

| 需求 | Skill |
|---|---|
| 通用产品视觉方向 | creative-brain（本 Skill） |
| 开发者工具视觉 | `creative-brain-vscode` |
| 找证据支撑方向 | `design-research-operator` |
| 落到 BIP 令牌 | `prototype-builder`（本包运行时） |
