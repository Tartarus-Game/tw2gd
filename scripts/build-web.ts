import path from 'node:path';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import esbuild from 'esbuild';
import {injectBuildVersion, resolveBuildVersion} from './build-version.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const web = path.join(root, 'web');
const shims = path.join(web, 'shims');
const output = path.join(root, 'build', 'web');
const assets = path.join(output, 'assets');

async function runtimeModule(): Promise<string> {
  const files: Record<string, string> = {};
  async function walk(directory: string, prefix: string): Promise<void> {
    const entries = (await fs.readdir(directory, {withFileTypes: true}))
      .sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    for (const entry of entries) {
      const absolute = path.join(directory, entry.name);
      const name = prefix + '/' + entry.name;
      if (entry.isDirectory()) await walk(absolute, name);
      else if (entry.isFile() && !/\.(?:uid|import)$/.test(entry.name) && entry.name !== '.gdignore') {
        // The compiler's runtime inputs are UTF-8 GDScript, shaders and project
        // metadata. Keep the check explicit rather than silently corrupting a
        // future binary runtime asset.
        const bytes = await fs.readFile(absolute);
        if (bytes.includes(0)) throw Error('Binary runtime file needs a browser loader: ' + name);
        // The repository uses LF. Normalize working-tree CRLF as well so local
        // Windows builds and Linux CI embed byte-identical runtime sources.
        files[name] = bytes.toString('utf8').replace(/\r\n?/g, '\n');
      }
    }
  }
  await walk(path.join(root, 'runtime'), 'runtime');
  return 'export const runtimeFiles = ' + JSON.stringify(files) + ';\n';
}

const aliases: Record<string, string> = {
  'node:fs': 'fs.ts',
  fs: 'fs.ts',
  'node:fs/promises': 'fs-promises.ts',
  'fs/promises': 'fs-promises.ts',
  'node:path': 'path.ts',
  path: 'path.ts',
  'node:crypto': 'crypto.ts',
  crypto: 'crypto.ts',
  'node:zlib': 'zlib.ts',
  zlib: 'zlib.ts',
  'node:url': 'url.ts',
  url: 'url.ts',
  'node:os': 'os.ts',
  os: 'os.ts',
  'node:child_process': 'child-process.ts',
  child_process: 'child-process.ts',
  'node:buffer': 'buffer.ts',
  'node:process': 'process.ts',
};

async function main(): Promise<void> {
  const buildVersion = resolveBuildVersion();
  const runtime = await runtimeModule();
  await fs.rm(output, {recursive: true, force: true});
  await fs.mkdir(assets, {recursive: true});
  const result = await esbuild.build({
    entryPoints: {
      app: path.join(web, 'main.ts'),
      'compiler.worker': path.join(web, 'worker.ts'),
    },
    outdir: assets,
    entryNames: '[name]',
    bundle: true,
    platform: 'browser',
    format: 'esm',
    target: ['es2022'],
    sourcemap: false,
    metafile: true,
    minify: process.env.TW2GD_WEB_MINIFY !== '0',
    legalComments: 'none',
    charset: 'utf8',
    tsconfig: path.join(web, 'tsconfig.json'),
    inject: [path.join(shims, 'globals.ts')],
    nodePaths: [path.join(root, 'node_modules')],
    loader: {
      '.png': 'dataurl',
      '.jpg': 'dataurl',
      '.svg': 'dataurl',
      '.woff2': 'dataurl',
      '.ttf': 'dataurl',
      '.wav': 'dataurl',
      '.mp3': 'dataurl',
      '.ogg': 'dataurl',
      '.vert': 'text',
      '.frag': 'text',
      '.glsl': 'text',
    },
    plugins: [
      {
        name: 'tw2gd-node-builtins',
        setup(build) {
          build.onResolve({filter: /.*/}, args => {
            const shim = aliases[args.path];
            return shim ? {path: path.join(shims, shim)} : undefined;
          });
        },
      },
      {
        name: 'tw2gd-embedded-runtime',
        setup(build) {
          build.onResolve({filter: /runtime-files\.ts$/}, args => ({path: args.path, namespace: 'tw2gd-runtime'}));
          build.onLoad({filter: /.*/, namespace: 'tw2gd-runtime'}, () => ({contents: runtime, loader: 'js'}));
        },
      },
      {
        name: 'tw2gd-offline-extension-loaders',
        setup(build) {
          // frontend.ts rejects extensions before evaluation. These unused
          // TurboWarp worker loaders must not become a network escape hatch.
          build.onResolve({filter: /tw-load-script-as-plain-text!/}, args => ({path: args.path, namespace: 'extension-worker'}));
          build.onLoad({filter: /.*/, namespace: 'extension-worker'}, () => ({contents: 'module.exports=null', loader: 'js'}));
          build.onResolve({filter: /^worker-loader[?!]/}, args => ({path: args.path, namespace: 'network-worker'}));
          build.onLoad({filter: /.*/, namespace: 'network-worker'}, () => ({
            contents: 'module.exports=function(){throw new Error("Network workers are disabled in the browser compiler")}',
            loader: 'js',
          }));
        },
      },
    ],
  });
  const html = await fs.readFile(path.join(web, 'index.html'), 'utf8');
  await fs.writeFile(path.join(output, 'index.html'), injectBuildVersion(html, buildVersion));
  await fs.copyFile(path.join(web, 'styles.css'), path.join(assets, 'styles.css'));
  await fs.writeFile(path.join(output, '.nojekyll'), '');
  const bundles = Object.keys(result.metafile?.outputs || {});
  const manifest = {
    format: 'tw2gd/web-build-1',
    buildVersion,
    entryPoints: ['assets/app.js', 'assets/compiler.worker.js'],
    runtimeFiles: (runtime.match(/"runtime\//g) || []).length,
    bundles: await Promise.all(['app.js', 'compiler.worker.js'].map(async name => {
      const bytes = await fs.readFile(path.join(assets, name));
      return {name: 'assets/' + name, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex')};
    })),
    esbuildOutputs: bundles.length,
  };
  await fs.writeFile(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log('Build version: ' + buildVersion);
  console.log('Web build written to ' + path.relative(root, output));
  for (const bundle of manifest.bundles) console.log('  ' + bundle.name + ' · ' + bundle.bytes + ' bytes');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
