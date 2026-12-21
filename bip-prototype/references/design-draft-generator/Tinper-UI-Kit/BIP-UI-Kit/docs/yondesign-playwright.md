# YonDesign Playwright 读取说明

用于读取 YonDesign 基础组件和高级组件站点的运行预览、页面文本、示例代码和截图。

## 安装依赖

```bash
npm install
npm run setup:playwright-browser
```

本项目把 Playwright 浏览器缓存固定到由 `PLAYWRIGHT_BROWSERS_PATH` 指定的临时目录，避免写入系统缓存目录时出现权限错误。

如需使用镜像源，可运行：

```bash
npm run setup:playwright-browser:mirror
```

如果本机已经安装 Chrome，也可以跳过浏览器下载并运行。但在受限环境中，系统 Chrome 可能因为 crashpad 权限失败无法启动，此时优先使用上面的 `chromium-headless-shell`：

```bash
PLAYWRIGHT_CHANNEL=chrome npm run read:yondesign:basic
```

## 登录读取

不要把账号密码写入源码，运行时使用环境变量：

```bash
YONDESIGN_USER='你的账号' \
YONDESIGN_PASSWORD='你的密码' \
npm run read:yondesign:basic
```

高级组件：

```bash
YONDESIGN_USER='你的账号' \
YONDESIGN_PASSWORD='你的密码' \
npm run read:yondesign:pro
```

## 输出内容

默认输出到：

- `artifacts/yondesign/basic`
- `artifacts/yondesign/pro`

每个页面会生成：

- `*.json`：结构化页面内容、标题、链接、代码块、预览文本。
- `*.md`：便于人工阅读的组件示例沉淀。
- `*.png`：页面截图。
- `links.json`：从起始页面提取的候选组件链接。

## 自定义读取

```bash
PLAYWRIGHT_BROWSERS_PATH=/private/tmp/bip-ms-playwright node scripts/read-yondesign.mjs \
  --url='https://yondesign.yonyoucloud.com/website/#/detail/start' \
  --out='artifacts/yondesign/custom' \
  --maxLinks=80
```

如遇登录验证码或企业认证页，脚本会打开有界面浏览器并等待手动登录。

## Codex 沙箱启动受限时

如果在 Codex 自动化环境中看到 `MachPortRendezvousServer ... Permission denied`，说明当前沙箱不能直接启动 Chromium。请在普通终端中保持下面命令运行：

```bash
npm run start:playwright-cdp
```

这条命令会打开一个独立 Chrome 窗口，并监听 `127.0.0.1:9234`。不要关闭这个 Chrome 窗口，也不要关闭运行命令的终端。

在第二个终端先检查端口是否可用：

```bash
npm run check:playwright-cdp
```

如果输出 JSON，说明浏览器服务已启动。然后通过 CDP 连接读取：

```bash
npm run read:yondesign:basic:cdp
npm run read:yondesign:pro:cdp
```

如果读取时报 `ECONNREFUSED 127.0.0.1:9234`，说明第一个终端里的 CDP 浏览器已经退出或没有启动成功，请重新执行 `npm run start:playwright-cdp`。
