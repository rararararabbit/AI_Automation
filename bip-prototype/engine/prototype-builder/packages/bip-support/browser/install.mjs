// D2: the driver and kernel are installed into the user-level cache, never into the skill
// package. The public registry has to be reachable — the company mirror lags badly enough
// that `playwright-core@<pinned>` simply is not there — so `--registry` is a first-class flag
// rather than something the operator has to remember to export.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { acceptanceInstallHome, engineStatus, installCommands, PINNED, probe } from './engine.mjs';

const MIRROR_HINT = '默认源是公司 Artifactory 镜像，公共包滞后；显式加 --registry https://registry.npmjs.org';

export function install({ registry, logger = console } = {}) {
  // New installs must not perpetuate a readable legacy cache. engineStatus()
  // still probes legacy roots until the BIP cache exists, then automatically
  // selects this freshly written primary root.
  const home = acceptanceInstallHome();
  fs.mkdirSync(home, { recursive: true });
  const pkg = path.join(home, 'package.json');
  if (!fs.existsSync(pkg)) fs.writeFileSync(pkg, JSON.stringify({ name: 'prototype-builder-acceptance', version: '1.0.0', private: true }, null, 2) + '\n');

  const spec = `playwright-core@${PINNED.playwrightCore}`;
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const args = ['install', '--no-audit', '--no-fund', '--save-exact', '--fetch-timeout=15000', '--fetch-retries=1', spec];
  if (registry) args.push('--registry', registry);
  const env = { ...process.env, PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1' };
  logger.log(`安装 ${spec} → ${home}`);
  logger.log(`  registry=${registry || process.env.npm_config_registry || 'npm 默认源'}`);
  logger.log('  PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1（内核复用系统 Chrome 的 channel，不下载 150MB 浏览器）');

  const run = spawnSync(npm, args, { cwd: home, env, stdio: 'inherit', encoding: 'inherit', timeout: 60000 });
  if (run.error) {
    logger.error(run.error.code === 'ETIMEDOUT' ? '浏览器驱动安装超过 60 秒，已停止等待；请检查当前执行环境能否访问 npm 仓库后重试。' : '无法执行 npm：' + run.error.message);
    logger.error(installCommands(home));
    return 2;
  }
  if (run.status !== 0) {
    logger.error(`npm 退出码 ${run.status}。`);
    if (!registry) logger.error('  常见原因：' + MIRROR_HINT);
    logger.error('可复制的替代命令：\n' + installCommands(home));
    return run.status;
  }
  const status = engineStatus();
  if (!status.ok) {
    logger.error('安装完成但校验未通过：' + status.reason + (status.version ? `（发现 ${status.version}，需要 ${status.expected || PINNED.playwrightCore}）` : ''));
    return 2;
  }
  logger.log('驱动校验通过：playwright-core@' + status.version);
  return 0;
}

// Called after install so the operator learns about a missing kernel here rather than during
// an acceptance run.
export async function installAndVerify(options) {
  const code = install(options);
  if (code !== 0) return code;
  const outcome = await probe();
  if (!outcome.ok) {
    console.error('引擎探测失败：' + (outcome.message || outcome.reason));
    (outcome.attempts || []).forEach(a => console.error('  ' + a.channel + ' → ' + a.message));
    console.error(outcome.guidance || installCommands());
    return 2;
  }
  console.log(`探测通过：channel=${outcome.channel}，内核 ${outcome.kernelVersion}，${outcome.ms}ms`);
  return 0;
}
