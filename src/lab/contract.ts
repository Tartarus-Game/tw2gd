import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { supported, deterministicIndex } from '../ir-effects.ts';
import { walkIR } from '../ir.ts';
const tw = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).dependencies['scratch-vm'];

function check(node) {
  if (!supported.has(node.opcode)) throw Error('Outside trace contract: ' + node.opcode);
  if (node.opcode.startsWith('list.') && !deterministicIndex(node.inputs.index))
    throw Error('Potential random list index outside trace contract');
  for (const input of Object.values(node.inputs) as any[]) {
    if (input?.isCloud) throw Error('Cloud state is not replayable');
  }
}
function contract(ir, buffer) {
  if (ir.errors.length) throw Error(JSON.stringify(ir.errors));
  const scripts = ir.targets.flatMap((t) => t.scripts);
  if (scripts.length !== 1 || scripts[0].event !== 'event_whenflagclicked')
    throw Error('Recording requires exactly one green flag entry');
  const procedures = ir.targets.flatMap((t) => t.procedures);
  for (const p of procedures)
    if (p.yields || !p.body.length)
      throw Error('Expected a nonempty synchronous procedure: ' + p.variant);
  for (const s of [...scripts, ...procedures]) for (const {node} of walkIR(s.body)) check(node);
  return {
    format: 'tw2gd/trace-1',
    source: createHash('sha256').update(buffer).digest('hex'),
    turboWarp: tw,
    entry: scripts[0].id,
    targets: ir.targets
      .slice()
      .sort((a, b) => Number(b.stage) - Number(a.stage))
      .map((t) => t.name),
    procedures: procedures.map((p) => ({ variant: p.variant, block: p.id, args: p.args })),
  };
}

function difference(expected, actual) {
  for (let index = 0; index < Math.max(expected.length, actual.length); index++) {
    if (!isDeepStrictEqual(expected[index], actual[index]))
      return { index, expected: expected[index] ?? null, actual: actual[index] ?? null };
  }
  return null;
}

function validate(recording, meta) {
  if (!isDeepStrictEqual(recording.meta, meta))
    throw Error('Trace metadata does not match this project or TW version');
  const { events } = recording;
  if (!Array.isArray(events) || !events.length || events.length > 10000)
    throw Error('Invalid event count');
  let step = 0,
    done = false;
  const stack = [];
  for (const [frame, kind, site, args, states] of events) {
    if (
      step !== frame ||
      !Array.isArray(args) ||
      !Array.isArray(states) ||
      states.length !== meta.targets.length
    )
      throw Error('Invalid observation at step ' + step);
    if (kind === 'step') {
      step++;
      if (step > 1000 || stack.length) throw Error('Invalid step boundary');
    } else if (done) throw Error('Unexpected event after completion');
    else if (kind === 'done' && site === meta.entry && !stack.length) done = true;
    else if (kind === 'enter' && meta.procedures.some((p) => p.variant === site))
      stack.push([site, args]);
    else if (kind !== 'exit' || !isDeepStrictEqual(stack.pop(), [site, args]))
      throw Error('Unbalanced call trace');
  }
  if (!done || events.at(-2)?.[1] !== 'done' || events.at(-1)[1] !== 'step')
    throw Error('Incomplete trace');
  return step;
}
export { contract, difference, validate, deterministicIndex };
