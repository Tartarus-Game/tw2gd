const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { godot } = require('../src/lab/godot');
const { edit } = require('./helpers');
const { compile, writeProject } = require('../src/compiler');
const { normalizeWav } = require('../src/audio');

test('native effect parameters, pen point/atomic movement, stamp and clear', async (t) => {
  const effects = ['color', 'fisheye', 'whirl', 'pixelate', 'mosaic', 'brightness', 'ghost'];
  const buffer = await edit((b, p) => {
    for (const id of Object.keys(b)) delete b[id];
    p.extensions = ['pen'];
    const rows = [
      ['event_whenflagclicked', {}, {}],
      ...effects.map((effect, i) => [
        'looks_seteffectto',
        { VALUE: [1, [4, String(i + 1)]] },
        { EFFECT: [effect, null] },
      ]),
      ['pen_clear', {}, {}],
      ['pen_setPenSizeTo', { SIZE: [1, [4, '3']] }, {}],
      ['pen_penDown', {}, {}],
      ['motion_gotoxy', { X: [1, [4, '10']], Y: [1, [4, '20']] }, {}],
      ['pen_stamp', {}, {}],
      ['pen_penUp', {}, {}],
      ['control_wait', { DURATION: [1, [4, '0']] }, {}],
      ['looks_cleargraphiceffects', {}, {}],
    ];
    for (const [i, [opcode, inputs, fields]] of rows.entries()) {
      b['b' + i] = {
        opcode,
        inputs,
        fields,
        next: i + 1 < rows.length ? 'b' + (i + 1) : null,
        parent: i ? 'b' + (i - 1) : null,
        topLevel: i === 0,
        shadow: false,
      };
    }
  });
  const result = await compile(buffer);
  assert.deepEqual(result.ir.errors, []);
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'tw-visual-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const dir = path.join(temp, 'project');
  await writeProject(dir, result);
  godot(dir, '--import');
  const output = godot(dir, '--fixed-fps', '30', '--quit-after', '4', '--', '--trace-visual');
  const frames = output
    .split('\n')
    .filter((l) => l.startsWith('TW2GD_VIS '))
    .map((l) => JSON.parse(l.slice(10)));
  assert.deepEqual(frames[0][1][1][0], Object.fromEntries(effects.map((e, i) => [e, i + 1])));
  const ink = frames[0][2];
  assert.equal(ink.length, 4);
  assert.deepEqual(ink[0], ['clear']);
  assert.deepEqual(ink[1], ['stroke', -120, 0, -120, 0, 3, 0, 0, 1, 1]);
  assert.deepEqual(ink[2], ['stroke', -120, 0, 10, 20, 3, 0, 0, 1, 1]);
  assert.equal(ink[3][0], 'stamp');
  assert.deepEqual(frames[1][1][1][0], Object.fromEntries(effects.map((e) => [e, 0])));
});

test('mono IMA ADPCM WAV converts to PCM, respecting the sample count', () => {
  const fmt = Buffer.alloc(28);
  fmt.write('fmt ');
  fmt.writeUInt32LE(20, 4);
  fmt.writeUInt16LE(17, 8);
  fmt.writeUInt16LE(1, 10);
  fmt.writeUInt32LE(22050, 12);
  fmt.writeUInt16LE(5, 20);
  fmt.writeUInt16LE(4, 22);
  fmt.writeUInt16LE(2, 24);
  fmt.writeUInt16LE(3, 26);
  const data = Buffer.alloc(14);
  data.write('data');
  data.writeUInt32LE(5, 4);
  data[12] = 0x70;
  const riff = Buffer.alloc(12);
  riff.write('RIFF');
  riff.writeUInt32LE(4 + fmt.length + data.length, 4);
  riff.write('WAVE', 8);
  const pcm = normalizeWav(Buffer.concat([riff, fmt, data]));
  assert.equal(pcm.readUInt16LE(20), 1);
  assert.equal(pcm.readUInt32LE(24), 22050);
  assert.equal(pcm.readUInt32LE(40), 6);
  assert.deepEqual([pcm.readInt16LE(44), pcm.readInt16LE(46), pcm.readInt16LE(48)], [0, 0, 13]);
  assert.throws(() => normalizeWav(Buffer.from('oops')), /Invalid WAV/);
});

test('native sound wait is interrupted by stop-all-sounds without ending scripts',async t=>{
  const Zip=require('@turbowarp/jszip');
  const {createHash}=require('node:crypto');
  const src=await edit((b,p)=>{
    for(const id of Object.keys(b))delete b[id];
    const n=(opcode,parent,next,inputs={},fields={})=>({opcode,parent,next,inputs,fields,shadow:false,topLevel:false});
    b.a={...n('event_whenflagclicked',null,'play'),topLevel:true,x:10,y:10};
    b.play=n('sound_playuntildone','a','done',{SOUND_MENU:[1,[10,'tone']]});
    b.done=n('looks_say','play',null,{MESSAGE:[1,[10,'finished']]});
    b.b={...n('event_whenflagclicked',null,'wait'),topLevel:true,x:150,y:10};
    b.wait=n('control_wait','b','stop',{DURATION:[1,[4,'0.1']]});
    b.stop=n('sound_stopallsounds','wait','says');
    b.says=n('looks_say','stop',null,{MESSAGE:[1,[10,'stop']]});
  });
  const zip=await Zip.loadAsync(src);
  const project=JSON.parse(await zip.file('project.json').async('string'));
  const rate=8000,samples=8000,wav=Buffer.alloc(44+samples*2);
  wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
  wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
  wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*2,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(samples*2,40);
  const hash=createHash('md5').update(wav).digest('hex');
  project.targets[1].sounds=[{name:'tone',assetId:hash,dataFormat:'wav',md5ext:hash+'.wav',rate,sampleCount:samples,format:''}];
  zip.file(hash+'.wav',wav);
  zip.file('project.json',JSON.stringify(project));
  const result=await compile(await zip.generateAsync({type:'nodebuffer'}));assert.deepEqual(result.ir.errors,[]);
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'tw2gd-audio-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const out=path.join(dir,'project');await writeProject(out,result);godot(out,'--import');
  // Stop must release the 1-second wait within 10 logical frames.
  const log=godot(out,'--fixed-fps','30','--quit-after','10','--','--trace-say');
  assert.deepEqual(log.split('\n').filter(l=>l.startsWith('TW2GD_SAY ')).map(l=>JSON.parse(l.slice(10))),['stop','finished']);
});
