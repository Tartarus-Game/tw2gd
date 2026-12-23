#!/usr/bin/env node
// Reverse lookup for a generated Godot diagnostic or review.
const fs = require('node:fs');
const path = require('node:path');
const { locate } = require('../src/source-map');
try {
  const [project, file, line] = process.argv.slice(2);
  if (!project || !file || !line) throw Error('Usage: node scripts/locate-source.js PROJECT_DIR actor.gd LINE');
  const map = JSON.parse(fs.readFileSync(path.join(project, 'source-map.json'), 'utf8'));
  if (map.format !== 'tw2gd/source-map-2') throw Error('Expected a source-map-2 project');
  // Resolve only an actor script present in the manifest.
  if (!map.actors.some(a => a.file === file) || path.basename(file) !== file) throw Error('Unknown actor file');
  console.log(JSON.stringify(locate(map, file, Number(line), fs.readFileSync(path.join(project,file),'utf8')), null, 2));
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
