// One refusal for every command line in this repository.
//
// A flag nobody reads is worse than a crash: the caller sees exit 0 and believes the wider check ran, while the
// tool quietly used its defaults. Every gate names the options it accepts and refuses anything else, so a typo
// cannot change which bytes are being attested.
//
// 实现住在 Core 包内（`packages/core/yondesign.mjs` 也要用它，而 Core 的边界规则不许它引包外模块，
// 见 tests/pilot-core-boundary.test.mjs 的 "Core imports nothing outside its own package"）；
// 这里只做再导出，仓内既有的 `from './cli-options.mjs'` 全部照旧，规则仍然只有一份。
export function rejectUnknownOptions(argv, { options = [], flags = [], usage }) {
  const allowed = new Set([...options, ...flags]);
  for (const token of argv) {
    if (!token.startsWith('--')) continue;
    const name = token.slice(2).split('=')[0];
    if (!allowed.has(name)) {
      console.error(`未知选项 --${name}${usage ? `；用法：${usage}` : ''}`);
      process.exit(2);
    }
  }
}
