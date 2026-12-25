import {sha256} from './trajectory.ts';
import {entryId} from '../entry-profiles.ts';
import {walkIR} from '../ir.ts';

const scenarioKey=s=>sha256(JSON.stringify([s.frames,s.seed,s.epochMs,s.input]));
const cloneInput=input=>input.map(e=>e.slice());

function validateMutationOptions(raw: any={}){
  const keys=raw.keys??['z','x','c','up arrow','down arrow','left arrow','right arrow'];
  const durations=raw.durations??[8,40,120];
  const extensions=raw.extensions??[120,360];
  const mousePoints=raw.mousePoints??[];
  const maxFrames=raw.maxFrames??2000,settle=raw.settle??60,maxDepth=raw.maxDepth??3;
  const unique=(values,check,max,min=1)=>Array.isArray(values)&&values.length>=min&&values.length<=max&&new Set(values).size===values.length&&values.every(check);
  if(!unique(keys,k=>typeof k==='string'&&k.length>0&&k.length<=32,12,0)||
     !Array.isArray(mousePoints)||mousePoints.length>12||new Set(mousePoints.map(p=>JSON.stringify(p))).size!==mousePoints.length||
     mousePoints.some(p=>!Array.isArray(p)||p.length!==2||p.some(x=>!Number.isFinite(x)||Math.abs(x)>4096))||
     !unique(durations,n=>Number.isInteger(n)&&n>0&&n<=1000,6)||
     !unique(extensions,n=>Number.isInteger(n)&&n>0&&n<=2000,6)||
     !Number.isInteger(maxFrames)||maxFrames<1||maxFrames>5000||
     !Number.isInteger(settle)||settle<1||settle>1000||
     !Number.isInteger(maxDepth)||maxDepth<0||maxDepth>8)
    throw Error('Invalid coverage mutation bounds');
  return {keys,durations,extensions,mousePoints,maxFrames,settle,maxDepth};
}

// All edits preserve the parent's initial state. No variables are poked and
// no event is replayed before its logical frame. Each child is reproducible.
function mutations(parent,opts){
  const result=[];
  if(parent.depth>=opts.maxDepth)return result;
  const add=(mutation,input,frames)=>{
    if(frames>opts.maxFrames||input.length>10000||input.some(e=>e[0]>=frames))return;
    const child={frames,seed:parent.seed,epochMs:parent.epochMs,input,depth:parent.depth+1,parent:parent.id,mutation};
    result.push({...child,id:'mut-'+scenarioKey(child).slice(0,16)});
  };
  for(const extension of opts.extensions)add({type:'extend-horizon',extension},cloneInput(parent.input),parent.frames+extension);
  const down=new Map(),pairs=[];
  for(const [i,e] of parent.input.entries()){
    if(e[1]!=='key')continue;
    if(e[3])down.set(e[2],i);
    else if(down.has(e[2])){pairs.push({start:down.get(e[2]),end:i,key:e[2]});down.delete(e[2]);}
  }
  const last=pairs.at(-1);
  if(last){
    for(const extension of opts.extensions){
      const input=cloneInput(parent.input);
      // Extend the last completed key hold and shift the suffix, preserving
      // event order (including same-frame ordering).
      for(let i=last.end;i<input.length;i++)input[i][0]+=extension;
      add({type:'extend-hold',key:last.key,extension},input,parent.frames+extension);
    }
  }
  for(const duration of opts.durations)for(const key of opts.keys){
    if(down.has(key))continue; // don't inject a duplicate key-down
    const input=cloneInput(parent.input);
    input.push([parent.frames,'key',key,true],[parent.frames+duration,'key',key,false]);
    add({type:'append-pulse',key,duration},input,parent.frames+duration+opts.settle);
  }
  const lastMouse=parent.input.findLast(e=>e[1]==='mouse');
  if(!lastMouse?.[4])for(const point of opts.mousePoints)for(const duration of opts.durations){
    const input=cloneInput(parent.input);
    input.push([parent.frames,'mouse',...point,true],[parent.frames+duration,'mouse',...point,false]);
    add({type:'append-click',point,duration},input,parent.frames+duration+opts.settle);
  }
  // Round-robin mutation families so a small budget is not spent solely
  // on extending the same timed path. Within a family ordering is stable.
  const families=['extend-horizon','append-pulse','extend-hold','append-click'].map(type=>result.filter(s=>s.mutation.type===type));
  const interleaved=[];
  while(families.some(f=>f.length))for(const f of families)if(f.length)interleaved.push(f.shift());
  return interleaved;
}

function newSites(counts,union){
  if(counts.length!==union.length)throw Error('Coverage vector length mismatch');
  const added=[];
  for(let i=0;i<counts.length;i++)if(counts[i]>0&&!union[i])added.push(i);
  return added;
}
function include(union,counts){
  for(let i=0;i<union.length;i++)if(counts[i]>0)union[i]=1;
}

// Stable bounded queue: seeds first, then expand high-novelty parents. A
// no-gain mutation is not promoted to the frontier. Multiple horizons of the
// same input are exploration, not independent holdout tests.
class Frontier {
  declare queue: any[];
  declare seen: Set<any>;
  declare ids: Set<any>;
  declare options: any;
  declare sequence: number;
  constructor(seeds,options){
    this.queue=[];this.seen=new Set();this.ids=new Set();this.options=options;this.sequence=0;
    for(const s of seeds)this.enqueue({...s,depth:0,parent:null,mutation:null},Infinity);
  }
  enqueue(s,priority){
    const key=scenarioKey(s);
    if(this.seen.has(key)||this.ids.has(s.id)||this.queue.length>=256)return;
    this.seen.add(key);this.ids.add(s.id);
    this.queue.push({scenario:s,priority,order:this.sequence++});
  }
  next(){
    this.queue.sort((a,b)=>b.priority-a.priority||a.order-b.order);
    return this.queue.shift()?.scenario??null;
  }
  expand(s,gain){
    if(s.depth>0&&gain===0)return;
    for(const child of mutations(s,this.options))this.enqueue(child,gain);
  }
}
// Report uncovered original-matched generated entry/statement sites and
// public-input hints. Broadcast recipients are indirect gaps, not commands
// to inject a message or alter internal state.
const defaultKeys=['z','x','c','up arrow','down arrow','left arrow','right arrow'];
function concreteKey(value){
  if(typeof value!=='string')return null;
  const key=value.toLowerCase();
  return /^(?:[a-z0-9]|space|enter|up arrow|down arrow|left arrow|right arrow)$/.test(key)?key:null;
}

// Static key vocabulary and locations. Polling conditions in reached
// statements can still take unobserved outcomes; this is only a hint.
function keyHints(source,manifest?: any,original?: any){
  const positions=new Map();
  if(manifest)for(const site of manifest.sites){
    const map=positions.get(site.ownerId)||new Map();
    map.set(site.kind==='entry'?'entry':site.path,site.index);positions.set(site.ownerId,map);
  }
  const hints=new Map();
  const add=(key,site,kind)=>{
    key=concreteKey(key);if(!key)return;
    const row=hints.get(key)||{key,keyHats:0,pollSites:0,examples:[]};
    if(kind==='hat')row.keyHats++;else row.pollSites++;
    if(row.examples.length<8)row.examples.push(site);
    hints.set(key,row);
  };
  for(const t of source.ir.targets)for(const s of [...t.scripts,...t.procedures]){
    const id=entryId(t.name,s.variant?'procedure':'event',s.variant||s.id),map=positions.get(id);
    if(s.event==='event_whenkeypressed'&&(!original||!original[map?.get('entry')]))
      add(s.key,{entry:id},'hat');
    for(const row of walkIR(s.body)){
      if(row.node.opcode!=='keyboard.pressed')continue;
      let key=row.node.inputs.key;
      if(key?.opcode==='cast.toString')key=key.inputs.target;
      if(key?.opcode!=='constant')continue;
      let parent=row;
      while(parent&&map&&!map.has(parent.path))parent=parent.parent;
      if(original&&(!parent||original[map?.get(parent.path)]))continue;
      add(key.inputs.value,{entry:id,path:row.path},'poll');
    }
  }
  return [...hints.values()].sort((a,b)=>(b.keyHats+b.pollSites)-(a.keyHats+a.pollSites)||(a.key<b.key?-1:a.key>b.key?1:0));
}
function inputVocabulary(source){
  return [...new Set([...keyHints(source).map(x=>x.key),...defaultKeys])].slice(0,12);
}

function coverageGaps(source,manifest,native,original){
  const rows=new Map();
  for(const site of manifest.sites){
    const r=rows.get(site.ownerId)||{id:site.ownerId,target:site.target,owner:site.owner,
      nativeEntry:false,originalEntry:false,statements:0,nativeStatements:0,originalStatements:0};
    if(site.kind==='entry'){
      r.nativeEntry=native[site.index]>0;r.originalEntry=original[site.index]>0;
    }else{
      r.statements++;r.nativeStatements+=Number(native[site.index]>0);r.originalStatements+=Number(original[site.index]>0);
    }
    rows.set(site.ownerId,r);
  }
  const gaps=[];
  for(const t of source.ir.targets)for(const s of [...t.scripts,...t.procedures]){
    const kind=s.variant?'procedure':'event',id=entryId(t.name,kind,s.variant||s.id);
    const row=rows.get(id);
    if(!row||row.originalEntry&&row.originalStatements===row.statements)continue;
    let publicInput=null;
    if(s.event==='event_whenkeypressed')publicInput={kind:'key',key:s.key??null};
    if(s.event==='event_whenthisspriteclicked'||s.event==='event_whenstageclicked')publicInput={kind:'click',target:t.name};
    gaps.push({...row,kind,event:s.event??null,broadcast:s.broadcast??null,publicInput,
      missingNative:row.statements-row.nativeStatements,missingOriginalMatched:row.statements-row.originalStatements});
  }
  gaps.sort((a,b)=>Number(!!b.publicInput)-Number(!!a.publicInput)||
    b.missingOriginalMatched-a.missingOriginalMatched||(a.id<b.id?-1:a.id>b.id?1:0));
  return {format:'tw2gd/coverage-gaps-1',source:source.sourceHash,entries:gaps,keyHints:keyHints(source,manifest,original)};
}
export {scenarioKey,validateMutationOptions,mutations,newSites,include,Frontier,coverageGaps,inputVocabulary};
