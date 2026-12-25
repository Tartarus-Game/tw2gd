import {readabilityOptions} from './options.ts';

export type OptionHelp = {title: string; body: string};

const staticHelp: Record<string, OptionHelp> = {
  vsync: {
    title: '垂直同步（vsync）',
    body: '默认开启，让 Godot 尽量与显示器刷新率同步，减少画面撕裂。关闭会写入 vsync_mode=0，可能改善帧 pacing，但会增加撕裂和 CPU/GPU 占用；对应 --no-vsync。它不改变 Scratch 的逻辑时钟。',
  },
  optimization: {
    title: '优化预设',
    body: '优化默认同时启用数值参数特化和常量循环次数简化；基线对应 --baseline，关闭两者以便对照。自定义可分别控制 profile.numericParameters 和 profile.literalRepeat。优化只应用于已验证的子集，仍需以诊断和回放结果为准。',
  },
  'readability-preset': {
    title: '可读性预设',
    body: '可读模式启用除 nativeTypedArithmetic 外的默认开关；紧凑模式全部关闭，对应 --compact，通常更小但更难审查。自定义模式可逐项调整全部 17 项，对应 --readable-KEY、--no-readable-KEY 和 --readability=LIST。',
  },
  'source-bound': {
    title: '源码绑定模式',
    body: '保留原始 IR 身份并使用 source-map-2，关闭会移动语句的部分变换；对应 --source-bound。entry-profile 和 coverage-probe 会自动启用它。该模式不能与 lift 或 C# 热点组合，主要用于调试、复现和逐入口配置。',
  },
  'include-ir': {
    title: '附带 TurboWarp IR',
    body: '额外写入 tw-ir.json，包含脚本、过程变体、类型掩码、积木 ID 和诊断等源项目数据，对应 --ir。文件可能显著增大 ZIP 并暴露项目结构，仅在需要分析时开启；存在诊断时，公共页面仍不会提供下载。',
  },
  'numeric-parameters': {
    title: '数值参数特化',
    body: '对应 profile.numericParameters。对类型证明成立的过程参数使用数值形式，减少运行时转换；优化预设开启，基线预设关闭。它与循环简化相互独立，不能证明的调用仍保留兼容参数，应通过差分回放验证。',
  },
  'literal-repeat': {
    title: '常量循环次数简化',
    body: '对应 profile.literalRepeat。编译时简化可证明固定次数的循环，减少调度开销，但可能增大 GDScript。动态循环次数不会被假设为常量；优化预设开启，基线预设关闭，可与数值参数特化分别组合。',
  },
  lift: {
    title: 'Bone 提升（--lift）',
    body: 'off 为默认关闭，bones 是实验性骨骼/位置过程提升，旨在减少重复调用和状态读取。仅符合可观测性分析的过程会参与；它与源码绑定路径不兼容，开启后必须比较原版轨迹和实际视觉结果。',
  },
  collision: {
    title: '碰撞模式（--collision）',
    body: 'off 使用默认兼容路径，analytic 是实验性解析碰撞路径，旨在减少像素读取。复杂造型、旋转、Pen 颜色侦测仍可能回退或产生差异。默认关闭；开启后应同时比较状态轨迹和视觉结果。',
  },
  'sparse-textures': {
    title: '稀疏 PNG 纹理',
    body: '对应 --sparse-textures。将大而稀疏的 PNG 转成分块页表，只分配非透明块以降低显存，同时保留逻辑尺寸和碰撞边界。密集小图收益有限；pen.stamp 等需要原始纹理的路径不会打包。',
  },
  'trim-textures': {
    title: 'Alpha 裁剪阈值',
    body: '对应 --trim-textures=ALPHA。2–255 会按 Alpha 阈值计算包围盒并配合页表裁剪透明边缘，0–1 关闭。阈值越高，越多低透明像素被裁掉，可能改变边缘观感；逻辑尺寸仍保留，并要求原生资产资源及非 Pen stamp 路径。',
  },
  'csharp-hotspots': {
    title: 'C# 数值热点',
    body: '对应 --csharp-hotspots。为符合静态约束的同步数值热点生成 HotKernels.cs 和 Tw2gd.csproj，并把工程标记为 C#；浏览器不会编译 C#。需要 Godot .NET 版及 .NET SDK，不符合条件的热点仍用 GDScript，且与源码绑定不兼容。',
  },
  'coverage-probe': {
    title: '覆盖率探针',
    body: '对应 --coverage-probe。生成验证专用插桩工程和 coverage-sites.json，记录实际进入的入口与语句，不应用于普通发布。它自动启用源码绑定，并与 closure/operator/managed probes 隔离；覆盖率不能证明行为等价。',
  },
  'zip-level': {
    title: 'ZIP 压缩级别',
    body: '只影响下载容器，不影响 GDScript。0 使用 STORE 仅打包，1–9 使用 DEFLATE，默认 6 在体积和 CPU 之间折中。更高级别通常更小，但浏览器压缩更慢、内存更高；应比较解压后的文件，而不是假定外层 ZIP 字节一致。',
  },
  'operator-mode': {
    title: '原生算子模式',
    body: '对应 --operators=off|probe|guarded|trial。off 不启用原生算子；probe 输出观测与站点信息；guarded 只使用已证明或配置允许的站点；trial 必须提供匹配当前 SB3 的 Profile，并可结合人工 Decisions。trial 不是自动等价证明。',
  },
  'function-mode': {
    title: '原生函数模式',
    body: '对应 --functions，独立控制 native-functions，不与算子模式混用。默认 inherit 跟随算子模式，也可单独选择 off、probe、guarded 或 trial。trial 同样需要匹配的 Profile；函数的类型或定义域错误不能靠人工差异豁免覆盖。',
  },
  'allow-reviewed-deviations': {
    title: '允许已人工复核的差异',
    body: '对应 --allow-reviewed-deviations。仅允许人工 Decision 明确接受的已知 diff 站点，不会覆盖 invalid 类型/定义域错误，也不会把未观测站点变成已证明。默认关闭；开启前应阅读 operator-review 报告中的具体反例。',
  },
  'operator-profile': {
    title: '算子观测 Profile',
    body: '对应 --operator-profile=REPORT.json。提供 tw2gd/operator-profile-1 的观测统计、selected 站点和源 SB3 SHA-256；trial 模式必需。页面只读本地 JSON，不上传；源不匹配或包含未观测/已拒绝站点都会报错。',
  },
  'operator-decisions': {
    title: '人工复核 Decisions',
    body: '对应 --review-decisions=DECISIONS.json。记录每个 Review ID 选择 native 或 compat 及原因，仅 trial 模式可用。native 对已知 diff 还需要差异豁免，invalid 永远不能覆盖；顶层必须是对象，本地文件最大 4 MB。',
  },
  'names-overlay': {
    title: '命名 Alias',
    body: '对应 --names=ALIAS.json。按目标名称、变量 ID 和过程 variant 覆盖生成名称，改善可读性而不猜测语义。未知目标/ID、重名、GDScript 保留字和生成前缀会被拒绝；顶层格式为 { "targets": { ... } }，文件最大 4 MB。',
  },
  'entry-profile': {
    title: '入口 Profile',
    body: '对应 --entry-profile=FILE.json。按入口 ID 覆盖 literalRepeat、foldDegrees、numericParameters 等策略，自动启用源码绑定，并要求 format/source 与当前 SB3 匹配。适合复现自动搜索结果；输出 entry-profiles.json 供检查，且与 lift/C# 等全局变换不兼容。',
  },
};

const readabilityHelp = {
  splitAssets: '默认开启。把造型和声音元数据写成独立资产脚本或 .tres，避免主角色脚本臃肿，便于编辑。关闭可能把数据内联到其他输出；与 nativeAssetResources 共同决定最终资产形式。',
  formatData: '默认开启。格式化生成的变量、列表和数据字面量，保留值与顺序，只改善排版。关闭可减少空白和文件体积，但长数据行更难审查；不改变 Scratch 列表索引语义。',
  wrapExpressions: '默认开启。只在 GDScript 分组分隔符内折行长表达式，不改字符串、注释或字面量。关闭会生成更少行但可能出现超长行；Source Map 会记录折行后的位置。',
  sourceMap: '默认开启，写入 source-map.json，把生成位置关联到目标、入口和积木 ID，方便调试与人工 Review。关闭可减少一个 JSON 文件和体积；源绑定模式使用 source-map-2。',
  contextFreeProcedures: '默认开启。尽量让过程不依赖调用上下文，减少隐藏状态和重复参数传递。不能证明的过程仍保留原调用约定；这是代码生成策略，不是把所有自定义积木改成纯函数。',
  mathHelpers: '默认开启。提取可复用的 Scratch 数学兼容辅助函数，避免在每个调用点重复生成转换逻辑。关闭可能内联更多代码；sMathClass 同时开启时，辅助函数会进入 sMath 命名空间。',
  typedState: '默认开启。为静态分析已证明的变量和角色状态使用更具体的 GDScript 类型，减少 Variant 转换。类型证据不足时保留兼容类型；它不等同于 nativeTypedArithmetic 实验开关。',
  commandProcedures: '默认开启。使用命令式过程布局组织生成语句，改善可读性和调用边界。关闭会退回旧布局，可能影响字节对比；是否改变语义仍以差分回放为准，而不是仅看代码形状。',
  collapseCasts: '默认开启。折叠可证明多余的 cast.toNumber、cast.toBoolean 等转换，减少运行时开销。特殊数字、字符串强制转换或过程调用会保守保留；入口 Profile 可逐入口覆盖此项。',
  arithmeticHelpers: '默认开启。提取算术兼容函数，集中处理 Scratch 与 GDScript 在除法、取模、精度等方面的差异。关闭可能内联表达式；启用原生算术时仍需单独验证。',
  numericArguments: '默认开启。对所有调用点类型均落在数值集合的过程参数使用 float，消除部分转换。全局证明不成立时保留 Variant；入口 Profile 可对签名键逐过程覆盖。',
  foldDegrees: '默认开启。编译时折叠可证明的角度计算和方向常量，减少重复三角函数与规范化操作。动态方向、随机数或未建模副作用会阻止折叠，也可通过入口 Profile 调整。',
  sMathClass: '默认开启。把 number、add、sin_deg 等兼容数学函数放入 sMath 命名空间，避免与 GDScript 全局函数冲突。关闭使用旧版全局名称；不改变函数所实现的 Scratch 转换规则。',
  signalBroadcasts: '默认开启。并发工程为广播目录生成原生 Godot 信号总线和 events.gd，减少字符串查找。简单工程可能不需要 scheduler；关闭保留旧广播路径，需重点比较广播顺序和克隆行为。',
  nativeInputMap: '默认开启。根据项目按键生成 Godot InputMap 和 INPUT_ACTIONS，让输入配置在编辑器可见。关闭使用兼容输入读取；特殊键、Unicode 和多设备输入仍需实际验证。',
  nativeAssetResources: '默认开启。生成编辑器可见的 .tres 资产资源，并供稀疏纹理和 Alpha 裁剪使用。关闭可回退到资产 GDScript；缺失或不支持的资产仍产生诊断，不会静默跳过。',
  nativeTypedArithmetic: '默认关闭的实验开关。允许已证明站点使用原生 GDScript 算术和类型，可能提升性能，但浮点、除零、NaN、Infinity 和强制转换边界更敏感。应配合 Profile、反例 Review 和完整回放逐项启用。',
} satisfies Record<(typeof readabilityOptions)[number]['key'], string>;

export const optionHelp: Record<string, OptionHelp> = {...staticHelp};
for (const option of readabilityOptions) {
  optionHelp['readability-' + option.key] = {
    title: option.label + '（' + option.key + '）',
    body: readabilityHelp[option.key],
  };
}
