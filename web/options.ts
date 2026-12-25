import {resolveReadability} from '../src/readability.ts';

export type OperatorMode = 'off' | 'probe' | 'guarded' | 'trial';
export type FunctionMode = OperatorMode | 'inherit';

/** Public browser counterparts of the Node CLI's compilation options. */
export type BrowserCompileOptions = {
  simplify?: boolean;
  profile?: {numericParameters?: boolean; literalRepeat?: boolean};
  sourceBound?: boolean;
  vsync?: boolean;
  readability?: false | Record<string, boolean>;
  /** @deprecated Use readability: false. Kept for older embedding callers. */
  compact?: boolean;
  sparseTextures?: boolean;
  trimTextures?: number;
  lift?: 'off' | 'bones';
  collision?: 'off' | 'analytic';
  csharpHotspots?: boolean;
  coverageProbe?: boolean;
  includeIr?: boolean;
  operatorMode?: OperatorMode;
  functionMode?: FunctionMode;
  operatorProfile?: Record<string, any>;
  operatorDecisions?: Record<string, any>;
  allowReviewedDeviations?: boolean;
  names?: Record<string, any>;
  entryProfile?: Record<string, any>;
  zipLevel?: number;
};

export const readabilityOptions = [
  {key: 'splitAssets', label: "独立资产数据", hint: "将造型和声音元数据拆成独立资源或脚本", labelEn: "Separate asset data", hintEn: "Split costume and sound metadata into separate resources or scripts", labelJa: "アセットデータの分離", hintJa: "コスチュームと音声のメタデータを個別のリソースやスクリプトに分割"},
  {key: 'formatData', label: "格式化数据", hint: "美化生成的数据与列表字面量", labelEn: "Format data", hintEn: "Format generated data and list literals", labelJa: "データの整形", hintJa: "生成したデータとリストリテラルを整形"},
  {key: 'wrapExpressions', label: "自动换行表达式", hint: "在合法分组分隔符处折行长表达式", labelEn: "Wrap expressions", hintEn: "Wrap long expressions at valid grouping delimiters", labelJa: "式の折り返し", hintJa: "有効な区切りで長い式を折り返す"},
  {key: 'sourceMap', label: "生成 Source Map", hint: "写入 source-map.json，便于定位源积木", labelEn: "Generate source map", hintEn: "Write source-map.json for tracing original blocks", labelJa: "ソースマップの生成", hintJa: "source-map.json を出力し、元のブロックを追跡"},
  {key: 'contextFreeProcedures', label: "上下文无关过程", hint: "减少过程对调用上下文的依赖", labelEn: "Context-free procedures", hintEn: "Reduce procedure dependence on caller context", labelJa: "コンテキスト非依存のプロシージャ", hintJa: "呼び出し元コンテキストへの依存を低減"},
  {key: 'mathHelpers', label: "数学辅助函数", hint: "提取可复用的 Scratch 数学辅助函数", labelEn: "Math helpers", hintEn: "Extract reusable Scratch math helpers", labelJa: "数学ヘルパー", hintJa: "再利用できる Scratch 互換の数学ヘルパーを抽出"},
  {key: 'typedState', label: "类型化状态", hint: "为已证明的状态使用更具体的 GDScript 类型", labelEn: "Typed state", hintEn: "Use more specific GDScript types for proven state", labelJa: "型付き状態", hintJa: "証明できた状態により具体的な GDScript 型を使用"},
  {key: 'commandProcedures', label: "命令式过程", hint: "使用命令式过程生成布局", labelEn: "Command procedures", hintEn: "Use an imperative layout for generated procedures", labelJa: "命令型プロシージャ", hintJa: "生成したプロシージャを命令型の構成にする"},
  {key: 'collapseCasts', label: "折叠类型转换", hint: "消除可证明多余的数值与布尔转换", labelEn: "Collapse casts", hintEn: "Eliminate provably redundant numeric and Boolean casts", labelJa: "型変換の簡略化", hintJa: "冗長であると証明できる数値・真偽値の変換を削除"},
  {key: 'arithmeticHelpers', label: "算术辅助函数", hint: "提取可复用的算术兼容函数", labelEn: "Arithmetic helpers", hintEn: "Extract reusable arithmetic compatibility functions", labelJa: "算術ヘルパー", hintJa: "再利用できる算術互換ヘルパーを抽出"},
  {key: 'numericArguments', label: "数值过程参数", hint: "对类型证明成立的参数使用 float", labelEn: "Numeric arguments", hintEn: "Use float for arguments when types are proven", labelJa: "数値引数", hintJa: "型を証明できた引数に float を使用"},
  {key: 'foldDegrees', label: "折叠角度常量", hint: "在编译时折叠可证明的角度计算", labelEn: "Fold degree constants", hintEn: "Fold provable angle calculations at compile time", labelJa: "角度定数の畳み込み", hintJa: "証明可能な角度計算をコンパイル時に畳み込む"},
  {key: 'sMathClass', label: "sMath 命名空间", hint: "将兼容数学函数放入 sMath 命名空间", labelEn: "sMath namespace", hintEn: "Place compatibility math functions in the sMath namespace", labelJa: "sMath 名前空間", hintJa: "互換数学ヘルパーを sMath 名前空間にまとめる"},
  {key: 'signalBroadcasts', label: "原生广播信号", hint: "为并发工程生成原生 Godot 信号总线", labelEn: "Native broadcast signals", hintEn: "Generate a native Godot signal bus for concurrent projects", labelJa: "ネイティブブロードキャストシグナル", hintJa: "並行処理するプロジェクトにネイティブ Godot シグナルバスを生成"},
  {key: 'nativeInputMap', label: "原生 InputMap", hint: "生成 Godot 输入动作与按键映射", labelEn: "Native InputMap", hintEn: "Generate Godot input actions and key mappings", labelJa: "ネイティブ InputMap", hintJa: "Godot 入力アクションとキーマッピングを生成"},
  {key: 'nativeAssetResources', label: "原生资产资源", hint: "生成编辑器可见的 .tres 资源", labelEn: "Native asset resources", hintEn: "Generate editable, editor-visible .tres resources", labelJa: "ネイティブアセットリソース", hintJa: "エディターで編集できる .tres リソースを生成"},
  {key: 'nativeTypedArithmetic', label: "原生类型化算术", hint: "实验性原生算术；默认关闭，需逐项验证", labelEn: "Native typed arithmetic", hintEn: "Experimental native arithmetic; off by default, verify case by case", labelJa: "ネイティブ型付き算術", hintJa: "実験的なネイティブ算術。既定では無効、個別に検証が必要"},
] as const;

export const defaultReadability: Record<string, boolean> = resolveReadability(undefined);
