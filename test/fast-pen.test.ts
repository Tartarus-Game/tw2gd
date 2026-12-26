import test from 'node:test';
import assert from 'node:assert/strict';
import Zip from '@turbowarp/jszip';
import { compile } from '../src/cli.ts';
import { demo } from './helpers.ts';

test('fast_pen config accepts TurboWarp Infinity and explicit compiler override', async () => {
  const zip = await Zip.loadAsync(await demo());
  const project = JSON.parse(await zip.file('project.json').async('string'));
  const stage = project.targets.find((target) => target.isStage);
  stage.comments = {
    cfg: {
      text: '{"maxClones":Infinity,"runtimeOptions":{"miscLimits":false,"fastPen":true}} // _twconfig_',
      x: 0,
      y: 0,
      width: 200,
      height: 100,
      minimized: false,
    },
  };
  zip.file('project.json', JSON.stringify(project));
  const configured = await compile(await zip.generateAsync({ type: 'nodebuffer' }));
  assert.deepEqual(configured.ir.errors, []);
  assert.equal(configured.ir.config.fastPen, true);

  const overridden = await compile(await demo(), { fastPen: true });
  assert.deepEqual(overridden.ir.errors, []);
  assert.equal(overridden.ir.config.fastPen, true);
});
