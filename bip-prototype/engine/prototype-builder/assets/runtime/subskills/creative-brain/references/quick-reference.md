# Quick Reference — creative-brain

## 1. 最常用调用

```bash
# 标准 BIP 设计系统方向
python3 "<skill_root>/design-intelligence/scripts/search.py" \
  "<关键词>" --design-system -p "<project>"

# 限定领域
python3 "<skill_root>/design-intelligence/scripts/search.py" \
  "<关键词>" --domain color
python3 "<skill_root>/design-intelligence/scripts/search.py" \
  "<关键词>" --domain typography
python3 "<skill_root>/design-intelligence/scripts/search.py" \
  "<关键词>" --domain chart
python3 "<skill_root>/design-intelligence/scripts/search.py" \
  "<关键词>" --domain ux

# 限定技术栈
python3 "<skill_root>/design-intelligence/scripts/search.py" \
  "<关键词>" --stack react
```

## 2. 关键词建议（按业务场景）

| 场景 | 推荐关键词 |
|---|---|
| 供应商管理 | `供应商 B2B 企业 沉稳 蓝色` |
| 订单/合同 | `订单 合同 单据 严谨 红蓝` |
| 财务/费控 | `财务 报表 数字 绿色 清晰` |
| 工作台 | `工作台 仪表盘 数据 高效 蓝` |
| 移动端 | `mobile iOS Android 轻量 现代` |

## 3. 输出解读

**Pattern**：推荐使用的 UI 模式（卡片/列表/弹窗/抽屉…）
**Style**：整体风格描述（扁平/拟物/玻璃/插画…）
**Colors**：主色 + 辅色 + 中性色 hex
**Typography**：标题/正文字体方案（含 weight、line-height）
**Anti-patterns**：必须避免的反模式（如"不要用渐变光效"）

## 4. 与下游工具衔接

视觉方向建议落地到 BIP 页面时：
- 颜色 → 用 `tokens.json` 的主题色覆盖（红/蓝），不要硬编码 hex
- 字体 → 用 `tokens.css` 内嵌字体，不要用远程字体
- 间距/圆角/阴影 → 用 BIP 工具类（`p-4`、`rounded-lg`、`shadow-md`…）

## 5. 常见错误

- ❌ 把搜到的颜色 hex 直接写到 HTML 内联样式
- ❌ 用远程 Google Fonts（违反离线约束）
- ❌ 给交付包添加 CDN 字体加载脚本
- ❌ 视觉方向出来后跳过 `prototype-builder` 运行时直接硬编码
