import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {optionHelp, optionHelpEn, optionHelpJa} from '../web/help.ts';
import {readabilityOptions} from '../web/options.ts';
import {msg, normalizeLanguage, savedLanguage, staticTranslations, staticTranslationsJa, translate} from '../web/i18n.ts';

test('every static and generated compile option has substantive English, Chinese and Japanese help', async () => {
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

  assert.deepEqual(Object.keys(optionHelpEn).sort(), expectedIds.sort());
  assert.deepEqual(Object.keys(optionHelpJa).sort(), expectedIds.sort());
  for (const id of expectedIds) {
    const japanese = optionHelpJa[id];
    assert.ok(japanese.title.length >= 2 && japanese.body.length >= 40, 'Japanese help for ' + id);
    assert.match(japanese.body, /[\u3040-\u30ff]/, 'Japanese help for ' + id);
    const help = optionHelp[id];
    const english = optionHelpEn[id];
    assert.ok(english.title.length >= 2 && english.body.length >= 40, 'English help for ' + id);
    assert.doesNotMatch(english.title + english.body, /[\u3400-\u9fff]/, 'English help for ' + id);
    assert.ok(help, 'missing help for ' + id);
    assert.ok(help.title.trim().length >= 2, 'missing help title for ' + id);
    assert.ok(help.body.trim().length >= 40, 'help is too short for ' + id);
    assert.match(help.title, /[\u3400-\u9fff]/, 'help title must contain Chinese for ' + id);
    assert.match(help.body, /[\u3400-\u9fff]/, 'help body must contain Chinese for ' + id);
  }
});

test('English is the default and Chinese and Japanese are available without switching compiler options', async () => {
  const html = await fs.readFile(new URL('../web/index.html', import.meta.url), 'utf8');
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<select id="language"[^>]*><option value="en"[^>]*>English<\/option><option value="zh-CN"[^>]*>简体中文<\/option><option value="ja"[^>]*>日本語<\/option>/);
  assert.doesNotMatch(html.replace('简体中文', '').replace('日本語', ''), /[\u3400-\u9fff]/);
  assert.equal(savedLanguage(), 'en');
  assert.equal(savedLanguage({getItem: () => 'en'}), 'en');
  assert.equal(savedLanguage({getItem: () => 'zh-CN'}), 'zh-CN');
  assert.equal(savedLanguage({getItem: () => 'ja'}), 'ja');
  assert.equal(normalizeLanguage('unknown'), 'en');
  assert.equal(savedLanguage({getItem: () => { throw Error('disabled'); }}), 'en');
  assert.equal(translate(msg('Ready', '就绪', '準備完了'), 'en'), 'Ready');
  assert.equal(translate(msg('Ready', '就绪', '準備完了'), 'zh-CN'), '就绪');
  assert.equal(translate(msg('Ready', '就绪', '準備完了'), 'ja'), '準備完了');
  assert.deepEqual(Object.keys(staticTranslationsJa).sort(), Object.keys(staticTranslations).sort());
  for (const [english, chinese] of Object.entries(staticTranslations)) {
    assert.ok(html.includes(english), 'static translation absent from HTML: ' + english);
    assert.match(staticTranslationsJa[english], /[\u3040-\u30ff\u3400-\u9fff]/);
    assert.match(chinese, /[\u3400-\u9fff]/);
  }
  for (const option of readabilityOptions) {
    assert.ok(option.labelEn && option.hintEn);
    assert.ok(option.labelJa && option.hintJa);
    assert.match(option.hintJa, /[\u3040-\u30ff]/);
    assert.doesNotMatch(option.labelEn + option.hintEn, /[\u3400-\u9fff]/);
  }
});
