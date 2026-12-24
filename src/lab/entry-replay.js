const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {prepare,emit,writeProject}=require('../compiler');
const {entryProfiles}=require('../entry-profiles');
const {resolveReadability}=require('../readability');
const {resolveProfile}=require('../profiles');
const {score,better,projectDigest}=require('./entry-search');
const {sha256,inputHash,runGodot,parseTrajectory,readReference,compareOriginal,compareNative}=require('./trajectory');

function scenariosFor(raw,source){
  if(raw?.format!=='tw2gd/replay-scenarios-1'||raw.source!==source||!Array.isArray(raw.scenarios)||!raw.scenarios.length||raw.scenarios.length>16)
    throw Error('Scenario manifest must match source and contain 1–16 scenarios');
  const ids=new Set(),fingerprints=new Set();
  let totalFrames=0;
  return raw.scenarios.map(s=>{
    if(!s||typeof s.id!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(s.id)||ids.has(s.id)||!['tune','holdout'].includes(s.role)||
       !Number.isInteger(s.frames)||s.frames<1||s.frames>5000||!Number.isInteger(s.seed)||s.seed<0||s.seed>0xffffffff||
       !Number.isSafeInteger(s.epochMs)||s.epochMs<0||!Array.isArray(s.input)||s.input.length>10000||
       (s.reference!==undefined&&typeof s.reference!=='string'))throw Error('Invalid scenario '+s?.id);
    totalFrames+=s.frames;if(totalFrames>10000)throw Error('Scenario frame budget exceeded');
    ids.add(s.id);let last=-1;
    for(const e of s.input){
      if(!Array.isArray(e)||!Number.isInteger(e[0])||e[0]<last||e[0]<0||e[0]>=s.frames)throw Error('Invalid input frame in '+s.id);
      last=e[0];
      const key=e[1]==='key'&&e.length===4&&typeof e[2]==='string'&&typeof e[3]==='boolean';
      const mouse=e[1]==='mouse'&&e.length===5&&Number.isFinite(e[2])&&Number.isFinite(e[3])&&typeof e[4]==='boolean';
      if(!key&&!mouse)throw Error('Unsupported input in '+s.id);
    }
    // Changing only the horizon does not make a second input independent.
    const fingerprint=sha256(JSON.stringify([s.seed,s.epochMs,s.input]));
    if(fingerprints.has(fingerprint))throw Error('Duplicate scenario input/seed/clock: '+s.id);
    fingerprints.add(fingerprint);
    return {...s,fingerprint};
  });
}

function fullOverlay(source,raw){
  const {manifest}=entryProfiles(source.ir.targets,source.sourceHash,resolveProfile(),resolveReadability(true),raw);
  return {format:'tw2gd/entry-profile-1',source:source.sourceHash,entries:Object.fromEntries(manifest.entries.map(e=>[e.id,e.settings]))};
}

async function run(buffer,out,raw,{candidates=[],referenceDir=process.cwd()}={}){
  if(!Array.isArray(candidates)||candidates.length>16)throw Error('Expected at most 16 candidate profiles');
  const source=await prepare(buffer), scenarios=scenariosFor(raw,source.sourceHash);
  if(!scenarios.some(s=>s.role==='tune')||!scenarios.some(s=>s.role==='holdout'))
    throw Error('Require distinct tune and holdout scenarios');
  const fps=source.ir.config.framerate;
  const overlays=[fullOverlay(source),...candidates.map(c=>fullOverlay(source,c))];
  const reference=new Map();
  for(const s of scenarios)if(s.reference){
    const file=path.resolve(referenceDir,s.reference);
    reference.set(s.id,readReference(await fs.readFile(file),JSON.parse(await fs.readFile(file+'.meta.json','utf8')),source.sourceHash,s,fps));
  }
  await fs.mkdir(path.dirname(out),{recursive:true});
  await fs.mkdir(out);
  const save=(name,data)=>fs.writeFile(path.join(out,name),JSON.stringify(data,null,2)+'\n',{flag:'wx'});
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'tw2gd-entry-replay-'));
  const rows=[],baseline=new Map(),seen=new Map(),inputFiles=new Map();
  let selected=null,chosen=null,baselineProject=null;
  try{
    for(const s of scenarios){
      const file=path.join(tmp,'input-'+s.id+'.json');
      await fs.writeFile(file,JSON.stringify(s.input));inputFiles.set(s.id,file);
    }
    const execute=(dir,s)=>{
      const args=['--fixed-fps',String(fps),'--quit-after',String(s.frames+1),'--',
        '--rng-seed='+s.seed,'--clock-epoch-ms='+s.epochMs,'--trace-rng','--trace-behavior','--render-semantics','--replay-input='+inputFiles.get(s.id)];
      return parseTrajectory(runGodot(dir,args),s.frames);
    };
    const check=async(row,dir,s,isBaseline)=>{
      const actual=execute(dir,s),original=reference.get(s.id);
      let diff=isBaseline?null:compareNative(baseline.get(s.id),actual);
      const nativeMatch=!diff;
      const originalDiff=!diff&&original?compareOriginal(original,actual):null;
      const originalMatch=nativeMatch&&original?!originalDiff:null;
      if(!diff&&originalDiff)diff=originalDiff;
      const result={scenario:s.id,role:s.role,frames:actual.state.length,rng:actual.rng.length,
        nativeMatch,originalMatch,match:!diff};
      row.checks.push(result);
      if(diff)await save('counterexample-'+row.name+'-'+s.id+'.json',{source:source.sourceHash,scenario:s.id,overlay:row.overlay,...diff});
      if(isBaseline&&result.match)baseline.set(s.id,actual);
      return result.match;
    };
    for(const [i,overlay] of overlays.entries()){
      if(i&&(!chosen||rows[0].status!=='match'))break;
      const row={name:i?'candidate-'+i:'baseline',overlay,checks:[],status:'error'};rows.push(row);
      try{
        const project=await emit(source,{entryProfile:overlay,readability:true});
        if(project.ir.errors.length)throw Error(JSON.stringify(project.ir.errors));
        row.score=score(project);row.digest=projectDigest(project);
        if(seen.has(row.digest)){row.status='duplicate-output';row.sameAs=seen.get(row.digest);continue;}
        seen.set(row.digest,row.name);
        const dir=path.join(tmp,row.name);await writeProject(dir,project);runGodot(dir,['--import']);
        // Baseline records both sets; candidates see only tune until final.
        let ok=true;
        for(const s of scenarios.filter(s=>!i||s.role==='tune'))if(!await check(row,dir,s,!i)){ok=false;break;}
        row.status=ok?(i?'tune-match':'match'):'mismatch';
        if(!i&&ok)baselineProject=project;
        if(ok&&(!chosen||better(row.score,chosen.row.score)))chosen={row,project,dir};
      }catch(err){row.status='error';row.message=String(err.message).slice(0,4000);}
    }
    if(chosen&&rows[0].status==='match'){
      // Holdout is consulted exactly once for the selected non-baseline
      // candidate; do not use its failure to tune another candidate.
      if(chosen.row.name!=='baseline'){
        try{
          let ok=true;
          for(const s of scenarios.filter(s=>s.role==='holdout'))if(!await check(chosen.row,chosen.dir,s,false)){ok=false;break;}
          if(!ok)chosen.row.status='holdout-mismatch';
          else {chosen.row.status='match';selected=chosen;}
        }catch(err){chosen.row.status='holdout-error';chosen.row.message=String(err.message).slice(0,4000);}
      }else selected=chosen;
      if(!selected){
        selected={row:rows[0],project:baselineProject};
      }
    }
  }finally{await fs.rm(tmp,{recursive:true,force:true});}
  const verifiedOriginal=selected?.row.checks.filter(c=>c.originalMatch===true).length??0;
  const report={format:'tw2gd/entry-replay-report-1',source:source.sourceHash,scenarios:scenarios.map(s=>({
    id:s.id,role:s.role,frames:s.frames,seed:s.seed,epochMs:s.epochMs,input:inputHash(s.input),hasOriginal:reference.has(s.id)})),
    results:rows,selected:selected?.row.name??null,
    originalReferences:reference.size,verifiedOriginal,
    originalCoverage:verifiedOriginal===scenarios.length?'all-scenarios':verifiedOriginal?'partial-scenarios':selected?'native-relative-only':'not-verified',
    selectionReason:selected?.row.name==='baseline'&&chosen?.row.name!=='baseline'?'holdout-rejected-candidate':selected?'best-matching-score':'baseline-failed',
    limits:['whole clean trajectories only; no independent closure proof','no GPU pixel or audio output proof','no FPS claim']};
  await save('report.json',report);
  if(!selected)throw Error('Baseline did not match; no project selected');
  await save('selected-entry-profile.json',selected.row.overlay);
  await writeProject(path.join(out,'project'),selected.project);
  return report;
}
async function main(){
  const [file,manifest,out,...args]=process.argv.slice(2);
  if(!file||!manifest||!out||args.some(a=>!a.startsWith('--candidate=')))
    throw Error('Usage: npm run entry-replay -- INPUT.sb3 scenarios.json NEW_DIR [--candidate=overlay.json]');
  const read=async p=>JSON.parse(await fs.readFile(p,'utf8'));
  const report=await run(await fs.readFile(file),out,await read(manifest),{
    candidates:await Promise.all(args.map(a=>read(a.slice(12)))),referenceDir:path.dirname(path.resolve(manifest))});
  console.log('Selected:',report.selected,';',report.originalCoverage);
}
if(require.main===module)main().catch(err=>{console.error(err.message);process.exitCode=1;});
module.exports={run,scenariosFor,fullOverlay};
