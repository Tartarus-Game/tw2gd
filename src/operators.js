const ops=Object.freeze({'op.add':'+','op.subtract':'-','op.multiply':'*','op.divide':'/','op.less':'<','op.greater':'>','op.equals':'=='});
const names=Object.freeze({'op.add':'add','op.subtract':'subtract','op.multiply':'multiply','op.divide':'divide','op.less':'less','op.greater':'greater','op.equals':'equal'});
function operatorSites(target) {
  const nodes=new WeakMap(),sites=[];
  function walk(value,path,owner){
    if(!value||typeof value!=='object')return;
    if(Object.hasOwn(ops,value.opcode)){
      const id=JSON.stringify([target.name,owner,path]);
      nodes.set(value,id);sites.push({id,opcode:value.opcode,target:target.name,owner,path});
    }
    if(value.opcode&&value.inputs)walk(value.inputs,path+'.inputs',owner);
    else if(Array.isArray(value))value.forEach((v,i)=>walk(v,path+'.'+i,owner));
    else for(const [k,v] of Object.entries(value))walk(v,path+'.'+k,owner);
  }
  for(const s of [...target.scripts,...target.procedures])walk(s.body,'body',s.variant||s.id);
  return {nodes,sites};
}
function operatorSettings(options,source) {
  const mode=options.operatorMode||'off';
  if(!['off','probe','guarded','trial'].includes(mode))throw Error('Invalid operator mode: '+mode);
  const profile=options.operatorProfile;
  if(mode==='trial' && !profile)throw Error('Trial requires an observed operator profile');
  if(profile && (profile.format!=='tw2gd/operator-profile-1'||profile.source!==source))throw Error('Operator profile is for a different SB3');
  const eligible=Object.entries(profile?.sites||{}).filter(([,v])=>v.match>0&&v.diff===0&&v.invalid===0).map(([id])=>id);
  const chosen=profile?.selected==null?eligible:profile.selected;
  if(!Array.isArray(chosen)||chosen.some(id=>!eligible.includes(id)))throw Error('Operator selection includes a rejected or unobserved site');
  const proven=new Set(chosen);
  return {mode,proven};
}
module.exports={ops,names,operatorSites,operatorSettings};
