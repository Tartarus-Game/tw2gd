const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {prepare,emit}=require('../src/compiler');
const {edit}=require('./helpers');
const {run,scenariosFor}=require('../src/lab/entry-replay');
const {sha256,inputHash,renderer,turboWarp,parseTrajectory,readReference,compareOriginal,compareNative}=require('../src/lab/trajectory');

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
  const buffer=await edit(b=>{
    b.move.inputs.DX=[3,'addition',[4,'0']];b.amount.parent='addition';
    b.addition={opcode:'operator_add',parent:'move',next:null,inputs:{NUM1:[3,'amount',[4,'0']],NUM2:[1,[4,'1']]},fields:{},shadow:false,topLevel:false};
  });
  const source=await prepare(buffer);
  const manifest={format:'tw2gd/replay-scenarios-1',source:source.sourceHash,scenarios:[
    {id:'training',role:'tune',frames:24,seed:1,epochMs:1800000000000,input:[]},
    {id:'held',role:'holdout',frames:25,seed:2,epochMs:1800000000000,input:[]}
  ]};
  const candidate={format:'tw2gd/entry-profile-1',source:source.sourceHash,entries:{'["Arrow","procedure","Wadvance %s"]':{arithmeticHelpers:false}}};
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
  assert.ok(selected.score.compatibilityCalls<report.results[0].score.compatibilityCalls);
  const output=JSON.parse(await fs.readFile(path.join(out,'selected-entry-profile.json'),'utf8'));
  const p=await emit(source,{entryProfile:output});
  assert.deepEqual(await fs.readFile(path.join(out,'project','actor_arrow.gd')),Buffer.from(p.files.get('actor_arrow.gd')));
});

test('injected holdout-only observation fault rejects tuned winner without reusing holdout for tuning',async t=>{
  const {buffer,manifest,candidate}=await fixture();
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'entry-replay-holdout-'));t.after(()=>fs.rm(temp,{recursive:true,force:true}));
  // Fault injection is confined to the output of the actual Godot executable
  // in this test. Baseline and tune output remain unmodified.
  const real=process.env.GODOT||'godot',wrapper=path.join(temp,'godot-wrapper');
  const script=`#!${process.execPath}
const {spawnSync}=require('node:child_process');
const args=process.argv.slice(2);
const p=spawnSync(${JSON.stringify(real)},args,{encoding:'utf8',maxBuffer:128*1024*1024});
let stdout=p.stdout||'';
if(args.some(x=>x.endsWith('/candidate-1'))&&args.some(x=>x.endsWith('/input-held.json'))){
  stdout=stdout.replace(/^TW2GD_BEHAVIOR (.+)$/m,(_,json)=>{
    const row=JSON.parse(json);
    row[1][0].state.x+=12345;
    return 'TW2GD_BEHAVIOR '+JSON.stringify(row);
  });
}
process.stdout.write(stdout);process.stderr.write(p.stderr||'');
process.exitCode=p.status??1;
`;
  await fs.writeFile(wrapper,script,{mode:0o755});
  const previous=process.env.GODOT;
  process.env.GODOT=wrapper;
  try {
    const out=path.join(temp,'result'),report=await run(buffer,out,manifest,{candidates:[candidate]});
    assert.equal(report.selected,'baseline');
    assert.equal(report.selectionReason,'holdout-rejected-candidate');
    assert.equal(report.results[1].status,'holdout-mismatch');
    assert.deepEqual(report.results[1].checks.map(x=>[x.role,x.match]),[['tune',true],['holdout',false]]);
    await fs.access(path.join(out,'counterexample-candidate-1-held.json'));
  }finally{if(previous===undefined)delete process.env.GODOT;else process.env.GODOT=previous;}
});
