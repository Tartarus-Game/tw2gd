import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {prepare,emit,writeProject} from '../src/compiler.ts';
import {demo} from './helpers.ts';
import {replay} from '../src/lab/godot.ts';
import {entryId,entryProfiles} from '../src/entry-profiles.ts';

test('mixed per-entry profiles preserve actual Godot execution and callee signature decisions',async t=>{
  const source=await prepare(await demo());
  const id=entryId('Arrow','event','start'),proc=entryId('Arrow','procedure','Wadvance %s');
  const overlay={format:'tw2gd/entry-profile-1',source:source.sourceHash,entries:{
    [id]:{literalRepeat:false},
    [proc]:{numericParameters:false,numericArguments:false,arithmeticHelpers:false}
  }};
  const original=await emit(source),changed=await emit(source,{entryProfile:overlay});
  assert.deepEqual(changed.ir.errors,[]);
  const script=changed.files.get('actors/actor_arrow/actor_arrow.gd');
  assert.match(script,/range\(int\(sMath\.round_value\(20\.0\)\)\)/);
  assert.match(script,/func proc_advance\(arg_distance: Variant\)/);
  assert.match(script,/set_x\(scratch_x \+/);
  assert.match(script,/sMath\.number\(arg_distance\)/);
  assert.match(original.files.get('actors/actor_arrow/actor_arrow.gd'),/func proc_advance\(arg_distance: float\)/);
  const manifest=JSON.parse(changed.files.get('entry-profiles.json'));
  assert.equal(manifest.entries.find(e=>e.id===id).settings.literalRepeat,false);
  assert.equal(manifest.entries.find(e=>e.id===proc).settings.numericArguments,false);
  assert.equal(manifest.entries.find(e=>e.id===proc).settings.literalRepeat,true);
  const sourceMap=JSON.parse(changed.files.get('source-map.json'));
  assert.deepEqual(sourceMap.actors.find(t=>t.target==='Arrow').functions[1].settings,manifest.entries.find(e=>e.id===proc).settings);
  const compact=await emit(source,{readability:false,entryProfile:overlay});
  assert.ok(!compact.files.has('source-map.json'));
  assert.ok(compact.files.has('entry-profiles.json'));
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'tw2gd-entry-profile-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  await writeProject(path.join(dir,'default'),original);
  await writeProject(path.join(dir,'mixed'),changed);
  assert.deepEqual(replay(path.join(dir,'default'),24),replay(path.join(dir,'mixed'),24));
});

test('profile cannot cross project versions or override unsupported ABI choices',async ()=>{
  const s=await prepare(await demo()), id=entryId('Arrow','event','start');
  const overlay={format:'tw2gd/entry-profile-1',source:s.sourceHash,entries:{}};
  await assert.rejects(emit(s,{entryProfile:{...overlay,source:'old'}}),/match this SB3/);
  await assert.rejects(emit(s,{entryProfile:{...overlay,entries:{unknown:{literalRepeat:false}}}}),/Unknown/);
  await assert.rejects(emit(s,{entryProfile:{...overlay,entries:{[id]:{numericParameters:false}}}}),/Invalid entry profile option/);
  await assert.rejects(emit(s,{entryProfile:{...overlay,entries:{[id]:{signalBroadcasts:false}}}}),/Invalid entry profile option/);
  const targets=[{name:'A',scripts:[{id:'same'}],procedures:[{variant:'same'}]}];
  const result=entryProfiles(targets,'x',{literalRepeat:true,numericParameters:true},{});
  assert.equal(result.manifest.entries.length,2);
  assert.notEqual(result.manifest.entries[0].id,result.manifest.entries[1].id);
});
