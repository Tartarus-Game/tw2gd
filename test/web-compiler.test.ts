import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import Zip from '@turbowarp/jszip';
import {compileSb3, toCompilerOptions} from '../web/compiler-entry.ts';
import type {CompileProgress} from '../web/compiler-entry.ts';

test('browser options map public CLI settings through an explicit whitelist', () => {
  const mapped = toCompilerOptions({
    simplify: false,
    profile: {numericParameters: false, literalRepeat: true},
    sourceBound: true,
    vsync: false,
    readability: {splitAssets: false},
    sparseTextures: true,
    trimTextures: 1,
    lift: 'bones',
    collision: 'analytic',
    csharpHotspots: true,
    includeIr: true,
    operatorMode: 'guarded',
    functionMode: 'inherit',
    allowReviewedDeviations: true,
    names: {targets: {}},
    zipLevel: 0,
    probe: true,
  } as any);
  assert.equal(mapped.simplify, false);
  assert.deepEqual(mapped.profile, {numericParameters: false, literalRepeat: true});
  assert.equal(mapped.sourceBound, true);
  assert.equal(mapped.vsync, false);
  assert.deepEqual(mapped.readability, {splitAssets: false});
  assert.equal(mapped.sparseTextures, true);
  assert.equal(mapped.trimTextures, 0);
  assert.equal(mapped.lift, 'bones');
  assert.equal(mapped.collision, 'analytic');
  assert.equal(mapped.csharpHotspots, true);
  assert.equal(mapped.operatorMode, 'guarded');
  assert.equal(mapped.functionMode, undefined);
  assert.equal(mapped.allowReviewedDeviations, true);
  assert.deepEqual(mapped.names, {targets: {}});
  assert.equal(Object.hasOwn(mapped, 'includeIr'), false);
  assert.equal(Object.hasOwn(mapped, 'zipLevel'), false);
  assert.equal(Object.hasOwn(mapped, 'probe'), false);
  assert.throws(() => toCompilerOptions({zipLevel: 10}), /0 to 9/);
  assert.throws(() => toCompilerOptions({trimTextures: 256}), /0 to 255/);
});

test('browser compilation reports real phases and includes optional IR', async () => {
  const buffer = await fs.readFile(new URL('../examples/demo.sb3', import.meta.url));
  const events: CompileProgress[] = [];
  const result = await compileSb3(buffer, {includeIr: true, zipLevel: 0}, event => {
    events.push({...event});
  });
  assert.ok(result.zip);
  assert.deepEqual(events.slice(0, 3), [
    {phase: 'parse', completed: 0, total: 2},
    {phase: 'parse', completed: 1, total: 2},
    {phase: 'parse', completed: 2, total: 2},
  ]);
  assert.ok(events.some(event => event.phase === 'targets' && event.completed === 2 && event.total === 2));
  assert.ok(events.some(event => event.phase === 'runtime' && event.total > 0 && event.completed === event.total));
  assert.deepEqual(events.at(-1), {phase: 'zip', completed: 100, total: 100});
  for (const event of events) {
    assert.ok(event.completed >= 0 && event.completed <= event.total, JSON.stringify(event));
  }
  const zip = await Zip.loadAsync(result.zip);
  assert.ok(zip.file('tw-ir.json'));
  assert.equal(Object.values(zip.files).filter(file => !file.dir).length, result.summary.files);
});
