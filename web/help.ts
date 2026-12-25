import {readabilityOptions} from './options.ts';

export type OptionHelp = {title: string; body: string};

// Controlled English in the style of ASD-STE100: short sentences, active voice,
// consistent terms, and one main idea in each sentence. This is not a claim of
// formal ASD-STE100 certification.
const staticHelp: Record<string, OptionHelp> = {
  vsync: {
    title: 'Vertical synchronization (vsync)',
    body: 'The option is on by default. It aligns Godot with the display refresh rate. This alignment can decrease screen tearing. When you disable the option, the compiler writes vsync_mode=0. The CLI option is --no-vsync. When you disable the option, the change can increase tearing and CPU and GPU use. This option does not change the Scratch logic clock.',
  },
  optimization: {
    title: 'Optimization preset',
    body: 'The optimized preset enables numeric parameter specialization and literal repeat simplification. The baseline preset disables both options. Use --baseline for the baseline preset. The custom preset controls profile.numericParameters and profile.literalRepeat separately. Use diagnostics and replay tests to check the output.',
  },
  'readability-preset': {
    title: 'Readability preset',
    body: 'The default preset enables all readability options except nativeTypedArithmetic. The compact preset disables all 17 options. Use --compact for the compact preset. The custom preset gives access to each option. The CLI options are --readable-KEY, --no-readable-KEY, and --readability=LIST.',
  },
  'source-bound': {
    title: 'Source-bound mode',
    body: 'This option keeps the original IR identities. It also selects source-map-2. The CLI option is --source-bound. The entry-profile and coverage-probe options enable this mode automatically. Do not combine this mode with lift or C# hotspots. Use this mode for debugging, reproduction, and entry configuration.',
  },
  'include-ir': {
    title: 'Include TurboWarp IR',
    body: 'This option adds tw-ir.json to the ZIP file. The file contains scripts, procedure variants, type masks, block IDs, and diagnostics. The CLI option is --ir. The file can increase the ZIP size and show the project structure. Enable this option only for analysis. The public page gives no download when diagnostics exist.',
  },
  'numeric-parameters': {
    title: 'Numeric parameter specialization',
    body: 'This option sets profile.numericParameters. When static analysis proves the parameter type, the compiler uses a numeric parameter. This change decreases runtime conversions. The optimized preset enables the option. The baseline preset disables the option. This option works independently of literal repeat simplification. Calls without a type proof keep compatible parameters. Use differential replay tests to check these calls.',
  },
  'literal-repeat': {
    title: 'Literal repeat simplification',
    body: 'This option sets profile.literalRepeat. The compiler simplifies loops with a fixed repeat count. Static analysis must prove the count. This change can decrease scheduler work and increase the GDScript size. The compiler does not treat a dynamic count as a constant. The optimized preset enables the option. The baseline preset disables the option. You can combine this option with numeric parameter specialization.',
  },
  lift: {
    title: 'Bone lifting (--lift)',
    body: 'The default value is off. The bones value enables experimental bone and position procedure lifting. The optimization can decrease repeated calls and state reads. Only procedures that pass observability analysis take part. Do not combine bones with source-bound mode. After you enable bones, compare the original state track and the images.',
  },
  collision: {
    title: 'Collision mode (--collision)',
    body: 'The default value is off. The off value uses the compatible path. The analytic value enables the experimental analytic collision path. This path can decrease pixel reads. Complex costumes, rotation, and Pen color detection can cause a fallback or a difference. After you enable analytic, compare the state tracks and the images.',
  },
  'sparse-textures': {
    title: 'Sparse PNG textures',
    body: 'The CLI option is --sparse-textures. The compiler divides a large sparse PNG into page-table blocks. The compiler allocates only blocks that contain nontransparent pixels. This change can decrease video memory use. The logical size and collision bounds stay unchanged. Dense small images get little benefit. The compiler does not pack textures for paths that need the original texture, such as pen.stamp.',
  },
  'trim-textures': {
    title: 'Alpha trimming threshold',
    body: 'The CLI option is --trim-textures=ALPHA. Values from 0 to 1 disable trimming. Values from 2 to 255 enable trimming. The compiler uses the alpha threshold to calculate the bounds. The page table removes transparent edges. A higher threshold removes more pixels with low alpha. This change can alter the edge appearance. The logical size stays unchanged. This option needs native asset resources. Do not use this option with Pen stamp.',
  },
  'csharp-hotspots': {
    title: 'C# numeric hotspots',
    body: 'The CLI option is --csharp-hotspots. The compiler writes HotKernels.cs and Tw2gd.csproj for synchronous numeric hotspots. Each hotspot must meet the static constraints. The compiler marks the project as C#. The browser does not compile C#. You need Godot .NET and the .NET SDK. Other hotspots stay in GDScript. Do not combine this option with source-bound mode.',
  },
  'coverage-probe': {
    title: 'Coverage probe',
    body: 'The CLI option is --coverage-probe. The compiler generates a test project with probes and coverage-sites.json. The file records the entries and statements that run. Do not use this project for a normal release. This option enables source-bound mode automatically. It stays separate from closure, operator, and managed probes. Coverage does not prove equal behavior.',
  },
  'zip-level': {
    title: 'ZIP compression level',
    body: 'This option changes only the ZIP container. It does not change the GDScript. Level 0 uses STORE. Levels 1 to 9 use DEFLATE. The default level is 6. A higher level can make a smaller file. A higher level can also need more time and memory in the browser. Compare the extracted files, not the outer ZIP bytes.',
  },
  'operator-mode': {
    title: 'Native operator mode',
    body: 'The CLI option is --operators=off|probe|guarded|trial. The off value disables native operators. The probe value writes observations and site data. The guarded value uses only proven or configured sites. The trial value needs a profile that matches the current SB3 file. You can use review decisions with trial. The trial value does not automatically prove equal behavior.',
  },
  'function-mode': {
    title: 'Native function mode',
    body: 'The CLI option is --functions. This option controls native functions separately from native operators. The default value is inherit. The inherit value follows the operator mode. You can also select off, probe, guarded, or trial. The trial value needs a profile that matches the current SB3 file. A review exemption cannot cover a function type or domain error.',
  },
  'allow-reviewed-deviations': {
    title: 'Allow reviewed deviations',
    body: 'The CLI option is --allow-reviewed-deviations. The option is off by default. It allows only known diff sites that a review decision accepts. It does not cover invalid type or domain errors. It does not make an unobserved site proven. Read the counterexamples in the operator-review report before you enable this option.',
  },
  'operator-profile': {
    title: 'Operator observation profile',
    body: 'The CLI option is --operator-profile=REPORT.json. The trial mode needs this file. The file must use the tw2gd/operator-profile-1 format. It contains observation counts, selected sites, and the source SB3 SHA-256. The page reads the local JSON file and does not upload it. The compiler reports an error for a source mismatch, an unobserved site, or a rejected site.',
  },
  'operator-decisions': {
    title: 'Review decisions',
    body: 'The CLI option is --review-decisions=DECISIONS.json. Use this file only with trial mode. Each review ID selects native or compat and gives a reason. A native choice for a known diff also needs a deviation exemption. An invalid result cannot receive an exemption. The top-level JSON value must be an object. The maximum local file size is 4 MB.',
  },
  'names-overlay': {
    title: 'Name alias',
    body: 'The CLI option is --names=ALIAS.json. The file overrides generated names for targets, variable IDs, and procedure variants. The compiler does not infer behavior from these names. The compiler rejects unknown targets or IDs, duplicate names, GDScript reserved words, and generated prefixes. The top-level format is { "targets": { ... } }. The maximum file size is 4 MB.',
  },
  'entry-profile': {
    title: 'Entry profile',
    body: 'The CLI option is --entry-profile=FILE.json. The file sets literalRepeat, foldDegrees, numericParameters, and other policies by entry ID. This option enables source-bound mode automatically. The format and source values must match the current SB3 file. Use this file to reproduce automated search results. The compiler writes entry-profiles.json for review. Do not combine this option with lift, C# hotspots, or other global transforms.',
  },
};

const readabilityHelp = {
  splitAssets: {
    title: 'Separate asset data (splitAssets)',
    body: 'The option is on by default. The compiler writes costume and sound metadata to separate asset scripts or .tres files. This change keeps the main actor script smaller and easier to edit. When you disable the option, the compiler can inline the data in other output. This option and nativeAssetResources control the final asset form.',
  },
  formatData: {
    title: 'Format data (formatData)',
    body: 'The option is on by default. The compiler formats generated variables, lists, and data literals. It keeps their values and order unchanged. When you disable the option, the compiler can decrease whitespace and file size. When you disable the option, the compiler can also make long data lines harder to review. This option does not change Scratch list index behavior.',
  },
  wrapExpressions: {
    title: 'Wrap expressions (wrapExpressions)',
    body: 'The option is on by default. The compiler wraps long expressions at valid GDScript grouping delimiters. It does not change strings, comments, or literals. When you disable the option, the compiler produces fewer lines and can produce very long lines. The source map records the positions after wrapping.',
  },
  sourceMap: {
    title: 'Generate a source map (sourceMap)',
    body: 'The option is on by default. The compiler writes source-map.json. The file links generated positions to targets, entries, and block IDs. Use the file for debugging and review. When you disable the option, the compiler omits source-map.json. This change decreases the output size. Source-bound mode uses source-map-2.',
  },
  contextFreeProcedures: {
    title: 'Context-free procedures (contextFreeProcedures)',
    body: 'The option is on by default. The compiler reduces procedure dependence on the call context when possible. This change can decrease hidden state and repeated argument passing. Procedures without enough evidence keep the original call convention. This option does not make every custom block a pure function.',
  },
  mathHelpers: {
    title: 'Math helpers (mathHelpers)',
    body: 'The option is on by default. The compiler extracts reusable Scratch-compatible math helper functions. This change avoids repeated conversion logic at each call site. When you disable the option, the compiler can inline more code. When sMathClass is also on, the helpers enter the sMath namespace.',
  },
  typedState: {
    title: 'Typed state (typedState)',
    body: 'The option is on by default. When static analysis proves the type, the compiler uses a more specific GDScript type. This change decreases Variant conversions for variables and actor state. Insufficient type evidence keeps the compatible type. This option is separate from nativeTypedArithmetic.',
  },
  commandProcedures: {
    title: 'Command procedures (commandProcedures)',
    body: 'The option is on by default. The compiler uses a command-procedure layout for generated statements. This layout improves readability and call boundaries. When you disable the option, the compiler restores the older layout and can change byte comparisons. Use differential replay tests to check behavior, not only the code shape.',
  },
  collapseCasts: {
    title: 'Collapse casts (collapseCasts)',
    body: 'The option is on by default. The compiler removes casts when static analysis proves them unnecessary. Examples include cast.toNumber and cast.toBoolean. This change decreases runtime work. The compiler keeps casts for special numbers, string coercion, and procedure calls. An entry profile can override this option for each entry.',
  },
  arithmeticHelpers: {
    title: 'Arithmetic helpers (arithmeticHelpers)',
    body: 'The option is on by default. The compiler extracts reusable arithmetic-compatible functions. These functions handle division, modulo, precision, and other differences between Scratch and GDScript. When you disable the option, the compiler can inline more expressions. Test native arithmetic separately when you enable it.',
  },
  numericArguments: {
    title: 'Numeric procedure arguments (numericArguments)',
    body: 'The option is on by default. The compiler uses float for a parameter when every call site has a numeric type. This change removes some conversions. Without a global proof, the parameter keeps Variant. An entry profile can override the option for each procedure signature key.',
  },
  foldDegrees: {
    title: 'Fold degree constants (foldDegrees)',
    body: 'The option is on by default. The compiler folds angle calculations and direction constants when static analysis proves the values. This change decreases repeated trigonometry and normalization. Dynamic directions, random values, and unmodeled side effects prevent folding. An entry profile can adjust this option.',
  },
  sMathClass: {
    title: 'sMath namespace (sMathClass)',
    body: 'The option is on by default. The compiler puts compatible math functions in the sMath namespace. Examples include number, add, and sin_deg. This change prevents conflicts with GDScript global functions. When you disable the option, the compiler uses the older global names. The Scratch conversion rules stay unchanged.',
  },
  signalBroadcasts: {
    title: 'Native broadcast signals (signalBroadcasts)',
    body: 'The option is on by default. Concurrent projects receive a native Godot signal bus and events.gd for the broadcast catalog. This change decreases string lookups. A simple project may not need the scheduler. When you disable the option, the compiler keeps the older broadcast path. Compare broadcast order and clone behavior after you change this option.',
  },
  nativeInputMap: {
    title: 'Native InputMap (nativeInputMap)',
    body: 'The option is on by default. The compiler generates Godot InputMap actions and INPUT_ACTIONS from project keys. The Godot editor shows these input settings. When you disable the option, the compiler uses compatible input reads. Test special keys, Unicode, and multiple devices.',
  },
  nativeAssetResources: {
    title: 'Native asset resources (nativeAssetResources)',
    body: 'The option is on by default. The compiler generates .tres asset resources that are visible in the editor. Sparse textures and alpha trimming use these resources. When you disable the option, the compiler falls back to asset GDScript. Missing or unsupported assets produce diagnostics. The compiler does not skip them silently.',
  },
  nativeTypedArithmetic: {
    title: 'Native typed arithmetic (nativeTypedArithmetic)',
    body: 'This experimental option is off by default. Proven sites can use native GDScript arithmetic and types. This change can improve performance. Floating-point values, division by zero, NaN, Infinity, and coercion boundaries need careful tests. Enable the option one site at a time. Use a profile, counterexample reviews, and full replay tests.',
  },
} satisfies Record<(typeof readabilityOptions)[number]['key'], OptionHelp>;

export const optionHelp: Record<string, OptionHelp> = {...staticHelp};
for (const option of readabilityOptions) {
  optionHelp['readability-' + option.key] = readabilityHelp[option.key];
}
