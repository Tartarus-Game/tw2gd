// Explicitly pin the renderer source before running this command. Optional
// verifier dependencies live outside the production compiler installation.
import path from 'node:path';
import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { sha256, renderer as expectedRenderer, turboWarp } from '../src/lab/trajectory.ts';
const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const deps=process.env.TW2GD_ORACLE_DEPS;
const renderer=process.env.TW2GD_RENDER_SOURCE;
const output=process.argv[2];
if(!deps||!renderer||!output)throw Error('Set TW2GD_ORACLE_DEPS (node_modules), TW2GD_RENDER_SOURCE, and output .js path');
const esbuild=require(path.join(deps,'esbuild'));
const actualRenderer=execFileSync('git',['-C',renderer,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
const modified=execFileSync('git',['-C',renderer,'status','--porcelain','--untracked-files=no'],{encoding:'utf8'}).trim();
if(actualRenderer!==expectedRenderer||modified)throw Error('Expected clean pinned scratch-render checkout: '+expectedRenderer);
esbuild.build({
  entryPoints:[path.join(__dirname,'oracle/browser-entry.js')],bundle:true,platform:'browser',
  outfile:output,nodePaths:[deps],
  loader:{'.vert':'text','.frag':'text','.glsl':'text','.woff2':'dataurl','.svg':'dataurl','.png':'dataurl','.wav':'dataurl','.mp3':'dataurl','.jpg':'dataurl'},
  plugins:[
    {name:'pinned-renderer',setup(build){build.onResolve({filter:/^tw2gd-render-source$/},()=>({path:path.join(renderer,'src/RenderWebGL.js')}));}},
    {name:'trace-random-input',setup(build){
      // These official runtime primitives supply random values to Scratch
      // blocks. Do not replace unrelated Math.random calls such as VM IDs.
      build.onLoad({filter:/scratch-vm[\\/]src[\\/](compiler[\\/](jsexecute|jsgen)|blocks[\\/]scratch3_(operators|motion|looks|sensing)|util[\\/]cast)\.js$/},async args=>{
        let contents=(await fs.readFile(args.path,'utf8')).replace(/Math\.random\(\)/g,'globalThis.__tw2gdRandom()');
        // Inject only the sensing reporter wall clock, not the scheduler's
        // time budget or browser-wide Date implementation.
        if(/jsexecute\.js$/.test(args.path))contents=contents.replace(/Date\.now\(\)/g,'globalThis.__tw2gdNow()');
        if(/jsgen\.js$/.test(args.path))contents=contents.replace(/new Date\(\)\./g,'new Date(globalThis.__tw2gdNow()).');
        if(/scratch3_sensing\.js$/.test(args.path))contents=contents.replace(/(const (?:date|today) = )new Date\(\)/g,'$1new Date(globalThis.__tw2gdNow())');
        return {contents,loader:'js'};
      });
    }},
    {name:'offline-native-fixtures-only',setup(build){
      // Project bytes come from the local SB3. Third-party extensions are
      // rejected before evaluation; these unused worker loaders cannot load
      // external code or make network requests in the test harness.
      build.onResolve({filter:/tw-load-script-as-plain-text!/},args=>({path:args.path,namespace:'extension-worker'}));
      build.onLoad({filter:/.*/,namespace:'extension-worker'},()=>({contents:'module.exports=null',loader:'js'}));
      build.onResolve({filter:/^worker-loader[?!]/},args=>({path:args.path,namespace:'network-worker'}));
      build.onLoad({filter:/.*/,namespace:'network-worker'},()=>({contents:'module.exports=function(){throw new Error("Network fetch disabled in oracle")}',loader:'js'}));
    }}
  ]
}).then(async()=>{
  await fs.writeFile(output+'.meta.json',JSON.stringify({format:'tw2gd/browser-bundle-1',renderer:actualRenderer,turboWarp,
    bundleSha256:sha256(await fs.readFile(output))},null,2)+'\n');
}).catch(e=>{console.error(e);process.exitCode=1});
