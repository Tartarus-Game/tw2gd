import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash as nodeCreateHash} from 'node:crypto';
import {crc32 as nodeCrc32, deflateSync as nodeDeflateSync, inflateSync as nodeInflateSync} from 'node:zlib';
import {createHash} from '../web/shims/crypto.ts';
import {crc32, deflateSync, inflateSync} from '../web/shims/zlib.ts';
import path from '../web/shims/path.ts';

const bytes = Buffer.from(Array.from({length: 256}, (_, i) => i));

test('browser SHA-256 matches Node for bytes, views, and UTF-8 strings', () => {
  for (const value of [bytes, '你好，tw2gd', new Uint8Array(bytes.buffer, 17, 101)]) {
    const actual = createHash('sha256').update(value).digest('hex');
    const expected = nodeCreateHash('sha256').update(value).digest('hex');
    assert.equal(actual, expected);
  }
});

test('browser deflate and inflate interoperate with native zlib', () => {
  const source = Buffer.from('tw2gd browser compression\n'.repeat(4096));
  const browserPacked = deflateSync(source);
  const nativePacked = nodeDeflateSync(source);
  assert.deepEqual(nodeInflateSync(browserPacked), source);
  assert.deepEqual(inflateSync(nativePacked), source);
  assert.deepEqual(inflateSync(browserPacked), source);
});

test('browser inflate enforces maxOutputLength while streaming', () => {
  const packed = deflateSync(Buffer.alloc(1024 * 1024, 65));
  assert.throws(() => inflateSync(packed, {maxOutputLength: 1024}), /maxOutputLength/);
  assert.throws(() => inflateSync(packed.subarray(0, packed.length - 2)), /compressed data|end/i);
});

test('browser CRC32 matches Node, including incremental values', () => {
  assert.equal(crc32(bytes), nodeCrc32(bytes));
  const first = nodeCrc32(Buffer.from('hello'));
  assert.equal(crc32(Buffer.from(' world'), first), nodeCrc32(Buffer.from(' world'), first));
});

test('browser path shim preserves compiler virtual paths', () => {
  assert.equal(path.join('/tw2gd/src', '../runtime/actor.gd'), '/tw2gd/runtime/actor.gd');
  assert.equal(path.dirname('/tw2gd/src/compiler.ts'), '/tw2gd/src');
  assert.equal(path.resolve('/tw2gd/src', '../runtime/project.godot'), '/tw2gd/runtime/project.godot');
  assert.equal(path.relative('/tw2gd/src', '/tw2gd/runtime/actor.gd'), '../runtime/actor.gd');
});
