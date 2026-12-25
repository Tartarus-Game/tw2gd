import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {optionHelp} from '../web/help.ts';
import {readabilityOptions} from '../web/options.ts';

test('every static and generated compile option has substantive Chinese help', async () => {
  const html = await fs.readFile(new URL('../web/index.html', import.meta.url), 'utf8');
  const staticIds = [...html.matchAll(/<[^>]*\bid="([^"]+)"[^>]*\bdata-option(?:\s|>)/g)]
    .map(match => match[1]);
  assert.equal(new Set(staticIds).size, staticIds.length, 'option IDs must be unique');
  assert.ok(staticIds.length > 0, 'the test must find the static option controls');

  const expectedIds = [
    ...staticIds,
    ...readabilityOptions.map(option => 'readability-' + option.key),
  ];
  assert.deepEqual(Object.keys(optionHelp).sort(), expectedIds.sort(),
    'adding or removing an option requires adding or removing its detailed help');

  for (const id of expectedIds) {
    const help = optionHelp[id];
    assert.ok(help, 'missing help for ' + id);
    assert.ok(help.title.trim().length >= 2, 'missing help title for ' + id);
    assert.ok(help.body.trim().length >= 40, 'help is too short for ' + id);
    assert.match(help.title, /[\u3400-\u9fff]/, 'help title must contain Chinese for ' + id);
    assert.match(help.body, /[\u3400-\u9fff]/, 'help body must contain Chinese for ' + id);
  }
});
