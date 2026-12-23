const { isDeepStrictEqual } = require('node:util');
const { address, analyzeEffects } = require('../ir-effects');

// The shared IR analysis also inventories unresolved effects in general
// projects. Trace-1 must still refuse any such effects; it cannot replay them.
function effects(ir) {
  return analyzeEffects(ir).filter(row => row.variant).map(row => {
    if (row.unresolved.length) {
      const reason = row.unresolved[0];
      if (reason === 'random-list-index') throw Error('Potential random list index in closure: ' + row.variant);
      if (reason === 'yield') throw Error('Yielding closure: ' + row.variant);
      throw Error('Unresolved closure effect: ' + reason + ' in ' + row.variant);
    }
    return {target:row.target,variant:row.variant,read:row.read,write:row.write,calls:row.calls};
  });
}

// Pair nested calls by stack position, retaining the original event slice.
// Store indices instead of duplicating nested traces quadratically.
function extractCases(ir, recording, summaries = effects(ir)) {
  const target = ir.targets
    .slice()
    .sort((a, b) => Number(b.stage) - Number(a.stage))
    .findIndex((t) => t.scripts.some((s) => s.id === recording.meta.entry));
  if (target < 0) throw Error('Missing closure entry target');
  const ordered = ir.targets.slice().sort((a, b) => Number(b.stage) - Number(a.stage));
  const scalar = (v) =>
    typeof v === 'string' ||
    typeof v === 'boolean' ||
    (typeof v === 'number' && Number.isFinite(v));
  for (const [, kind, variant, args, states] of recording.events) {
    if (kind === 'enter' || kind === 'exit') {
      const procedure = ordered[target].procedures.find((p) => p.variant === variant);
      if (!procedure || args.length !== procedure.args.length || !args.every(scalar))
        throw Error('Invalid closure arguments: ' + variant);
    }
    for (const [i, actor] of ordered.entries()) {
      const state = states[i];
      if (
        !state ||
        !Number.isFinite(state.x) ||
        !Number.isFinite(state.y) ||
        !state.variables ||
        Object.keys(state.variables).length !== actor.vars.length
      )
        throw Error('Invalid closure snapshot: ' + actor.name);
      for (const { id, type } of actor.vars) {
        const value = state.variables[id];
        if (
          !Object.hasOwn(state.variables, id) ||
          !(type === 'list' ? Array.isArray(value) && value.every(scalar) : scalar(value))
        )
          throw Error('Invalid closure variable: ' + id);
      }
    }
  }
  const cases = [],
    stack = [];
  let totalEvents = 0;
  for (const [index, event] of recording.events.entries()) {
    const [frame, kind, variant, args] = event;
    if (kind === 'enter') {
      const summary = summaries.find((s) => s.target === target && s.variant === variant);
      if (!summary) throw Error('Unknown closure variant: ' + variant);
      const row = { id: cases.length, target, variant, frame, args, enter: index, exit: null };
      cases.push(row);
      stack.push({ row, summary });
    } else if (kind === 'exit') {
      const { row, summary } = stack.pop();
      if (row.variant !== variant || !isDeepStrictEqual(row.args, args))
        throw Error('Unbalanced closure events');
      row.exit = index;
      totalEvents += row.exit - row.enter + 1;
      if (totalEvents > 100000) throw Error('Closure replay event budget exceeded');
      // Check that the conservative write footprint includes every observed
      // change, including a nested call that later restores the value.
      const writes = new Set(summary.write.map((value) => JSON.stringify(value)));
      const initial = recording.events[row.enter][4];
      for (let i = row.enter + 1; i <= row.exit; i++) {
        const state = recording.events[i][4];
        for (let t = 0; t < initial.length; t++) {
          for (const field of ['x', 'y']) {
            if (
              !isDeepStrictEqual(initial[t][field], state[t][field]) &&
              !writes.has(address(t, field))
            )
              throw Error('Closure write footprint missed ' + address(t, field));
          }
          for (const id of Object.keys(initial[t].variables)) {
            if (
              !isDeepStrictEqual(initial[t].variables[id], state[t].variables[id]) &&
              !writes.has(address(t, 'variables', id))
            )
              throw Error('Closure write footprint missed ' + address(t, 'variables', id));
          }
        }
      }
    }
  }
  if (stack.length) throw Error('Incomplete closure trace');
  const initial = ir.targets
    .slice()
    .sort((a, b) => Number(b.stage) - Number(a.stage))
    .map((t) => ({
      x: t.x,
      y: t.y,
      variables: Object.fromEntries(t.vars.map((v) => [v.id, v.value])),
    }));
  return { format: 'tw2gd/closures-1', source: recording.meta.source, summaries, cases, initial };
}
// Restore only the may-read/write environment. Other fields start from the
// original project defaults, not from preceding calls or the recorded frame.
// The same projection on the oracle still checks every field, so unexpected
// changes outside the footprint are detected. Direction is immutable under
// trace-1 and comes from actor initialization rather than the snapshots.
function projectState(closures, row, observed) {
  const state = structuredClone(closures.initial);
  const summary = closures.summaries.find(
    (s) => s.target === row.target && s.variant === row.variant,
  );
  for (const [target, field, id] of [...summary.read, ...summary.write]) {
    if (field === 'direction') continue;
    if (field === 'variables') state[target].variables[id] = observed[target].variables[id];
    else state[target][field] = observed[target][field];
  }
  return state;
}
function replayInputs(closures, recording) {
  return closures.cases.map((row) => ({
    id: row.id,
    target: row.target,
    variant: row.variant,
    frame: row.frame,
    args: row.args,
    before: projectState(closures, row, recording.events[row.enter][4]),
  }));
}
function expectedCases(closures, recording) {
  return closures.cases.map((row) => ({
    id: row.id,
    events: recording.events
      .slice(row.enter, row.exit + 1)
      .map(([frame, kind, variant, args, state]) => [
        frame,
        kind,
        variant,
        args,
        projectState(closures, row, state),
      ]),
  }));
}
module.exports = { effects, extractCases, replayInputs, expectedCases };
