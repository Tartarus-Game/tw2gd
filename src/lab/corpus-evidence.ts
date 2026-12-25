import fs from 'node:fs/promises';
import path from 'node:path';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {gzip,gunzipSync} from 'node:zlib';
import {promisify,isDeepStrictEqual} from 'node:util';
import {fileURLToPath} from 'node:url';
import {sha256,inputHash,parseTrajectory,readReference,compareNative,compareOriginal,resolveGodotExecutable} from './trajectory.ts';
import {parseCoverage} from './coverage-analysis.ts';
import {projectDigest} from './entry-search.ts';
import {scenarioKey} from './corpus-search.ts';

const __filename=fileURLToPath(import.meta.url);
const __dirname=path.dirname(__filename);
const moduleExtension=path.extname(__filename);

const compress=promisify(gzip);
const MAX_BYTES=128*1024*1024;
const FORMAT='tw2gd/corpus-evidence-1';

async function fileHash(file){
  const hash=createHash('sha256');
  for await(const bytes of createReadStream(file))hash.update(bytes);
  return hash.digest('hex');
}
async function bindingFor(source,clean,probe,coverage,fps){
  const executable=resolveGodotExecutable(process.env.GODOT||'godot');
  const version=spawnSync(executable,['--version'],{encoding:'utf8',timeout:15000,maxBuffer:1024*1024});
  if(version.error||version.status!==0||!version.stdout.trim())throw Error('Cannot identify Godot version for evidence cache');
  // Any change in the verifier or generated runtime invalidates the cache.
  const verifier=createHash('sha256');
  for(const name of ['trajectory','coverage-analysis','corpus-evidence','coverage-corpus']){
    const filename=name+moduleExtension,bytes=await fs.readFile(path.join(__dirname,filename));
    verifier.update(JSON.stringify([filename,bytes.length]));verifier.update(bytes);
  }
  return {format:FORMAT,source,clean:projectDigest(clean),probe:projectDigest(probe),
    coverage:sha256(JSON.stringify(coverage)),fps,engine:{version:version.stdout.trim(),executable:await fileHash(executable),
      platform:process.platform,arch:process.arch},verifier:verifier.digest('hex')};
}
const bindingKey=binding=>sha256(JSON.stringify(binding));
const scenarioFields=s=>({key:scenarioKey(s),input:inputHash(s.input),frames:s.frames,seed:s.seed,epochMs:s.epochMs});
const bucketFor=(root,binding,s)=>path.join(root,bindingKey(binding),scenarioKey(s));

function validateEvidence(binding,coverage,s,cleanLog,probeLog,reference=null){
  const actual=parseTrajectory(cleanLog,s.frames),trace=parseTrajectory(probeLog,s.frames);
  const counts=parseCoverage(probeLog,s.frames,coverage);
  if(compareNative(actual,trace))throw Error('Cached clean/probe trajectory differs');
  let ref=null;
  if(reference){
    const checked=readReference(reference.bytes,JSON.parse(reference.metaBytes.toString('utf8')),binding.source,s,binding.fps);
    if(compareOriginal(checked,actual))throw Error('Cached original trajectory differs');
    ref={...reference,ref:checked};
  }
  return {actual,trace,counts,reference:ref,cleanLog,probeLog};
}

async function boundedRead(file,max){
  const stat=await fs.stat(file);
  if(!stat.isFile()||stat.size>max)throw Error('Oversized or invalid cache file');
  return fs.readFile(file);
}
async function readBlob(dir,name,digest){
  if(typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest))throw Error('Invalid evidence digest');
  const raw=gunzipSync(await boundedRead(path.join(dir,name),MAX_BYTES),{maxOutputLength:MAX_BYTES});
  if(sha256(raw)!==digest)throw Error('Evidence bytes changed: '+name);
  return raw;
}

// Records contain original observation logs, not trusted coverage summaries.
// Reparse frame horizons, RNG ordering and coverage snapshot on every hit.
async function readRecord(dir,binding,coverage,s){
  const meta=JSON.parse((await boundedRead(path.join(dir,'record.json'),1024*1024)).toString('utf8'));
  if(meta.format!==FORMAT||!isDeepStrictEqual(meta.binding,binding)||
     !isDeepStrictEqual(meta.scenario,scenarioFields(s)))throw Error('Evidence binding mismatch');
  const clean=(await readBlob(dir,'clean.log.gz',meta.clean)).toString('utf8');
  const probe=(await readBlob(dir,'probe.log.gz',meta.probe)).toString('utf8');
  let ref=null;
  if(meta.original){
    ref={bytes:await readBlob(dir,'original.jsonl.gz',meta.original.bytes),
      metaBytes:await readBlob(dir,'original.meta.gz',meta.original.meta)};
  }
  return validateEvidence(binding,coverage,s,clean,probe,ref);
}

async function lookupEvidence(root,binding,coverage,s){
  const bucket=bucketFor(root,binding,s);
  let entries;
  try{entries=await fs.readdir(bucket,{withFileTypes:true});}
  catch(err){if(err.code==='ENOENT')return {evidence:null,rejected:0};throw err;}
  let rejected=0,best=null;
  for(const ent of entries.filter(x=>x.isDirectory()&&x.name.startsWith('record-')).sort((a,b)=>a.name.localeCompare(b.name))){
    try{
      const evidence=await readRecord(path.join(bucket,ent.name),binding,coverage,s);
      // Prefer a complete original-matched record, but native-only evidence
      // remains reusable for a later original comparison.
      if(evidence.reference)return {evidence,rejected};
      best??=evidence;
    }catch{rejected++;}
  }
  return {evidence:best,rejected};
}

async function saveEvidence(root,binding,coverage,s,cleanLog,probeLog,reference=null){
  // Do not admit a failed trajectory to this cache even if called directly.
  validateEvidence(binding,coverage,s,cleanLog,probeLog,reference);
  const blobs={'clean.log.gz':Buffer.from(cleanLog),'probe.log.gz':Buffer.from(probeLog)};
  const meta={format:FORMAT,binding,scenario:scenarioFields(s),clean:sha256(blobs['clean.log.gz']),
    probe:sha256(blobs['probe.log.gz']),original:null};
  if(reference){
    blobs['original.jsonl.gz']=reference.bytes;blobs['original.meta.gz']=reference.metaBytes;
    meta.original={bytes:sha256(reference.bytes),meta:sha256(reference.metaBytes)};
  }
  if(Object.values(blobs).some(b=>b.length>MAX_BYTES))throw Error('Evidence exceeds record size limit');
  const bucket=bucketFor(root,binding,s);await fs.mkdir(bucket,{recursive:true});
  const id='record-'+sha256(JSON.stringify(meta));
  const tmp=await fs.mkdtemp(path.join(bucket,'.pending-'));
  try{
    for(const [name,data] of Object.entries(blobs))await fs.writeFile(path.join(tmp,name),await compress(data,{level:1}),{flag:'wx'});
    await fs.writeFile(path.join(tmp,'record.json'),JSON.stringify(meta,null,2)+'\n',{flag:'wx'});
    // Never overwrite prior evidence, including a corrupt record. A complete
    // atomic directory becomes visible only after all its bytes are written.
    let dest=path.join(bucket,id);
    try{await fs.rename(tmp,dest);}
    catch(err){
      if(err.code==='EPERM'){
        // Windows can report EPERM when renaming a directory over an existing
        // directory. Do not hide EPERM for files, links, or other failures.
        let directory=false;
        try{directory=(await fs.lstat(dest)).isDirectory();}catch{}
        if(!directory)throw err;
      }else if(!['EEXIST','ENOTEMPTY'].includes(err.code))throw err;
      try{await readRecord(dest,binding,coverage,s);}
      catch{
        dest=path.join(bucket,id+'-'+path.basename(tmp).slice(-8));
        await fs.rename(tmp,dest);
      }
    }
    return path.basename(dest);
  }finally{await fs.rm(tmp,{recursive:true,force:true});}
}

export {bindingFor,bindingKey,scenarioFields,lookupEvidence,saveEvidence,validateEvidence,bucketFor};
