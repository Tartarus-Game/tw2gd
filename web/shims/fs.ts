import {Buffer} from 'buffer';

// A tiny in-memory filesystem is sufficient for audio.ts's temporary-file
// protocol. child_process always reports that FFmpeg is unavailable, so no
// host file is read or written by the browser build.
const files = new Map<string, Buffer>();
const key = (file: any) => String(file).replace(/\\/g, '/');

export function mkdtempSync(prefix: string): string {
  return prefix + 'browser';
}
export function writeFileSync(file: any, data: any): void {
  files.set(key(file), Buffer.from(data));
}
export function readFileSync(file: any, options?: any): any {
  const data = files.get(key(file));
  if (!data) throw Error('Browser virtual file not found: ' + String(file));
  const encoding = typeof options === 'string' ? options : options?.encoding;
  return encoding ? data.toString(encoding) : data;
}
export function rmSync(file: any): void {
  const prefix = key(file);
  for (const name of files.keys()) if (name === prefix || name.startsWith(prefix + '/')) files.delete(name);
}
export function existsSync(file: any): boolean {
  return files.has(key(file));
}

const fs = {mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync};
export default fs;
