import {Buffer} from 'buffer';
import process from 'process';

// esbuild's inject option supplies these Node globals to the existing
// compiler and its dependencies. The injection module itself is excluded.
export {Buffer, process};
export const global = globalThis;
