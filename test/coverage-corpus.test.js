const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {prepare}=require('../src/compiler');
const {edit,demo}=require('./helpers');
const {mutations,scenarioKey,validateMutationOptions,Frontier,newSites,include}=require('../src/lab/corpus-search');
const {run,corpusPlan}=require('../src/lab/coverage-corpus');

test('bounded deterministic mutations preserve prefix, event ordering and horizon',()=>{
  const options=validateMutationOptions({keys:['space'],durations:[3],extensions:[5],maxFrames:30,settle:4,maxDepth:1});
  const seed={id:'root',depth:0,frames:10,seed:1,epochMs:10,input:[[1,'key','x',true],[4,'key','x',false],[4,'key','z',true],[8,'key','z',false]]};
  const a=mutations(seed,options),b=mutations(seed,options);
  assert.deepEqual(a,b);assert.equal(a.length,3);
  const extended=a.find(s=>s.mutation.type==='extend-hold');
  assert.deepEqual(extended.input,[[1,'key','x',true],[4,'key','x',false],[4,'key','z',true],[13,'key','z',false]]);
  assert.equal(extended.frames,15);
  const appended=a.find(s=>s.mutation.type==='append-pulse');
  assert.deepEqual(appended.input.slice(0,seed.input.length),seed.input);
  assert.deepEqual(appended.input.slice(-2),[[10,'key','space',true],[13,'key','space',false]]);
  assert.equal(mutations(appended,options).length,0);
  assert.notEqual(scenarioKey(seed),scenarioKey(extended));
  assert.deepEqual(newSites([1,0,3],[0,1,1]),[0]);
  const union=[0,1,1];include(union,[1,0,3]);assert.deepEqual(union,[1,1,1]);
  const frontier=new Frontier([seed],options);
  assert.equal(frontier.next().id,'root');
  frontier.expand(seed,2);assert.equal(frontier.next().mutation.type,'extend-horizon');
  assert.equal(frontier.next().mutation.type,'append-pulse');
});

test('corpus manifest rejects stale source and horizons beyond budget',async()=>{
  const source=await prepare(await demo());
  const raw={format:'tw2gd/coverage-corpus-1',source:source.sourceHash,seeds:[
    {id:'a',frames:6,seed:1,epochMs:10,input:[]}
  ],mutations:{maxFrames:8}};
  assert.equal(corpusPlan(raw,source.sourceHash).seeds.length,1);
  assert.throws(()=>corpusPlan({...raw,source:'stale'},source.sourceHash),/match source/);
  assert.throws(()=>corpusPlan({...raw,mutations:{maxFrames:5}},source.sourceHash),/frame limit/);
});

test('actual key-input mutation discovers new generated sites and is replay-validated',async t=>{
  const buffer=await edit(b=>{
    b.key={opcode:'event_whenkeypressed',next:'keyMove',parent:null,inputs:{},fields:{KEY_OPTION:['space',null]},
      shadow:false,topLevel:true,x:0,y:0};
    b.keyMove={...b.up,parent:'key',next:null};
  });
  const source=await prepare(buffer);
  const {inputVocabulary}=require('../src/lab/corpus-search');
  assert.ok(inputVocabulary(source).includes('space'));
  const raw={format:'tw2gd/coverage-corpus-1',source:source.sourceHash,
    seeds:[{id:'seed',frames:2,seed:1,epochMs:1800000000000,input:[]}],
    mutations:{keys:['space'],durations:[2],extensions:[1],settle:3,maxFrames:12,maxDepth:1}};
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'coverage-corpus-test-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const out=path.join(root,'result'),report=await run(buffer,out,raw,{budget:3});
  assert.equal(report.attempted,3);
  const mutation=report.results.find(r=>r.mutation?.type==='append-pulse');
  assert.equal(mutation.status,'accepted');assert.equal(mutation.nativeMatch,true);
  assert.ok(mutation.newEntries>0);
  assert.ok(report.native.entries.hit>0);
  assert.equal(report.original.entries.hit,0);
  assert.equal(mutation.originalStatus,'not-checked');
  const data=JSON.parse(await fs.readFile(path.join(out,'coverage-counts.json'),'utf8'));
  assert.ok(data.accepted.some(x=>x.id===mutation.id));
  const gaps=JSON.parse(await fs.readFile(path.join(out,'coverage-gaps.json'),'utf8'));
  const keyGap=gaps.entries.find(x=>x.owner==='key');
  assert.deepEqual(keyGap.publicInput,{kind:'key',key:'space'});
  assert.equal(keyGap.nativeEntry,true);
  assert.equal(keyGap.originalEntry,false);
  assert.ok((await fs.readFile(path.join(out,'report.partial.json'),'utf8')).includes('coverage-corpus-report-1'));
});

test('mouse mutations use explicit coordinates and never overlap a held click',()=>{
  const options=validateMutationOptions({keys:[],mousePoints:[[20,-30]],durations:[2],extensions:[1],maxFrames:20,settle:2});
  const seed={id:'s',depth:0,frames:5,seed:1,epochMs:10,input:[]};
  const click=mutations(seed,options).find(x=>x.mutation.type==='append-click');
  assert.deepEqual(click.input,[[5,'mouse',20,-30,true],[7,'mouse',20,-30,false]]);
  assert.ok(!mutations({...seed,input:[[0,'mouse',20,-30,true]]},options).some(x=>x.mutation.type==='append-click'));
});

test('original-divergent path is quarantined and cannot enter either coverage union',async t=>{
  const buffer=await demo(),source=await prepare(buffer);
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'coverage-corpus-original-fault-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const {sha256,inputHash,renderer,turboWarp}=require('../src/lab/trajectory');
  const file=path.join(root,'bad.jsonl'),bytes=Buffer.from('{"frame":0,"state":[],"rng":[]}\n{"frame":1,"state":[],"rng":[]}\n');
  await fs.writeFile(file,bytes);
  await fs.writeFile(file+'.meta.json',JSON.stringify({format:'tw2gd/browser-reference-1',complete:true,source:source.sourceHash,
    input:inputHash([]),seed:1,epochMs:1800000000000,frames:2,fps:30,turboWarp,renderer,bundleSha256:'a'.repeat(64),output:sha256(bytes)}));
  const raw={format:'tw2gd/coverage-corpus-1',source:source.sourceHash,
    seeds:[{id:'seed',frames:2,seed:1,epochMs:1800000000000,input:[],reference:file}]};
  const out=path.join(root,'result');
  await assert.rejects(run(buffer,out,raw,{budget:1}),/No valid corpus path/);
  const report=JSON.parse(await fs.readFile(path.join(out,'report.json'),'utf8'));
  assert.equal(report.results[0].nativeMatch,true);
  assert.equal(report.results[0].status,'original-mismatch');
  assert.equal(report.native.statements.hit,0);
  assert.equal(report.original.statements.hit,0);
  await fs.access(path.join(out,'counterexample-seed.json'));
});
