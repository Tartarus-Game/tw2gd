import {readabilityOptions} from './options.ts';

export type OptionHelp = {title: string; body: string};

// Chinese translations of the controlled-English option help. Keep product
// names, CLI options, file formats, and technical identifiers unchanged.
const staticHelp: Record<string, OptionHelp> = {
  vsync: {
    title: '垂直同步（vsync）',
    body: '此选项默认启用。它使 Godot 与显示器刷新率同步。这种同步可以减少画面撕裂。关闭此选项后，编译器写入 vsync_mode=0。对应的 CLI 参数是 --no-vsync。关闭后，画面撕裂以及 CPU 和 GPU 占用可能增加。此选项不改变 Scratch 逻辑时钟。',
  },
  optimization: {
    title: '优化预设',
    body: '优化预设同时启用数值参数特化和常量循环次数简化。基线预设关闭这两个选项。基线预设对应 --baseline。自定义预设可分别控制 profile.numericParameters 和 profile.literalRepeat。请通过诊断和回放测试检查输出。',
  },
  'readability-preset': {
    title: '可读性预设',
    body: '默认预设启用除 nativeTypedArithmetic 外的所有可读性选项。紧凑预设关闭全部 17 个选项。紧凑预设对应 --compact。自定义预设可逐项调整这些选项。对应的 CLI 参数是 --readable-KEY、--no-readable-KEY 和 --readability=LIST。',
  },
  'source-bound': {
    title: '源码绑定模式',
    body: '此选项保留原始 IR 身份，并选择 source-map-2。对应的 CLI 参数是 --source-bound。entry-profile 和 coverage-probe 会自动启用此模式。请勿将此模式与 lift 或 C# 热点组合使用。此模式用于调试、问题复现和入口配置。',
  },
  'include-ir': {
    title: '附带 TurboWarp IR',
    body: '此选项将 tw-ir.json 加入 ZIP 文件。该文件包含脚本、过程变体、类型掩码、积木 ID 和诊断。对应的 CLI 参数是 --ir。该文件可能增大 ZIP，并显示项目结构。请仅在分析时启用此选项。存在诊断时，公共页面不提供下载。',
  },
  'numeric-parameters': {
    title: '数值参数特化',
    body: '此选项设置 profile.numericParameters。静态分析证明参数类型后，编译器使用数值参数。这会减少运行时转换。优化预设启用此选项，基线预设关闭此选项。此选项独立于常量循环次数简化。没有类型证明的调用保留兼容参数。请通过差分回放测试检查这些调用。',
  },
  'literal-repeat': {
    title: '常量循环次数简化',
    body: '此选项设置 profile.literalRepeat。编译器简化具有固定次数的循环，但静态分析必须证明该次数。这可能减少调度器开销，并增大 GDScript 体积。编译器不会将动态次数视为常量。优化预设启用此选项，基线预设关闭此选项。此选项可与数值参数特化组合使用。',
  },
  lift: {
    title: 'Bone 提升（--lift）',
    body: '默认值为 off。bones 值启用实验性的骨骼和位置过程提升。此优化可减少重复调用和状态读取。只有通过可观测性分析的过程才会参与。请勿将 bones 与源码绑定模式组合使用。启用 bones 后，请比较原始状态轨迹和画面。',
  },
  collision: {
    title: '碰撞模式（--collision）',
    body: '默认值为 off。off 值使用兼容路径。analytic 值启用实验性的解析碰撞路径。此路径可减少像素读取。复杂造型、旋转和 Pen 颜色侦测可能导致回退或差异。启用 analytic 后，请比较状态轨迹和画面。',
  },
  'sparse-textures': {
    title: '稀疏 PNG 纹理',
    body: '对应的 CLI 参数是 --sparse-textures。编译器将大型稀疏 PNG 划分为页表分块，并只分配包含非透明像素的分块。这可以减少显存占用。逻辑尺寸和碰撞边界保持不变。密集小图收益有限。编译器不会为需要原始纹理的路径打包纹理，例如 pen.stamp。',
  },
  'trim-textures': {
    title: 'Alpha 裁剪阈值',
    body: '对应的 CLI 参数是 --trim-textures=ALPHA。取值为 0–1 时关闭裁剪，取值为 2–255 时启用裁剪。编译器根据 Alpha 阈值计算包围盒，页表裁剪透明边缘。阈值越高，裁掉的低 Alpha 像素越多，边缘观感可能改变。逻辑尺寸保持不变。此选项需要原生资产资源，请勿与 Pen stamp 一起使用。',
  },
  'csharp-hotspots': {
    title: 'C# 数值热点',
    body: '对应的 CLI 参数是 --csharp-hotspots。编译器为同步数值热点生成 HotKernels.cs 和 Tw2gd.csproj，每个热点都必须满足静态约束。编译器将项目标记为 C# 项目，但浏览器不会编译 C#。需要 Godot .NET 版和 .NET SDK。其他热点仍使用 GDScript。请勿将此选项与源码绑定模式组合使用。',
  },
  'coverage-probe': {
    title: '覆盖率探针',
    body: '对应的 CLI 参数是 --coverage-probe。编译器生成带探针的测试项目和 coverage-sites.json，文件记录实际执行的入口和语句。请勿将此项目用于正式发布。此选项自动启用源码绑定模式，并与 closure、operator 和 managed 探针保持隔离。覆盖率不能证明行为等效。',
  },
  'zip-level': {
    title: 'ZIP 压缩级别',
    body: '此选项只改变 ZIP 容器，不改变 GDScript。级别 0 使用 STORE，级别 1–9 使用 DEFLATE，默认级别为 6。更高级别可能生成更小的文件，但浏览器可能需要更多时间和内存。请比较解压后的文件，而不是外层 ZIP 字节。',
  },
  'operator-mode': {
    title: '原生算子模式',
    body: '对应的 CLI 参数是 --operators=off|probe|guarded|trial。off 值停用原生算子。probe 值输出观测数据和站点数据。guarded 值只使用已证明或已配置的站点。trial 值需要与当前 SB3 文件匹配的 Profile，可与人工复核 Decisions 一起使用。trial 不会自动证明行为等效。',
  },
  'function-mode': {
    title: '原生函数模式',
    body: '对应的 CLI 参数是 --functions。此选项独立于原生算子控制原生函数。默认值为 inherit，即跟随算子模式。也可选择 off、probe、guarded 或 trial。trial 需要与当前 SB3 文件匹配的 Profile。人工差异豁免不能覆盖函数类型或定义域错误。',
  },
  'allow-reviewed-deviations': {
    title: '允许已复核差异',
    body: '对应的 CLI 参数是 --allow-reviewed-deviations，此选项默认关闭。它仅允许人工复核 Decision 明确接受的已知差异站点，不覆盖 invalid 类型或定义域错误，也不会把未观测站点变为已证明。启用前，请阅读 operator-review 报告中的具体反例。',
  },
  'operator-profile': {
    title: '算子观测 Profile',
    body: '对应的 CLI 参数是 --operator-profile=REPORT.json，trial 模式需要此文件。文件必须采用 tw2gd/operator-profile-1 格式，包含观测计数、selected 站点和源 SB3 的 SHA-256。页面只读取本地 JSON 文件，不上传。源不匹配、站点未观测或站点已拒绝时，编译器会报告错误。',
  },
  'operator-decisions': {
    title: '人工复核 Decisions',
    body: '对应的 CLI 参数是 --review-decisions=DECISIONS.json，请仅与 trial 模式一起使用。每个 Review ID 选择 native 或 compat，并说明原因。对已知差异选择 native 时，还需要差异豁免；invalid 结果不能获得豁免。顶层 JSON 值必须是对象，本地文件最大 4 MB。',
  },
  'names-overlay': {
    title: '命名 Alias',
    body: '对应的 CLI 参数是 --names=ALIAS.json。文件覆盖目标、变量 ID 和过程 variant 的生成名称，编译器不会根据这些名称推断行为。编译器会拒绝未知目标或 ID、重名、GDScript 保留字和生成前缀。顶层格式为 { "targets": { ... } }，文件最大 4 MB。',
  },
  'entry-profile': {
    title: '入口 Profile',
    body: '对应的 CLI 参数是 --entry-profile=FILE.json。文件按入口 ID 设置 literalRepeat、foldDegrees、numericParameters 等策略，并自动启用源码绑定模式。format 和 source 值必须与当前 SB3 文件匹配。此文件用于复现自动搜索结果，编译器写入 entry-profiles.json 供复核。请勿与 lift、C# 热点或其他全局变换组合使用。',
  },
};

const readabilityHelp = {
  splitAssets: {
    title: '独立资产数据（splitAssets）',
    body: '此选项默认启用。编译器将造型和声音元数据写入独立资产脚本或 .tres 文件，使主角色脚本更简洁、更易编辑。关闭后，编译器可能将数据内联到其他输出。此选项与 nativeAssetResources 共同决定最终资产形式。',
  },
  formatData: {
    title: '格式化数据（formatData）',
    body: '此选项默认启用。编译器格式化生成的变量、列表和数据字面量，并保持其值与顺序不变。关闭后可减少空白和文件体积，但长数据行可能更难复核。此选项不改变 Scratch 列表索引行为。',
  },
  wrapExpressions: {
    title: '自动换行表达式（wrapExpressions）',
    body: '此选项默认启用。编译器在有效的 GDScript 分组分隔符处折行长表达式，不改变字符串、注释或字面量。关闭后生成更少行，也可能产生超长行。Source Map 记录折行后的位置。',
  },
  sourceMap: {
    title: '生成 Source Map（sourceMap）',
    body: '此选项默认启用。编译器写入 source-map.json，将生成位置关联到目标、入口和积木 ID，供调试和复核使用。关闭后不生成 source-map.json，并减小输出体积。源码绑定模式使用 source-map-2。',
  },
  contextFreeProcedures: {
    title: '上下文无关过程（contextFreeProcedures）',
    body: '此选项默认启用。编译器尽可能降低过程对调用上下文的依赖，以减少隐藏状态和重复参数传递。证据不足的过程保留原始调用约定。此选项不会把每个自定义积木都变成纯函数。',
  },
  mathHelpers: {
    title: '数学辅助函数（mathHelpers）',
    body: '此选项默认启用。编译器提取可复用的 Scratch 兼容数学辅助函数，避免每个调用点重复生成转换逻辑。关闭后可能内联更多代码。同时启用 sMathClass 时，辅助函数进入 sMath 命名空间。',
  },
  typedState: {
    title: '类型化状态（typedState）',
    body: '此选项默认启用。静态分析证明类型后，编译器使用更具体的 GDScript 类型，以减少变量和角色状态的 Variant 转换。类型证据不足时保留兼容类型。此选项与 nativeTypedArithmetic 相互独立。',
  },
  commandProcedures: {
    title: '命令式过程（commandProcedures）',
    body: '此选项默认启用。编译器使用命令式过程布局组织生成语句，以改善可读性和调用边界。关闭后恢复旧布局，并可能改变字节比较结果。请用差分回放测试检查行为，而不能只看代码形状。',
  },
  collapseCasts: {
    title: '折叠类型转换（collapseCasts）',
    body: '此选项默认启用。静态分析证明转换多余时，编译器将其移除，例如 cast.toNumber 和 cast.toBoolean，以减少运行时开销。编译器对特殊数值、字符串强制转换和过程调用保留转换。入口 Profile 可按入口覆盖此选项。',
  },
  arithmeticHelpers: {
    title: '算术辅助函数（arithmeticHelpers）',
    body: '此选项默认启用。编译器提取可复用的算术兼容函数，处理 Scratch 与 GDScript 在除法、取模、精度等方面的差异。关闭后可能内联更多表达式。启用原生算术时，请单独测试。',
  },
  numericArguments: {
    title: '数值过程参数（numericArguments）',
    body: '此选项默认启用。当每个调用点的类型都为数值时，编译器将参数设为 float，以减少部分转换。没有全局证明时，参数保留 Variant。入口 Profile 可按过程签名键覆盖此选项。',
  },
  foldDegrees: {
    title: '折叠角度常量（foldDegrees）',
    body: '此选项默认启用。静态分析证明取值后，编译器折叠角度计算和方向常量，以减少重复三角函数和规范化操作。动态方向、随机值和未建模副作用会阻止折叠。入口 Profile 可调整此选项。',
  },
  sMathClass: {
    title: 'sMath 命名空间（sMathClass）',
    body: '此选项默认启用。编译器将 number、add 和 sin_deg 等兼容数学函数放入 sMath 命名空间，以避免与 GDScript 全局函数冲突。关闭后使用旧版全局名称，Scratch 转换规则保持不变。',
  },
  signalBroadcasts: {
    title: '原生广播信号（signalBroadcasts）',
    body: '此选项默认启用。并发工程获得用于广播目录的原生 Godot 信号总线和 events.gd，以减少字符串查找。简单工程可能不需要 scheduler。关闭后保留旧广播路径。更改此选项后，请比较广播顺序和克隆行为。',
  },
  nativeInputMap: {
    title: '原生 InputMap（nativeInputMap）',
    body: '此选项默认启用。编译器根据项目按键生成 Godot InputMap 动作和 INPUT_ACTIONS，Godot 编辑器会显示这些输入设置。关闭后使用兼容输入读取。请测试特殊键、Unicode 和多设备输入。',
  },
  nativeAssetResources: {
    title: '原生资产资源（nativeAssetResources）',
    body: '此选项默认启用。编译器生成编辑器可见的 .tres 资产资源，供稀疏纹理和 Alpha 裁剪使用。关闭后回退到资产 GDScript。缺失或不支持的资产会产生诊断，编译器不会静默跳过。',
  },
  nativeTypedArithmetic: {
    title: '原生类型化算术（nativeTypedArithmetic）',
    body: '此实验选项默认关闭。已证明站点可以使用原生 GDScript 算术和类型，可能提升性能。浮点值、除零、NaN、Infinity 和强制转换边界需要仔细测试。请每次只为一个站点启用此选项，并结合 Profile、反例复核和完整回放测试。',
  },
} satisfies Record<(typeof readabilityOptions)[number]['key'], OptionHelp>;

export const optionHelp: Record<string, OptionHelp> = {...staticHelp};
for (const option of readabilityOptions) {
  optionHelp['readability-' + option.key] = readabilityHelp[option.key];
}

/** English is the default website language; Chinese help stays available. */
export const optionHelpEn: Record<string, OptionHelp> = {
  "vsync": {
    "title": "Vertical sync (vsync)",
    "body": "Enabled by default. Godot synchronizes rendering to the monitor refresh rate to reduce tearing. Disabling this writes vsync_mode=0 (--no-vsync) and may increase tearing and CPU/GPU use. It does not change the Scratch logic clock."
  },
  "optimization": {
    "title": "Optimization preset",
    "body": "The optimized preset enables numeric parameter specialization and constant repeat simplification. Baseline (--baseline) disables both. Custom controls profile.numericParameters and profile.literalRepeat separately. Review diagnostics and replay results to validate generated output."
  },
  "readability-preset": {
    "title": "Readability preset",
    "body": "Readable enables all options except nativeTypedArithmetic. Compact (--compact) disables all 17 options. Custom adjusts them individually. CLI equivalents: --readable-KEY, --no-readable-KEY, and --readability=LIST."
  },
  "source-bound": {
    "title": "Source-bound mode",
    "body": "Preserves original IR identity and selects source-map-2 (--source-bound). Entry profiles and coverage probes enable it automatically. Do not combine with lift or C# hotspots. Use for debugging, reproduction and entry-level verification."
  },
  "include-ir": {
    "title": "Include TurboWarp IR",
    "body": "Includes tw-ir.json in the ZIP (--ir), with scripts, procedure variants, type masks, block IDs and diagnostics. This can enlarge the ZIP and reveal project structure. Enable only for analysis. The public browser UI does not offer downloads when errors are reported."
  },
  "numeric-parameters": {
    "title": "Numeric parameter specialization",
    "body": "Sets profile.numericParameters. When static analysis proves a parameter's type, the compiler uses numeric parameters to reduce runtime coercion. Optimized enables this; Baseline disables it. Independent of constant repeat simplification. Unproven calls retain compatible parameters; verify through differential replay."
  },
  "literal-repeat": {
    "title": "Constant repeat simplification",
    "body": "Sets profile.literalRepeat. Simplifies loops with a statically proven fixed repeat count, which can reduce scheduler overhead and increase output size. Dynamic counts are not treated as constants. Optimized enables this; Baseline disables it. Can be combined with numeric parameter specialization."
  },
  "lift": {
    "title": "Bone lifting (--lift)",
    "body": "Off by default. The experimental bones mode lifts bone and position procedures to reduce repeated calls and state reads. Only procedures accepted by observability analysis are eligible. Do not combine bones with source-bound mode. Compare original state traces and visuals after enabling."
  },
  "collision": {
    "title": "Collision mode (--collision)",
    "body": "Off by default, using the compatibility path. Experimental analytic collision can reduce pixel reads. Complex costumes, rotation and Pen color sensing may fall back or diverge. Compare state traces and visuals after enabling."
  },
  "sparse-textures": {
    "title": "Sparse PNG textures",
    "body": "CLI: --sparse-textures. Large sparse PNGs are divided into paged tiles; only tiles with nontransparent pixels are allocated to reduce VRAM usage. Logical dimensions and collision bounds remain unchanged. Dense small images benefit little. Paths requiring original textures, such as pen.stamp, are not packed."
  },
  "trim-textures": {
    "title": "Alpha trimming threshold",
    "body": "CLI: --trim-textures=ALPHA. Values 0–1 disable trimming; 2–255 enable it. Alpha bounding boxes and page-table cropping remove transparent edges. Higher thresholds trim more low-alpha pixels and may change edge appearance. Logical dimensions remain unchanged. Requires native asset resources; do not combine with Pen stamp."
  },
  "csharp-hotspots": {
    "title": "C# numeric hotspots",
    "body": "CLI: --csharp-hotspots. Generates HotKernels.cs and Tw2gd.csproj for synchronous numeric hotspots satisfying static constraints. The browser does not compile C#. Godot .NET and .NET SDK are required. Other hotspots remain in GDScript. Do not combine with source-bound mode."
  },
  "coverage-probe": {
    "title": "Coverage probes",
    "body": "CLI: --coverage-probe. Generates an instrumented test project and coverage-sites.json for executed entries and statements. Do not publish this project as a release build. Automatically enables source-bound mode and stays isolated from closure, operator and managed probes. Coverage does not prove behavior equivalence."
  },
  "zip-level": {
    "title": "ZIP compression level",
    "body": "Changes only the ZIP container, not GDScript. Level 0 uses STORE; levels 1–9 use DEFLATE. Default is 6. Higher levels may shrink the ZIP but require more time and memory. Compare extracted files, not ZIP bytes."
  },
  "operator-mode": {
    "title": "Native operator mode",
    "body": "CLI: --operators=off|probe|guarded|trial. off disables native operators; probe emits observations and site data; guarded uses proven or configured sites; trial requires a matching SB3 profile and can use manual review decisions. Trial does not automatically prove behavior equivalence."
  },
  "function-mode": {
    "title": "Native function mode",
    "body": "CLI: --functions. Controls native functions independently of operators. Default is inherit (operator mode); off, probe, guarded and trial are also available. Trial requires a matching SB3 profile. Review waivers cannot override invalid types or function-domain errors."
  },
  "allow-reviewed-deviations": {
    "title": "Allow reviewed deviations",
    "body": "CLI: --allow-reviewed-deviations; off by default. Allows known divergent sites explicitly accepted in manual review decisions. Does not override invalid types or domain errors, or prove unobserved sites. Read concrete counterexamples in the operator-review report first."
  },
  "operator-profile": {
    "title": "Operator observation profile",
    "body": "CLI: --operator-profile=REPORT.json. Required for trial mode, in tw2gd/operator-profile-1 format with observation counts, selected sites and SHA-256 of the source SB3. The file stays local. A mismatched source, unobserved site or rejected site produces an error."
  },
  "operator-decisions": {
    "title": "Manual review decisions",
    "body": "CLI: --review-decisions=DECISIONS.json, only with trial mode. Each review ID selects native or compat and records a reason. Selecting native for a known divergence also requires a waiver; invalid results cannot be waived. The top-level JSON must be an object, max 4 MB."
  },
  "names-overlay": {
    "title": "Naming aliases",
    "body": "CLI: --names=ALIAS.json. Overrides generated names for targets, variable IDs and procedure variants without inferring behavior. Unknown targets/IDs, duplicate names, reserved GDScript words and generated prefixes are rejected. Top-level format: { \"targets\": { ... } }; maximum 4 MB."
  },
  "entry-profile": {
    "title": "Entry profile",
    "body": "CLI: --entry-profile=FILE.json. Configures literalRepeat, foldDegrees, numericParameters and other strategies by entry ID, and enables source-bound mode. Format and source must match the current SB3. Reproduces automatic search results and emits entry-profiles.json for review. Do not combine with lift, C# hotspots or other global transforms."
  },
  "readability-splitAssets": {
    "title": "Separate asset data (splitAssets)",
    "body": "Enabled by default. Separates costume and sound metadata into asset scripts or .tres files so actor scripts are simpler and easier to edit. Disabling can inline data into other outputs. Works with nativeAssetResources to choose the asset form."
  },
  "readability-formatData": {
    "title": "Format data (formatData)",
    "body": "Enabled by default. Formats generated variable, list and data literals without changing their values or order. Disabling reduces whitespace and file size but can create hard-to-review long data lines. Does not change Scratch list indexing."
  },
  "readability-wrapExpressions": {
    "title": "Wrap expressions (wrapExpressions)",
    "body": "Enabled by default. Wraps long expressions at valid GDScript grouping delimiters without changing strings, comments or literals. Disabling yields fewer but possibly very long lines. Source maps reflect wrapped line positions."
  },
  "readability-sourceMap": {
    "title": "Generate source map (sourceMap)",
    "body": "Enabled by default. Emits source-map.json mapping generated positions back to targets, entries and block IDs for debugging and review. Disabling omits the file and shrinks the output. Source-bound mode uses source-map-2."
  },
  "readability-contextFreeProcedures": {
    "title": "Context-free procedures (contextFreeProcedures)",
    "body": "Enabled by default. Reduces dependence on caller context where possible, removing hidden state and redundant argument passing. Procedures without enough evidence retain their calling convention. This does not make every custom block pure."
  },
  "readability-mathHelpers": {
    "title": "Math helpers (mathHelpers)",
    "body": "Enabled by default. Extracts reusable Scratch-compatible math helpers instead of repeating coercion at every call site. Disabling may inline more code. When sMathClass is also enabled, helpers are grouped in the sMath namespace."
  },
  "readability-typedState": {
    "title": "Typed state (typedState)",
    "body": "Enabled by default. Uses more specific GDScript types where static analysis proves types, reducing Variant conversions for variables and actor state. Insufficient evidence keeps compatible types. Independent of nativeTypedArithmetic."
  },
  "readability-commandProcedures": {
    "title": "Command procedures (commandProcedures)",
    "body": "Enabled by default. Organizes generated statements using an imperative procedure layout for clearer code and call boundaries. Disabling restores the old layout and may change byte comparisons. Verify behavior by differential replay, not code shape alone."
  },
  "readability-collapseCasts": {
    "title": "Collapse casts (collapseCasts)",
    "body": "Enabled by default. Removes provably redundant casts such as cast.toNumber and cast.toBoolean to reduce runtime overhead. Retains conversions where needed for special numbers, string coercion and procedure calls. Entry profiles can override this per entry."
  },
  "readability-arithmeticHelpers": {
    "title": "Arithmetic helpers (arithmeticHelpers)",
    "body": "Enabled by default. Extracts reusable helpers for Scratch/GDScript differences in division, modulo and precision. Disabling may inline more expressions. Verify independently when using native arithmetic."
  },
  "readability-numericArguments": {
    "title": "Numeric arguments (numericArguments)",
    "body": "Enabled by default. Parameters use float when all call sites are numeric, reducing conversions. Without a global proof, parameters retain Variant. Entry profiles can override this by procedure signature key."
  },
  "readability-foldDegrees": {
    "title": "Fold degree constants (foldDegrees)",
    "body": "Enabled by default. Folds provable degree calculations and direction constants to avoid repeated trigonometry and normalization. Dynamic directions, randomness and unmodeled effects prevent folding. Entry profiles can adjust this option."
  },
  "readability-sMathClass": {
    "title": "sMath namespace (sMathClass)",
    "body": "Enabled by default. Groups compatibility helpers such as number, add and sin_deg under sMath to avoid conflicts with GDScript global functions. Disabling uses older global names without changing Scratch conversion rules."
  },
  "readability-signalBroadcasts": {
    "title": "Native broadcast signals (signalBroadcasts)",
    "body": "Enabled by default. Concurrent projects get a native Godot signal bus and events.gd for the broadcast catalog, reducing string lookups. Simple projects may not need the scheduler. Disabling retains the older broadcast path. Compare broadcast ordering and clone behavior."
  },
  "readability-nativeInputMap": {
    "title": "Native InputMap (nativeInputMap)",
    "body": "Enabled by default. Generates Godot InputMap actions and INPUT_ACTIONS based on project keys, editable in Godot. Disabling uses compatibility input reading. Test special keys, Unicode and multiple input devices."
  },
  "readability-nativeAssetResources": {
    "title": "Native asset resources (nativeAssetResources)",
    "body": "Enabled by default. Generates editor-visible .tres resources used by sparse textures and Alpha trimming. Disabling falls back to GDScript asset data. Missing or unsupported assets produce diagnostics instead of being silently skipped."
  },
  "readability-nativeTypedArithmetic": {
    "title": "Native typed arithmetic (nativeTypedArithmetic)",
    "body": "Experimental and disabled by default. Proven sites can use native GDScript numeric operations and types, potentially improving performance. Floating-point values, divide-by-zero, NaN, Infinity and coercion boundaries require careful testing. Enable site by site alongside profiles, counterexample review and complete replay."
  }
};
