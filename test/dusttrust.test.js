const test = require('node:test');
const assert = require('node:assert/strict');
const { audit } = require('../scripts/audit-project');
const { readDusttrust } = require('../scripts/dusttrust');

test('Dusttrust: asset integrity and TurboWarp IR coverage', async (t) => {
  const report = await audit(readDusttrust());
  assert.deepEqual(report.missingAssets, []);
  assert.deepEqual(report.badAssets, []);
  assert.equal(report.assets, 3173);
  assert.equal(report.targets, 14);
  assert.equal(report.blocks, 15828);
  assert.equal(report.procedures, 103);
  assert.notEqual(report.codegen, 'error', report.error);
  assert.ok(report.irScripts >= 287, 'Lost IR scripts');

  // Improvements may reduce these counts. Reject new failure categories.
  const limits = new Map([
    ['sensing.touching', 14],
    ['sensing.touchingColor', 10],
    ['sound', 1],
  ]);
  const counts = new Map();
  for (const { opcode } of report.diagnostics) {
    counts.set(opcode, (counts.get(opcode) || 0) + 1);
  }
  t.diagnostic(JSON.stringify({ codegen: report.codegen, remaining: Object.fromEntries(counts) }));
  for (const [opcode, count] of counts) {
    assert.ok(count <= (limits.get(opcode) || 0), opcode + ': ' + count);
  }
  if (!counts.size) assert.equal(report.codegen, 'complete');
});
