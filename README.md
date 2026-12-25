# tw2gd

**English** | [简体中文](README.zh-CN.md) | [日本語](README.ja.md)

Compile Scratch 3 `.sb3` projects into editable Godot 4 scenes and GDScript using **TurboWarp IR**. This is an experimental implementation of a subset of native Scratch blocks. Generated projects can run without Node.js or the Scratch VM.

**[Try tw2gd in your browser](https://tartarus-game.github.io/tw2gd/)**

[Design vision, module responsibilities, and milestone criteria](docs/architecture.md) · [Optimization roadmap: semantic lifting and PGO v2](docs/optimization-roadmap.md) · [Maintainability and source mapping](docs/maintainability.md) · [Automatic tuning experiments](#automatic-tuning-experiments)

## Quick start

The development environment uses Node.js 22.18+, pnpm 12, and Godot 4.8. Access to pnpm and GitHub source archives is required. Only use trusted local SB3 files.

```sh
pnpm install --frozen-lockfile
pnpm run demo -- --ir
godot --headless --audio-driver Dummy --path build/demo --import
godot --path build/demo
```

Alternatively, import `build/demo/project.godot` directly in the Godot editor. The arrow should start on the left, move right 20 times, and finally move up 40 steps. Edit `proc_advance` in `actors/actor_arrow/actor_arrow.gd` to change the behavior of each step.

```sh
node src/cli.ts my-project.sb3 build/my-project --ir
# Optional: compile only numeric hotspots that meet static constraints to C#
node src/cli.ts my-project.sb3 build/my-hybrid --csharp-hotspots
# Optional: use tiled page tables for large, sparse PNG costumes to reduce VRAM usage
node src/cli.ts my-project.sb3 build/my-sparse --sparse-textures
# Optional: pack only the alpha bounding box of PNG costumes (default threshold 2; use --trim-textures=ALPHA)
node src/cli.ts my-project.sb3 build/my-trim --trim-textures
```

The output directory must not already exist, to avoid overwriting manual changes. Each sprite has a scene, script, and assets in `actors/actor_NAME/`; the shared runtime is in `compat/`. The stage is the first child node, and sprites reference stage variables through `stage`.

- `--ir` also writes `tw-ir.json`, containing scripts, procedure variants, type bitmasks, block IDs, and diagnostics. This file includes source project data.
- `--baseline` disables constant loop-count simplification and numeric parameter specialization, for comparison against optimized output.
- `--entry-profile=FILE.json` configures generation strategies per entry using the original SB3 hash, target, and entry identity, and emits `entry-profiles.json` for manual review.
- `--source-bound` explicitly selects the compatibility generation path that preserves original IR identity. Both `--entry-profile` and `--coverage-probe` enable it automatically. Ordinary compilation still uses the validated optimized path with `tw2gd/source-map-1`; source-bound generation uses `tw2gd/source-map-2`.
- Unsupported scripts result in a nonzero exit code. IR generation is attempted independently for each entry. When diagnostics are present, they are written only with `--ir`; no incomplete runnable project is generated.

## Browser frontend and GitHub Pages

The browser frontend reuses the production compiler in `src/compiler.ts`, rather than implementing a separate SB3 translator. SB3 files are compiled locally in a module Worker, and the resulting Godot project is packaged into a ZIP in memory. The page has no upload endpoint, and its CSP `connect-src` also blocks data connections. Advanced JSON configuration is read locally as well, with a 4 MB limit per file.

```sh
pnpm typecheck:web
pnpm test:web
pnpm build:web          # Outputs to build/web, which is ignored by Git
pnpm preview:web        # http://127.0.0.1:4173
```

Every `pnpm build:web` generates a ten-digit date/time build version (year, month, day, hour, minute) in `Asia/Shanghai` (UTC+8), for example `2612252039`. The version appears at the top of the page and in `build/web/manifest.json`, with no additional network request. Set `TW2GD_BUILD_TIMEZONE` to change the timezone, or explicitly specify a ten-digit version with `TW2GD_BUILD_VERSION` for reproducible builds.

The progress bar reports actual parsing, sprite/GDScript generation, runtime assembly, and ZIP compression stages. Changing any compiler option invalidates the previous download and requires recompilation. In addition to the basic options, the advanced panel provides:

- Optimized/baseline presets and custom combinations of `numericParameters` and `literalRepeat`; VSync, source binding, `tw-ir.json`, and ZIP compression levels 0–9.
- All 17 readability toggles, corresponding to the CLI flags `--readable-KEY` / `--no-readable-KEY`.
- `--sparse-textures`, `--trim-textures`, `--lift`, `--collision`, `--csharp-hotspots`, and `--coverage-probe`.
- `--operators`, `--functions`, operator profiles, manual review decisions, `--allow-reviewed-deviations`, and JSON configuration for `--names` and `--entry-profile`.

Experimental options use the same validation and compatibility restrictions as the CLI. Incompatible combinations display an error and do not produce a download. The browser does not invoke FFmpeg; MP4/AAC audio must first be converted to WAV, MP3, or Ogg.

On pushes to `main` or manual triggers, `.github/workflows/pages.yml` installs dependencies, type-checks the Node and web code, runs web tests, and deploys `build/web`. Under the repository's **Settings → Pages → Source**, select **GitHub Actions**. The deployed site is available at `https://tartarus-game.github.io/tw2gd/`.

## From SB3 to scenes

1. The [frontend](src/frontend.ts) deserializes the project using a pinned version of [TurboWarp scratch-vm](https://github.com/TurboWarp/scratch-vm/tree/1b700bf6530aa26466cf584ccba8069133bc53ab/src/compiler) and calls `IRGenerator.generate()` for each entry. Custom blocks are collected through call dependencies. The pre-optimization structured IR, call variants, and yield markers are preserved. Unreferenced procedures are not currently exported. Project extensions are not executed, and generated JavaScript is not used as an intermediate representation.
2. [Analysis](src/analysis.ts) aggregates all call sites for each procedure variant. A `float` parameter replaces the corresponding numeric conversion only when all argument types belong to TurboWarp's numeric type set.
3. The [backend](src/backend.ts) emits script bodies from the IR. Original sprite, costume, and event metadata is used to assemble the project. Variables are bound by ID and scope, with suffixes added automatically to resolve name collisions.
4. The [runtime](runtime/) uses a 480×360 stage and 30 Hz logical clock by default, handling coordinates, rotation centers, basic type conversions, and list indices. Ordinary loops retain `await clock.tick`; non-yielding warp procedures remain synchronous.

A custom block in the demo project generates the following code:

```gdscript
func proc_advance(arg_distance: float) -> void:
    set_x(scratch_x + arg_distance)
    stage.v_score += 1.0
```

## Coverage

| Area | Current implementation |
| --- | --- |
| Events and control | Green flag, keyboard and mouse, stage, broadcast and clone entry points, conditionals, loops, waits, stop semantics, custom procedures and reporters |
| Data and operators | Local and global variables, list operations, basic arithmetic, comparisons, logic, some string operations, Scratch rounding, random numbers |
| Motion and looks | Coordinates, movement, direction, rectangular edge bounce, visibility, size, costume switching, simple text, seven shader-based graphic effects, SVG and bitmap costumes |
| Sensing | Basic keyboard and mouse input, logical timer, ask and answer, pixel and color sensing (limited differential testing) |
| Pen and audio | Persistent GPU canvas, lines and stamps, color and diameter, legacy hue/shade, PCM and mono IMA ADPCM audio |
| Deferred | Music, video sensing, and third-party extensions |
| Not fully verified | Scheduling and behavior across all input paths, pixel-level rendering across GPUs, audio output, and some native block semantics |

Simple projects use a logical clock signal; concurrent projects use an explicit native scheduler. TurboWarp may execute several rounds of scripts before a screen refresh. Differences can still occur in script execution order, timing, stage fencing, special numeric values, Unicode, special list indices, and costume rendering. Cloud variables retain local values only. Successful conversion does not guarantee identical behavior.

## C# hotspots and complex projects

[Measured C# hotspot backend results and coverage of 114 upstream TurboWarp test projects and community projects](docs/managed-and-complex-corpus.md).

## Native visuals and real-project validation

See [native implementation results on five official projects](docs/native-visuals.md), including Pen, shaders, and small CPU benchmarks of GDScript and V8. The current automatic tuning contract remains limited to a synchronous, deterministic subset.

## Differential testing

```sh
pnpm test
# If Godot is not in PATH, set the GODOT environment variable; test subprocesses use Dummy audio
godot --headless --audio-driver Dummy --path build/demo --fixed-fps 30 --quit-after 21 -- --trace
```

[Tests](test/compiler.test.ts) use a fixed TW IR to generate baseline and optimized projects, then compare their states, events, and diagnostics on controlled examples. Godot integration tests use the executable specified by `GODOT` and run silently. Original programs are executed only for controlled examples.

<a id="自动调优实验"></a>

## Automatic tuning experiments

```sh
npm run lab -- examples/demo.sb3 build/lab
# Reuse the previous reference recording without rerunning the original Scratch scripts
npm run lab -- examples/demo.sb3 build/replay build/lab/trace.json
```

This command executes a trusted project and requires a new output directory. Ordinary conversion does not require the lab. The current experiment covers a single green flag, terminating scripts, and synchronous custom blocks. See the [validation contract](src/lab/contract.ts) for details.

| Artifact | Purpose |
| --- | --- |
| `trace.json` | Original TurboWarp procedure arguments, entry/exit states, and records of each yield and termination |
| `closures.json` | Transitive read/write sets, call relations, independent test cases, and original trace indices for each procedure variant |
| `closure-counterexample-*.json` | First counterexample when the full trace matches but an independent procedure does not |
| `report.json` | Four combinations of numeric parameter specialization and constant loop simplification, validation results, and selected configuration |
| `counterexample-*.json` | Written only on a mismatch; records expected and actual values for the first differing event |
| `project/` | Project generated after the baseline passes, without procedure probes, ready to open in Godot |

Each candidate first passes a full-trace comparison, then each original procedure call is validated independently. The lab statically extracts potentially read or written sprite coordinates, variables, and lists from TW IR and merges dependencies of called procedures. It restores these fields from the pre-call trace (other fields are restored to their project-initial values), then calls the converted GDScript procedure directly without running green-flag scripts. Nested call boundaries and results are also compared event by event. Random list indices, dynamic indices that may be random, and other unmodeled side effects are currently rejected. Direction cannot be modified under this contract and is taken from the initial project state. This mechanism is neither a formal proof for all inputs nor a way to extract independently deployable functions. Probes and replay entry points do not enter ordinary projects.

The lab currently compares sprite script size only among candidates that pass both full-trace and independent-case validation; performance is not measured. See the [architecture documentation](docs/architecture.md) for the parameter search space and future plans.

## Procedure-level validation and automatic search (experimental)

```sh
npm run entry-lab -- examples/demo.sb3 build/entry-search --budget=8
node src/cli.ts examples/demo.sb3 build/reproduce --entry-profile=build/entry-search/selected-entry-profile.json
```

Entry-level search preserves an editable project layout and uses the same TW IR as its source. Each eligible candidate must pass the complete original probe trace, independent procedure replay, and state replay of the actual probe-free output. Unverified candidates, candidates with mismatches, and candidates that exhaust the budget are not selected. See the [procedure-level search contract](docs/entry-lab.md). The current synchronous deterministic experiment has not yet been extended to concurrency and arbitrary external side effects.

## Execution coverage and candidate search on complex projects

```sh
node src/cli.ts INPUT.sb3 build/coverage --coverage-probe
godot --headless --audio-driver Dummy --path build/coverage --import
godot --headless --audio-driver Dummy --path build/coverage --fixed-fps 30 --quit-after 61 -- --trace-behavior --trace-rng --coverage-frames=60
npm run entry-replay -- INPUT.sb3 scenarios.json build/auto --auto-proposals=12 --auto-candidates=2
```

For real-project testing, set `--fixed-fps` to the source project's logical frame rate. Coverage counts only generated entry points and IR statements actually executed, not reporter expressions, branch outcomes, or all input paths. Automatic candidates may use only tuning coverage evidence that passed baseline/original comparisons. The final clean project contains no counters. If the ordinary optimized baseline already includes some earlier arithmetic candidates, search deduplicates by generated bytes rather than weakening optimization just to create new candidates. See [coverage and native arithmetic experiments](docs/coverage-probe.md).

## Coverage-guided input corpus search

```sh
npm run coverage-corpus -- INPUT.sb3 corpus.json build/corpus --budget=8
# Once the original browser oracle is configured, automatically record and compare new paths
npm run coverage-corpus -- INPUT.sb3 corpus.json build/verified-corpus --budget=8 --oracle
```

Starting with validated input seeds, the search mutates logical frame horizons, key holds, keyboard pulses, or explicit mouse clicks. Only paths with additional execution sites and matching instrumented/clean traces are added to the exploration queue; genuine differences from the original are quarantined as counterexamples. Paths that match the original and paths that pass only native regression checks are counted separately and must not be conflated with behavioral equivalence. See the [coverage-guided corpus](docs/coverage-corpus.md).

To continue expanding the corpus, add `--cache=build/evidence --resume=previous-run/report.json`. The previous report only supplies inputs; cached evidence must be revalidated against the source, runtime, engine, scenarios, and complete original observations.
