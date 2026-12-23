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
module.exports = { replay };
