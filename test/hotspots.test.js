const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const hotDemo = require('../examples/make-hot-demo');
const { prepare, emit } = require('../src/compiler');
const { validateManaged } = require('../src/lab/managed');
const { demo, edit } = require('./helpers');

test('managed hotspot selection preserves original IR and retains GDS fallback', async () => {
  const source = await prepare(await hotDemo());
  const before = JSON.stringify(source.ir);
  const gd = await emit(source);
  const hybrid = await emit(source, { csharpHotspots: true });
  assert.equal(JSON.stringify(source.ir), before);
  assert.equal(gd.files.has('Tw2gd.csproj'), false);
  assert.equal(hybrid.files.has('Tw2gd.csproj'), true);
  const report = JSON.parse(hybrid.files.get('hotspots.json'));
  assert.equal(report.kernels.length, 1);
  assert.equal(report.kernels[0].variant, 'Wadvance %s');
  assert.match(hybrid.files.get('actor_arrow.gd'), /clock.hot_kernels.Execute/);
  assert.match(hybrid.files.get('actor_arrow.gd'), /for _i1 in range\(1000\)/);
  assert.match(hybrid.files.get('HotKernels.cs'), /Finite\(s0 \+ a0\)/);
  const no = await emit(await prepare(await demo()), { csharpHotspots: true });
  assert.equal(no.files.has('Tw2gd.csproj'), false);
});

test('ignore editor-only loose stacks while retaining actual native event scripts', async () => {
  const buffer = await edit((b) => {
    b.loose = { ...b.inc, parent: null, next: null, topLevel: true };
  });
  const result = await emit(await prepare(buffer));
  assert.deepEqual(result.ir.errors, []);
  assert.deepEqual(result.ir.targets[1].unattached, [
    { id: 'loose', opcode: 'data_changevariableby' },
  ]);
  assert.equal(result.ir.targets[1].scripts.length, 1);
});

test('large decimal numeric literals retain original IEEE-754 payload', async () => {
  const value = 37889062373143900;
  const source = await prepare(
    await edit((b, p) => {
      p.targets[0].variables['score-id'][1] = value;
    }),
  );
  const result = await emit(source);
  const bits = Buffer.alloc(8);
  bits.writeDoubleLE(value);
  assert.ok(
    result.files.get('actor_stage.gd').includes('exact_float("' + bits.toString('hex') + '")'),
  );
});

test(
  'Godot .NET executes and independently replays the managed kernel and GDS fallback',
  { skip: !process.env.TW2GD_GODOT_MONO },
  async (t) => {
    const previous = process.env.GODOT;
    process.env.GODOT = process.env.TW2GD_GODOT_MONO;
    t.after(() => {
      if (previous === undefined) delete process.env.GODOT;
      else process.env.GODOT = previous;
    });
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'tw-hot-test-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const result = await validateManaged(await hotDemo(), path.join(root, 'validation'));
    assert.equal(result.selected, 'csharp-hotspots', JSON.stringify(result));
    assert.equal(result.observations, 64);
    assert.equal(result.closures, 21);
    assert.equal(result.results[1].hits, 20);
    assert.equal(result.results[1].fallbacks, 1);
  },
);
