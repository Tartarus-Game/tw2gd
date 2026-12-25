import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import cp from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {prepare,emit,writeProject} from '../src/compiler.ts';
import {demo,edit} from './helpers.ts';
import {runGodot,parseTrajectory,compareNative} from '../src/lab/trajectory.ts';
import {parseCoverage,summarizeCoverage,mergeCounts} from '../src/lab/coverage-analysis.ts';
import {run} from '../src/lab/entry-replay.ts';

test('coverage identities are stable and clean output never contains instrumentation',async()=>{
  const source=await prepare(await demo());
  const clean=await emit(source),probe=await emit(source,{coverageProbe:true}),compact=await emit(source,{coverageProbe:true,readability:false});
  assert.ok(!clean.files.has('coverage-sites.json'));
  assert.doesNotMatch(clean.files.get('actors/actor_arrow/actor_arrow.gd'),/coverage_hit/);
  assert.doesNotMatch(clean.files.get('compat/main.gd').toString(),/coverage_emit/);
  const manifest=JSON.parse(probe.files.get('coverage-sites.json'));
  assert.deepEqual(manifest,JSON.parse(compact.files.get('coverage-sites.json')));
  const graph=JSON.parse(probe.files.get('control-flow.json'));
  for(const site of manifest.sites){
    if(site.kind==='entry')assert.ok(graph.entries.some(e=>e.id===site.id));
    else assert.ok(graph.entries.some(e=>e.id===site.ownerId&&e.nodes.some(n=>n.id===site.id)));
  }
  assert.throws(()=>parseCoverage('TW2GD_COVERAGE [0,[1]]',1,manifest),/malformed/);
  assert.throws(()=>mergeCounts([[1]],manifest),/length/);
  await assert.rejects(emit(source,{coverageProbe:true,probe:true}),/isolated/);
});

test('actual scheduler coverage counts procedure entries, edge predicates and unexecuted branches',async t=>{
  const buffer=await edit(b=>{
    // An extra edge hat forces the native scheduler. It cannot trigger during
    // this horizon, but its predicate is polled.
    b.edge={opcode:'event_whengreaterthan',next:'edgeMove',parent:null,
      inputs:{VALUE:[1,[4,'9999']]},fields:{WHENGREATERTHANMENU:['TIMER',null]},shadow:false,topLevel:true,x:0,y:0};
    b.edgeMove={...b.up,next:null,parent:'edge'};
  });
  const source=await prepare(buffer),clean=await emit(source),probe=await emit(source,{coverageProbe:true});
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'coverage-probe-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const a=path.join(root,'clean'),b=path.join(root,'probe');
  await writeProject(a,clean);await writeProject(b,probe);runGodot(a,['--import']);runGodot(b,['--import']);
  const args=['--fixed-fps','30','--quit-after','25','--','--trace-behavior','--trace-rng','--rng-seed=123','--clock-epoch-ms=1800000000000','--render-semantics'];
  const cleanLog=runGodot(a,args),log=runGodot(b,[...args,'--coverage-frames=24']);
  assert.equal(compareNative(parseTrajectory(cleanLog,24),parseTrajectory(log,24)),null);
  const manifest=JSON.parse(probe.files.get('coverage-sites.json')),counts=parseCoverage(log,24,manifest);
  const get=(kind,id)=>counts[manifest.sites.find(s=>s.kind===kind&&(s.blockId===id||s.opcode===id)).index];
  assert.equal(get('entry','definition'),20);
  assert.equal(get('entry','edge'),0);
  assert.equal(get('statement','edgeMove'),0);
  assert.ok(get('statement','hat.edge')>0);
  const summary=summarizeCoverage(manifest,counts);
  assert.ok(summary.entries.hit<summary.entries.total);
  assert.ok(summary.statements.hit<summary.statements.total);
});

test('observed arithmetic proposals are deduplicated against the optimized baseline without leaking counters',async t=>{
  const buffer=await edit(b=>{
    b.move.inputs.DX=[3,'addition',[4,'0']];b.amount.parent='addition';
    b.addition={opcode:'operator_add',parent:'move',next:null,inputs:{NUM1:[3,'amount',[4,'0']],NUM2:[1,[4,'1']]},fields:{},shadow:false,topLevel:false};
  });
  const source=await prepare(buffer);
  const manifest={format:'tw2gd/replay-scenarios-1',source:source.sourceHash,scenarios:[
    {id:'tune',role:'tune',frames:24,seed:1,epochMs:1800000000000,input:[]},
    {id:'holdout',role:'holdout',frames:25,seed:2,epochMs:1800000000000,input:[]}
  ]};
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'coverage-ranked-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const out=path.join(root,'result'),report=await run(buffer,out,manifest,{autoProposals:4,autoCandidates:2});
  assert.equal(report.coverage.status,'match');
  assert.deepEqual(report.coverage.scenarios.map(s=>s.id),['tune']);
  assert.ok(report.auto.ranked>0);
  assert.ok(report.auto.considered.length>0);
  assert.equal(report.auto.forwarded,0);
  assert.ok(report.auto.considered.every(row=>row.status==='duplicate-output'));
  assert.equal(report.selected,'baseline');
  const winner=report.results.find(r=>r.name===report.selected);
  assert.equal(winner.origin,'baseline');
  assert.deepEqual(winner.checks.map(x=>[x.role,x.match]),[['tune',true],['holdout',true]]);
  assert.doesNotMatch(await fs.readFile(path.join(out,'project','actors/actor_arrow/actor_arrow.gd'),'utf8'),/coverage_hit/);
  await assert.rejects(fs.access(path.join(out,'project','coverage-sites.json')));
  await fs.access(path.join(out,'coverage-counts.json'));
});

test('native typed arithmetic removes only a proved float conversion, preserves mixed dynamic arguments',async()=>{
  const buffer=await edit(b=>{
    b.move.inputs.DX=[3,'addition',[4,'0']];b.amount.parent='addition';
    b.addition={opcode:'operator_add',parent:'move',next:null,inputs:{NUM1:[3,'amount',[4,'0']],NUM2:[1,[4,'1']]},fields:{},shadow:false,topLevel:false};
  });
  const source=await prepare(buffer),id='["Arrow","procedure","Wadvance %s"]';
  const policy=patch=>({format:'tw2gd/entry-profile-1',source:source.sourceHash,entries:{[id]:patch}});
  const ordinary=await emit(source,{entryProfile:policy({collapseCasts:false})}),native=await emit(source,{entryProfile:policy({nativeTypedArithmetic:true,collapseCasts:false})});
  assert.match(ordinary.files.get('actors/actor_arrow/actor_arrow.gd'),/sMath\.add\(arg_distance, 1\.0\)/);
  assert.match(native.files.get('actors/actor_arrow/actor_arrow.gd'),/arg_distance \+ 1\.0/);
  const dynamic=await emit(source,{entryProfile:policy({nativeTypedArithmetic:true,numericParameters:false,numericArguments:false,collapseCasts:false})});
  assert.match(dynamic.files.get('actors/actor_arrow/actor_arrow.gd'),/arg_distance: Variant/);
  assert.match(dynamic.files.get('actors/actor_arrow/actor_arrow.gd'),/sMath\.add\(arg_distance, 1\.0\)/);
  const division=await prepare(await edit(b=>{
    b.move.inputs.DX=[3,'division',[4,'0']];b.amount.parent='division';
    b.division={opcode:'operator_divide',parent:'move',next:null,inputs:{NUM1:[3,'amount',[4,'0']],NUM2:[1,[4,'0']]},fields:{},shadow:false,topLevel:false};
  }));
  const guarded=await emit(division,{entryProfile:{format:'tw2gd/entry-profile-1',source:division.sourceHash,entries:{[id]:{nativeTypedArithmetic:true,collapseCasts:false}}}});
  assert.match(guarded.files.get('actors/actor_arrow/actor_arrow.gd'),/sMath\.divide\(arg_distance, 0\.0\)/);
});

test('coverage-only observation fault suppresses automatic candidates and retains validated clean baseline',async t=>{
  const buffer=await demo(),source=await prepare(buffer);
  const manifest={format:'tw2gd/replay-scenarios-1',source:source.sourceHash,scenarios:[
    {id:'tune',role:'tune',frames:24,seed:1,epochMs:1800000000000,input:[]},
    {id:'holdout',role:'holdout',frames:25,seed:2,epochMs:1800000000000,input:[]}
  ]};
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'coverage-fault-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const originalSpawn=cp.spawnSync;
  cp.spawnSync=((command,args,options)=>{
    const result=originalSpawn(command,args,options),argv=(args||[]).map(String);
    if(argv.some(x=>x.startsWith('--coverage-frames='))){
      result.stdout=String(result.stdout||'').replace(/^TW2GD_BEHAVIOR (.+)$/m,(_,json)=>{
        const row=JSON.parse(json);row[1][0].state.x+=12345;
        return 'TW2GD_BEHAVIOR '+JSON.stringify(row);
      });
    }
    return result;
  }) as typeof cp.spawnSync;
  syncBuiltinESMExports();
  try{
    const out=path.join(root,'result'),report=await run(buffer,out,manifest,{autoProposals:2});
    assert.equal(report.coverage.status,'mismatch');
    assert.equal(report.auto,null);
    assert.equal(report.selected,'baseline');
    await fs.access(path.join(out,'counterexample-coverage-tune.json'));
    await assert.rejects(fs.access(path.join(out,'coverage-counts.json')));
  }finally{cp.spawnSync=originalSpawn;syncBuiltinESMExports();}
});
