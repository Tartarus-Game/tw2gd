#!/usr/bin/env node
const fs = require('node:fs/promises');
const { parseReadability,keys } = require('./readability');
const { compile, writeProject } = require('./compiler');

async function main() {
  const [input, out, ...options] = process.argv.slice(2);
  if (
    !input ||
    !out ||
    options.some((x) => !['--ir', '--baseline', '--csharp-hotspots','--compact','--readable'].includes(x) && !/^--(?:no-)?readable-|^--readability=|^--names=/.test(x))
  )
    throw Error('Usage: tw2gd INPUT.sb3 NEW_DIRECTORY [--ir] [--baseline] [--csharp-hotspots] [--compact|--readable|--readability='+keys.join(',')+'] [--[no-]readable-KEY] [--names=ALIAS.json]');
  const aliases=options.find(x=>x.startsWith('--names='));
  const result = await compile(await fs.readFile(input), {
    simplify: !options.includes('--baseline'),
    readability:parseReadability(options),
    names:aliases?JSON.parse(await fs.readFile(aliases.slice(8),'utf8')):undefined,
    csharpHotspots: options.includes('--csharp-hotspots'),
  });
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
