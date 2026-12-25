import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import cp from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {prepare,emit} from '../src/compiler.ts';
import {edit} from './helpers.ts';
import {run,scenariosFor} from '../src/lab/entry-replay.ts';
import {sha256,inputHash,renderer,turboWarp,parseTrajectory,readReference,compareOriginal,compareNative} from '../src/lab/trajectory.ts';

test('trajectory parser rejects missing frames, duplicate state and RNG order mismatches',()=>{
  const log='TW2GD_RNG [0,0,0.25]\nTW2GD_BEHAVIOR [0,[1]]\nTW2GD_BEHAVIOR [1,[2]]\nTW2GD_BEHAVIOR [2,[3]]\n';
  const a=parseTrajectory(log,2);
  assert.equal(a.state.length,2);assert.equal(a.rng.length,1);
  assert.throws(()=>parseTrajectory(log,4),/Incomplete/);
  assert.throws(()=>parseTrajectory(log.replace('[1,[2]]','[0,[2]]'),2),/duplicate/);
  assert.throws(()=>parseTrajectory(log.replace('[0,0,0.25]','[0,2,0.25]'),2),/RNG/);
  const b=parseTrajectory(log.replace('[1,[2]]','[1,[2.001]]'),2);
  assert.ok(compareNative(a,b));
  assert.ok(compareOriginal(a,b));
});

test('reference binds original bytes, scenario input, time, seed and exact frame horizon',()=>{
  const s={id:'a',frames:2,seed:1,epochMs:10,input:[]};
  const bytes=Buffer.from('{"frame":0,"state":[1],"rng":[[0,0,0.25]]}\n{"frame":1,"state":[2],"rng":[]}\n');
  const meta={format:'tw2gd/browser-reference-1',complete:true,source:'s',input:inputHash(s.input),
    seed:s.seed,epochMs:s.epochMs,frames:2,fps:30,turboWarp,renderer,bundleSha256:'a'.repeat(64),output:sha256(bytes)};
  const r=readReference(bytes,meta,'s',s,30);
  assert.equal(r.state.length,2);
  assert.throws(()=>readReference(bytes,{...meta,seed:2},'s',s,30),/metadata/);
  assert.throws(()=>readReference(bytes,{...meta,complete:false},'s',s,30),/metadata/);
  assert.throws(()=>readReference(Buffer.from(bytes+'\n'),meta,'s',s,30),/metadata/);
  assert.throws(()=>readReference(bytes,meta,'s',{...s,frames:3},30),/metadata/);
  const bad=Buffer.from('{"frame":0,"state":[1],"rng":[]}\n');
  assert.throws(()=>readReference(bad,{...meta,output:sha256(bad)},'s',s,30),/Incomplete/);
});

test('distinct holdout cannot be the same deterministic input with only a new horizon',()=>{
  const a={id:'a',role:'tune',frames:3,seed:1,epochMs:10,input:[]};
  const raw={format:'tw2gd/replay-scenarios-1',source:'s',scenarios:[a,{...a,id:'b',role:'holdout',frames:4}]};
  assert.throws(()=>scenariosFor(raw,'s'),/Duplicate scenario/);
  raw.scenarios[1].seed=2;
  assert.equal(scenariosFor(raw,'s').length,2);
  raw.scenarios[1].input=[[4,'key','space',true]];
  assert.throws(()=>scenariosFor(raw,'s'),/input frame/);
});

async function fixture(){
  const buffer=await edit((b,project)=>{
    // The optimized baseline emits a guarded fast equality. The simpler helper
    // has the same compatibility-call count but fewer code characters, giving
    // the replay search a real, non-duplicate candidate on current main.
    project.targets[0].variables['other-id']=['other','hello'];
    b.gt.opcode='operator_equals';
    b.gt.inputs.OPERAND2=[3,[12,'other','other-id'],[10,'']];
  });
  const source=await prepare(buffer);
  const manifest={format:'tw2gd/replay-scenarios-1',source:source.sourceHash,scenarios:[
    {id:'training',role:'tune',frames:24,seed:1,epochMs:1800000000000,input:[]},
    {id:'held',role:'holdout',frames:25,seed:2,epochMs:1800000000000,input:[]}
  ]};
  const candidate={format:'tw2gd/entry-profile-1',source:source.sourceHash,entries:{'["Arrow","event","start"]':{collapseCasts:false}}};
  return {buffer,source,manifest,candidate};
}

test('real Godot candidate is admitted only after tune and holdout clean trajectories',async t=>{
  const {buffer,source,manifest,candidate}=await fixture();
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'entry-replay-test-'));t.after(()=>fs.rm(temp,{recursive:true,force:true}));
  const out=path.join(temp,'result');
  const report=await run(buffer,out,manifest,{candidates:[candidate]});
  assert.equal(report.originalCoverage,'native-relative-only');
  assert.equal(report.selected,'candidate-1');
  const selected=report.results.find(r=>r.name===report.selected);
  assert.equal(selected.status,'match');
  assert.deepEqual(selected.checks.map(x=>[x.role,x.match]),[['tune',true],['holdout',true]]);
  assert.equal(selected.score.compatibilityCalls,report.results[0].score.compatibilityCalls);
  assert.ok(selected.score.codeCharacters<report.results[0].score.codeCharacters);
  const output=JSON.parse(await fs.readFile(path.join(out,'selected-entry-profile.json'),'utf8'));
  const p=await emit(source,{entryProfile:output});
  assert.deepEqual(await fs.readFile(path.join(out,'project','actors/actor_arrow/actor_arrow.gd')),Buffer.from(p.files.get('actors/actor_arrow/actor_arrow.gd')));
});

test('injected holdout-only observation fault rejects tuned winner without reusing holdout for tuning',async t=>{
  const {buffer,manifest,candidate}=await fixture();
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'entry-replay-holdout-'));t.after(()=>fs.rm(temp,{recursive:true,force:true}));
  // Patch the actual spawn binding rather than relying on an extensionless
  // shebang wrapper, which Windows cannot execute directly. Only the selected
  // candidate's holdout observation is changed; baseline and tune stay intact.
  const originalSpawn=cp.spawnSync;
  cp.spawnSync=((command,args,options)=>{
    const result=originalSpawn(command,args,options),argv=(args||[]).map(String);
    if(argv.some(x=>/[\\/]candidate-1$/.test(x))&&argv.some(x=>/[\\/]input-held\.json$/.test(x))){
      result.stdout=String(result.stdout||'').replace(/^TW2GD_BEHAVIOR (.+)$/m,(_,json)=>{
        const row=JSON.parse(json);row[1][0].state.x+=12345;
        return 'TW2GD_BEHAVIOR '+JSON.stringify(row);
      });
    }
    return result;
  }) as typeof cp.spawnSync;
  syncBuiltinESMExports();
  try {
    const out=path.join(temp,'result'),report=await run(buffer,out,manifest,{candidates:[candidate]});
    assert.equal(report.selected,'baseline');
    assert.equal(report.selectionReason,'holdout-rejected-candidate');
    assert.equal(report.results[1].status,'holdout-mismatch');
    assert.deepEqual(report.results[1].checks.map(x=>[x.role,x.match]),[['tune',true],['holdout',false]]);
    await fs.access(path.join(out,'counterexample-candidate-1-held.json'));
  }finally{cp.spawnSync=originalSpawn;syncBuiltinESMExports();}
});
