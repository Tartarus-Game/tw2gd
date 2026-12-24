const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {prepare,emit}=require('../src/compiler');
const {demo}=require('./helpers');
const {record}=require('../src/lab/record');
const {contract}=require('../src/lab/contract');
const {run}=require('../src/lab/entry');
const {baselineOverlay,normalizeOverlay,score,better,projectDigest}=require('../src/lab/entry-search');

test('entry search respects source identity and scores only actual code',async()=>{
  const source=await prepare(await demo()),base=baselineOverlay(source);
  assert.ok(Object.values(base.entries).every(x=>Object.values(x).every(v=>v===false)));
  const proc='["Arrow","procedure","Wadvance %s"]';
  assert.throws(()=>normalizeOverlay(source,{...base,source:'stale'}),/match this SB3/);
  assert.throws(()=>normalizeOverlay(source,{...base,entries:{[proc]:{numericArguments:true}}}),/probe-equivalent/);
  const a={files:new Map([['actor_x.gd','var x = sMath.number(a) # sMath.fake()\nvar s = "sMath.fake()\\"x"']])};
  const b={files:new Map([['actor_x.gd','var x = a\nvar s = "sMath.fake()\\"x"']])};
  assert.equal(score(a).compatibilityCalls,1);
  assert.equal(score(b).compatibilityCalls,0);
  assert.ok(better(score(b),score(a)));
  const digest=projectDigest(a);
  a.files.set('source-map.json','arbitrary metadata');
  assert.equal(projectDigest(a),digest);
  a.files.set('runtime-data.json','different runtime data');
  assert.notEqual(projectDigest(a),digest);
});

test('bounded search independently validates probe, closure and clean project; exported policy reproduces code',async t=>{
  const buffer=await demo(),source=await prepare(buffer);
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'entry-search-test-'));t.after(()=>fs.rm(temp,{recursive:true,force:true}));
  const out=path.join(temp,'search');
  const report=await run(buffer,out,{budget:4});
  assert.ok(report.selected);
  assert.ok(report.validated<=4);
  const winner=report.results.find(x=>x.name===report.selected);
  assert.equal(winner.status,'match');
  assert.deepEqual(winner.checks.map(x=>[x.phase,x.match]),[['probe',true],['closure',true],['clean',true]]);
  assert.ok(report.results.some(r=>r.name!=='baseline'&&r.status==='match'));
  assert.ok(better(winner.score,report.results[0].score));
  const overlay=JSON.parse(await fs.readFile(path.join(out,'selected-entry-profile.json'),'utf8'));
  const reproduced=await emit(source,{entryProfile:overlay});
  for(const [name,data] of reproduced.files)
    assert.deepEqual(await fs.readFile(path.join(out,'project',name)),Buffer.from(data),name);
  assert.doesNotMatch(await fs.readFile(path.join(out,'project','actor_arrow.gd'),'utf8'),/clock\.capture/);
});

test('a false reference is not silently accepted; baseline rejection retains counterexample',async t=>{
  const buffer=await demo(),source=await prepare(buffer),meta=contract(source.ir,buffer);
  const events=record(buffer,meta.entry);
  // Corrupt a final observed state, outside the procedure footprint slices.
  events.at(-1)[4][0].variables['score-id']=123456;
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'entry-search-negative-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const out=path.join(root,'result');
  await assert.rejects(run(buffer,out,{saved:{meta,events},budget:1}),/Baseline did not match/);
  const report=JSON.parse(await fs.readFile(path.join(out,'report.json'),'utf8'));
  assert.equal(report.selected,null);
  assert.equal(report.results[0].phase,'probe');
  assert.equal(report.results[0].status,'mismatch');
  await fs.access(path.join(out,'counterexample-baseline.json'));
  await assert.rejects(fs.access(path.join(out,'project')));
});
