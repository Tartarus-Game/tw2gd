// Read-only project audit. Safe starting point for user-provided SB3s: no
// project execution, no extension initialization, no file redistribution.
const fs = require('node:fs/promises');
const Zip = require('@turbowarp/jszip');
const { createHash } = require('node:crypto');
const { prepare, emit } = require('../src/compiler');
const { planHotspots } = require('../src/hotspots');

async function audit(buffer) {
  const digest = createHash('sha256').update(buffer).digest('hex');
  const zip = await Zip.loadAsync(buffer);
  const bytes = await zip.file('project.json').async('nodebuffer');
  const project = JSON.parse(bytes.toString('utf8'));
  if (!Array.isArray(project.targets)) throw Error('Expected Scratch 3 project.json');
  const opcodes = {};
  let count = 0,
    procedures = 0;
  const missingAssets = [],
    badAssets = [];
  const checked = new Set();
  for (const target of project.targets) {
    for (const b of Object.values(target.blocks)) {
      if (!b || Array.isArray(b) || typeof b.opcode !== 'string') continue;
      count++;
      opcodes[b.opcode] = (opcodes[b.opcode] || 0) + 1;
      if (b.opcode === 'procedures_definition') procedures++;
    }
    for (const item of [...target.costumes, ...target.sounds]) {
      const name = item.md5ext || item.assetId + '.' + item.dataFormat;
      if (checked.has(name)) continue;
      checked.add(name);
      const file = zip.file(name);
      if (!file) {
        missingAssets.push(name);
        continue;
      }
      const actual = createHash('md5')
        .update(await file.async('nodebuffer'))
        .digest('hex');
      if (actual !== item.assetId) badAssets.push({ name, expected: item.assetId, actual });
    }
  }
  const report = {
    sha256: digest,
    projectJsonSha256: createHash('sha256').update(bytes).digest('hex'),
    assets: checked.size,
    missingAssets,
    badAssets,
    targets: project.targets.length,
    blocks: count,
    procedures,
    extensions: project.extensions || [],
    opcodes,
  };
  try {
    const source = await prepare(buffer);
    const ordered = source.ir.targets.slice().sort((a, b) => Number(b.stage) - Number(a.stage));
    const hot = planHotspots(ordered);
    const emitted = await emit(source, { csharpHotspots: true });
    report.unattached = ordered.reduce((n, t) => n + (t.unattached || []).length, 0);
    report.irScripts = ordered.reduce((n, t) => n + t.scripts.length, 0);
    report.hotspots = hot.kernels.map(({ id, target, variant, score }) => ({
      id,
      target,
      variant,
      score,
    }));
    report.diagnostics = emitted.ir.errors;
    report.codegen = emitted.ir.errors.length ? 'unsupported' : 'complete';
  } catch (err) {
    report.codegen = 'error';
    report.error = err.message;
  }
  return report;
}
if (require.main === module)
  fs.readFile(process.argv[2])
    .then(audit)
    .then((r) => console.log(JSON.stringify(r, null, 2)))
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    });
module.exports = { audit };
