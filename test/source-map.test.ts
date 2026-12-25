import {test} from 'node:test';
import assert from 'node:assert/strict';
import twEnums from 'scratch-vm/src/compiler/enums.js';
import {prepare,emit} from '../src/compiler.ts';
import {demo,edit} from './helpers.ts';
import {targetSites,walkIR} from '../src/ir.ts';
import {locate} from '../src/source-map.ts';
import {numericParameters} from '../src/analysis.ts';
import {analyzeEffects} from '../src/ir-effects.ts';
import {effects} from '../src/lab/closures.ts';

const {InputType} = twEnums;

test('source provenance is stable across presentation profiles, and ranges follow line wrapping', async () => {
  const source = await prepare(await edit(b => {
    b.loop.inputs.TIMES = [1,[4,'4']];
    b.up.inputs.DY = [1,[4,'40']];
    // Long text in an existing stack, ensuring a wrapped call with a
    // preserved original statement id. Text remains an ordinary literal.
    b.up.next = 'say';
    b.say = {opcode:'looks_say',next:null,parent:'up',inputs:{MESSAGE:[2,'join1']},fields:{},shadow:false,topLevel:false};
    b.join1 = {opcode:'operator_join',parent:'say',next:null,inputs:{STRING1:[1,[10,'first '.repeat(8)]],STRING2:[2,'join2']},fields:{},shadow:false,topLevel:false};
    b.join2 = {opcode:'operator_join',parent:'join1',next:null,inputs:{STRING1:[1,[10,'second '.repeat(8)]],STRING2:[1,[10,'third '.repeat(8)]]},fields:{},shadow:false,topLevel:false};
  }));
  const before = JSON.stringify(source.ir);
  const compact = await emit(source,{sourceBound:true,readability:{wrapExpressions:false},operatorMode:'guarded'});
  const readable = await emit(source,{sourceBound:true,operatorMode:'guarded'});
  assert.deepEqual(readable.ir.errors,[]);
  const getMap = p => JSON.parse(p.files.get('source-map.json'));
  const a = getMap(compact), b = getMap(readable);
  assert.equal(b.format,'tw2gd/source-map-2');
  assert.equal(b.source,source.sourceHash);
  for (const actor of b.actors) {
    const other = a.actors.find(x=>x.target===actor.target);
    assert.deepEqual(actor.sites.map(x=>x.id),other.sites.map(x=>x.id));
    const text = readable.files.get(actor.file);
    const lines = text.split('\n');
    const original = source.ir.targets.find(t=>t.name===actor.target);
    assert.equal(actor.sites.length,[...targetSites(original)].length);
    for (const fn of actor.functions) {
      assert.ok(lines[fn.line-1].startsWith('func '+fn.name+'('));
      assert.ok(fn.lineEnd >= fn.line && fn.lineEnd <= lines.length);
    }
    for (const row of actor.sites) {
      if (row.mapping === 'unmapped') continue;
      assert.ok(row.line > 0 && row.line <= row.lineEnd && row.lineEnd <= lines.length);
      if (row.parent) assert.ok(actor.sites.some(x=>x.id===row.parent));
    }
    for (const row of actor.variables) {
      assert.match(lines[row.line-1],new RegExp('^var '+row.name+':'));
      assert.equal(locate(b,actor.file,row.line,text).variable.id,row.id);
    }
    assert.throws(()=>locate(b,actor.file,1,text+'\n'),/stale/);
  }
  const actor = b.actors.find(x=>x.target==='Arrow'),text = readable.files.get(actor.file);
  const say = actor.sites.find(x=>x.blockId==='say');
  assert.ok(say.lineEnd>say.line,'expected formatting to split the statement');
  const loop = actor.sites.find(x=>x.blockId==='loop');
  const call = actor.sites.find(x=>x.blockId==='call');
  const arg = actor.sites.find(x=>x.parent===call.id);
  assert.equal(call.mapping,'emitted');
  assert.equal(arg.mapping,'enclosing');
  assert.equal(arg.sourceBlock,'call');
  assert.ok(loop.line < call.line && loop.lineEnd >= call.lineEnd);
  assert.equal(locate(b,actor.file,call.line,text).site.blockId,'call');
  assert.equal(locate(b,actor.file,loop.line,text).site.blockId,'loop');
  assert.equal(JSON.stringify(source.ir),before);
  const ord = JSON.parse(readable.files.get('operator-sites.json')).sites;
  for(const row of ord){
    const mapped = b.actors.flatMap(x=>x.sites).find(x=>x.id===row.id);
    if(mapped.line!=null) assert.equal(row.line,mapped.line);
  }
});

test('reporter call sites constrain numeric parameter proofs; constants are opaque', () => {
  const n = (opcode, inputs, type?: any) => ({opcode,inputs,type,yields:false});
  const number = n('constant',{value:1},InputType.NUMBER_POS_INT);
  const string = n('constant',{value:'hello'},InputType.STRING_NAN);
  const call = argument => n('procedures.call',{variant:'Wp %s',arguments:[argument]},InputType.ANY);
  const outer = n('var.set',{value:call(string)});
  const target = {name:'A',scripts:[{id:'s',body:[call(number),outer]}],procedures:[]};
  assert.deepEqual(numericParameters(target).get('Wp %s'),[false]);
  const fake = n('constant',{value:call(string)},InputType.ANY);
  assert.deepEqual([...walkIR(fake)].map(x=>x.node.opcode),['constant']);
});

test('shared effect inventory propagates reads, writes and unresolved effects through recursive variants', () => {
  const n = (opcode, inputs, yields=false) => ({opcode,inputs,yields});
  const g = {scope:'stage',id:'g'}, local = {scope:'local',id:'v'};
  const call = variant => n('procedures.call',{variant,arguments:[]});
  const ir = {targets:[
    {name:'Stage',stage:true,vars:[{id:'g'}],scripts:[],procedures:[]},
    {name:'Actor',vars:[{id:'v'}],scripts:[{id:'start',body:[call('Wa')]}],procedures:[
      {variant:'Wa',body:[n('var.set',{variable:g,value:n('var.get',{variable:local})}),call('Wb')]},
      {variant:'Wb',body:[n('op.random',{}),call('Wa'),call('missing')]},
    ]}
  ]};
  const rows = analyzeEffects(ir);
  const a = rows.find(r=>r.variant==='Wa'), b=rows.find(r=>r.variant==='Wb'), entry=rows.find(r=>r.owner==='start');
  assert.deepEqual(a.direct.unresolved,[]);
  assert.deepEqual(b.direct.unresolved,['missing-callee:missing','op.random']);
  for(const row of [a,b,entry]) {
    assert.deepEqual(row.read,[[1,'variables','v']]);
    assert.deepEqual(row.write,[[0,'variables','g']]);
    assert.deepEqual(row.unresolved,['missing-callee:missing','op.random']);
  }
  assert.throws(()=>effects(ir),/Unresolved closure effect/);
});

test('edge hat predicates map to scheduler poll code rather than callback body', async () => {
  const source = await prepare(await edit(b => {
    b.edge = {opcode:'event_whengreaterthan',next:'edgeMove',parent:null,
      inputs:{VALUE:[1,[4,'1']]},fields:{WHENGREATERTHANMENU:['TIMER',null]},shadow:false,topLevel:true,x:0,y:0};
    b.edgeMove = {...b.up,next:null,parent:'edge'};
  }));
  const p = await emit(source,{sourceBound:true});
  assert.deepEqual(p.ir.errors,[]);
  const map = JSON.parse(p.files.get('source-map.json'));
  const a = map.actors.find(x => x.target==='Arrow');
  const site = a.sites.find(x => x.opcode==='hat.edge');
  const lines = p.files.get(a.file).split('\n');
  assert.equal(site.mapping,'emitted');
  assert.match(lines[site.line-1],/if not clock.is_site_active/);
  assert.ok(site.line > a.functions.find(f=>f.source==='edge').lineEnd);
  assert.equal(locate(map,a.file,site.line,p.files.get(a.file)).site.id,site.id);
});
