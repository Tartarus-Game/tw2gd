#!/usr/bin/env node
const fs = require('node:fs/promises');
const path = require('node:path');
const { load, lower } = require('./frontend');
const { actor, bindings, symbols } = require('./backend');

async function compile(buffer, { simplify = true } = {}) {
  const source = await load(buffer);
  let ir;
  try {
    ir = lower(source);
  } finally {
    source.vm.quit();
  }
  const files = new Map();
  const targets = ir.targets.slice().sort((a, b) => Number(b.stage) - Number(a.stage));
  const globals = bindings(targets[0]);
  const names = symbols();
  const resources = [
    '[gd_scene format=3]',
    '',
    '[ext_resource type="Script" path="res://main.gd" id="1"]',
  ];
  const nodes = ['[node name="Project" type="Node"]', 'script = ExtResource("1")'];
  for (const [i, t] of targets.entries()) {
    const stem = names('actor_', t.name);
    const costumes = [];
    for (const [j, c] of t.costumes.entries()) {
      const ext = c.dataFormat.toLowerCase();
      const entry = source.zip.file(c.md5ext || c.assetId + '.' + ext);
      if (!entry || !['svg', 'png', 'jpg', 'jpeg'].includes(ext)) {
        ir.errors.push({
          target: t.name,
          opcode: 'costume',
          reason: 'Missing or unsupported asset: ' + c.name,
        });
        continue;
      }
      const file = `art/${i}_${j}.${ext}`;
      files.set(file, await entry.async('nodebuffer'));
      costumes.push({ ...c, file });
    }
    if (!Number.isInteger(t.currentCostume) || !t.costumes[t.currentCostume])
      ir.errors.push({ target: t.name, opcode: 'costume', reason: 'Invalid initial costume' });
    const script = actor(
      { ...t, costumes },
      t.stage ? globals : bindings(t),
      globals,
      ir.errors,
      simplify,
    );
    files.set(stem + '.gd', script);
    resources.push(`[ext_resource type="Script" path="res://${stem}.gd" id="${i + 2}"]`);
    nodes.push(
      '',
      `[node name="${stem}" type="Sprite2D" parent="."]`,
      `script = ExtResource("${i + 2}")`,
      'z_index = ' + Math.min(4096, Math.max(-4096, Math.trunc(t.layerOrder ?? i))),
    );
  }
  if (ir.errors.length) return { ir, files: new Map() };
  files.set('main.tscn', [...resources, '', ...nodes, ''].join('\n'));
  for (const file of ['actor.gd', 'main.gd', 'project.godot'])
    files.set(file, await fs.readFile(path.join(__dirname, '../runtime', file)));
  return { ir, files };
}

async function writeProject(out, result) {
  // Reserve a fresh directory. Never merge into an edited Godot project.
  await fs.mkdir(path.dirname(out), { recursive: true });
  await fs.mkdir(out);
  for (const [file, content] of result.files) {
    const dest = path.join(out, file);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, content, { flag: 'wx' });
  }
}
async function main() {
  const [input, out, ...options] = process.argv.slice(2);
  if (!input || !out || options.some((x) => !['--ir', '--baseline'].includes(x)))
    throw Error('Usage: tw2gd INPUT.sb3 NEW_DIRECTORY [--ir] [--baseline]');
  const result = await compile(await fs.readFile(input), { simplify: !options.includes('--baseline') });
  const { ir } = result;
  if (options.includes('--ir')) result.files.set('tw-ir.json', JSON.stringify(ir, null, 2) + '\n');
  if (ir.errors.length) {
    for (const err of ir.errors) console.error(JSON.stringify(err));
    process.exitCode = 1;
  }
  if (result.files.size) await writeProject(out, result);
  if (!ir.errors.length) console.log(`Compiled ${ir.targets.length} targets to ${out}`);
}
if (require.main === module)
  main().catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
module.exports = { compile, writeProject };
