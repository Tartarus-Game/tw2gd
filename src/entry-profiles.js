// Source-bound per-entry overlays. Body choices may vary independently;
// ABI-wide scheduling, naming, assets, and formatting remain project-level.
// A signature choice belongs to the callee, not to its caller.
const bodyKeys = ['literalRepeat','foldDegrees','collapseCasts','arithmeticHelpers','mathHelpers','nativeTypedArithmetic'];
const signatureKeys = ['numericParameters','numericArguments'];
const keys = [...bodyKeys,...signatureKeys];
const entryId = (target,kind,owner) => JSON.stringify([target,kind,owner]);
const localEntryId = (kind,owner) => JSON.stringify([kind,owner]);
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function entryProfiles(targets, source, globalProfile, readability, raw) {
  const entries = new Map(), byTarget = new Map();
  for (const target of targets) {
    const lookup = new Map();
    byTarget.set(target.name,lookup);
    for (const script of [...target.scripts,...target.procedures]) {
      const owner = script.variant || script.id, kind = script.variant?'procedure':'event';
      const id = entryId(target.name,kind,owner);
      if (entries.has(id)) throw Error('Duplicate entry identity: ' + id);
      const validKeys = kind==='procedure'?keys:bodyKeys;
      const settings = Object.fromEntries(validKeys.map(k=>[k,Object.hasOwn(globalProfile,k)?globalProfile[k]:readability[k]]));
      const row = {id,target:target.name,owner,kind,settings};
      entries.set(id,row);
      lookup.set(localEntryId(kind,owner),row);
    }
  }
  if (raw !== undefined) {
    if (!plain(raw) || raw.format !== 'tw2gd/entry-profile-1' || raw.source !== source ||
        !plain(raw.entries) || Object.keys(raw).some(k=>!['format','source','entries'].includes(k)))
      throw Error('Entry profile must match this SB3 and tw2gd/entry-profile-1');
    for(const [id,patch] of Object.entries(raw.entries)){
      const row = entries.get(id);
      if(!row || !plain(patch)) throw Error('Unknown or invalid entry profile: '+id);
      for(const [key,value] of Object.entries(patch)) {
        if(!keys.includes(key) || typeof value!=='boolean' || (row.kind==='event' && signatureKeys.includes(key)))
          throw Error('Invalid entry profile option: '+key+' at '+id);
        row.settings[key]=value;
      }
    }
  }
  return {byTarget, manifest:{format:'tw2gd/entry-profile-manifest-1',source,bodyKeys,signatureKeys,entries:[...entries.values()]}};
}
module.exports = {entryProfiles,entryId,localEntryId,bodyKeys,signatureKeys};
