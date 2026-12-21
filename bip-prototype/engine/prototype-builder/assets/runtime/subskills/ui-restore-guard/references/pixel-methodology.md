# 像素级方法与噪声源

## 参数约定

| 参数 | 值 |
|---|---|
| 视口 | 默认 1280 / 1440 |
| 阈值 | 单通道 RGB 差 > 8 记为差异像素 |
| 判定 | < 0.5% PASS；0.5%-1% NEAR；> 1% FAIL |

## 依赖

- `playwright` + `pillow`
- 自动探测系统 Chrome：`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`

> 若报 `No module named 'playwright'`，脚本会扫描本机并**打印可用解释器完整命令**，直接复制重跑。

## 已知噪声源（不算还原失败）

| 噪声 | 说明 |
|---|---|
| 字体抗锯齿 | macOS vs Linux 渲染差异 |
| SVG 亚像素渲染 | 不同解码器有细微差别 |
| 图片解码器版本 | 同一 PNG 解码结果可能微差 |

## 实测基线

| 用例 | 结果 |
|---|---|
| 同页自比 | 0.00% → PASS |
| 详情页 vs 编辑页 | 51.56% → FAIL |

判定非恒真，可放心用于回归。
