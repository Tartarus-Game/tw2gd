import {createHash} from 'node:crypto';
import {bodyKeys,signatureKeys,entryId,entryProfiles} from '../entry-profiles.ts';
import {walkIR} from '../ir.ts';
import {resolveProfile} from '../profiles.ts';
import {resolveReadability} from '../readability.ts';

function baselineOverlay(source) {
  const entries = {};
  for(const t of source.ir.targets) for(const s of [...t.scripts,...t.procedures]) {
    const kind=s.variant?'procedure':'event';
    const keys=kind==='procedure'?[...bodyKeys,...signatureKeys]:bodyKeys;
    entries[entryId(t.name,kind,s.variant||s.id)]=Object.fromEntries(keys.map(k=>[k,false]));
  }
  return {format:'tw2gd/entry-profile-1',source:source.sourceHash,entries};
}

// Source-bound manual choices use the same compiler validation, then become
// a full overlay. Raw argument coercion deliberately stays disabled: probe
// generation observes raw arguments and does not exercise that optimization.
function normalizeOverlay(source, raw) {
  entryProfiles(source.ir.targets,source.sourceHash,resolveProfile(),resolveReadability(true),raw);
  const base=baselineOverlay(source);
  for(const [id,patch] of Object.entries(raw.entries) as [string,any][]) {
    if(patch.numericArguments===true)throw Error('numericArguments is outside the probe-equivalent search contract');
    Object.assign(base.entries[id],patch);
  }
  return base;
}

function proposals(source, recording) {
  const counts = new Map();
  for(const [,kind,site] of recording.events)
    if(kind==='enter')counts.set(site,(counts.get(site)||0)+1);
  const result=[];
  for(const t of source.ir.targets) for(const s of [...t.scripts,...t.procedures]) {
    const kind=s.variant?'procedure':'event',owner=s.variant||s.id,id=entryId(t.name,kind,owner);
    const observed=s.variant?(counts.get(owner)||0):1;
    // Unobserved procedures cannot gain evidence from the recording.
    if(!observed)continue;
    const ops=new Set([...walkIR(s.body)].map(r=>r.node.opcode));
    const add=key=>result.push({id,key,observed});
    if(s.variant&&s.args.length)add('numericParameters');
    if(ops.has('control.repeat'))add('literalRepeat');
    if([...ops].some(op=>op.startsWith('cast.')||['op.less','op.greater','op.equals','var.set'].includes(op)))add('collapseCasts');
    if([...ops].some(op=>['op.add','op.subtract','op.multiply','op.divide','op.less','op.greater','op.equals'].includes(op)))add('arithmeticHelpers');
  }
  // Stable, reproducible order, observed hot entries first; no timing claim.
  return result.sort((a,b)=>b.observed-a.observed||(a.id<b.id?-1:a.id>b.id?1:0)||(a.key<b.key?-1:a.key>b.key?1:0));
}

// GDScript emitted by this compiler uses double-quoted strings. Mask strings
// and comments before counting compatibility calls: literal text is not code.
function codeOnly(text) {
  return text.replace(/"(?:\\.|[^"\\])*"|#[^\n]*/g, match=>' '.repeat(match.length));
}

function score(project) {
  let compatibilityCalls=0,codeCharacters=0,scriptBytes=0;
  for(const [name,content] of project.files) {
    const legacyActor=/^actor_[^/]+\.gd$/.test(name);
    const nestedActor=/^actors\/(actor_[^/]+)\/\1\.gd$/.test(name);
    // The maintenance metric is actor-only in both supported layouts. Runtime
    // compatibility files still participate in projectDigest, but must not
    // change candidate ranking merely because their shared bytes differ.
    if(!legacyActor&&!nestedActor)continue;
    const text=String(content),code=codeOnly(text);
    compatibilityCalls+=(code.match(/\bsMath\s*\.\s*[\p{L}\p{N}_]+\s*\(/gu)||[]).length;
    // Exclude whitespace, comments and string contents. This is a simple
    // code-maintenance proxy, not a proof that one style is better or faster.
    codeCharacters+=code.replace(/\s/g,'').length;
    scriptBytes+=Buffer.byteLength(text);
  }
  return {compatibilityCalls,codeCharacters,scriptBytes};
}

function better(a,b) {
  for(const key of ['compatibilityCalls','codeCharacters','scriptBytes'])
    if(a[key]!==b[key])return a[key]<b[key];
  return false;
}

function projectDigest(project) {
  const hash=createHash('sha256');
  // Compare every runtime byte, not source metadata or the score alone.
  const metadata=new Set(['source-map.json','effects.json','entry-profiles.json','control-flow.json','tw-ir.json','operator-sites.json','operator-review.json','operator-review.md','hotspots.json']);
  const files=[...project.files].filter(([name])=>!metadata.has(name))
    .sort(([a],[b])=>a<b?-1:a>b?1:0);
  for(const [name,data] of files) {
    const bytes=Buffer.isBuffer(data)?data:Buffer.from(String(data));
    hash.update(JSON.stringify([name,bytes.length]));
    hash.update(bytes);
  }
  return hash.digest('hex');
}

export {baselineOverlay,normalizeOverlay,proposals,score,better,projectDigest,codeOnly};
