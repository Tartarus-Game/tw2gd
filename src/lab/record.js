// Isolated process: a Warp loop can fail to yield, so a step limit alone cannot stop it.
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const Thread = require('scratch-vm/src/engine/thread');
const { load } = require('../frontend');

function snapshot(runtime) {
  return runtime.targets
    .slice()
    .sort((a, b) => Number(b.isStage) - Number(a.isStage))
    .map((t) => ({
      x: t.x,
      y: t.y,
      variables: Object.fromEntries(
        Object.values(t.variables)
          .filter((v) => v.type === '' || v.type === 'list')
          .map((v) => [v.id, structuredClone(v.value)]),
      ),
    }));
}

// Compile into the local VM cache before greenFlag binds procedure references.
// Decorate only this VM's synchronous factories. Never patch TW's prototypes.
function instrument(target, id, observe) {
  const thread = new Thread(id);
  thread.target = target;
  thread.blockContainer = target.blocks;
  const compiled = thread.getCompiledScript();
  if (!compiled) throw Error('TW compilation failed');
  for (const [variant, proc] of compiled.procedures) {
    if (proc.yields) throw Error('Suspending procedure: ' + variant);
    const factory = proc.factory;
    proc.factory = (actor, get, set) =>
      factory(actor, get, (fn) =>
        set((...args) => {
          observe('enter', variant, args);
          const result = fn(...args);
          observe('exit', variant, args);
          return result;
        }),
      );
  }
}

async function collect(buffer, id) {
  const { vm } = await load(buffer);
  try {
    const rt = vm.runtime;
    const target = rt.targets.find(
      (t) =>
        t.blocks.getScripts().includes(id) && t.blocks.getBlock(id).opcode === 'event_whenflagclicked',
    );
    const events = [];
    let frame = 0;
    function observe(kind, site, args) {
      if (events.length >= 10000) throw Error('Trace event limit exceeded');
      events.push([frame, kind, site, args, snapshot(rt)]);
    }
    instrument(target, id, observe);
    vm.greenFlag();
    const [thread] = rt.threads;
    if (rt.threads.length !== 1 || !thread.isCompiled) throw Error('Expected one TW-compiled thread');
    while (thread.status !== Thread.STATUS_DONE) {
      if (frame >= 1000) throw Error('Incomplete trace after 1000 steps');
      rt.sequencer.stepThread(thread);
      if (thread.status === Thread.STATUS_DONE) observe('done', id, []);
      observe('step', '', []);
      frame++;
    }
    return events;
  } finally {
    vm.quit();
  }
}

if (require.main === module) {
  collect(fs.readFileSync(0), process.argv[2])
    .then((events) => {
      // Keep the trace separate from VM logs on stdout.
      const json = JSON.stringify(events, (_, v) => {
        if (typeof v === 'number' && !Number.isFinite(v)) throw Error('Trace requires finite numbers');
        return v;
      });
      fs.writeFileSync(3, json);
    })
    .catch((err) => {
      console.error(err.message);
      process.exitCode = 1;
    });
}

function record(buffer, id) {
  const result = spawnSync(process.execPath, ['--max-old-space-size=256', __filename, id], {
    stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
    input: buffer,
    timeout: 15000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(result.stderr.toString() || 'TW trace aborted');
  return JSON.parse(result.output[3].toString());
}
module.exports = { record };
