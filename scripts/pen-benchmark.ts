import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

type Options = {
  project: string;
  frames: number;
  iterations: number;
  stamps: number;
  fastPen: boolean;
};

function parseOptions(argv: string[]): Options {
  const project = argv.find(value => !value.startsWith('--'));
  if (!project) throw Error('Usage: node scripts/pen-benchmark.ts PROJECT_DIR [--frames=N] [--iterations=N] [--stamps=N] [--fast-pen]');
  const numberOption = (name: string, fallback: number) => {
    const value = argv.find(item => item.startsWith(`--${name}=`))?.slice(name.length + 3);
    const parsed = value === undefined ? fallback : Number(value);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1_000_000)
      throw Error(`Invalid --${name} value`);
    return parsed;
  };
  return {
    project: path.resolve(project),
    frames: numberOption('frames', 60),
    iterations: numberOption('iterations', 1000),
    stamps: numberOption('stamps', 0),
    fastPen: argv.includes('--fast-pen'),
  };
}

function runnerSource(options: Options, fileName: string): string {
  const iterations = Math.trunc(options.iterations);
  const stamps = Math.trunc(options.stamps);
  const frames = Math.trunc(options.frames);
  return `extends SceneTree
const Pen = preload("res://compat/pen_canvas.gd")

class Clock extends Node:
    var stage_width := 480
    var stage_height := 360
    var fast_pen := ${options.fastPen ? 'true' : 'false'}
    var approximate_color_sensing := false
    var frame := 0
    var pen
    func mark_redraw(_force := false):
        pass

class StampActor extends Node2D:
    var texture: Texture2D
    var effects := {"color": 0.0, "fisheye": 0.0, "whirl": 0.0, "pixelate": 0.0, "mosaic": 0.0, "brightness": 0.0, "ghost": 0.0}
    var offset := Vector2.ZERO
    var centered := true
    var flip_h := false
    var flip_v := false
    var outfits := []
    var costume := 0

func _initialize():
    var clock := Clock.new()
    root.add_child(clock)
    var pen := Pen.new()
    clock.pen = pen
    clock.add_child(pen)
    # Headless mode skips viewport creation, then this benchmark explicitly
    # enables the draw-list path used by the GPU submission code.
    pen.headless = false
    pen.canvas_root = Node2D.new()
    root.add_child(pen.canvas_root)
    pen.fast_pen = ${options.fastPen ? 'true' : 'false'}
    pen.metrics_enabled = true
    var actor: StampActor = null
    if ${stamps} > 0:
        actor = StampActor.new()
        var image := Image.create_empty(16, 16, false, Image.FORMAT_RGBA8)
        image.fill(Color.WHITE)
        actor.texture = ImageTexture.create_from_image(image)
        clock.add_child(actor)
    var started := Time.get_ticks_usec()
    for frame_index in ${frames}:
        var frame_started := Time.get_ticks_usec()
        clock.frame = frame_index
        pen.clear_ink()
        for i in ${iterations}:
            var x := float(i % 480)
            var y := float((i * 7) % 360)
            pen.stroke(Vector2(x, y), Vector2(x + 3.0, y), 2.0, Color(1.0, 0.2, 0.1, 0.75))
        if actor:
            for i in ${stamps}:
                actor.position = Vector2(float(i % 480), float((i * 11) % 360))
                pen.stamp(actor)
        pen.record_frame_time(Time.get_ticks_usec() - frame_started)
        pen._build_draw_list()
        pen._release_active_items()
    print("TW2GD_BENCH ", JSON.stringify({"frames": ${frames}, "iterations": ${iterations}, "stamps": ${stamps}, "elapsed_us": Time.get_ticks_usec() - started, "fast_pen": ${options.fastPen ? 'true' : 'false'}}))
    quit()
`;
}

export function run(options: Options): Promise<Record<string, unknown>> {
  const godot = process.env.GODOT || 'godot';
  const fileName = `.__tw2gd_pen_benchmark_${process.pid}.gd`;
  const scriptPath = path.join(options.project, fileName);
  return fs.writeFile(scriptPath, runnerSource(options, fileName), 'utf8')
    .then(() => {
      const result = spawnSync(godot, [
        '--headless', '--path', options.project, '--script', `res://${fileName}`,
        '--', '--pen-metrics', '--mute',
      ], { encoding: 'utf8', timeout: 120_000, maxBuffer: 32 * 1024 * 1024 });
      if (result.error) throw result.error;
      const output = `${result.stdout || ''}${result.stderr || ''}`;
      if (result.status !== 0) throw Error(output || `Godot exited with status ${result.status}`);
      const metrics: any[] = output.split(/\r?\n/)
        .filter(line => line.startsWith('TW2GD_PEN_METRICS '))
        .map(line => JSON.parse(line.slice('TW2GD_PEN_METRICS '.length)));
      const benchmark: any[] = output.split(/\r?\n/)
        .filter(line => line.startsWith('TW2GD_BENCH '))
        .map(line => JSON.parse(line.slice('TW2GD_BENCH '.length)));
      if (benchmark.length !== 1) throw Error(`Benchmark marker missing. Godot output was:\n${output}`);
      return {
        godot,
        project: options.project,
        ...benchmark[0],
        metric_records: metrics.length,
        last_metrics: metrics.at(-1) || null,
      };
    })
    .finally(() => fs.rm(scriptPath, { force: true }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  run(parseOptions(process.argv.slice(2)))
    .then((report: Record<string, unknown>) => console.log(JSON.stringify(report, null, 2)))
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    });
}
