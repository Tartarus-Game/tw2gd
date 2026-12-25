import test from 'node:test';
import assert from 'node:assert/strict';
import {formatBuildVersion, injectBuildVersion, resolveBuildVersion} from '../scripts/build-version.ts';

test('build version uses the requested timestamp format in Asia/Shanghai', () => {
  assert.equal(formatBuildVersion(new Date('2026-12-25T12:39:00Z')), '2612252039');
  assert.equal(formatBuildVersion(new Date('2026-12-25T16:00:00Z')), '2612260000');
  assert.equal(formatBuildVersion(new Date('2026-12-25T12:39:00Z'), 'UTC'), '2612251239');
});

test('build version supports a reviewed override and rejects malformed values', () => {
  assert.equal(resolveBuildVersion({TW2GD_BUILD_VERSION: '2612252039'}), '2612252039');
  assert.match(resolveBuildVersion({}), /^\d{10}$/);
  assert.throws(() => resolveBuildVersion({TW2GD_BUILD_VERSION: '2026-12-25'}), /10-digit/);
  assert.throws(() => injectBuildVersion('{{TW2GD_BUILD_VERSION}}', 'bad'), /10-digit/);
});

test('build version is embedded in static HTML without a runtime request', () => {
  const html = '<span id="build-version">{{TW2GD_BUILD_VERSION}}</span>';
  assert.equal(
    injectBuildVersion(html, '2612252039'),
    '<span id="build-version">2612252039</span>',
  );
  assert.throws(() => injectBuildVersion('<span></span>', '2612252039'), /Missing/);
});
