import {Buffer} from 'buffer';
import * as pako from 'pako';

function input(data: any): Uint8Array {
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return Buffer.from(data);
}

function output(data: Uint8Array | undefined): Buffer {
  if (!data) throw Error('Invalid or truncated compressed data');
  return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
}

export function deflateSync(data: any, options: any = {}): Buffer {
  const settings = options.level === undefined ? {} : {level: options.level};
  return output(pako.deflate(input(data), settings));
}

function inflateLimited(data: any, maxOutputLength: number, raw = false): Buffer {
  if (!Number.isInteger(maxOutputLength) || maxOutputLength < 0)
    throw Error('Invalid maxOutputLength');
  const chunks: Buffer[] = [];
  let total = 0;
  const inflater = new pako.Inflate(raw ? {raw: true} : {});
  inflater.onData = chunk => {
    const bytes = input(chunk);
    total += bytes.length;
    // Throw from onData before pako can accumulate another output chunk.
    if (total > maxOutputLength) throw Error('Inflated data exceeds maxOutputLength');
    chunks.push(Buffer.from(bytes));
  };
  inflater.push(input(data), true);
  if (inflater.err) throw Error(inflater.msg || 'Invalid compressed data');
  if (!(inflater as any).ended) throw Error('Unexpected end of compressed data');
  return Buffer.concat(chunks, total);
}

export function inflateSync(data: any, options: any = {}): Buffer {
  if (options.maxOutputLength !== undefined)
    return inflateLimited(data, options.maxOutputLength);
  return output(pako.inflate(input(data)) as Uint8Array | undefined);
}

export function deflateRawSync(data: any, options: any = {}): Buffer {
  const settings = options.level === undefined ? {raw: true} : {raw: true, level: options.level};
  return output(pako.deflate(input(data), settings));
}

export function inflateRawSync(data: any): Buffer {
  return output(pako.inflate(input(data), {raw: true}) as Uint8Array | undefined);
}

export function gzipSync(data: any, options: any = {}): Buffer {
  const settings = options.level === undefined ? {} : {level: options.level};
  return output(pako.gzip(input(data), settings));
}

export function gunzipSync(data: any): Buffer {
  return output(pako.ungzip(input(data)) as Uint8Array | undefined);
}

let table: Uint32Array | undefined;
export function crc32(data: any, value = 0): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let crc = (value ^ 0xffffffff) >>> 0;
  for (const byte of input(data)) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export default {deflateSync, inflateSync, deflateRawSync, inflateRawSync, gzipSync, gunzipSync, crc32};
