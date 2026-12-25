function isAbsolute(value: string): boolean {
  return value.startsWith('/');
}

function normalize(value: string): string {
  if (!value) return '.';
  const absolute = isAbsolute(value);
  const trailing = value.endsWith('/');
  const parts: string[] = [];
  for (const part of value.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (parts.length && parts[parts.length - 1] !== '..') parts.pop();
      else if (!absolute) parts.push(part);
    } else parts.push(part);
  }
  let result = (absolute ? '/' : '') + parts.join('/');
  if (!result) result = absolute ? '/' : '.';
  if (trailing && result !== '/' && result !== '.') result += '/';
  return result;
}

function join(...values: string[]): string {
  const present = values.filter(value => value.length > 0);
  return present.length ? normalize(present.join('/')) : '.';
}

function resolve(...values: string[]): string {
  let result = '';
  for (let i = values.length - 1; i >= 0; i--) {
    if (!values[i]) continue;
    result = values[i] + (result ? '/' + result : '');
    if (isAbsolute(values[i])) break;
  }
  if (!isAbsolute(result)) result = '/' + result;
  return normalize(result);
}

function dirname(value: string): string {
  const normalized = normalize(value);
  if (normalized === '/') return '/';
  const slash = normalized.replace(/\/$/, '').lastIndexOf('/');
  if (slash < 0) return '.';
  if (slash === 0) return '/';
  return normalized.slice(0, slash);
}

function basename(value: string, extension?: string): string {
  const normalized = normalize(value).replace(/\/$/, '');
  const result = normalized.slice(normalized.lastIndexOf('/') + 1);
  return extension && result.endsWith(extension) ? result.slice(0, -extension.length) : result;
}

function extname(value: string): string {
  const base = basename(value);
  const dot = base.lastIndexOf('.');
  return dot <= 0 ? '' : base.slice(dot);
}

function relative(from: string, to: string): string {
  const a = resolve(from).split('/').filter(Boolean);
  const b = resolve(to).split('/').filter(Boolean);
  let common = 0;
  while (common < a.length && common < b.length && a[common] === b[common]) common++;
  return [...a.slice(common).map(() => '..'), ...b.slice(common)].join('/') || '';
}

const path = {isAbsolute, normalize, join, resolve, dirname, basename, extname, relative, sep: '/', delimiter: ':'};
const posix = path;
export {isAbsolute, normalize, join, resolve, dirname, basename, extname, relative, posix};
export const sep = '/';
export const delimiter = ':';
export default path;
