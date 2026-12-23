// Explicitly pin the renderer source before running this command. Optional
// verifier dependencies live outside the production compiler installation.
const path=require('node:path'),fs=require('node:fs/promises');
const deps=process.env.TW2GD_ORACLE_DEPS;
const renderer=process.env.TW2GD_RENDER_SOURCE;
const output=process.argv[2];
if(!deps||!renderer||!output)throw Error('Set TW2GD_ORACLE_DEPS (node_modules), TW2GD_RENDER_SOURCE, and output .js path');
const esbuild=require(path.join(deps,'esbuild'));
esbuild.build({
  entryPoints:[path.join(__dirname,'oracle/browser-entry.js')],bundle:true,platform:'browser',
  outfile:output,nodePaths:[deps],
  loader:{'.vert':'text','.frag':'text','.glsl':'text','.woff2':'dataurl','.svg':'dataurl','.png':'dataurl','.wav':'dataurl','.mp3':'dataurl','.jpg':'dataurl'},
  plugins:[
    {name:'pinned-renderer',setup(build){build.onResolve({filter:/^tw2gd-render-source$/},()=>({path:path.join(renderer,'src/RenderWebGL.js')}));}},
    {name:'trace-random-input',setup(build){
      // These official runtime primitives supply random values to Scratch
      // blocks. Do not replace unrelated Math.random calls such as VM IDs.
      build.onLoad({filter:/scratch-vm[\\/]src[\\/](compiler[\\/]jsexecute|blocks[\\/]scratch3_(operators|motion|looks)|util[\\/]cast)\.js$/},async args=>({contents:(await fs.readFile(args.path,'utf8')).replace(/Math\.random\(\)/g,'globalThis.__tw2gdRandom()'),loader:'js'}));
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
}).catch(e=>{console.error(e);process.exitCode=1});
