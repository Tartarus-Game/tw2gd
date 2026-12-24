const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {prepare,emit,writeProject}=require('../src/compiler');
const {demo,edit}=require('./helpers');
const {runGodot,parseTrajectory,compareNative}=require('../src/lab/trajectory');
const {parseCoverage,summarizeCoverage,mergeCounts}=require('../src/lab/coverage-analysis');
const {run}=require('../src/lab/entry-replay');

test('coverage identities are stable and clean output never contains instrumentation',async()=>{
  const source=await prepare(await demo());
  const clean=await emit(source),probe=await emit(source,{coverageProbe:true}),compact=await emit(source,{coverageProbe:true,readability:false});
  assert.ok(!clean.files.has('coverage-sites.json'));
  assert.doesNotMatch(clean.files.get('actor_arrow.gd'),/coverage_hit/);
  assert.doesNotMatch(clean.files.get('main.gd').toString(),/coverage_emit/);
  const manifest=JSON.parse(probe.files.get('coverage-sites.json'));
  assert.deepEqual(manifest,JSON.parse(compact.files.get('coverage-sites.json')));
  const graph=JSON.parse(clean.files.get('control-flow.json'));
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

test('observed arithmetic proposal is automatically validated on tune and holdout without leaking counters',async t=>{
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
  assert.ok(report.auto.forwarded>0);
  const winner=report.results.find(r=>r.name===report.selected);
  assert.equal(winner.origin,'coverage-ranked');
  assert.deepEqual(winner.checks.map(x=>[x.role,x.match]),[['tune',true],['holdout',true]]);
  assert.doesNotMatch(await fs.readFile(path.join(out,'project','actor_arrow.gd'),'utf8'),/coverage_hit/);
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
  const ordinary=await emit(source),native=await emit(source,{entryProfile:policy({nativeTypedArithmetic:true})});
  assert.match(ordinary.files.get('actor_arrow.gd'),/sMath\.add\(arg_distance, 1\.0\)/);
  assert.match(native.files.get('actor_arrow.gd'),/arg_distance \+ 1\.0/);
  const dynamic=await emit(source,{entryProfile:policy({nativeTypedArithmetic:true,numericParameters:false,numericArguments:false})});
  assert.match(dynamic.files.get('actor_arrow.gd'),/arg_distance: Variant/);
  assert.match(dynamic.files.get('actor_arrow.gd'),/sMath\.add\(arg_distance, 1\.0\)/);
  const division=await prepare(await edit(b=>{
    b.move.inputs.DX=[3,'division',[4,'0']];b.amount.parent='division';
    b.division={opcode:'operator_divide',parent:'move',next:null,inputs:{NUM1:[3,'amount',[4,'0']],NUM2:[1,[4,'0']]},fields:{},shadow:false,topLevel:false};
  }));
  const guarded=await emit(division,{entryProfile:{format:'tw2gd/entry-profile-1',source:division.sourceHash,entries:{[id]:{nativeTypedArithmetic:true}}}});
  assert.match(guarded.files.get('actor_arrow.gd'),/sMath\.divide\(arg_distance, 0\.0\)/);
});

test('coverage-only observation fault suppresses automatic candidates and retains validated clean baseline',async t=>{
  const buffer=await demo(),source=await prepare(buffer);
  const manifest={format:'tw2gd/replay-scenarios-1',source:source.sourceHash,scenarios:[
    {id:'tune',role:'tune',frames:24,seed:1,epochMs:1800000000000,input:[]},
    {id:'holdout',role:'holdout',frames:25,seed:2,epochMs:1800000000000,input:[]}
  ]};
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'coverage-fault-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const wrapper=path.join(root,'godot-wrapper'),real=process.env.GODOT||'godot';
  const script=`#!${process.execPath}
const {spawnSync}=require('node:child_process');
const args=process.argv.slice(2);
const p=spawnSync(${JSON.stringify(real)},args,{encoding:'utf8',maxBuffer:128*1024*1024});
let stdout=p.stdout||'';
if(args.some(x=>x.startsWith('--coverage-frames='))) stdout=stdout.replace(/^TW2GD_BEHAVIOR (.+)$/m,(_,json)=>{
  const row=JSON.parse(json);row[1][0].state.x+=12345;return 'TW2GD_BEHAVIOR '+JSON.stringify(row);
});
process.stdout.write(stdout);process.stderr.write(p.stderr||'');process.exitCode=p.status??1;
`;
  await fs.writeFile(wrapper,script,{mode:0o755});
  const previous=process.env.GODOT;process.env.GODOT=wrapper;
  try{
    const out=path.join(root,'result'),report=await run(buffer,out,manifest,{autoProposals:2});
    assert.equal(report.coverage.status,'mismatch');
    assert.equal(report.auto,null);
    assert.equal(report.selected,'baseline');
    await fs.access(path.join(out,'counterexample-coverage-tune.json'));
    await assert.rejects(fs.access(path.join(out,'coverage-counts.json')));
  }finally{if(previous===undefined)delete process.env.GODOT;else process.env.GODOT=previous;}
});
