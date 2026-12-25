import twEnums from 'scratch-vm/src/compiler/enums.js';
import { walkIR } from './ir.ts';

const { InputType } = twEnums;

// Shared field model for trace-1. This is deliberately not a complete
// Scratch effect model: unknown opcodes remain explicit unresolved effects.
// The lab may only replay programs accepted by its separate trace contract.
const stateOps = new Set([
  'var.get', 'var.set',
  'list.get', 'list.length', 'list.indexOf', 'list.contains',
  'list.add', 'list.delete', 'list.deleteAll', 'list.replace',
  'motion.x', 'motion.y', 'motion.direction', 'motion.changeX',
  'motion.changeY', 'motion.setX', 'motion.setY', 'motion.setXY', 'motion.step'
]);
const fieldFreeOps = new Set([
  'constant', 'cast.toNumber', 'cast.toBoolean', 'cast.toString',
  'procedures.argument', 'control.if', 'control.repeat', 'control.while',
  'op.add', 'op.subtract', 'op.divide', 'op.multiply', 'op.mod', 'op.round',
  'op.abs', 'op.floor', 'op.ceiling', 'op.sqrt', 'op.equals', 'op.greater',
  'op.less', 'op.and', 'op.or', 'op.not', 'op.join', 'op.contains', 'op.length'
]);
const supported = new Set([...stateOps, ...fieldFreeOps, 'procedures.call']);
const address = (target, field, id = null) => JSON.stringify([target, field, id]);
const sortedAddresses = set => [...set].sort().map(value => JSON.parse(value));
const readList = new Set(['list.get', 'list.length', 'list.indexOf', 'list.contains']);
const writeList = new Set(['list.add', 'list.delete', 'list.deleteAll', 'list.replace']);

function deterministicIndex(index) {
  if (!index) return true;
  if (index.opcode === 'constant') return !['random','any'].includes(index.inputs.value);
  const safe = InputType.NUMBER_OR_NAN | InputType.STRING_NUM | InputType.STRING_BOOLEAN | InputType.BOOLEAN;
  return Boolean(index.type && !(index.type & ~safe));
}

function analyzeEffects(ir) {
  const targets = ir.targets.slice().sort((a,b) => Number(b.stage) - Number(a.stage));
  const result = [];
  for (const [owner,target] of targets.entries()) {
    const byVariant = new Map(), rows = [];
    const fields = new Set(target.vars.map(v=>v.id));
    const stageFields = new Set(targets[0].vars.map(v=>v.id));
    for (const script of [...target.scripts,...target.procedures]) {
      const read = new Set(), write = new Set(), calls = new Set(), unresolved = new Set();
      const addVariable = (v, set) => {
        if (!v || !(v.scope === 'stage' ? stageFields : fields).has(v.id)) {
          unresolved.add('unbound-variable:' + v?.id);
          return;
        }
        if (v.isCloud) unresolved.add('cloud-state');
        set.add(address(v.scope === 'stage' ? 0 : owner,'variables',v.id));
      };
      const field = (name,set) => set.add(address(owner,name));
      for (const {node:{opcode,inputs:a,yields}} of walkIR(script.body)) {
        if (yields) unresolved.add('yield');
        if (!supported.has(opcode)) unresolved.add(opcode === 'compat' ? 'compat:' + a.opcode : opcode);
        if (opcode === 'var.get') addVariable(a.variable,read);
        if (opcode === 'var.set') addVariable(a.variable,write);
        if (readList.has(opcode) || writeList.has(opcode)) {
          if (opcode !== 'list.deleteAll') addVariable(a.list,read);
          if (writeList.has(opcode)) addVariable(a.list,write);
          if (!deterministicIndex(a.index)) unresolved.add('random-list-index');
        }
        if (opcode === 'procedures.call') calls.add(a.variant);
        if (['motion.x','motion.changeX','motion.step'].includes(opcode)) field('x',read);
        if (['motion.y','motion.changeY','motion.step'].includes(opcode)) field('y',read);
        if (['motion.direction','motion.step'].includes(opcode)) field('direction',read);
        if (['motion.changeX','motion.setX','motion.setXY','motion.step'].includes(opcode)) field('x',write);
        if (['motion.changeY','motion.setY','motion.setXY','motion.step'].includes(opcode)) field('y',write);
      }
      if (script.yields) unresolved.add('yield');
      const row = {target:owner, owner:script.variant || script.id, variant:script.variant, read,write,calls,unresolved,
        direct:{read:sortedAddresses(read),write:sortedAddresses(write),unresolved:[...unresolved].sort()}};
      rows.push(row);
      if (script.variant) byVariant.set(script.variant,row);
    }
    for (const row of rows) for (const call of row.calls)
      if (!byVariant.has(call)) {
        const reason = 'missing-callee:' + call;
        row.unresolved.add(reason);
        row.direct.unresolved.push(reason);
        row.direct.unresolved.sort();
      }
    // Finite monotone union, including recursive calls and both Warp variants.
    let changed;
    do {
      changed = false;
      for (const row of rows) for (const call of row.calls) {
        const callee = byVariant.get(call);
        if (!callee) continue;
        for (const key of ['read','write','unresolved']) for (const value of callee[key]) {
          if (!row[key].has(value)) {row[key].add(value);changed=true;}
        }
      }
    } while (changed);
    for(const row of rows) result.push({
      target:row.target,owner:row.owner,variant:row.variant,direct:row.direct,
      read:sortedAddresses(row.read),write:sortedAddresses(row.write),
      calls:[...row.calls].sort(),unresolved:[...row.unresolved].sort()
    });
  }
  return result;
}
export { supported, address, deterministicIndex, analyzeEffects };
