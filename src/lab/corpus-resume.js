const fs=require('node:fs/promises'),path=require('node:path');
const {scenarioKey}=require('./corpus-search');

const validId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(id);

async function availableReference(file){
  if(!file)return null;
  try{
    const [data,meta]=await Promise.all([fs.stat(file),fs.stat(file+'.meta.json')]);
    return data.isFile()&&meta.isFile()?file:null;
  }catch(err){if(err.code==='ENOENT')return null;throw err;}
}

// Import only replay inputs. A report is not coverage evidence, even if it
// claims "accepted" or contains prior union/count fields.
async function resumeSeeds(files,source){
  if(!Array.isArray(files)||files.length>4)throw Error('Expected at most four prior corpus reports');
  const seeds=[];
  for(const file of files){
    const report=JSON.parse(await fs.readFile(file,'utf8')),dir=path.dirname(path.resolve(file));
    if(report.format!=='tw2gd/coverage-corpus-report-1'||report.source!==source||!Array.isArray(report.results))
      throw Error('Prior corpus does not match source: '+file);
    for(const row of report.results){
      if(row.status!=='accepted'||row.nativeMatch!==true)continue;
      if(!validId(row.id))throw Error('Invalid prior scenario ID');
      const fallback=path.join(dir,'original-'+row.id+'.jsonl');
      const preferred=typeof row.referenceFile==='string'?path.resolve(dir,row.referenceFile):null;
      const reference=await availableReference(preferred)||await availableReference(fallback);
      seeds.push({id:row.id,frames:row.frames,seed:row.seed,epochMs:row.epochMs,input:row.input,
        ...(reference?{reference}:{}),resumed:true});
    }
  }
  return seeds;
}

function combineSeeds(previous,current){
  const byKey=new Map(),ids=new Set();
  for(const item of [...previous,...current]){
    if(!item||!validId(item.id))throw Error('Invalid corpus scenario ID');
    const key=scenarioKey(item),old=byKey.get(key);
    if(old){
      // Explicit seeds can supply a missing or newer reference for an old
      // path. The current reference will be independently validated.
      if(item.reference)old.reference=item.reference;
      continue;
    }
    const seed={...item};
    if(ids.has(seed.id)){
      seed.id='resume-'+key.slice(0,24);
      if(ids.has(seed.id))throw Error('Duplicate corpus scenario ID');
    }
    ids.add(seed.id);byKey.set(key,seed);
  }
  return [...byKey.values()];
}
module.exports={resumeSeeds,combineSeeds};
