const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process');
const {prepare,emit,writeProject}=require('../compiler');
const {scenariosFor}=require('./entry-replay');
const {inputHash,runGodot,parseTrajectory,readReference,compareNative,compareOriginal}=require('./trajectory');
const {parseCoverage,summarizeCoverage}=require('./coverage-analysis');
const {validateMutationOptions,newSites,include,Frontier,coverageGaps,inputVocabulary}=require('./corpus-search');

function unionSummary(coverage,union){
  const summary=summarizeCoverage(coverage,union);
  // A corpus union is a set, not a summed execution trace.
  summary.byEntry=summary.byEntry.map(({entryHits,...row})=>({...row,entryReached:entryHits>0}));
  return summary;
}

function corpusPlan(raw,sourceHash,irSource){
  if(raw?.format!=='tw2gd/coverage-corpus-1'||raw.source!==sourceHash||!Array.isArray(raw.seeds)||!raw.seeds.length||raw.seeds.length>12)
    throw Error('Corpus manifest must match source and contain 1–12 seed paths');
  const seeds=scenariosFor({format:'tw2gd/replay-scenarios-1',source:sourceHash,
    scenarios:raw.seeds.map(s=>({...s,role:'tune'}))},sourceHash);
  const options=validateMutationOptions({...raw.mutations,...(raw.mutations?.keys===undefined&&irSource?{keys:inputVocabulary(irSource)}:{})});
  if(seeds.some(s=>s.frames>options.maxFrames))throw Error('Seed exceeds mutation frame limit');
  return {seeds,options};
}

async function run(buffer,out,raw,{budget=8,oracle=false,referenceDir=process.cwd(),oracleTimeout=210000}={}){
  if(!Number.isInteger(budget)||budget<1||budget>48)throw Error('Coverage corpus budget must be 1–48');
  const source=await prepare(buffer),{seeds,options}=corpusPlan(raw,source.sourceHash,source);
  if(budget<seeds.length)throw Error('Budget must allow every seed');
  const fps=source.ir.config.framerate;
  // Validate supplied original references before running any scenario.
  const references=new Map();
  for(const s of seeds)if(s.reference){
    const file=path.resolve(referenceDir,s.reference);
    references.set(s.id,readReference(await fs.readFile(file),JSON.parse(await fs.readFile(file+'.meta.json','utf8')),source.sourceHash,s,fps));
  }
  const clean=await emit(source),probe=await emit(source,{coverageProbe:true});
  if(clean.ir.errors.length||probe.ir.errors.length)throw Error(JSON.stringify([...clean.ir.errors,...probe.ir.errors]));
  const coverage=JSON.parse(probe.files.get('coverage-sites.json'));
  if(coverage.source!==source.sourceHash)throw Error('Coverage source mismatch');
  const nativeUnion=coverage.sites.map(()=>0),originalUnion=coverage.sites.map(()=>0);
  const frontier=new Frontier(seeds,options),rows=[],accepted=[];
  await fs.mkdir(path.dirname(out),{recursive:true});await fs.mkdir(out);
  const save=(name,data)=>fs.writeFile(path.join(out,name),JSON.stringify(data,null,2)+'\n',{flag:'wx'});
  const checkpoint=async(name,data)=>{
    const file=path.join(out,name),pending=file+'.pending';
    await fs.writeFile(pending,JSON.stringify(data,null,2)+'\n');
    await fs.rename(pending,file);
  };
  const reportData=()=>({format:'tw2gd/coverage-corpus-report-1',source:source.sourceHash,budget,attempted:rows.length,
    mutationOptions:options,results:rows,accepted:accepted.length,
    native:unionSummary(coverage,nativeUnion),original:unionSummary(coverage,originalUnion),
    limits:['generated-entry and statement coverage only','native probe must match clean before promotion',
      'original-matched union contains generated sites reached on paths matched against complete original reference',
      'no holdout independence or pixel/audio equivalence claim']});
  const countsData=()=>({format:'tw2gd/corpus-counts-1',source:source.sourceHash,accepted,nativeUnion,originalUnion});
  await save('coverage-sites.json',coverage);
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'tw2gd-corpus-'));
  try{
    const cleanDir=path.join(tmp,'clean'),probeDir=path.join(tmp,'probe'),sourceFile=path.join(tmp,'source.sb3');
    await fs.writeFile(sourceFile,buffer);
    await writeProject(cleanDir,clean);await writeProject(probeDir,probe);
    runGodot(cleanDir,['--import']);runGodot(probeDir,['--import']);
    const launch=(dir,s,input,coverageProbe=false)=>runGodot(dir,['--fixed-fps',String(fps),'--quit-after',String(s.frames+1),'--',
      '--rng-seed='+s.seed,'--clock-epoch-ms='+s.epochMs,'--trace-rng','--trace-behavior','--render-semantics','--replay-input='+input,
      ...(coverageProbe?['--coverage-frames='+s.frames]:[])]);
    for(let attempt=0;attempt<budget;attempt++){
      const s=frontier.next();if(!s)break;
      const row={id:s.id,parent:s.parent,mutation:s.mutation,depth:s.depth,frames:s.frames,seed:s.seed,epochMs:s.epochMs,
        input:s.input,inputHash:inputHash(s.input),status:'error',originalStatus:'not-checked'};rows.push(row);
      try{
        const input=path.resolve(out,'input-'+s.id+'.json');await fs.writeFile(input,JSON.stringify(s.input,null,2)+'\n',{flag:'wx'});
        const log=launch(probeDir,s,input,true),trace=parseTrajectory(log,s.frames),counts=parseCoverage(log,s.frames,coverage);
        const added=newSites(counts,nativeUnion);
        row.proposedGain=added.length;row.rng=trace.rng.length;
        const canVerifyOriginal=oracle||references.has(s.id);
        const originalGap=canVerifyOriginal?newSites(counts,originalUnion).length:0;
        row.proposedOriginalGain=originalGap;
        // Uninteresting mutations cannot influence the frontier. Always
        // validate seeds, even when their sites already occur elsewhere.
        if(!added.length&&!originalGap&&s.depth>0){row.status='no-gain';continue;}
        const actual=parseTrajectory(launch(cleanDir,s,input),s.frames);
        const nativeDiff=compareNative(actual,trace);
        if(nativeDiff){
          row.status='probe-mismatch';await save('counterexample-'+s.id+'.json',{source:source.sourceHash,scenario:row,...nativeDiff});continue;
        }
        row.nativeMatch=true;
        let ref=references.get(s.id);
        if(!ref&&oracle){
          const file=path.resolve(out,'original-'+s.id+'.jsonl');
          const p=spawnSync(process.execPath,[path.resolve(__dirname,'../../scripts/browser-oracle.js'),sourceFile,file,
            String(s.frames),input,String(s.seed)],{encoding:'utf8',timeout:oracleTimeout,maxBuffer:4*1024*1024,
              env:{...process.env,TW2GD_CLOCK_EPOCH_MS:String(s.epochMs)}});
          await fs.writeFile(path.join(out,'original-'+s.id+'.log'),(p.stdout||'')+(p.stderr||''));
          if(p.error||p.status!==0){
            row.originalStatus='oracle-error';row.originalError=String(p.error?.message||p.stderr||'original oracle failed').slice(-2000);
          }else{
            try{ref=readReference(await fs.readFile(file),JSON.parse(await fs.readFile(file+'.meta.json','utf8')),source.sourceHash,s,fps);}
            catch(err){row.originalStatus='reference-error';row.originalError=err.message;}
          }
        }
        if(ref){
          const diff=compareOriginal(ref,actual);
          if(diff){
            // Preserve a genuine divergence, but quarantine the path rather
            // than treating divergent native behavior as source coverage.
            row.originalStatus='mismatch';row.status='original-mismatch';
            await save('counterexample-'+s.id+'.json',{source:source.sourceHash,scenario:row,...diff});continue;
          }
          row.originalStatus='match';
          row.originalNewSites=newSites(counts,originalUnion);row.originalGain=row.originalNewSites.length;include(originalUnion,counts);
        }
        include(nativeUnion,counts);row.gain=added.length;row.newSites=added;
        row.newEntries=added.filter(i=>coverage.sites[i].kind==='entry').length;row.newStatements=added.length-row.newEntries;row.status='accepted';
        accepted.push({id:s.id,counts,originalStatus:row.originalStatus});
        frontier.expand(s,Math.max(added.length,row.originalGain||0));
      }catch(err){row.status='error';row.message=String(err.message).slice(0,4000);}
      finally{
        await checkpoint('report.partial.json',reportData());
        await checkpoint('coverage-counts.partial.json',countsData());
        console.log(row.id,row.status,'gain',row.gain??0,'original',row.originalStatus,row.originalGain??0);
      }
    }
  }finally{await fs.rm(tmp,{recursive:true,force:true});}
  const report=reportData();
  await save('coverage-counts.json',countsData());
  await save('report.json',report);
  await save('coverage-gaps.json',coverageGaps(source,coverage,nativeUnion,originalUnion));
  if(!accepted.length)throw Error('No valid corpus path');
  return report;
}

async function main(){
  const [file,manifest,out,...args]=process.argv.slice(2);
  if(!file||!manifest||!out||args.some(a=>a!=='--oracle'&&!/^--budget=/.test(a)))
    throw Error('Usage: npm run coverage-corpus -- INPUT.sb3 corpus.json NEW_DIR [--budget=8] [--oracle]');
  const report=await run(await fs.readFile(file),out,JSON.parse(await fs.readFile(manifest,'utf8')),{
    budget:Number(args.find(a=>a.startsWith('--budget='))?.slice(9)||8),oracle:args.includes('--oracle'),
    referenceDir:path.dirname(path.resolve(manifest))});
  console.log(JSON.stringify({accepted:report.accepted,native:{entries:report.native.entries,statements:report.native.statements},
    original:{entries:report.original.entries,statements:report.original.statements}},null,2));
}
if(require.main===module)main().catch(err=>{console.error(err.message);process.exitCode=1;});
module.exports={run,corpusPlan};
