# Scrapling Runtime For design-research-operator

这个工作区已经为 `design-research-operator` 准备了本地 `Scrapling` 运行时，目标是让“用户研究员”在有明确 brief 的前提下，直接执行高质量公网证据抓取，而不是只停留在手工浏览。

## 运行时位置

- 源码镜像：`external/Scrapling/`
- 独立环境：`.venv-design-research-scrapling/`
- 统一入口：`<skill-root>/scripts/scrapling_tool.sh`

## 安装与更新

```bash
bash <skill-root>/scripts/install_scrapling_runtime.sh
```

这个脚本会：

1. 检测 `python3.10+`
2. 检测 `uv`
3. 拉取 / 更新 `external/Scrapling`
4. 创建 `.venv-design-research-scrapling`
5. 安装 `Scrapling[all]`
6. 运行 `scrapling install --force` 安装浏览器依赖

## 能力范围

当前研究员可以直接使用以下 Scrapling 能力：

- 解析与选择：`Selector`、`Selectors`、自适应选择
- 静态抓取：`Fetcher`、`AsyncFetcher`
- 动态抓取：`DynamicFetcher`、`DynamicSession`
- 隐身抓取：`StealthyFetcher`、`StealthySession`
- Spider：并发抓取、暂停恢复、development mode、proxy rotation
- CLI：`extract`、`shell`、`install`、`mcp`
- MCP：stdio / streamable-http 两种模式
- Shell：交互式 scraping shell

## 统一入口

```bash
# 运行 CLI
bash <skill-root>/scripts/scrapling_tool.sh cli --help

# 启动交互 shell
bash <skill-root>/scripts/scrapling_tool.sh shell

# 启动 MCP
bash <skill-root>/scripts/scrapling_tool.sh mcp --http --host 127.0.0.1 --port 8012

# 运行 smoke test
bash <skill-root>/scripts/scrapling_tool.sh smoke
```

## 已验证能力

已在本工作区验证通过：

- `Selector` 本地解析
- `Fetcher.get('https://example.com')`
- `DynamicFetcher.fetch('https://example.com')`
- `StealthyFetcher.fetch('https://example.com')`
- 最小 Spider 爬取 `https://quotes.toscrape.com`
- `scrapling --help`
- `scrapling shell -c`
- `scrapling mcp --help`
- `scrapling mcp --http` 的 HTTP 探活

## 研究边界

即使有了 Scrapling，本 skill 仍然只允许在以下边界内工作：

- 只抓取公网公开页面
- 不抓取需要登录、授权或私有访问的内容
- 不替代 `creative-brain-vscode` 的战略判断
- 输出仍然必须回到 evidence pack，而不是直接变成最终产品决策
