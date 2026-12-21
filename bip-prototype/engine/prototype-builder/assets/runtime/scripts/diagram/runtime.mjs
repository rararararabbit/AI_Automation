import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readJson, requireValue, sha256 } from './common.mjs';

const skillRuntime = fileURLToPath(new URL('../../', import.meta.url));
const lockFile = path.join(skillRuntime, 'diagram', 'upstream.lock.json');

export async function run(command, args, cwd, { timeoutMs = 300000 } = {}) {
  // Preserve the pre-existing Windows prepare-runtime path; Windows process-tree cleanup is not certified.
  if(process.platform==='win32'){const result=spawnSync(command,args,{cwd,encoding:'utf8',maxBuffer:32*1024*1024,env:{...process.env,npm_config_registry:'https://registry.npmjs.org'}}),detail=String(result.stderr||result.stdout||result.error?.message||'').trim();requireValue(!result.error&&result.status===0,`${command} ${args.join(' ')} failed${detail?`: ${detail}`:''}`);return result.stdout;}
  return await new Promise((resolve,reject)=>{
    const child=spawn(command,args,{cwd,env:{...process.env,npm_config_registry:'https://registry.npmjs.org'},detached:true,stdio:['ignore','pipe','pipe']}),out=[],err=[];let size=0,ended=false,reason=null,closeDeadline;
    const killGroup=signal=>{if(!Number.isInteger(child.pid)||child.pid<=0||child.exitCode!==null||child.signalCode!==null)return 'UNCONFIRMED';try{process.kill(-child.pid,signal);return 'SENT';}catch(error){return error.code==='ESRCH'?'NOT_FOUND':'UNCONFIRMED';}};
    const terminate=why=>{if(ended||reason)return;reason=why;const killed=killGroup('SIGKILL');if(killed!=='SENT')reason+='; PROCESS_GROUP_CLEANUP_UNCONFIRMED_'+killed;closeDeadline=setTimeout(()=>{child.stdout.destroy();child.stderr.destroy();reason+='; PROCESS_GROUP_CLEANUP_UNCONFIRMED';finish(null,null);},3000);};
    const timer=setTimeout(()=>terminate('ETIMEDOUT'),timeoutMs);timer.unref();
    const collect=target=>chunk=>{size+=chunk.length;if(size>32*1024*1024){terminate('OUTPUT_LIMIT');return;}target.push(chunk);};child.stdout.on('data',collect(out));child.stderr.on('data',collect(err));
    child.on('error',error=>{if(ended)return;ended=true;clearTimeout(timer);clearTimeout(closeDeadline);reject(error);});
    function finish(code,signal){if(ended)return;ended=true;clearTimeout(timer);clearTimeout(closeDeadline);const stdout=Buffer.concat(out).toString('utf8'),stderr=Buffer.concat(err).toString('utf8');if(reason||code!==0){reject(Error(command+' failed: '+(reason||stderr||stdout||signal||code).toString().trim().slice(0,1000)));return;}resolve(stdout);}
    child.on('close',(code,signal)=>finish(code,signal));
  });
}

async function buildRuntime(work, out, lock, sourceArchiveSha256 = null) {
  const patchFiles = lock.patches.map(file => path.join(skillRuntime, 'diagram', file));
  for (const patchFile of patchFiles) {
    await run('git', ['apply', '--check', patchFile], work);
    await run('git', ['apply', patchFile], work);
  }
  const packageRoot = path.join(work, 'packages', 'mcp-server');
  await run('npm', ['ci', '--include=dev', '--ignore-scripts'], packageRoot);
  await run('npm', ['test'], packageRoot);
  await run('npm', ['run', 'build'], packageRoot);
  const target = path.resolve(out);
  try { requireValue((await fs.readdir(target)).length === 0, 'runtime output must be new or empty'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const stage = `${target}.stage-${crypto.randomBytes(3).toString('hex')}`;
  await fs.mkdir(stage, { recursive: true });
  try {
    for (const name of ['package.json', 'package-lock.json']) await fs.copyFile(path.join(packageRoot, name), path.join(stage, name));
    await fs.cp(path.join(packageRoot, 'dist'), path.join(stage, 'dist'), { recursive: true });
    await fs.copyFile(path.join(work, 'LICENSE'), path.join(stage, 'LICENSE'));
    await run('npm', ['ci', '--omit=dev', '--ignore-scripts'], stage);
    const identity = { schemaVersion: 1, upstreamCommit: lock.commit, package: lock.mcpPackage, version: lock.mcpVersion, patches: Object.fromEntries(await Promise.all(patchFiles.map(async file => [path.basename(file), sha256(await fs.readFile(file))]))), packageLockSha256: sha256(await fs.readFile(path.join(stage, 'package-lock.json'))), ...(sourceArchiveSha256 ? {sourceArchiveSha256} : {}), builtWithNode: process.version, builtAt: new Date().toISOString() };
    await fs.writeFile(path.join(stage, 'yondesign-diagram-runtime.json'), JSON.stringify(identity, null, 2) + '\n');
    await fs.rename(stage, target);
    return { output: target, identity };
  } catch (error) { try { await fs.rm(stage, { recursive: true, force: true }); } catch (cleanup) { console.error('[prototype-builder] 构建临时目录清理失败，请检查：'+stage+'；'+cleanup.message); } throw error; }
}

export async function prepareRuntime({ source, out }) {
  const lock = await readJson(lockFile);
  const checkout = await fs.realpath(path.resolve(source));
  const commit = (await run('git', ['rev-parse', 'HEAD'], checkout)).trim();
  requireValue(commit === lock.commit, `upstream commit differs: ${commit}`);
  await run('git', ['diff', '--quiet'], checkout);
  const work = await fs.mkdtemp(path.join(path.dirname(path.resolve(out)), '.diagram-runtime-build-'));
  try {
    await run('git', ['clone', '--local', '--no-hardlinks', checkout, work], path.dirname(work));
    await run('git', ['checkout', '--detach', lock.commit], work);
    return await buildRuntime(work, out, lock);
  } finally { try { await fs.rm(work, { recursive: true, force: true }); } catch (cleanup) { console.error('[prototype-builder] 构建工作目录清理失败，请检查：'+work+'；'+cleanup.message); } }
}

// Archive bytes are pinned in the skill; only regular files/directories with a fixed root are extracted.
export async function prepareRuntimeArchive({ archive, out }) {
  const lock = await readJson(lockFile), bytes = await fs.readFile(archive), digest = sha256(bytes);
  requireValue(lock.sourceArchive && digest === lock.sourceArchive.sha256, 'upstream archive SHA-256 differs');
  const prefix = 'next-ai-draw-io-' + lock.commit + '/', cwd = path.dirname(path.resolve(archive));
  const list = (await run('tar', ['-tzf', archive], cwd)).split('\n').filter(Boolean);
  const verbose = (await run('tar', ['-tvzf', archive], cwd)).split('\n').filter(Boolean);
  requireValue(list.length > 0 && list.length <= 10000 && list.length === verbose.length && new Set(list).size === list.length && verbose.every(x => /^[d-]/.test(x)) && list.every(name => name.startsWith(prefix) && !name.split('/').some(x => x === '.' || x === '..') && !/[\x00-\x1f\x7f\\]/.test(name)), 'upstream archive has unsafe entries');
  const work = await fs.mkdtemp(path.join(path.dirname(path.resolve(out)), '.diagram-runtime-archive-'));
  try {
    await run('tar', ['-xzf', archive, '-C', work, '--strip-components=1'], cwd);
    return await buildRuntime(work, out, lock, digest);
  } finally { try { await fs.rm(work, { recursive: true, force: true }); } catch (cleanup) { console.error('[prototype-builder] 构建工作目录清理失败，请检查：'+work+'；'+cleanup.message); } }
}
