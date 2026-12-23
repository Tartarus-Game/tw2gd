const {siteId,walkIR} = require('./ir');
const {entryId} = require('./entry-profiles');

// Intra-entry statement graph. Branches and loop backedges are structural,
// not constant-folded. Reporter calls, scheduler cancellation, warp budgets,
// and effects are explicitly outside this graph's proof boundary.
function entryFlow(target,script) {
  const owner = script.variant || script.id, kind = script.variant?'procedure':'event';
  const id = entryId(target.name,kind,owner);
  const entry = JSON.stringify([id,'entry']), exit = JSON.stringify([id,'exit']);
  const nodes = [], edges = [], unresolved = new Set();
  if([...walkIR(script.body)].some(r=>r.node.opcode==='procedures.call' && r.node.type!==undefined)) unresolved.add('reporter-calls');
  const edge = (from,to,role) => edges.push({from,to,role});
  const blockId = path => siteId(target.name,owner,path);
  function stack(blocks,path,next) {
    let successor=next;
    for(let i=blocks.length-1;i>=0;i--) {
      const b=blocks[i], p=path+'.'+i, at=blockId(p), a=b.inputs;
      nodes.push({id:at,path:p,opcode:b.opcode,blockId:b.blockId??null,mayYield:Boolean(b.yields)});
      switch(b.opcode) {
        case 'control.if':
          edge(at,stack(a.whenTrue.blocks,p+'.inputs.whenTrue.blocks',successor),'true');
          edge(at,stack(a.whenFalse.blocks,p+'.inputs.whenFalse.blocks',successor),'false');
          break;
        case 'control.repeat': case 'control.while': case 'control.for':
          edge(at,stack(a.do.blocks,p+'.inputs.do.blocks',at),'iterate');
          edge(at,successor,'done');
          break;
        case 'control.waitUntil':
          edge(at,at,'wait');
          edge(at,successor,'ready');
          break;
        case 'control.stopScript': case 'procedures.return': case 'control.stopAll':
          edge(at,exit,'return');
          if(b.opcode==='control.stopAll')unresolved.add('scheduler-stop-all');
          break;
        case 'control.deleteClone':
          edge(at,exit,'is-clone');
          edge(at,successor,'not-clone');
          unresolved.add('clone-lifecycle');
          break;
        case 'hat.edge':
          edge(at,successor,'trigger');
          edge(at,exit,'not-trigger');
          unresolved.add('external-hat-poll');
          break;
        default:
          edge(at,successor,'next');
          if(b.opcode==='procedures.call')unresolved.add('procedure-call');
          else if(b.opcode==='compat')unresolved.add('compat:'+a.opcode);
          else if(b.opcode.startsWith('control.')&&!['control.wait','control.stopOthers','control.counterClear','control.counterIncr','control.createClone'].includes(b.opcode))
            unresolved.add(b.opcode);
      }
      if(['event.broadcast','event.broadcastAndWait','control.stopOthers','control.createClone'].includes(b.opcode)) unresolved.add('scheduler-effect:'+b.opcode);
      if(b.yields)unresolved.add('scheduler-yield');
      successor=at;
    }
    return successor;
  }
  edge(entry,stack(script.body,'body',exit),'enter');
  nodes.sort((a,b)=>a.path.localeCompare(b.path,'en',{numeric:true}));
  // Reachability under modeled local edges only, never a license to prune.
  const adjacency=new Map();
  for(const e of edges) {
    const list=adjacency.get(e.from)||[];list.push(e.to);adjacency.set(e.from,list);
  }
  const reachable=new Set(),work=[entry];
  while(work.length){const at=work.pop();if(reachable.has(at))continue;reachable.add(at);work.push(...(adjacency.get(at)||[]));}
  for(const node of nodes)node.structurallyReachable=reachable.has(node.id);
  return {id,target:target.name,owner,kind,entry,exit,nodes,edges,unresolved:[...unresolved].sort()};
}
function controlFlow(targets,source) {
  return {format:'tw2gd/control-flow-1',source,
    model:'structured intra-entry statement flow; not a scheduler or reporter execution proof',
    entries:targets.flatMap(t=>[...t.scripts,...t.procedures].map(s=>entryFlow(t,s)))};
}
module.exports={entryFlow,controlFlow};
