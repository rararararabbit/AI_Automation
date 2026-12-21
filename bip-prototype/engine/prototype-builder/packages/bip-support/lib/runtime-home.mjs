// The BIP-family package drives the runtime mount that was installed next to it. It used to reach that
// mount by walking a fixed number of `../` out of this directory, which is exactly the coupling that made
// an isolated install work only while the developer checkout was still there.
//
// Resolution order: PROTOTYPE_BUILDER_RUNTIME_ROOT (explicit; old BIP and YONDESIGN names are read-only
// compatible) → the mount inside **this package's own install
// boundary** - `<install>/assets/runtime`, or `<install>/packages/runtime` once the runtime is packaged -
// where the boundary is derived from this file's layout (`<install>/packages/bip-support/lib`, so three
// up). The search never leaves that boundary: an install missing its mount has to name the gap, not read
// an outer checkout that happens to sit above it.
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { adoptLegacyEnvironmentAtEntry } from '../../core/src/legacy-compat.mjs';

export const FAMILY_ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
export const INSTALL_BOUNDARY = path.resolve(FAMILY_ROOT, '..', '..');

const CANDIDATES = [path.join('assets', 'runtime'), path.join('packages', 'runtime')];

// 独立入口自采：不走 Core CLI 直接调用支持层时，旧环境变量名也要认（C03）。
adoptLegacyEnvironmentAtEntry('bip-support/runtime-home');

export function runtimeHome() {
  const explicit = (process.env.PROTOTYPE_BUILDER_RUNTIME_ROOT ?? process.env.BIP_PROTOTYPE_BUILDER_RUNTIME_ROOT);
  if (explicit) {
    const resolved = path.resolve(explicit);
    if (!fs.existsSync(resolved)) throw new Error(`PROTOTYPE_BUILDER_RUNTIME_ROOT 指向不存在的目录：${resolved}`);
    return resolved;
  }
  for (const candidate of CANDIDATES) {
    const home = path.join(INSTALL_BOUNDARY, candidate);
    // `scripts` is the mount's own entry directory: an ancestor that only holds an empty leftover
    // `assets/` must not be mistaken for an installed runtime.
    if (fs.existsSync(path.join(home, 'scripts'))) return home;
  }
  throw new Error(`找不到与 packages/bip-support 一起安装的 runtime 挂载目录：安装边界 ${INSTALL_BOUNDARY} 内没有 assets/runtime 或 packages/runtime。不会去借上层其它安装的目录；同装请设 PROTOTYPE_BUILDER_RUNTIME_ROOT`);
}
