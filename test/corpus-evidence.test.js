const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {demo}=require('./helpers');
const {prepare}=require('../src/compiler');
const {run,corpusPlan}=require('../src/lab/coverage-corpus');
const {resumeSeeds}=require('../src/lab/corpus-resume');
const {bucketFor,lookupEvidence,saveEvidence}=require('../src/lab/corpus-evidence');
const {sha256,inputHash,renderer,turboWarp}=require('../src/lab/trajectory');

test('cache revalidates raw clean/probe/original bytes and rejects corruption or a different binding',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'corpus-evidence-test-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const source='source',binding={format:'tw2gd/corpus-evidence-1',source,fps:30,clean:'a',probe:'b',coverage:'c',engine:{version:'test'},verifier:'d'};
  const s={frames:2,seed:1,epochMs:10,input:[]};
  const coverage={format:'tw2gd/coverage-sites-1',source,sites:[{index:0}]};
  const clean='TW2GD_BEHAVIOR [0,[1]]\nTW2GD_BEHAVIOR [1,[2]]\n';
  const probe=clean+'TW2GD_COVERAGE [1,[3]]\n';
  // Synthetic reference purely tests the evidence parser, not a VM claim.
  const bytes=Buffer.from('{"frame":0,"state":[1],"rng":[]}\n{"frame":1,"state":[2],"rng":[]}\n');
  const reference={bytes,metaBytes:Buffer.from(JSON.stringify({format:'tw2gd/browser-reference-1',complete:true,source,input:inputHash([]),
    seed:1,epochMs:10,frames:2,fps:30,turboWarp,renderer,bundleSha256:'a'.repeat(64),output:sha256(bytes)}))};
  const id=await saveEvidence(root,binding,coverage,s,clean,probe,reference);
  const valid=await lookupEvidence(root,binding,coverage,s);
  assert.deepEqual(valid.evidence.counts,[3]);assert.ok(valid.evidence.reference);
  assert.equal((await lookupEvidence(root,{...binding,clean:'changed'},coverage,s)).evidence,null);
  assert.equal((await lookupEvidence(root,binding,coverage,{...s,seed:2})).evidence,null);
  await assert.rejects(saveEvidence(root,binding,coverage,s,clean,probe.replace('[1,[2]]','[1,[9]]'),reference),/trajectory differs/);
  const file=path.join(bucketFor(root,binding,s),id,'probe.log.gz');
  await fs.writeFile(file,'corrupt');
  const bad=await lookupEvidence(root,binding,coverage,s);
  assert.equal(bad.evidence,null);assert.equal(bad.rejected,1);
  const replacement=await saveEvidence(root,binding,coverage,s,clean,probe,reference);
  assert.notEqual(replacement,id);assert.equal((await fs.readFile(file,'utf8')),'corrupt');
  assert.deepEqual((await lookupEvidence(root,binding,coverage,s)).evidence.counts,[3]);
});

test('resume imports scenarios, never earlier coverage totals, and permits distinct horizons',async t=>{
  const source=await prepare(await demo()),root=await fs.mkdtemp(path.join(os.tmpdir(),'corpus-resume-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const old=path.join(root,'report.json');
  const scenario={seed:1,epochMs:1800000000000,input:[],status:'accepted',nativeMatch:true};
  await fs.writeFile(old,JSON.stringify({format:'tw2gd/coverage-corpus-report-1',source:source.sourceHash,
    native:{entries:{hit:999999}},results:[{...scenario,id:'a',frames:2},{...scenario,id:'b',frames:3},
      {...scenario,id:'bad',frames:4,status:'original-mismatch'}]}));
  const previous=await resumeSeeds([old],source.sourceHash);
  assert.equal(previous.length,2);
  const planned=corpusPlan({format:'tw2gd/coverage-corpus-1',source:source.sourceHash,seeds:[]},source.sourceHash,source,previous);
  assert.deepEqual(planned.seeds.map(s=>s.frames),[2,3]);
  await assert.rejects(resumeSeeds([old],'different'),/match source/);
});

test('real Godot cache makes replay incremental without trusting old report counters',async t=>{
  const buffer=await demo(),source=await prepare(buffer);
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'corpus-cache-live-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const cache=path.join(root,'cache'),old=path.join(root,'old.json');
  const s={id:'seed',frames:5,seed:1,epochMs:1800000000000,input:[]};
  await fs.writeFile(old,JSON.stringify({format:'tw2gd/coverage-corpus-report-1',source:source.sourceHash,
    native:{entries:{hit:99999}},results:[{...s,status:'accepted',nativeMatch:true}]}));
  const raw={format:'tw2gd/coverage-corpus-1',source:source.sourceHash,seeds:[],mutations:{maxDepth:0}};
  const first=await run(buffer,path.join(root,'first'),raw,{budget:1,cacheDir:cache,resume:[old]});
  assert.equal(first.cache.hits,0);assert.equal(first.cache.liveProbeRuns,1);assert.equal(first.cache.liveCleanRuns,1);
  assert.equal(first.cache.recordsWritten,1);assert.ok(first.native.entries.hit<99999);
  const second=await run(buffer,path.join(root,'second'),raw,{budget:1,cacheDir:cache,resume:[path.join(root,'first','report.json')]});
  assert.equal(second.cache.hits,1);assert.equal(second.cache.liveProbeRuns,0);assert.equal(second.cache.liveCleanRuns,0);
  assert.deepEqual(second.native,first.native);assert.equal(second.results[0].nativeReplay,'cache');
  assert.equal(second.evidenceBinding,first.evidenceBinding);
  // A newly supplied conflicting reference cannot be hidden by a cache hit.
  const badFile=path.join(root,'new-reference.jsonl');
  const bytes=Buffer.from(Array.from({length:s.frames},(_,frame)=>JSON.stringify({frame,state:[],rng:[]})).join('\n')+'\n');
  await fs.writeFile(badFile,bytes);
  await fs.writeFile(badFile+'.meta.json',JSON.stringify({format:'tw2gd/browser-reference-1',complete:true,source:source.sourceHash,
    input:inputHash(s.input),seed:s.seed,epochMs:s.epochMs,frames:s.frames,fps:30,turboWarp,renderer,bundleSha256:'a'.repeat(64),output:sha256(bytes)}));
  const conflicting=path.join(root,'conflict');
  await assert.rejects(run(buffer,conflicting,{...raw,seeds:[{...s,reference:badFile}]},{budget:1,cacheDir:cache}),/No valid corpus path/);
  const conflict=JSON.parse(await fs.readFile(path.join(conflicting,'report.json'),'utf8'));
  assert.equal(conflict.cache.hits,1);assert.equal(conflict.cache.liveCleanRuns,0);
  assert.equal(conflict.results[0].status,'original-mismatch');
  assert.equal(conflict.native.entries.hit,0);
  const binding=JSON.parse(await fs.readFile(path.join(root,'first','evidence-binding.json'),'utf8'));
  const bucket=bucketFor(cache,binding,s),record=(await fs.readdir(bucket)).find(x=>x.startsWith('record-'));
  await fs.writeFile(path.join(bucket,record,'clean.log.gz'),'corrupt');
  const third=await run(buffer,path.join(root,'third'),raw,{budget:1,cacheDir:cache,resume:[old]});
  assert.equal(third.cache.hits,0);assert.equal(third.cache.rejectedRecords,1);
  assert.equal(third.cache.liveCleanRuns,1);assert.deepEqual(third.native,first.native);
});
