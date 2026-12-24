#!/usr/bin/env node
const fs = require('node:fs/promises');
const { parseReadability,keys } = require('./readability');
const { compile, writeProject } = require('./compiler');

async function main() {
  const [input, out, ...options] = process.argv.slice(2);
  if (
    !input ||
    !out ||
    options.some((x) => !['--ir', '--baseline', '--csharp-hotspots','--compact','--readable','--allow-reviewed-deviations','--coverage-probe'].includes(x) && !/^--(?:no-)?readable-|^--readability=|^--names=|^--operators=|^--functions=|^--operator-profile=|^--review-decisions=|^--entry-profile=/.test(x))
  )
    throw Error('Usage: tw2gd INPUT.sb3 NEW_DIRECTORY [--ir] [--baseline] [--csharp-hotspots] [--compact|--readable|--readability='+keys.join(',')+'] [--[no-]readable-KEY] [--names=ALIAS.json] [--operators=off|probe|guarded|trial] [--functions=off|probe|guarded|trial] [--operator-profile=REPORT.json] [--review-decisions=DECISIONS.json] [--allow-reviewed-deviations] [--entry-profile=FILE.json] [--coverage-probe]');
  const aliases=options.find(x=>x.startsWith('--names='));
  const operators=options.find(x=>x.startsWith('--operators='));
  const functions=options.find(x=>x.startsWith('--functions='));
  const operatorProfile=options.find(x=>x.startsWith('--operator-profile='));
  const reviewDecisions=options.find(x=>x.startsWith('--review-decisions='));
  const entryProfile=options.find(x=>x.startsWith('--entry-profile='));
  const result = await compile(await fs.readFile(input), {
    simplify: !options.includes('--baseline'),
    readability:parseReadability(options),
    operatorMode:operators?.slice(12),
    functionMode:functions?.slice(12),
    operatorDecisions:reviewDecisions?JSON.parse(await fs.readFile(reviewDecisions.slice(19),'utf8')):undefined,
    allowReviewedDeviations:options.includes('--allow-reviewed-deviations'),
    operatorProfile:operatorProfile?JSON.parse(await fs.readFile(operatorProfile.slice(19),'utf8')):undefined,
    names:aliases?JSON.parse(await fs.readFile(aliases.slice(8),'utf8')):undefined,
    csharpHotspots: options.includes('--csharp-hotspots'),
    coverageProbe:options.includes('--coverage-probe'),
    entryProfile: entryProfile?JSON.parse(await fs.readFile(entryProfile.slice('--entry-profile='.length),'utf8')):undefined,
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
