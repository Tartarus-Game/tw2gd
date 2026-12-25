import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {resolveGodotExecutable} from '../src/lab/trajectory.ts';

test('Godot executable resolution follows the launch search order',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'tw2gd-trajectory-'));
  const cwd=process.cwd(),oldPath=process.env.PATH,oldGodot=process.env.GODOT;
  t.after(async()=>{
    process.chdir(cwd);
    if(oldPath===undefined)delete process.env.PATH;else process.env.PATH=oldPath;
    if(oldGodot===undefined)delete process.env.GODOT;else process.env.GODOT=oldGodot;
    await fs.rm(root,{recursive:true,force:true});
  });
  const local=path.join(root,'local'),remote=path.join(root,'remote');
  await fs.mkdir(local);await fs.mkdir(remote);
  const name=process.platform==='win32'?'godot.exe':'godot';
  const localExe=path.join(local,name),remoteExe=path.join(remote,name);
  await fs.writeFile(localExe,'local');await fs.writeFile(remoteExe,'remote');
  process.chdir(local);process.env.PATH=remote;delete process.env.GODOT;
  const resolved=await fs.realpath(resolveGodotExecutable('godot'));
  const expected=await fs.realpath(process.platform==='win32'?localExe:remoteExe);
  if(process.platform==='win32')assert.equal(resolved.toLowerCase(),expected.toLowerCase());
  else assert.equal(resolved,expected);
  process.env.GODOT=remoteExe;
  const explicit=await fs.realpath(resolveGodotExecutable());
  const explicitExpected=await fs.realpath(remoteExe);
  if(process.platform==='win32')assert.equal(explicit.toLowerCase(),explicitExpected.toLowerCase());
  else assert.equal(explicit,explicitExpected);
});
