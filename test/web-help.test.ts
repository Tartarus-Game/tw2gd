import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {optionHelp} from '../web/help.ts';
import {readabilityOptions} from '../web/options.ts';

test('every static and generated compile option has substantive controlled-English help', async () => {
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
    assert.doesNotMatch(help.title + '\n' + help.body, /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/,
      'help must use controlled English for ' + id);
    for (const sentence of help.body.split(/(?<=[.!?])\s+/)) {
      const words = sentence.trim().split(/\s+/).filter(Boolean).length;
      assert.ok(words <= 20, 'sentence exceeds 20 words for ' + id + ': ' + sentence);
    }
  }
});
