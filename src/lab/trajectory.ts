import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,realpathSync,statSync} from 'node:fs';
import path from 'node:path';
import {isDeepStrictEqual} from 'node:util';

const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const inputHash=input=>sha256(JSON.stringify(input));
const renderer='5b4834d069f240ae8e10ae5488f0eb00722f05e8';
const turboWarp=JSON.parse(readFileSync(new URL('../../package.json',import.meta.url),'utf8')).dependencies['scratch-vm'];

// Use one resolver for launching and evidence binding. In particular, Windows
// searches the current directory before PATH; hashing a different PATH match
// would otherwise make a stale cache look valid.
function resolveGodotExecutable(command=process.env.GODOT||'godot'){
  const explicit=command.includes('/')||path.isAbsolute(command)||(process.platform==='win32'&&command.includes('\\'));
  const pathDirectories=(process.env.PATH||'').split(path.delimiter);
  const bases=explicit?[path.resolve(command)]:process.platform==='win32'
    ? [path.resolve(process.cwd(),command),...pathDirectories.map(dir=>path.resolve(dir||'.',command))]
    : pathDirectories.map(dir=>path.resolve(dir||'.',command));
  const extensions=process.platform==='win32'&&!path.extname(command)
    ? ['',...(process.env.PATHEXT||'.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)]:[''];
  for(const base of bases)for(const extension of extensions){
    const candidate=base+extension;
    try{
      if(statSync(candidate).isFile())return realpathSync(candidate);
    }catch{}
  }
  throw Error('Cannot identify Godot executable: '+command);
}

function runGodot(dir,args){
  const executable=resolveGodotExecutable();
  const importing=args.includes('--import');
  for(let attempt=0;attempt<(importing?2:1);attempt++){
    const p=spawnSync(executable,['--headless','--audio-driver','Dummy','--path',dir,...args],{
      encoding:'utf8',timeout:240000,maxBuffer:128*1024*1024
    });
    if(p.error)throw p.error;
    const all=p.stderr+p.stdout;
    const shutdown=/ERROR: Parameter "singleton" is null\.\s+at: is_cmdline_mode \(editor\/editor_node\.cpp:6811\)/g;
    const rest=importing&&all.includes('4.8.stable')?all.replace(shutdown,''):all;
    if(p.status===0&&!/SCRIPT ERROR:|ERROR:/.test(rest))return p.stdout;
    if(importing&&attempt===0&&rest!==all&&!/SCRIPT ERROR:|ERROR:/.test(rest))continue;
    throw Error(all.slice(-4000));
  }
}

function parseTrajectory(log,frames){
  const state=[],rng=[],ordered=[];
  for(const line of log.split('\n')){
    const kind=line.startsWith('TW2GD_BEHAVIOR ')?'state':line.startsWith('TW2GD_RNG ')?'rng':null;
    if(!kind)continue;
    const row=JSON.parse(line.slice(line.indexOf(' ')+1));
    if(!Array.isArray(row)||!Number.isInteger(row[0])||row[0]<0)throw Error('Malformed '+kind+' observation');
    if(row[0]>=frames)continue;
    if(kind==='state'){
      if(row.length!==2||row[0]!==state.length||!Array.isArray(row[1]))throw Error('Missing/duplicate/out-of-order state frame '+row[0]);
      state.push(row);
    }else{
      if(row.length!==3||row[1]!==rng.length||!Number.isFinite(row[2])||row[2]<0||row[2]>=1||(rng.length&&rng.at(-1)[0]>row[0]))
        throw Error('Malformed or skipped RNG call at frame '+row[0]);
      rng.push(row);
    }
    ordered.push([kind,row]);
  }
  if(state.length!==frames)throw Error('Incomplete native trajectory: '+state.length+'/'+frames);
  return {state,rng,ordered};
}

function firstDifference(a,b,at='trace',numericTolerance=false){
  if(isDeepStrictEqual(a,b))return null;
  if(numericTolerance&&typeof a==='number'&&typeof b==='number'&&Math.abs(a-b)<=Math.max(1e-8,1e-9*Math.max(Math.abs(a),Math.abs(b))))return null;
  if(a===null||b===null||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return {at,expected:a,actual:b};
  for(const k of new Set([...Object.keys(a),...Object.keys(b)])){
    if(!Object.hasOwn(a,k)||!Object.hasOwn(b,k))return {at:at+'/'+k,expected:a[k]??null,actual:b[k]??null};
    const d=firstDifference(a[k],b[k],at+'/'+k,numericTolerance);if(d)return d;
  }
  return null;
}

// Reference metadata binds exact source, normalized logical input and
// oracle output bytes. It is provenance, not a cryptographic attestation.
function readReference(bytes,meta,source,scenario,fps){
  if(meta?.format!=='tw2gd/browser-reference-1'||meta.complete!==true||meta.source!==source||
     meta.input!==inputHash(scenario.input)||meta.seed!==scenario.seed||meta.epochMs!==scenario.epochMs||
     meta.frames!==scenario.frames||meta.fps!==fps||meta.turboWarp!==turboWarp||meta.renderer!==renderer||
     !/^[a-f0-9]{64}$/.test(meta.bundleSha256||'')||meta.output!==sha256(bytes))
    throw Error('Reference metadata does not match scenario '+scenario.id);
  const rows=String(bytes).split('\n').filter(Boolean).map(text=>JSON.parse(text));
  if(rows.length!==scenario.frames)throw Error('Incomplete original trajectory: '+scenario.id);
  let index=0;
  for(const [i,r] of rows.entries()){
    if(r.frame!==i||!Array.isArray(r.state)||!Array.isArray(r.rng))throw Error('Invalid original frame '+i);
    for(const call of r.rng){
      if(!Array.isArray(call)||call.length!==3||call[0]!==i||call[1]!==index++||!Number.isFinite(call[2])||call[2]<0||call[2]>=1)
        throw Error('Invalid original RNG stream at '+i);
    }
  }
  return {state:rows.map(r=>[r.frame,r.state]),rng:rows.flatMap(r=>r.rng)};
}

function compareOriginal(ref,native){
  return firstDifference(ref.state,native.state,'state',true)||firstDifference(ref.rng,native.rng,'rng');
}
function compareNative(ref,native){
  return firstDifference(ref.ordered,native.ordered,'native');
}

export {sha256,inputHash,renderer,turboWarp,resolveGodotExecutable,runGodot,parseTrajectory,firstDifference,readReference,compareOriginal,compareNative};
