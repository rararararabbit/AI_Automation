# creative-assets（可选公共能力制品）

把「创意素材」拆成三段可核对的事：这台机器能做什么、这份槽位清单走到哪一步、以及一份**明确标注**的占位图。

```
python3 scripts/assets.py --providers                本机实测：每个 provider 缺什么
python3 scripts/assets.py --plan <slots.json>        槽位清单 → 可审计的素材计划
python3 scripts/assets.py --compose <plan.json> --out <dir>   为 .svg 槽位写占位图＋清单
```

三条外部路径需要本制品不携带的东西，因此它们的槽位保持 `OPEN` 并点名缺项，而不是给出看起来像结果的字节：

| provider | 需要 | 缺了会怎样 |
|---|---|---|
| `gemini-cip` | `GEMINI_API_KEY` 或 `GOOGLE_API_KEY`、pip 包 `google-genai`（图编辑还要 Pillow）、联网 | `UNSUPPORTED`，列出具体缺项；离线开关 `YONDESIGN_OFFLINE=1` 同样只阻该分支 |
| `shadcn-registry` | `npx` ＋ npm 注册表联网 | `UNSUPPORTED`：组件源码不由本能力伪造 |
| `pexels-library` | 联网 ＋ 逐条素材许可评审（评审记录不在包内） | `NOT_PROVEN`：素材 URL 不等于已获授权的素材 |
| `local-svg-placeholder` | 只要 `python3` 标准库 | 可执行，但写出的只是占位图 |

缺凭据只阻该服务，不阻本地能力：`--providers` 与 `--plan` 在完全离线的机器上仍然给出真实结论，
`--compose` 仍能写出占位图。反向也成立——**没有任何一条路径会把占位图说成生成结果**：
`--as-generated` 被 `PLACEHOLDER_NOT_RESULT` 拒绝，写出的 SVG 带 `data-placeholder="true"`、可见的
`PLACEHOLDER — 未生成，仅占位` 字样，清单里 `generated=false`。

退出码：`0` 成功，`1` 有结论但存在缺件的判定（例如所有 provider 都不可用），`2` 是拒绝
（输入不存在、未登记的 provider、越界或重复的槽位、要求把占位图当结果、随包登记表丢失）。

依赖：只有 `python3` 标准库。不装 pip 包、不联网、不起子进程、不读凭据值。
边界声明见 `data/data-boundary.json`，许可与来源见 `references/third-party.json`。
