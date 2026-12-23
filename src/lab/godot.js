const { spawnSync } = require('node:child_process');

function godot(out, ...args) {
  const p = spawnSync(process.env.GODOT || 'godot', ['--headless', '--path', out, ...args], {
    encoding: 'utf8',
    timeout: 90000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (p.error) throw p.error;
  if (p.status !== 0 || /ERROR:|SCRIPT ERROR/.test(p.stdout + p.stderr))
    throw Error(p.stdout + p.stderr);
  return p.stdout;
}
function replay(out, count) {
  godot(out, '--import');
  const log = godot(
    out,
    '--fixed-fps',
    '30',
    '--quit-after',
    String(Math.max(1, count - 1)),
    '--',
    '--trace',
  );
  const events = [];
  for (const line of log.split('\n')) {
    if (line.startsWith('TW2GD_EVENT ')) events.push(JSON.parse(line.slice(12)));
    if (line.startsWith('TW2GD ')) {
      const [frame, states] = JSON.parse(line.slice(6));
      events.push([frame, 'step', '', [], states]);
      if (frame + 1 === count) break;
    }
  }
  return events;
}
function replayClosures(out) {
  const log = godot(out, '--', '--closure-replay');
  const result = [];
  let active = null;
  for (const line of log.split('\n')) {
    if (line.startsWith('TW2GD_CASE ')) {
      if (active) throw Error('Missing closure completion');
      active = { id: Number(line.slice(11)), events: [] };
    } else if (line.startsWith('TW2GD_EVENT ')) {
      if (!active) throw Error('Unexpected closure event');
      active.events.push(JSON.parse(line.slice(12)));
    } else if (line.startsWith('TW2GD_CASE_END ')) {
      if (!active || active.id !== Number(line.slice(15)))
        throw Error('Invalid closure completion');
      result.push(active);
      active = null;
    }
  }
  if (active) throw Error('Incomplete closure execution');
  return result;
}
module.exports = { replay, replayClosures };
