# 离线运行时准备（本包不内置远程安装）

技能包声明离线可用，因此**任何脚本都不会自行下载或执行远程代码**。需要第三方运行时
的能力在缺少依赖时返回显式 `DISABLED`，而不是静默失败，也不是自动安装。

## 通用做法

在**可访问软件源**的机器上把依赖打成离线包，拷入目标环境后再安装：

```sh
python3 -m venv <目标虚拟环境>
pip download <包名> -d ./wheels          # 在可联网机器执行
<目标虚拟环境>/bin/pip install --no-index --find-links ./wheels <包名>
```

Node 侧同理：`npm pack` 或在可联网机器 `npm ci` 后整体拷贝 `node_modules`。
本仓库自带的浏览器验收引擎也走这条路，见 `scripts/browser/runner.mjs install`。

## 各能力的依赖与降级

| 能力 | 依赖 | 缺失时的行为 | 离线替代 |
| --- | --- | --- | --- |
| `design-research-operator` 实时抓取 | Scrapling 运行时 | 返回 `DISABLED`，`bash scripts/install_scrapling_runtime.sh` 只打印准备步骤 | `scripts/research.py` 的本地 1070 条数据集检索照常工作 |
| `creative-studio` 的 logo / icon / cip 生成 | `google-genai` + API 密钥 | `YONDESIGN_OFFLINE=1` 时返回 `DISABLED` 并以 3 退出 | 用包内规则化生成通道：本地模板 + 手工挑选素材 |
| `creative-studio/slides` 背景图 | 远程图片站点 | 返回 `DISABLED` 并以 3 退出 | 改用 `--css` 本地渐变背景与包内 `assets/` 图 |
| `ui-restore-guard` 像素级校验 | `playwright` + `pillow` + 浏览器内核 | 退出码 2 并给出降级建议 | `--level structure`（纯 stdlib，无第三方依赖） |

## 为什么不做自动安装

历史宿主版本曾在这些脚本里直接 `curl … | sh`、`git clone` 与 `pip install`。
在内网环境里它们要么失败要么静默降级，同时让"技能不连公网"成为假陈述。
现在的内容边界由 `packages/bip-support/scripts/content-scan.mjs` 的 `remote-code-install` 规则把守：
脚本代码里出现远程下载执行即命中。
