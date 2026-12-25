import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
import {prepare,emit,writeProject} from '../compiler.ts';
import {entryProfiles} from '../entry-profiles.ts';
import {resolveReadability} from '../readability.ts';
import {resolveProfile} from '../profiles.ts';
import {score,better,projectDigest} from './entry-search.ts';
import {parseCoverage,mergeCounts,summarizeCoverage,autoOverlays} from './coverage-analysis.ts';
import {sha256,inputHash,runGodot,parseTrajectory,readReference,compareOriginal,compareNative} from './trajectory.ts';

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

function fullOverlay(source,raw?: any){
  const {manifest}=entryProfiles(source.ir.targets,source.sourceHash,resolveProfile(),resolveReadability(true),raw);
  return {format:'tw2gd/entry-profile-1',source:source.sourceHash,entries:Object.fromEntries(manifest.entries.map(e=>[e.id,e.settings]))};
}

async function run(buffer,out,raw,{candidates=[],referenceDir=process.cwd(),coverage=false,autoProposals=0,autoCandidates=3}={}){
  if(!Number.isInteger(autoProposals)||autoProposals<0||autoProposals>24||!Number.isInteger(autoCandidates)||autoCandidates<1||autoCandidates>6)
    throw Error('auto-proposals must be 0–24 and auto-candidates 1–6');
  if(!Array.isArray(candidates)||candidates.length>16)throw Error('Expected at most 16 candidate profiles');
  const source=await prepare(buffer), scenarios=scenariosFor(raw,source.sourceHash);
  if(!scenarios.some(s=>s.role==='tune')||!scenarios.some(s=>s.role==='holdout'))
    throw Error('Require distinct tune and holdout scenarios');
  const fps=source.ir.config.framerate;
  const overlays=[fullOverlay(source),...candidates.map(c=>fullOverlay(source,c))];
  const origins=['baseline',...candidates.map(()=> 'manual')];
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
  let selected=null,chosen=null,baselineProject=null,coverageReport=null,autoReport=null;
  try{
    for(const s of scenarios){
      const file=path.join(tmp,'input-'+s.id+'.json');
      await fs.writeFile(file,JSON.stringify(s.input));inputFiles.set(s.id,file);
    }
    const launch=(dir,s,extra=[])=>{
      const args=['--fixed-fps',String(fps),'--quit-after',String(s.frames+1),'--',
        '--rng-seed='+s.seed,'--clock-epoch-ms='+s.epochMs,'--trace-rng','--trace-behavior','--render-semantics','--replay-input='+inputFiles.get(s.id),...extra];
      return runGodot(dir,args);
    };
    const execute=(dir,s)=>parseTrajectory(launch(dir,s),s.frames);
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
      const row: any={name:i?'candidate-'+i:'baseline',origin:origins[i],overlay,checks:[],status:'error'};rows.push(row);
      try{
        const project=await emit(source,{entryProfile:overlay,readability:true,sourceBound:true});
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
        if(!i&&ok&&(coverage||autoProposals)){
          coverageReport={status:'error',scenarios:[]};
          try {
            const instrumented=await emit(source,{entryProfile:overlay,readability:true,sourceBound:true,coverageProbe:true});
            if(instrumented.ir.errors.length)throw Error(JSON.stringify(instrumented.ir.errors));
            const manifest=JSON.parse(instrumented.files.get('coverage-sites.json'));
            if(manifest.source!==source.sourceHash)throw Error('Coverage manifest source mismatch');
            const probeDir=path.join(tmp,'coverage');await writeProject(probeDir,instrumented);runGodot(probeDir,['--import']);
            const counts=[];
            for(const s of scenarios.filter(x=>x.role==='tune')){
              const log=launch(probeDir,s,['--coverage-frames='+s.frames]),actual=parseTrajectory(log,s.frames);
              const nativeDiff=compareNative(baseline.get(s.id),actual),originalChecked=!nativeDiff&&reference.has(s.id);
              const diff=nativeDiff||(originalChecked?compareOriginal(reference.get(s.id),actual):null);
              coverageReport.scenarios.push({id:s.id,frames:s.frames,match:!diff,originalChecked});
              if(diff){
                coverageReport.status='mismatch';
                await save('counterexample-coverage-'+s.id+'.json',{source:source.sourceHash,scenario:s.id,...diff});
                break;
              }
              counts.push(parseCoverage(log,s.frames,manifest));
            }
            if(coverageReport.status!=='mismatch'){
              const total=mergeCounts(counts,manifest);
              coverageReport.status='match';coverageReport.summary=summarizeCoverage(manifest,total);
              await save('coverage-sites.json',manifest);
              await save('coverage-counts.json',{format:'tw2gd/coverage-counts-1',source:source.sourceHash,
                scenarios:coverageReport.scenarios.map((s,i)=>({...s,counts:counts[i]})),total});
              if(autoProposals){
                const plan=await autoOverlays(source,manifest,total,overlay,project,{maxProposals:autoProposals,maxCandidates:autoCandidates});
                autoReport={ranked:plan.ranked,planned:plan.planned,considered:plan.considered,forwarded:plan.overlays.length};
                for(const candidate of plan.overlays){overlays.push(candidate);origins.push('coverage-ranked');}
              }
            }
          }catch(err){
            const message=String(err.message).slice(0,4000);
            if(coverageReport.status==='match')autoReport={status:'error',message};
            else coverageReport.message=message;
          }
        }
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
    results:rows,selected:selected?.row.name??null,coverage:coverageReport,auto:autoReport,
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
  if(!file||!manifest||!out||args.some(a=>a!=='--coverage'&&!/^--(?:candidate|auto-proposals|auto-candidates)=/.test(a)))
    throw Error('Usage: npm run entry-replay -- INPUT.sb3 scenarios.json NEW_DIR [--candidate=overlay.json] [--coverage] [--auto-proposals=12] [--auto-candidates=3]');
  const read=async p=>JSON.parse(await fs.readFile(p,'utf8'));
  const report=await run(await fs.readFile(file),out,await read(manifest),{
    candidates:await Promise.all(args.filter(a=>a.startsWith('--candidate=')).map(a=>read(a.slice(12)))),referenceDir:path.dirname(path.resolve(manifest)),
    coverage:args.includes('--coverage'),autoProposals:Number(args.find(a=>a.startsWith('--auto-proposals='))?.slice('--auto-proposals='.length)||0),
    autoCandidates:Number(args.find(a=>a.startsWith('--auto-candidates='))?.slice('--auto-candidates='.length)||3)});
  console.log('Selected:',report.selected,';',report.originalCoverage);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main().catch(err=>{console.error(err.message);process.exitCode=1;});
export {run,scenariosFor,fullOverlay};
