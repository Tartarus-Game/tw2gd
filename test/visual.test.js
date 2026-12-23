const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { edit } = require('./helpers');
const { compile, writeProject } = require('../src/compiler');
const { normalizeWav } = require('../src/audio');

test('native effect parameters, pen point/atomic movement, stamp and clear', async (t) => {
  const effects = ['color', 'fisheye', 'whirl', 'pixelate', 'mosaic', 'brightness', 'ghost'];
  const buffer = await edit((b, p) => {
    for (const id of Object.keys(b)) delete b[id];
    p.extensions = ['pen'];
    const rows = [
      ['event_whenflagclicked', {}, {}],
      ...effects.map((effect, i) => [
        'looks_seteffectto',
        { VALUE: [1, [4, String(i + 1)]] },
        { EFFECT: [effect, null] },
      ]),
      ['pen_clear', {}, {}],
      ['pen_setPenSizeTo', { SIZE: [1, [4, '3']] }, {}],
      ['pen_penDown', {}, {}],
      ['motion_gotoxy', { X: [1, [4, '10']], Y: [1, [4, '20']] }, {}],
      ['pen_stamp', {}, {}],
      ['pen_penUp', {}, {}],
      ['control_wait', { DURATION: [1, [4, '0']] }, {}],
      ['looks_cleargraphiceffects', {}, {}],
    ];
    for (const [i, [opcode, inputs, fields]] of rows.entries()) {
      b['b' + i] = {
        opcode,
        inputs,
        fields,
        next: i + 1 < rows.length ? 'b' + (i + 1) : null,
        parent: i ? 'b' + (i - 1) : null,
        topLevel: i === 0,
        shadow: false,
      };
    }
  });
  const result = await compile(buffer);
  assert.deepEqual(result.ir.errors, []);
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'tw-visual-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const dir = path.join(temp, 'project');
  await writeProject(dir, result);
  function godot(...args) {
    const p = spawnSync(process.env.GODOT || 'godot', ['--headless', '--path', dir, ...args], {
      encoding: 'utf8',
      timeout: 90000,
    });
    assert.equal(p.status, 0, p.stderr);
    assert.doesNotMatch(p.stderr + p.stdout, /SCRIPT ERROR:|ERROR:/);
    return p.stdout;
  }
  godot('--import');
  const output = godot('--fixed-fps', '30', '--quit-after', '4', '--', '--trace-visual');
  const frames = output
    .split('\n')
    .filter((l) => l.startsWith('TW2GD_VIS '))
    .map((l) => JSON.parse(l.slice(10)));
  assert.deepEqual(frames[0][1][1][0], Object.fromEntries(effects.map((e, i) => [e, i + 1])));
  const ink = frames[0][2];
  assert.equal(ink.length, 4);
  assert.deepEqual(ink[0], ['clear']);
  assert.deepEqual(ink[1], ['stroke', -120, 0, -120, 0, 3, 0, 0, 1, 1]);
  assert.deepEqual(ink[2], ['stroke', -120, 0, 10, 20, 3, 0, 0, 1, 1]);
  assert.equal(ink[3][0], 'stamp');
  assert.deepEqual(frames[1][1][1][0], Object.fromEntries(effects.map((e) => [e, 0])));
});

test('mono IMA ADPCM WAV converts to PCM, respecting the sample count', () => {
  const fmt = Buffer.alloc(28);
  fmt.write('fmt ');
  fmt.writeUInt32LE(20, 4);
  fmt.writeUInt16LE(17, 8);
  fmt.writeUInt16LE(1, 10);
  fmt.writeUInt32LE(22050, 12);
  fmt.writeUInt16LE(5, 20);
  fmt.writeUInt16LE(4, 22);
  fmt.writeUInt16LE(2, 24);
  fmt.writeUInt16LE(3, 26);
  const data = Buffer.alloc(14);
  data.write('data');
  data.writeUInt32LE(5, 4);
  data[12] = 0x70;
  const riff = Buffer.alloc(12);
  riff.write('RIFF');
  riff.writeUInt32LE(4 + fmt.length + data.length, 4);
  riff.write('WAVE', 8);
  const pcm = normalizeWav(Buffer.concat([riff, fmt, data]));
  assert.equal(pcm.readUInt16LE(20), 1);
  assert.equal(pcm.readUInt32LE(24), 22050);
  assert.equal(pcm.readUInt32LE(40), 6);
  assert.deepEqual([pcm.readInt16LE(44), pcm.readInt16LE(46), pcm.readInt16LE(48)], [0, 0, 13]);
  assert.throws(() => normalizeWav(Buffer.from('oops')), /Invalid WAV/);
});
