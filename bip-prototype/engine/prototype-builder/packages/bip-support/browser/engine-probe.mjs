#!/usr/bin/env node
// 引擎探针的落盘版本。以前 CI 候选里那行是内联 `node --input-type=module -e "…"`：
// 内联载荷不进仓库、不被逐字节 drift 之外的任何东西审到，评审 A5 指出"禁止表挡不住藏在 -e 里的命令"。
// 现在候选里不许出现内联代码，这条探针就写成一份能被审阅、能被摘要钉住的脚本。
//
//   node packages/bip-support/browser/engine-probe.mjs [--json]
//
// 退出码取的是引擎状态本身：可用 0，不可用 1，理由与安装指引照原样输出。
import process from 'node:process';
import { engineStatus } from './engine.mjs';

const status = engineStatus();
console.log(JSON.stringify({
  ok: status.ok,
  reason: status.reason ?? null,
  home: status.home ?? null,
  version: status.version ?? null,
  guidance: status.guidance ?? null,
}, null, status.ok ? 0 : 2));
process.exitCode = status.ok ? 0 : 1;
