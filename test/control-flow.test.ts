import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prepare,emit} from '../src/compiler.ts';
import {demo} from './helpers.ts';
import {entryFlow} from '../src/control-flow.ts';

test('flow graph links branches and loop backedges to stable source-map sites',async()=>{
  const s=await prepare(await demo()),p=await emit(s,{sourceBound:true});
  const map=JSON.parse(p.files.get('source-map.json')),flow=JSON.parse(p.files.get('control-flow.json'));
  assert.equal(flow.source,s.sourceHash);
  const f=flow.entries.find(e=>e.owner==='start'),actor=map.actors.find(a=>a.target==='Arrow');
  const node=block=>f.nodes.find(n=>n.blockId===block).id;
  const edge=(from,to,role)=>assert.ok(f.edges.some(e=>e.from===from&&e.to===to&&e.role===role));
  edge(f.entry,node('init'),'enter');
  edge(node('init'),node('loop'),'next');
  edge(node('loop'),node('call'),'iterate');
  edge(node('call'),node('loop'),'next');
  edge(node('loop'),node('check'),'done');
  edge(node('check'),node('up'),'true');
  edge(node('check'),f.exit,'false');
  edge(node('up'),f.exit,'next');
  assert.ok(f.nodes.every(n=>actor.sites.some(s=>s.id===n.id&&s.mapping==='emitted')));
  assert.ok(f.nodes.every(n=>n.structurallyReachable));
  assert.ok(f.unresolved.includes('scheduler-yield'));
});

test('return terminates local flow, deleted clones have two alternatives, and wait loops retain a backedge',()=>{
  const n=(opcode,inputs={},id=opcode)=>({opcode,inputs,blockId:id,yields:false});
  const s={id:'hat',body:[
    n('control.deleteClone'),n('control.waitUntil',{condition:n('constant',{value:true})}),
    n('control.stopScript'),n('noop')
  ]};
  const f=entryFlow({name:'A'},s),id=block=>f.nodes.find(n=>n.blockId===block).id;
  assert.ok(f.edges.some(x=>x.from===id('control.deleteClone')&&x.to===f.exit&&x.role==='is-clone'));
  assert.ok(f.edges.some(x=>x.from===id('control.waitUntil')&&x.to===id('control.waitUntil')&&x.role==='wait'));
  assert.equal(f.nodes.find(n=>n.blockId==='noop').structurallyReachable,false);
  assert.ok(f.unresolved.includes('clone-lifecycle'));
});
