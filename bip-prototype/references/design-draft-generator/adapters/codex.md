# Codex 适配入口

- 运行平台标识：`BIP_PLATFORM=codex`（未设置时由 `CODEX_HOME` 识别）。
- 使用 skill 根目录作为源码入口，保留 Codex 的 `agents/openai.yaml` 和快速校验门禁。
- 默认可执行完整验证：`node scripts/validate-all.mjs --platform codex`。
- 预览服务可通过 `bash install.sh` 安装；页面源码仍以 `Tinper-UI-Kit/BIP-UI-Kit` 为唯一运行态来源。

- 页面生成先执行 `BIP_WORKSPACE_DIR=<当前项目> BIP_PLATFORM=codex bash scripts/bootstrap-runtime.sh`，在项目 `.bip-design/runtime/` 中完成源码注册、构建与校验，导出到 `.bip-design/outputs/`。共享设计系统与安装目录不写入业务实例；最终不要求设计系统实例链接。
