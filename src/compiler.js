const fs = require('node:fs/promises');
const {createHash}=require('node:crypto');
const {operatorSettings,review,reviewMarkdown}=require('./operators');
const path = require('node:path');
const { planHotspots, managedSource, csproj } = require('./hotspots');
const { needsScheduler } = require('./scheduling');
const { normalizeWav, soundContainer, decodeAudioContainer } = require('./audio');
const { resolveProfile } = require('./profiles');
const { load, lower } = require('./frontend');
const {assetResource}=require('./assets');
const { broadcastCatalog, signalBus, inputCatalog, inputSettings }=require('./events');
const { resolveNames } = require('./names');
const { stateTypes } = require('./analysis');
const { analyzeEffects } = require('./ir-effects');
const { entryProfiles } = require('./entry-profiles');
const { controlFlow } = require('./control-flow');
const { planCoverage,coverageRuntime } = require('./coverage');
const { resolveReadability } = require('./readability');
const { actor, assetSource, bindings, symbols } = require('./backend');

async function prepare(buffer) {
  const source = await load(buffer);
  let ir;
  try {
    ir = lower(source);
  } finally {
    source.vm.quit();
  }
  return { ir, zip: source.zip, sourceHash:createHash("sha256").update(buffer).digest("hex") };
}

async function compile(buffer, options) {
  return emit(await prepare(buffer), options);
}

// Every candidate starts from the same TW trees. Diagnostics are local to one emission.
async function emit(source, options = {}) {
  const profile = resolveProfile(options);
  const operators=operatorSettings(options,source.sourceHash);
  const readability = resolveReadability(options.readability);
  const sourceMap = {format:"tw2gd/source-map-2",source:source.sourceHash,readability,actors:[]};
  const ir = { ...source.ir, errors: [...source.ir.errors] };
  const files = new Map();
  const targets = ir.targets.slice().sort((a, b) => Number(b.stage) - Number(a.stage));
  if(options.coverageProbe&&(options.csharpHotspots||options.probe||operators.mode==='probe'||operators.functionMode==='probe'))
    throw Error('Coverage probe must be isolated from closure, operator and managed probes');
  const coverage=options.coverageProbe&&!ir.errors.length?planCoverage(targets,source.sourceHash):null;
  const types = stateTypes(targets);
  const perEntry = entryProfiles(targets,source.sourceHash,profile,readability,options.entryProfile);
  const reserved = new Set([...((await fs.readFile(path.join(__dirname,'../runtime/actor.gd'),'utf8')).matchAll(/^(?:static )?(?:func|var|const) (\w+)/gm))].map(m=>m[1]));
  const aliases=resolveNames(targets,options.names,reserved);
  const globals = bindings(targets[0],aliases.get(targets[0].name));
  const scheduled = needsScheduler(ir);
  const broadcasts=scheduled&&readability.signalBroadcasts?broadcastCatalog(targets):null;
  const inputs=readability.nativeInputMap?inputCatalog(targets):null;
  function colorSensing(node) {
    if (!node || typeof node !== 'object') return false;
    if (['sensing.touchingColor','sensing.colorTouchingColor'].includes(node.opcode)) return true;
    return Object.values(node).some(colorSensing);
  }
  const collisionPen = colorSensing(ir.targets);
  const hot = options.csharpHotspots ? planHotspots(targets) : null;
  const names = symbols();
  const resources = [
    '[gd_scene format=3]',
    '',
    '[ext_resource type="Script" path="res://' + (scheduled?'scheduler.gd':'main.gd') + '" id="1"]',
  ];
  const nodes = ['[node name="Project" type="Node"]', 'script = ExtResource("1")'];
  for (const [i, t] of targets.entries()) {
    const stem = names('actor_', t.name);
    const costumes = [];
    for (const [j, c] of t.costumes.entries()) {
      const ext = c.dataFormat.toLowerCase();
      const entry = source.zip.file(c.md5ext || c.assetId + '.' + ext);
      if (!entry || !['svg', 'png', 'jpg', 'jpeg'].includes(ext)) {
        ir.errors.push({
          target: t.name,
          opcode: 'costume',
          reason: 'Missing or unsupported asset: ' + c.name,
        });
        continue;
      }
      const file = `art/${i}_${j}.${ext}`;
      files.set(file, await entry.async('nodebuffer'));
      costumes.push({ ...c, file });
    }
    if (!Number.isInteger(t.currentCostume) || !t.costumes[t.currentCostume])
      ir.errors.push({ target: t.name, opcode: 'costume', reason: 'Invalid initial costume' });
    const sounds = [];
    for (const [j, sound] of (t.sounds || []).entries()) {
      const ext = sound.dataFormat.toLowerCase();
      const entry = source.zip.file(sound.md5ext || sound.assetId + '.' + ext);
      if (!entry || !['wav', 'mp3', 'ogg'].includes(ext)) {
        ir.errors.push({
          target: t.name,
          opcode: 'sound',
          reason: 'Missing or unsupported sound: ' + sound.name,
        });
        continue;
      }
      let file;
      try {
        const bytes = await entry.async('nodebuffer');
        const actualExt=soundContainer(bytes,ext);
        file = `audio/${i}_${j}.${actualExt==='mp4'?'wav':actualExt}`;
        files.set(file,actualExt==='mp4'?decodeAudioContainer(bytes,actualExt):actualExt==='wav'?normalizeWav(bytes):bytes);
      } catch (err) {
        ir.errors.push({
          target: t.name,
          opcode: 'sound',
          reason: sound.name + ': ' + err.message,
        });
        continue;
      }
      sounds.push({ ...sound, file });
    }
    const metadata = {target:t.name, file:stem + '.gd', assets:'metadata/' + stem + (readability.nativeAssetResources?'_assets.tres':'_assets.gd')};
    if(readability.nativeAssetResources) {
      files.set(metadata.assets,assetResource({...t,costumes,sounds}));
      resources.push(`[ext_resource type="Resource" path="res://${metadata.assets}" id="assets_${i}"]`);
    }else if(readability.splitAssets) files.set(metadata.assets,assetSource({...t,costumes,sounds}));
    else delete metadata.assets;
    const script = actor(
      { ...t, costumes, sounds },
      t.stage ? globals : bindings(t,aliases.get(t.name)),
      globals,
      ir.errors,
      profile,
      options.probe,
      hot?.perTarget.get(t),
      scheduled,
      readability,
      metadata,
      types,
      aliases.get(t.name),
      operators,
      broadcasts,
      inputs,
      perEntry.byTarget.get(t.name),
      coverage?.byTarget.get(t.name),
    );
    if(readability.sourceMap||operators.enabled)sourceMap.actors.push(metadata);
    files.set(stem + '.gd', script);
    resources.push(`[ext_resource type="Script" path="res://${stem}.gd" id="${i + 2}"]`);
    nodes.push(
      '',
      `[node name="${stem}" type="Sprite2D" parent="."]`,
      `script = ExtResource("${i + 2}")`,
      'z_index = ' + (t.stage ? -2 : Math.min(4096, Math.max(0, Math.trunc(t.layerOrder ?? i)))),
      ...(readability.nativeAssetResources?[`scratch_assets = ExtResource("assets_${i}")`]:[]),
    );
  }
  if (ir.errors.length) return { ir, files: new Map() };
  if(operators.enabled){
    const sites=sourceMap.actors.flatMap(a=>a.operatorSites||[]);
    files.set('operator-sites.json',JSON.stringify({format:'tw2gd/operator-sites-1',source:source.sourceHash,mode:operators.mode==='probe'||operators.functionMode==='probe'?'probe':operators.mode,operatorMode:operators.mode,functionMode:operators.functionMode,sites},null,2)+'\n');
    if(Object.keys(operators.observations).length){
      const report={format:'tw2gd/operator-review-1',source:source.sourceHash,review:review(sites,operators)};
      files.set('operator-review.json',JSON.stringify(report,null,2)+'\n');
      files.set('operator-review.md',reviewMarkdown(report));
    }
  }
  if(readability.sourceMap) {
    files.set('source-map.json',JSON.stringify(sourceMap,null,2)+'\n');
    files.set('entry-profiles.json',JSON.stringify(perEntry.manifest,null,2)+'\n');
    files.set('control-flow.json',JSON.stringify(controlFlow(targets,source.sourceHash),null,2)+'\n');
    files.set('effects.json',JSON.stringify({format:'tw2gd/effects-1',source:source.sourceHash,
      model:'trace-1 fields; unresolved effects are not replayable',
      targets:targets.map(t=>t.name),entries:analyzeEffects(ir)},null,2)+'\n');
  }
  if(options.entryProfile && !readability.sourceMap) files.set('entry-profiles.json',JSON.stringify(perEntry.manifest,null,2)+'\n');
  files.set('main.tscn', [...resources, '', ...nodes, ''].join('\n'));
  for (const file of ['actor.gd', 'main.gd', 'project.godot', 'effects.gdshader', 'pen_canvas.gd', 'collision.gd', 's_math.gd', 'costume_library.gd'])
    files.set(file, await fs.readFile(path.join(__dirname, '../runtime', file)));
  if (scheduled) {
    let scheduler=await fs.readFile(path.join(__dirname,'../runtime/scheduler.gd'),'utf8');
    if(broadcasts){files.set('events.gd',signalBus(broadcasts));scheduler=scheduler.replace('var events = null','var events = preload("res://events.gd").new()');}
    files.set('scheduler.gd',scheduler);
  }
  const cfg=ir.config || {width:480,height:360,framerate:30,hq:false,fencing:true,miscLimits:true};
  files.set('project.godot', files.get('project.godot').toString()
    .replace('window/size/viewport_width=480','window/size/viewport_width='+cfg.width)
    .replace('window/size/viewport_height=360','window/size/viewport_height='+cfg.height)
    .replace('common/physics_ticks_per_second=30','common/physics_ticks_per_second='+cfg.framerate));
  files.set('main.gd',files.get('main.gd').toString()
    .replace('var stage_width := 480','var stage_width := '+cfg.width)
    .replace('var stage_height := 360','var stage_height := '+cfg.height)
    .replace('var high_quality := false','var high_quality := '+cfg.hq)
    .replace('var renderer_fencing := true','var renderer_fencing := '+cfg.fencing)
    .replace('var misc_limits := true','var misc_limits := '+cfg.miscLimits));

  if(inputs?.size){
    files.set('project.godot',files.get('project.godot').toString()+inputSettings(inputs));
    files.set('main.gd',files.get('main.gd').toString().replace('const INPUT_ACTIONS := {}','const INPUT_ACTIONS := '+JSON.stringify(Object.fromEntries([...inputs].map(([key,row])=>[key,row.action])))));
  }
  if (collisionPen) files.set('main.gd',files.get('main.gd').toString().replace('var collision_pen_pixels := false','var collision_pen_pixels := true'));
  files.set('main.gd', files.get('main.gd').toString().replace('const MONITOR_DEFS := "[]"', 'const MONITOR_DEFS := ' + JSON.stringify(JSON.stringify(ir.monitors || []))));
  if (options.probe) {
    const observer = await fs.readFile(path.join(__dirname, 'lab/observer.gd'), 'utf8');
    const main = files
      .get('main.gd')
      .toString()
      .replace(
        '\tfor actor in actors:\n\t\tactor.green_flag()',
        '\tif "--closure-replay" in OS.get_cmdline_user_args():\n\t\treplay_closures()\n\t\treturn\n\tfor actor in actors:\n\t\tactor.green_flag()',
      );
    files.set('main.gd', main + '\n' + observer);
  }
  if (hot) {
    files.set(
      'hotspots.json',
      JSON.stringify(
        {
          format: 'tw2gd/hotspots-1',
          kernels: hot.kernels.map(({ body, ...metadata }) => metadata),
          rejected: hot.rejected,
        },
        null,
        2,
      ) + '\n',
    );
    if (hot.kernels.length) {
      files.set('HotKernels.cs', managedSource(hot.kernels));
      files.set('Tw2gd.csproj', csproj);
      files.set(
        'project.godot',
        files
          .get('project.godot')
          .toString()
          .replace('"GL Compatibility")', '"GL Compatibility", "C#")') +
          '\n[dotnet]\nproject/assembly_name="Tw2gd"\n',
      );
      files.set(
        'main.gd',
        files
          .get('main.gd')
          .toString()
          .replace(
            'var frame := 0',
            'var frame := 0\nvar hot_kernels = preload("res://HotKernels.cs").new()\nvar hot_hits := 0\nvar hot_fallbacks := 0',
          )
          .replace(
            'func _observe() -> void:',
            'func _observe() -> void:\n\tif "--trace-hotspots" in OS.get_cmdline_user_args():\n\t\tprint("TW2GD_HOT ", JSON.stringify([hot_hits,hot_fallbacks]))',
          ),
      );
    }
  }
  if(coverage){
    coverage.verify();
    const runtime=coverageRuntime(files.get('main.gd').toString(),scheduled?files.get('scheduler.gd').toString():null,coverage.manifest.sites.length);
    files.set('main.gd',runtime.main);
    if(scheduled)files.set('scheduler.gd',runtime.scheduler);
    files.set('coverage-sites.json',JSON.stringify(coverage.manifest,null,2)+'\n');
  }
  return { ir, files };
}

async function writeProject(out, result) {
  // Reserve a fresh directory. Never merge into an edited Godot project.
  await fs.mkdir(path.dirname(out), { recursive: true });
  await fs.mkdir(out);
  for (const [file, content] of result.files) {
    const dest = path.join(out, file);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, content, { flag: 'wx' });
  }
}
module.exports = { prepare, emit, compile, writeProject };
