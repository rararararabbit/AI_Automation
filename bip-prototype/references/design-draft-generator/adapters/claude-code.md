# Claude Code 适配入口

显式设置 `BIP_PLATFORM=claude-code`，以 `BIP_WORKSPACE_DIR` 传入当前业务项目。`CLAUDE_PROJECT_DIR` 存在时可用于识别宿主与项目；普通交互会话不保证提供该变量，所以不依赖它。

1. 按主入口现行阶段流程完成需求和结构草图确认；复用相同 `workflow-state.mjs`，确认绑定当前产物版本和真实用户回复，不能把本次安装授权当作页面设计确认。
2. 进入方案产出前，在本 Skill 根目录执行：

   ```bash
   BIP_PLATFORM=claude-code BIP_WORKSPACE_DIR="<当前业务项目绝对路径>" bash scripts/bootstrap-runtime.sh
   node scripts/validate-workbuddy-source-runtime.mjs --runtime "<当前业务项目绝对路径>/.bip-design/runtime" --require-bootstrap --require-deps
   ```

   脚本名保留兼容；Claude Code 采用相同源码运行态和页面级门禁。私有包使用当前机器已授权的 npm 配置或 `BIP_NPM_REGISTRY`；依赖安装失败时保留错误阶段，不使用跨项目 `node_modules` 符号链接。
3. 仅在项目 `.bip-design/runtime/` 注册、构建、校验页面，导出到 `.bip-design/outputs/`。不得写回共享设计系统、模板导航或 Skill 安装目录。
4. 页面级校验传入 `--source`、`--component`、`--page-id`、`--mount-id` 及实际 `--required-component`，沿用主入口的几何复核和交互说明交付要求。预览地址必须由实际启动输出与 HTTP 验证得到；浏览器视觉验证缺失时标记 `skipped`。
5. 包验证使用 `node scripts/validate-all.mjs --root . --profile package --platform claude-code`。随包提供 `scripts/quick_validate.py`，需要 Python 的 PyYAML，不依赖 Codex 安装目录。实际运行依赖和网络验证另行记录。

## Claude Code 宿主操作

- 从当前加载的 `SKILL.md` 定位本 Skill 根目录；完整安装目录为 `~/.claude/skills/<skill-name>/` 或项目 `.claude/skills/<skill-name>/`。调用使用 `/skill-name`；`agents/openai.yaml` 不作为 Claude Code 的工具或权限配置。
- 使用当前会话实际提供的文件读取、编辑与 Bash 工具运行现有脚本；脚本路径相对本 Skill，输入、状态和输出路径相对当前业务项目。先将项目根目录及输入、输出、配置、知识库等路径全部解析为绝对路径，再切换到 Skill 目录；显式传入脚本的项目/输出参数，不使用 cwd 默认值把产物写入安装目录。
- 浏览器和 MCP 仅使用当前 Claude Code 会话已连接、已授权且实际可调用的能力。Codex 的 `cua_repl`、`functions.exec`、`mcp__codex_app` 和 WorkBuddy team 名称不是 Claude Code 工具；不得照抄调用。缺少所需浏览器/MCP 时报告具体阻断，保留恢复点。
- 保留合同和主入口规定的确认门禁；需要确认时向用户展示当前产物并等待真实回复。子代理返回、脚本成功或安装完成都不是用户确认。
- 静态验证、脚本验证、Claude Code 实际调用和业务端到端验证分别报告。未执行项为 `skipped`。
