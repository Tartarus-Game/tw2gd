const {entryId,localEntryId}=require('./entry-profiles');
const {entryFlow}=require('./control-flow');
const {walkIR}=require('./ir');

// The denominator is generated entry functions and statement sites, NOT
// original Scratch reporters, branch outcomes, or equivalence obligations.
// Each clone instance contributes to the same source site.
function planCoverage(targets,source){
  const sites=[],byTarget=new Map(),emitted=new Set();
  const add=row=>{sites.push({...row,index:sites.length});return sites.length-1;};
  function take(index){
    if(index===undefined||emitted.has(index))throw Error('Missing or duplicate coverage emission at '+index);
    emitted.add(index);return index;
  }
  for(const t of targets){
    const entries=new Map(),statements=new WeakMap();
    for(const s of [...t.scripts,...t.procedures]){
      const kind=s.variant?'procedure':'event',owner=s.variant||s.id,id=entryId(t.name,kind,owner);
      const local=localEntryId(kind,owner);
      if(entries.has(local))throw Error('Duplicate coverage entry: '+id);
      entries.set(local,add({kind:'entry',id,ownerId:id,target:t.name,owner,entryKind:kind,blockId:s.id}));
      const flow=entryFlow(t,s),paths=new Map([...walkIR(s.body)].map(r=>[r.path,r.node]));
      for(const n of flow.nodes){
        const node=paths.get(n.path);
        if(!node||statements.has(node))throw Error('Invalid coverage statement: '+n.id);
        statements.set(node,add({kind:'statement',id:n.id,ownerId:id,target:t.name,owner,entryKind:kind,
          blockId:n.blockId,path:n.path,opcode:n.opcode}));
      }
    }
    byTarget.set(t.name,{
      entry(s){return take(entries.get(localEntryId(s.variant?'procedure':'event',s.variant||s.id)));},
      statement(node){return take(statements.get(node));}
    });
  }
  return {
    byTarget,manifest:{format:'tw2gd/coverage-sites-1',source,sites},
    verify(){if(emitted.size!==sites.length)throw Error('Coverage emission incomplete: '+emitted.size+'/'+sites.length);}
  };
}

function coverageRuntime(main,scheduler,size){
  const initialize=text=>{
    const marker='\tinitialize_rng()';
    if(!text.includes(marker))throw Error('Coverage initialization anchor missing');
    return text.replace(marker,marker+'\n\tinitialize_coverage()');
  };
  const marker='func _observe() -> void:';
  if(!main.includes(marker))throw Error('Coverage observer anchor missing');
  main=initialize(main).replace(marker,marker+'\n\tcoverage_emit()');
  main+=`
# Validation-only coverage counters. No counters enter clean builds.
var _coverage_counts := PackedInt64Array()
var _coverage_last_frame := -1

func initialize_coverage() -> void:
\t_coverage_counts.resize(${size})
\tfor arg in OS.get_cmdline_user_args():
\t\tif arg.begins_with("--coverage-frames="):
\t\t\t_coverage_last_frame = int(arg.substr(18)) - 1

func coverage_hit(index: int) -> void:
\t_coverage_counts[index] += 1

func coverage_emit() -> void:
\tif frame == _coverage_last_frame:
\t\tprint("TW2GD_COVERAGE ", JSON.stringify([frame, Array(_coverage_counts)]))
`;
  return {main,scheduler:scheduler==null?null:initialize(scheduler)};
}
module.exports={planCoverage,coverageRuntime};
