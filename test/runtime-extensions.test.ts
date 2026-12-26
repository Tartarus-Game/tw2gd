import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateRuntimeAdapterTemplate,
  missingRuntimeAdapterMethods,
  validateRuntimeExtensionManifest,
} from '../src/runtime_extensions.ts';

test('runtime extension manifest normalizes opcode declarations', () => {
  const result = validateRuntimeExtensionManifest({
    name: 'camera-plus',
    version: '1.2.0',
    apiVersion: 'runtime-1',
    opcodes: {
      'camera.follow': { method: 'camera_follow', capability: 'camera.follow' },
      'camera.zoom': 'camera_zoom',
    },
  });
  assert.deepEqual(result.issues, []);
  assert.equal(result.manifest?.opcodes[0].method, 'camera_follow');
  assert.equal(result.manifest?.opcodes[1].opcode, 'camera.zoom');
});

test('missing adapters report extension, opcode and capability', () => {
  const result = validateRuntimeExtensionManifest({
    name: 'physics-plus',
    version: '2',
    opcodes: [{ opcode: 'physics.impulse', method: 'physics_impulse', capability: 'physics' }],
  });
  assert.ok(result.manifest);
  const missing = missingRuntimeAdapterMethods(result.manifest!, []);
  assert.deepEqual(missing[0], {
    extension: 'physics-plus',
    opcode: 'physics.impulse',
    capability: 'physics',
    reason: 'missing Runtime adapter method physics_impulse',
  });
});

test('invalid manifest and generated template stay explicit', () => {
  const invalid = validateRuntimeExtensionManifest({
    name: 'broken',
    version: '1',
    opcodes: [{ opcode: 'broken.do', capability: 'native' }],
  });
  assert.equal(invalid.manifest, null);
  assert.match(invalid.issues[0].reason, /missing adapter method/);

  const valid = validateRuntimeExtensionManifest({
    name: 'camera-plus',
    version: '1',
    opcodes: [{ opcode: 'camera.follow', method: 'camera_follow', capability: 'camera' }],
  }).manifest!;
  const template = generateRuntimeAdapterTemplate(valid);
  assert.match(template, /func camera_follow\(actor, stage, scheduler, scene_tree/);
  assert.match(template, /Implement camera\.follow/);
});

