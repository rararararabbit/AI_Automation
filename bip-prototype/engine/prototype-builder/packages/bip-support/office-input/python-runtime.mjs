import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import fs from 'node:fs';
import path from 'node:path';

const execute=promisify(execFile);
// parser.py uses future annotations; UTF-8 mode also requires Python 3.7.
const probe=[
  'import argparse, datetime, decimal, hashlib, io, json, math, posixpath, re, sys, zipfile',
  'from html.parser import HTMLParser',
  'from pathlib import Path',
  'import xml.etree.ElementTree',
  'print(json.dumps({"kind":"bip-office-python-capability","version":list(sys.version_info[:3]),"executable":sys.executable,"utf8Mode":getattr(sys.flags,"utf8_mode",0),"stdlib":True}))'
].join('\n');

function virtualEnvironment(command,paths){
  const directory=paths.dirname(command);
  for(const root of [directory,paths.dirname(directory)]){
    const config=paths.join(root,'pyvenv.cfg');
    try{if(fs.statSync(config).isFile())return fs.realpathSync(root);}catch{}
  }
  return '';
}

// Keep command-name priority. Enumerated PATH aliases share one capability
// attempt per executable/environment/argument identity; each invocation is local.
// Windows bare lookup has no inferred canonical identity and remains separate.
function* automaticCandidates(env){
  const windows=process.platform==='win32',paths=windows?path.win32:path.posix;
  const pathKey=windows?Object.keys(env).sort().find(key=>key.toUpperCase()==='PATH'):'PATH';
  const value=env[pathKey],directories=typeof value==='string'
    ?value.split(windows?/;(?=(?:[^"]*"[^"]*")*[^"]*$)/u:':'):[];
  const seen=new Set();
  for(const name of ['python3','python',...(windows?['py']:[])]){
    const args=name==='py'?['-3']:[];
    // Preserve native Windows cwd/alias/launcher lookup. Supplement only after
    // its real probe fails; never replace it with a shell or PATHEXT execution.
    if(windows)yield {command:name,args};
    let found=false;
    for(const entry of directories){
      if(windows&&!entry)continue;
      const directory=windows?entry.replace(/^"(.*)"$/u,'$1'):entry;
      for(const extension of windows?['.com','.exe']:['']){
        const command=paths.resolve(directory||'.',name+extension);
        let canonical;
        try{
          if(!fs.statSync(command).isFile())continue;
          fs.accessSync(command,windows?fs.constants.F_OK:fs.constants.X_OK);
          canonical=fs.realpathSync(command);
        }catch{continue;}
        found=true;
        const environment=virtualEnvironment(command,paths);
        const identity=(windows?canonical.toLowerCase():canonical)+'\0'+
          (windows?environment.toLowerCase():environment)+'\0'+JSON.stringify(args);
        if(seen.has(identity))continue;
        seen.add(identity);yield {command,args};
      }
    }
    // A missing/unset PATH retains the original OS command-resolution fallback.
    if(!windows&&!found)yield {command:name,args};
  }
}

/** Select an installed interpreter without reading inputs or running parser.py. */
export async function resolveOfficePython(python){
  const configured=python!==undefined?python:process.env.BIP_OFFICE_PYTHON||undefined;
  if(configured!==undefined&&(typeof configured!=='string'||!configured.trim())){
    throw new TypeError('python must be a nonempty executable path or name');
  }
  const env={...process.env,PYTHONUTF8:'1',PYTHONIOENCODING:'utf-8'};
  // Both Windows launchers can install on demand. Disable this only in our
  // child environment; do not alter the user's configuration or system PATH.
  for(const key of Object.keys(env)){
    if(['PYLAUNCHER_ALLOW_INSTALL','PYLAUNCHER_ALWAYS_INSTALL','PYTHON_MANAGER_AUTOMATIC_INSTALL'].includes(key.toUpperCase()))delete env[key];
  }
  env.PYTHON_MANAGER_AUTOMATIC_INSTALL='false';
  const candidates=configured!==undefined?[{command:configured,args:[]}]:automaticCandidates(env);
  const attempts=[];
  for(const candidate of candidates){
    try{
      const {stdout}=await execute(candidate.command,[...candidate.args,'-I','-S','-B','-X','utf8','-c',probe],{
        encoding:'utf8',maxBuffer:16*1024,timeout:10000,killSignal:'SIGKILL',windowsHide:true,
        env:{...env,PYTHONDONTWRITEBYTECODE:'1'}
      });
      const value=JSON.parse(stdout);
      if(value.kind!=='bip-office-python-capability'||!Array.isArray(value.version)||
          value.version[0]!==3||!Number.isInteger(value.version[1])||value.version[1]<7||
          value.utf8Mode!==1||value.stdlib!==true||typeof value.executable!=='string'||!value.executable){
        attempts.push(candidate.command+' '+candidate.args.join(' ')+': unsupported Python runtime');
        continue;
      }
      return {...candidate,env};
    }catch(error){
      const reason=error.killed?'capability check timed out':error.code==='ENOENT'?'not found':'capability check failed';
      const outcome=error.signal?'signal '+error.signal:typeof error.code==='number'?'exit '+error.code:null;
      attempts.push([candidate.command,...candidate.args].join(' ')+': '+reason+(outcome?' ('+outcome+')':''));
    }
  }
  const checkCode='import sys; assert sys.version_info[0] == 3 and sys.version_info >= (3, 7); print(sys.executable, sys.version)';
  const check=process.platform==='win32'
    ? `& $env:BIP_OFFICE_PYTHON -I -S -B -X utf8 -c '${checkCode}'`
    : `"$BIP_OFFICE_PYTHON" -I -S -B -X utf8 -c '${checkCode}'`;
  const error=new Error('No usable Python 3.7+ interpreter. '+attempts.join('; ')+
    '. Set BIP_OFFICE_PYTHON to the absolute path of an installed Python 3 interpreter'+
    (python!==undefined?' and update the explicit python option to that same path':'')+
    '. Read-only configuration check: '+check);
  error.code='OFFICE_PYTHON_UNAVAILABLE';
  throw error;
}
