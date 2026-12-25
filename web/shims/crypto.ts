import {Buffer} from 'buffer';
import hash from 'hash.js';

function bytes(data: any, encoding?: string): any {
  if (typeof data === 'string') return Buffer.from(data, (encoding || 'utf8') as BufferEncoding);
  if (data instanceof ArrayBuffer) return Buffer.from(data);
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  return data;
}

export function createHash(algorithm: string) {
  if (algorithm.toLowerCase() !== 'sha256') throw Error('Browser crypto shim only supports sha256');
  const state = hash.sha256();
  return {
    update(data: any, encoding?: string) {
      state.update(bytes(data, encoding));
      return this;
    },
    digest(encoding?: string) {
      const result = Buffer.from(state.digest());
      return encoding ? result.toString(encoding as BufferEncoding) : result;
    },
  };
}

export default {createHash};
