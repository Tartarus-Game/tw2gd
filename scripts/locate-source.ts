#!/usr/bin/env node
// Reverse lookup for a generated Godot diagnostic or review.
import fs from 'node:fs';
import path from 'node:path';
import { locate } from '../src/source-map.ts';
try {
  const [project, file, line] = process.argv.slice(2);
  if (!project || !file || !line) throw Error('Usage: node scripts/locate-source.ts PROJECT_DIR ACTOR_GD LINE');
  const map = JSON.parse(fs.readFileSync(path.join(project, 'source-map.json'), 'utf8'));
  if (map.format !== 'tw2gd/source-map-2') throw Error('Expected a source-map-2 project');
  // Resolve only a canonical, manifest-listed actor script inside the project.
  const segments = typeof file === 'string' ? file.split('/') : [];
  const canonical = segments.length > 0 && segments.every(part => part && part !== '.' && part !== '..') &&
    !file.includes('\\') && !file.includes('\0') && !path.posix.isAbsolute(file) && !path.win32.isAbsolute(file) &&
    path.posix.normalize(file) === file;
  if (!canonical || !Array.isArray(map.actors) || !map.actors.some(a => a.file === file)) throw Error('Unknown actor file');
  const root = fs.realpathSync(path.resolve(project));
  const resolved = fs.realpathSync(path.resolve(root, ...segments));
  const relative = path.relative(root, resolved);
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) throw Error('Unknown actor file');
  console.log(JSON.stringify(locate(map, file, Number(line), fs.readFileSync(resolved, 'utf8')), null, 2));
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
