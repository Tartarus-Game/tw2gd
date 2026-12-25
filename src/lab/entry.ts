import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
import {prepare,emit,writeProject} from '../compiler.ts';
import {contract,difference,validate} from './contract.ts';
import {record} from './record.ts';
import {replay,replayClosures} from './godot.ts';
import {effects,extractCases,replayInputs,expectedCases} from './closures.ts';
import {baselineOverlay,normalizeOverlay,proposals,score,better,projectDigest} from './entry-search.ts';

const stepsOnly=events=>events.filter(e=>e[1]==='step');

function boundedInteger(n,min,max,label) {
  if(!Number.isInteger(n)||n<min||n>max)throw Error(label+' must be '+min+'–'+max);
  return n;
}

// A bounded deterministic coordinate search. Candidate selection requires a
// matching baseline, full probe trace, independent closures AND clean replay.
// Never select on score alone; never claim unobserved paths are equivalent.
async function run(buffer,out,{saved,manual=[],budget=8,maxProposals=64}: any={}) {
  boundedInteger(budget,1,64,'budget');
  boundedInteger(maxProposals,1,512,'maxProposals');
  if(!Array.isArray(manual)||manual.length>=budget)throw Error('Manual candidates must leave one validation slot for baseline');
  const source=await prepare(buffer);
  const meta=contract(source.ir,buffer);
  const base=baselineOverlay(source);
  const manualOverlays=manual.map(x=>normalizeOverlay(source,x));
  const recording=saved??{meta,events:record(buffer,meta.entry)};
  const steps=validate(recording,meta);
  const closures=extractCases(source.ir,recording,effects(source.ir));
  const inputs=replayInputs(closures,recording), expected=expectedCases(closures,recording);
  const choices=proposals(source,recording);
  await fs.mkdir(path.dirname(out),{recursive:true});
  await fs.mkdir(out);
  const save=(name,data)=>fs.writeFile(path.join(out,name),JSON.stringify(data,null,2)+'\n',{flag:'wx'});
  await save('trace.json',recording);
  await save('closures.json',closures);
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'tw2gd-entry-lab-'));
  const rows=[], seen=new Map();
  let validated=0,winner=null,winnerProject=null,visited=0;
  async function evaluate(name,overlay,change,force=false) {
    const row: any={name,change,overlay,checks:[],status:'error'};
    rows.push(row);
    try {
      const clean=await emit(source,{entryProfile:overlay,readability:true,sourceBound:true});
      if(clean.ir.errors.length)throw Error(JSON.stringify(clean.ir.errors));
      row.score=score(clean);
      row.digest=projectDigest(clean);
      if(seen.has(row.digest)){
        row.status='duplicate-output';
        row.sameAs=seen.get(row.digest);
        return row;
      }
      if(!force&&winner&&!better(row.score,winner.score)){
        row.status='not-improving';
        return row;
      }
      if(validated>=budget){row.status='budget';return row;}
      validated++;
      seen.set(row.digest,name);
      const probe=await emit(source,{entryProfile:overlay,readability:true,sourceBound:true,probe:true});
      if(probe.ir.errors.length)throw Error(JSON.stringify(probe.ir.errors));
      const probeDir=path.join(temp,name+'-probe'),cleanDir=path.join(temp,name+'-clean');
      await writeProject(probeDir,probe);
      let diff=difference(recording.events,replay(probeDir,steps));
      row.checks.push({phase:'probe',match:!diff});
      let phase='probe';
      if(!diff&&inputs.length){
        await fs.writeFile(path.join(probeDir,'closure-input.json'),JSON.stringify(inputs));
        diff=difference(expected,replayClosures(probeDir));
        phase='closure';
        row.checks.push({phase,match:!diff,cases:inputs.length});
      }
      if(!diff){
        await writeProject(cleanDir,clean);
        const actual=replay(cleanDir,steps);
        // A clean build must not contain any probe observations.
        diff=difference(stepsOnly(recording.events),actual);
        phase='clean';
        row.checks.push({phase,match:!diff});
      }
      if(diff){
        row.status='mismatch';row.phase=phase;row.firstDifference=diff.index;
        await save('counterexample-'+name+'.json',{source:meta.source,overlay,phase,...diff});
      }else{
        row.status='match';
        if(!winner||better(row.score,winner.score)){winner=row;winnerProject=clean;}
      }
    }catch(err){
      row.status='error';row.message=String(err.message).slice(0,4000);
    }
    return row;
  }
  try{
    await evaluate('baseline',base,null,true);
    if(winner){
      for(const [i,overlay] of manualOverlays.entries())await evaluate('manual-'+(i+1),overlay,null,true);
      for(const [i,choice] of choices.slice(0,maxProposals).entries()){
        if(validated>=budget)break;
        visited=i+1;
        if(winner.overlay.entries[choice.id][choice.key])continue;
        const overlay=structuredClone(winner.overlay);
        overlay.entries[choice.id][choice.key]=true;
        await evaluate('entry-'+(i+1),overlay,choice);
      }
    }
  }finally{await fs.rm(temp,{recursive:true,force:true});}
  const report={
    format:'tw2gd/entry-report-1',source:meta.source,steps,observations:recording.events.length,
    closureCases:inputs.length,objective:['compatibilityCalls','codeCharacters','scriptBytes'],
    budget,maxProposals,validated,proposals:choices.length,
    untried:choices.slice(visited).map(choice=>({...choice,reason:!winner?'baseline-failed':validated>=budget?'validation-budget':'proposal-limit'})),
    results:rows,
    selected:winner?.name??null,
    limits:['trace-1 only','no timing/performance claim','numericArguments excluded (probe differs)',
      'single deterministic recording; no claim for unobserved paths']
  };
  await save('report.json',report);
  if(!winner)throw Error('Baseline did not match; no project selected');
  await save('selected-entry-profile.json',winner.overlay);
  await writeProject(path.join(out,'project'),winnerProject);
  return report;
}

async function main(){
  const [input,out,...args]=process.argv.slice(2);
  if(!input||!out||args.some(a=>!/^--(?:trace|candidate|budget|max-proposals)=/.test(a)))
    throw Error('Usage: npm run entry-lab -- INPUT.sb3 NEW_DIR [--trace=trace.json] [--candidate=overlay.json] [--budget=8] [--max-proposals=64]');
  const readJSON=async file=>JSON.parse(await fs.readFile(file,'utf8'));
  const trace=args.find(a=>a.startsWith('--trace='));
  const manual=await Promise.all(args.filter(a=>a.startsWith('--candidate=')).map(a=>readJSON(a.slice(12))));
  const value=(name,fallback)=>args.some(a=>a.startsWith(name))?Number(args.find(a=>a.startsWith(name)).slice(name.length)):fallback;
  const report=await run(await fs.readFile(input),out,{saved:trace?await readJSON(trace.slice(8)):undefined,
    manual,budget:value('--budget=',8),maxProposals:value('--max-proposals=',64)});
  console.log('Selected:',report.selected,'; validated:',report.validated);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main().catch(err=>{console.error(err.message);process.exitCode=1;});
export {run,stepsOnly};
