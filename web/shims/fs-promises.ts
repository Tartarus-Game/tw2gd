import {Buffer} from 'buffer';
import {runtimeFiles} from '../runtime-files.ts';

function keyFor(file: any): string {
  const name = String(file).replace(/\\/g, '/');
  const key = Object.keys(runtimeFiles).find(candidate => name === candidate || name.endsWith('/' + candidate));
  if (!key) throw Error('Runtime file is not embedded in this browser build: ' + name);
  return key;
}

export async function readFile(file: any, options?: any): Promise<any> {
  const text = runtimeFiles[keyFor(file)];
  const encoding = typeof options === 'string' ? options : options?.encoding;
  return encoding ? text : Buffer.from(text, 'utf8');
}

export async function mkdir(): Promise<void> {
  // writeProject is a Node CLI convenience. Browser output is assembled in
  // memory by web/compiler-entry.ts and never touches a filesystem.
}

export async function writeFile(): Promise<never> {
  throw Error('Writing projects to disk is only available in the Node CLI');
}

const fs = {readFile, mkdir, writeFile};
export default fs;
