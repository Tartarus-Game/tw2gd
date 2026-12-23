const { spawnSync } = require('node:child_process');
const fs = require('node:fs/promises');
const Zip = require('@turbowarp/jszip');
const Thread = require('scratch-vm/src/engine/thread');
const { load } = require('../src/frontend');

const demo = () => fs.readFile(__dirname + '/../examples/demo.sb3');
async function edit(change) {
  const zip = await Zip.loadAsync(await demo());
  const project = JSON.parse(await zip.file('project.json').async('string'));
  change(project.targets[1].blocks, project);
  zip.file('project.json', JSON.stringify(project));
  return zip.generateAsync({ type: 'nodebuffer' });
}

// Test-only single-thread oracle. No wall clock, renderer, audio or input.
async function trace(buffer, limit = 100) {
  const { vm } = await load(buffer);
  const rt = vm.runtime;
  try {
    vm.greenFlag();
    const [thread] = rt.threads;
    if (rt.threads.length !== 1 || !thread.isCompiled) throw Error('Expected one TW-compiled thread');
    const frames = [];
    while (thread.status !== Thread.STATUS_DONE && frames.length < limit) {
      rt.sequencer.stepThread(thread);
      const states = rt.targets.map((t) => ({
        x: t.x,
        y: t.y,
        variables: Object.fromEntries(
          Object.values(t.variables)
            .filter((v) => v.type === '' || v.type === 'list')
            .map((v) => [v.id, structuredClone(v.value)]),
        ),
      }));
      frames.push([frames.length, states]);
    }
    if (thread.status !== Thread.STATUS_DONE) throw Error('Fixture exceeded step budget');
    return frames;
  } finally {
    vm.quit();
  }
}

function godot(out, ...args) {
  const p = spawnSync(process.env.GODOT || 'godot', ['--headless', '--path', out, ...args], {
    encoding: 'utf8',
    timeout: 90000,
  });
  if (p.error) throw p.error;
  const log = p.stdout + p.stderr;
  if (p.status !== 0 || /ERROR:|SCRIPT ERROR/.test(log)) throw Error(log);
  return p.stdout;
}
function replay(out, count) {
  godot(out, '--import');
  const log = godot(out, '--fixed-fps', '30', '--quit-after', String(count - 1 || 1), '--', '--trace');
  return log
    .split('\n')
    .filter((s) => s.startsWith('TW2GD '))
    .map((s) => JSON.parse(s.slice(6)))
    .slice(0, count);
}
module.exports = { demo, edit, trace, replay };
