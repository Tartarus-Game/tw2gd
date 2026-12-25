// The compiler only uses this to locate its adjacent runtime directory. The
// browser build embeds those files, so use a stable virtual source location.
export function fileURLToPath(_url: string | URL): string {
  return '/tw2gd/src/compiler.ts';
}

export function pathToFileURL(path: string): URL {
  return new URL('file://' + (path.startsWith('/') ? path : '/' + path));
}
