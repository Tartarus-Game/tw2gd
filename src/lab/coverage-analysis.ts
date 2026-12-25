import {walkIR} from '../ir.ts';
import {entryId} from '../entry-profiles.ts';
import {numericParameters,numericArgumentUse,stateTypes} from '../analysis.ts';
import {score,better,projectDigest} from './entry-search.ts';
import {emit} from '../compiler.ts';

function parseCoverage(log,frames,manifest){
  if(manifest?.format!=='tw2gd/coverage-sites-1'||!Array.isArray(manifest.sites)||manifest.sites.some((s,i)=>s.index!==i))throw Error('Invalid coverage manifest');
  const rows=log.split('\n').filter(l=>l.startsWith('TW2GD_COVERAGE ')).map(l=>JSON.parse(l.slice(15)));
  if(rows.length!==1||rows[0][0]!==frames-1||!Array.isArray(rows[0][1])||rows[0][1].length!==manifest.sites.length||
     rows[0][1].some(n=>!Number.isSafeInteger(n)||n<0))throw Error('Incomplete or malformed coverage snapshot');
  return rows[0][1];
}
function mergeCounts(scenarios,manifest){
  const total=manifest.sites.map(()=>0);
  for(const scenario of scenarios){
    if(scenario.length!==total.length)throw Error('Coverage counter length mismatch');
    for(const [i,n] of scenario.entries()){
      if(!Number.isSafeInteger(n)||n<0||!Number.isSafeInteger(total[i]+n))throw Error('Coverage counter overflow');
      total[i]+=n;
    }
  }
  return total;
}
function summarizeCoverage(manifest,counts){
  const entries={total:0,hit:0},statements={total:0,hit:0},targets=new Map(),opcodes=new Map(),byEntry=new Map();
  const add=(bucket,hit)=>{bucket.total++;if(hit)bucket.hit++;};
  for(const s of manifest.sites){
    const hit=counts[s.index]>0;
    const entry=byEntry.get(s.ownerId)||{id:s.ownerId,target:s.target,owner:s.owner,entryHits:0,statements:{total:0,hit:0}};
    if(s.kind==='entry')entry.entryHits=counts[s.index];else add(entry.statements,hit);
    byEntry.set(s.ownerId,entry);
    const target=targets.get(s.target)||{target:s.target,entries:{total:0,hit:0},statements:{total:0,hit:0}};
    if(s.kind==='entry'){add(entries,hit);add(target.entries,hit);}
    else {
      add(statements,hit);add(target.statements,hit);
      const opcode=opcodes.get(s.opcode)||{opcode:s.opcode,total:0,hit:0};
      add(opcode,hit);opcodes.set(s.opcode,opcode);
    }
    targets.set(s.target,target);
  }
  return {entries,statements,targets:[...targets.values()],byEntry:[...byEntry.values()],statementOpcodes:[...opcodes.values()]};
}

const arithmetic=new Set(['op.add','op.subtract','op.multiply','op.divide','op.less','op.greater','op.equals']);

// Static hints are restricted to an entry and statement reached in the
// validated *tune* probe. They are not reporter execution counts. The native
// replacement still requires actual clean score and trajectory validation.
function rankProposals(source,manifest,counts,overlay){
  const targets=source.ir.targets.slice().sort((a,b)=>Number(b.stage)-Number(a.stage));
  const types=stateTypes(targets),entries=new Map(),statements=new Map();
  for(const site of manifest.sites){
    if(site.kind==='entry')entries.set(site.id,counts[site.index]);
    else {
      const map=statements.get(site.ownerId)||new Map();
      map.set(site.path,counts[site.index]);statements.set(site.ownerId,map);
    }
  }
  const proposals=[];
  for(const t of targets){
    const numeric=numericParameters(t),uses=numericArgumentUse(t);
    for(const s of [...t.scripts,...t.procedures]){
      const kind=s.variant?'procedure':'event',id=entryId(t.name,kind,s.variant||s.id);
      const entryHits=entries.get(id)||0;
      if(!entryHits||!overlay.entries[id]?.arithmeticHelpers)continue;
      const hits=statements.get(id)||new Map();
      let eligible=0,weight=0,typedHints=0;
      for(const row of walkIR(s.body)){
        if(!arithmetic.has(row.node.opcode))continue;
        let p=row;
        while(p&&!hits.has(p.path))p=p.parent;
        const count=p?hits.get(p.path):0;
        if(!count)continue;
        eligible++;weight+=count;
        // Prefer sites where the emitter may remove a conversion because
        // a parameter or variable has an existing numeric proof.
        for(const operand of [row.node.inputs.left,row.node.inputs.right]){
          const raw=operand?.opcode==='cast.toNumber'?operand.inputs.target:null;
          if(raw?.opcode==='procedures.argument'&&(numeric.get(s.variant)?.[raw.inputs.index]||uses.get(s.variant)?.[raw.inputs.index]))typedHints++;
          if(raw?.opcode==='var.get'&&types.stable(t,raw.inputs.variable))typedHints++;
        }
      }
      if(eligible){
        const base={id,target:t.name,owner:s.variant||s.id,entryHits,
          arithmeticSitesInReachedStatements:eligible,statementHitWeight:weight,typedHints};
        if(typedHints&&!overlay.entries[id].nativeTypedArithmetic)
          proposals.push({...base,key:'nativeTypedArithmetic',value:true});
        proposals.push({...base,key:'arithmeticHelpers',value:false});
      }
    }
  }
  return proposals.sort((a,b)=>Number(b.key==='nativeTypedArithmetic')-Number(a.key==='nativeTypedArithmetic')||
    Number(b.typedHints>0)-Number(a.typedHints>0)||
    b.statementHitWeight-a.statementHitWeight||b.typedHints-a.typedHints||(a.id<b.id?-1:a.id>b.id?1:0));
}

async function autoOverlays(source,manifest,counts,baseOverlay,baselineProject,{maxProposals,maxCandidates}){
  const ranked=rankProposals(source,manifest,counts,baseOverlay),results=[],eligible=[];
  const baseScore=score(baselineProject),baseDigest=projectDigest(baselineProject),seen=new Set([baseDigest]);
  for(const proposal of ranked.slice(0,maxProposals)){
    const row: any={proposal,status:'error'};results.push(row);
    try{
      const overlay=structuredClone(baseOverlay);
      overlay.entries[proposal.id][proposal.key]=proposal.value;
      const project=await emit(source,{entryProfile:overlay,readability:true,sourceBound:true});
      if(project.ir.errors.length)throw Error(JSON.stringify(project.ir.errors));
      row.score=score(project);row.digest=projectDigest(project);
      if(seen.has(row.digest)){row.status='duplicate-output';continue;}
      seen.add(row.digest);
      if(!better(row.score,baseScore)){row.status='not-improving';continue;}
      row.status='score-improved';eligible.push({overlay,row});
    }catch(err){row.message=String(err.message).slice(0,2000);}
  }
  eligible.sort((a,b)=>better(a.row.score,b.row.score)?-1:better(b.row.score,a.row.score)?1:0);
  // A bounded composed option may outperform either single change. Score
  // its actual emitted bytes and send the composition through replay, rather
  // than assuming individually promising transformations compose.
  if(eligible.length>1&&maxCandidates>1){
    const parts=eligible.slice(0,maxCandidates).map(x=>x.row.proposal);
    const row: any={proposal:{combined:parts},status:'error'};results.push(row);
    try{
      const overlay=structuredClone(baseOverlay);
      for(const p of parts)overlay.entries[p.id][p.key]=p.value;
      const project=await emit(source,{entryProfile:overlay,readability:true,sourceBound:true});
      if(project.ir.errors.length)throw Error(JSON.stringify(project.ir.errors));
      row.score=score(project);row.digest=projectDigest(project);
      if(seen.has(row.digest))row.status='duplicate-output';
      else if(!better(row.score,baseScore))row.status='not-improving';
      else{row.status='score-improved';eligible.push({overlay,row});}
    }catch(err){row.message=String(err.message).slice(0,2000);}
    eligible.sort((a,b)=>better(a.row.score,b.row.score)?-1:better(b.row.score,a.row.score)?1:0);
  }
  const chosen=eligible.slice(0,maxCandidates);
  for(const x of chosen)x.row.status='forwarded-to-replay';
  return {ranked:ranked.length,planned:maxProposals,considered:results,overlays:chosen.map(x=>x.overlay)};
}
export {parseCoverage,mergeCounts,summarizeCoverage,rankProposals,autoOverlays};
