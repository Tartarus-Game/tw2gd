import test from 'node:test';
import assert from 'node:assert/strict';
import Zip from '@turbowarp/jszip';
import { compile } from '../src/compiler.ts';
import { demo } from './helpers.ts';

async function projectWithExtension(adapter?: string) {
  const zip = await Zip.loadAsync(await demo());
  zip.file('extensions/camera-plus.manifest.json', JSON.stringify({
    name: 'camera-plus',
    version: '1.0.0',
    apiVersion: 'runtime-1',
    adapter: 'camera-plus.gd',
    opcodes: [{ opcode: 'camera.follow', method: 'camera_follow', capability: 'camera' }],
  }));
  if (adapter !== undefined) zip.file('extensions/camera-plus.gd', adapter);
  return zip.generateAsync({ type: 'nodebuffer' });
}

test('missing runtime adapter hard-fails with a generated GDScript template', async () => {
  const result = await compile(await projectWithExtension());
  assert.equal(result.ir.errors.length, 1);
  assert.match(result.ir.errors[0].reason, /camera-plus\.manifest\.json.*camera.*missing Runtime adapter method camera_follow/);
  assert.ok(result.files.has('extensions/camera-plus.gd.template.gd'));
});

test('project-local runtime adapter is copied and validated', async () => {
  const result = await compile(await projectWithExtension(
    'extends RefCounted\nfunc camera_follow(actor, stage, scheduler, scene_tree, args: Array = []):\n\treturn null\n',
  ));
  assert.deepEqual(result.ir.errors, []);
  assert.ok(result.files.has('extensions/camera-plus.manifest.json'));
  assert.ok(result.files.has('extensions/camera-plus.gd'));
  const actorScript = [...result.files.entries()]
    .find(([name]) => name.startsWith('actors/') && name.endsWith('.gd'))?.[1];
  assert.match(String(actorScript), /func _runtime_camera_plus_camera_follow/);
  assert.match(String(actorScript), /camera_follow\(self, stage, clock, get_tree\(\), args\)/);
});
