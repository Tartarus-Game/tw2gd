# tw2gd

[English](README.md) | **简体中文** | [日本語](README.ja.md)

将 Scratch 3 的 `.sb3` 工程通过 **TurboWarp IR** 编译成可编辑的 Godot 4 场景和 GDScript。当前为原生积木子集的实验实现。生成后的工程可以脱离 Node.js 和 Scratch VM 运行。

[设计愿景、模块职责和分阶段验收标准](docs/architecture.md) · [优化路线图：语义提升与 PGO v2](docs/optimization-roadmap.md) · [维护性基础和源码定位](docs/maintainability.md) · [自动调优实验](#自动调优实验)

## 快速运行

开发环境使用 Node.js 22.18+、pnpm 12 和 Godot 4.8。需要访问 pnpm 和 GitHub 的源码归档。请使用可信的本地 SB3。

```sh
pnpm install --frozen-lockfile
pnpm run demo -- --ir
godot --headless --audio-driver Dummy --path build/demo --import
godot --path build/demo
```

也可以直接在 Godot 编辑器导入 `build/demo/project.godot`。箭头应从左边出发，向右移动 20 次，最后上移 40 步。修改 `actors/actor_arrow/actor_arrow.gd` 里的 `proc_advance` 即可改变每步行为。

```sh
node src/cli.ts my-project.sb3 build/my-project --ir
# 可选：只把符合静态约束的数值热点编译成 C#
node src/cli.ts my-project.sb3 build/my-hybrid --csharp-hotspots
# 可选：把大而稀疏的 PNG 造型改成分块页表，降低显存占用
node src/cli.ts my-project.sb3 build/my-sparse --sparse-textures
# 可选：只打包 PNG 造型的 alpha 包围盒（默认阈值 2，可写 --trim-textures=ALPHA）
node src/cli.ts my-project.sb3 build/my-trim --trim-textures
```

输出目录必须是新目录，防止覆盖手工修改。每个角色对应 `actors/actor_NAME/` 下的场景、脚本和资产；共享运行时位于 `compat/`。舞台为第一个子节点，舞台变量由其他角色通过 `stage` 引用。

- `--ir` 额外写入 `tw-ir.json`，包含脚本、过程变体、类型位掩码、积木 ID 和诊断信息。该文件会包含源项目数据。
- `--baseline` 关闭常量循环次数简化和数值参数特化，便于与优化版本做对照。
- `--entry-profile=FILE.json` 通过原 SB3 哈希、目标和入口身份局部配置生成策略，并输出 `entry-profiles.json` 供人工检查。
- `--source-bound` 显式选择保留原始 IR 身份的兼容生成路径；`--entry-profile` 和 `--coverage-probe` 会自动启用它。普通编译仍使用已验证的优化路径和 `tw2gd/source-map-1`，源绑定路径使用 `tw2gd/source-map-2`。
- 未支持的脚本会产生非零退出码。各入口独立尝试生成 IR。存在诊断时，只有指定 `--ir` 才会写出诊断文件，不生成缺少逻辑的可运行工程。

## 浏览器前端与 GitHub Pages

浏览器前端直接复用 `src/compiler.ts` 的生产编译器，不是另一份 SB3 翻译实现。SB3 在本地 module Worker 中编译，生成的 Godot 工程在内存中打包为 ZIP；页面没有上传端点，CSP 的 `connect-src` 也禁止数据连接。JSON 高级配置同样只在本地读取，单文件限制为 4 MB。

```sh
pnpm typecheck:web
pnpm test:web
pnpm build:web          # 输出到被 Git 忽略的 build/web
pnpm preview:web        # http://127.0.0.1:4173
```

每次 `pnpm build:web` 会按 `Asia/Shanghai`（UTC+8）生成十位日期时间版本号（年、月、日、时、分），例如 `2612252039`。版本显示在页面顶部，并写入 `build/web/manifest.json`；不需要额外的网络请求。`TW2GD_BUILD_TIMEZONE` 可修改时区，`TW2GD_BUILD_VERSION` 可为可复现构建显式指定十位版本号。

进度条报告真实的解析、角色/GDScript 生成、运行时装配和 ZIP 压缩阶段。修改任何编译选项都会使旧下载失效，必须重新编译。除基础选项外，高级面板还提供：

- 优化/基线预设，以及 `numericParameters`、`literalRepeat` 自定义组合；垂直同步、源码绑定、`tw-ir.json` 和 0–9 级 ZIP 压缩。
- 全部 17 个 readability 开关，对应 CLI 的 `--readable-KEY` / `--no-readable-KEY`。
- `--sparse-textures`、`--trim-textures`、`--lift`、`--collision`、`--csharp-hotspots` 和 `--coverage-probe`。
- `--operators`、`--functions`、算子 Profile、人工复核 Decisions、`--allow-reviewed-deviations`，以及 `--names` 和 `--entry-profile` JSON 配置。

实验选项与 CLI 使用相同的验证和兼容性限制，不兼容组合会显示错误且不提供下载。浏览器仍不调用 FFmpeg，MP4/AAC 音频需先转换为 WAV、MP3 或 Ogg。

`.github/workflows/pages.yml` 在推送 `main` 或手动触发时安装依赖、检查 Node/Web 类型、运行 Web 测试并部署 `build/web`。仓库的 **Settings → Pages → Source** 应选择 **GitHub Actions**；部署后站点地址为 `https://tartarus-game.github.io/tw2gd/`。

## 从 SB3 到场景

1. [前端](src/frontend.ts) 使用固定版本的 [TurboWarp scratch-vm](https://github.com/TurboWarp/scratch-vm/tree/1b700bf6530aa26466cf584ccba8069133bc53ab/src/compiler) 反序列化工程，逐入口执行 `IRGenerator.generate()`。自定义积木随调用依赖收集。保留优化前的结构化 IR、调用变体和让出标记。未引用的过程暂不导出。不会执行项目扩展或生成 JS 作为中间代码。
2. [分析](src/analysis.ts) 汇总同一过程变体的所有调用点。只有所有实参类型均落在 TurboWarp 的数值集合时，才使用 `float` 形参并消去相应的数值转换。
3. [后端](src/backend.ts) 根据 IR 生成脚本体。原始角色、造型及事件元数据用于工程装配。变量依 ID 和作用域绑定，名称冲突自动加后缀。
4. [运行时](runtime/) 使用 480×360 舞台及 30 Hz 逻辑时钟，处理坐标、旋转中心、基础类型转换和列表索引。普通循环保留 `await clock.tick`，不让出的 Warp 过程保持同步。

示例工程的自定义积木会生成以下代码。

```gdscript
func proc_advance(arg_distance: float) -> void:
    set_x(scratch_x + arg_distance)
    stage.v_score += 1.0
```

## 覆盖范围

| 部分 | 当前实现 |
| --- | --- |
| 入口和控制 | 绿旗、键鼠、舞台、广播及克隆入口、条件、循环、等待、停止语义、自定义过程与 reporter |
| 数据和运算 | 局部与全局变量、列表增删改查、基础算术、比较、逻辑、部分字符串运算、Scratch 取整、随机数 |
| 运动和外观 | 坐标、步进、方向、矩形反弹、显示隐藏、大小、造型切换、简单文字、七种 Shader 图形效果、SVG 和位图造型 |
| 侦测 | 基础键鼠、逻辑计时器、询问回答及像素/颜色侦测（有限差分） |
| Pen 与音频 | 持久化 GPU 画布、线与图章、颜色和直径、旧版 Hue/Shade、PCM/单声道 IMA ADPCM 音频 |
| 暂缓 | 音乐、视频侦测及第三方扩展 |
| 尚未完全验证 | 全输入路径的调度与行为、跨 GPU 渲染像素、音频输出及部分原生积木语义 |

简单工程采用逻辑时钟信号；并发工程采用显式原生调度器。TurboWarp 可能在一次屏幕刷新前执行多轮脚本，多个脚本的执行顺序、计时、屏幕边界限制、特殊数字、Unicode、列表特殊索引和造型渲染仍可能存在差异。云变量只保留本地值。转换成功并不保证行为完全一致。

## C# 热点及复杂项目

[实测 C# 热点后端、TurboWarp 上游 114 个测试工程和社区项目覆盖](docs/managed-and-complex-corpus.md)。

## 原生视觉及真实工程验证

见 [原生实现在五个官方项目上的实测结果](docs/native-visuals.md)，包括 Pen、Shader 以及 GDScript/V8 的 CPU 小基准。现有自动调优契约仍限制在同步确定性子集。

## 差分测试

```sh
pnpm test
# Godot 不在 PATH 时可设置 GODOT 环境变量；测试辅助进程使用 Dummy 音频
godot --headless --audio-driver Dummy --path build/demo --fixed-fps 30 --quit-after 21 -- --trace
```

[测试](test/compiler.test.ts) 使用固定 TW IR 生成基线和优化工程，对比受控样例的状态、事件与诊断。涉及 Godot 的集成测试通过 `GODOT` 指定可执行文件，并静音运行。只对受控样例运行原始程序。

## 自动调优实验

```sh
npm run lab -- examples/demo.sb3 build/lab
# 复用上一轮参考记录，无需重新运行原始 Scratch 脚本
npm run lab -- examples/demo.sb3 build/replay build/lab/trace.json
```

该命令会执行可信项目，要求输出目录尚不存在。普通转换无需运行 lab。当前实验范围为单绿旗、能结束的脚本和同步自定义积木，具体支持范围见[验证契约](src/lab/contract.ts)。

| 产物 | 用途 |
| --- | --- |
| `trace.json` | 原版 TurboWarp 的过程实参、进出状态、每次让出与结束记录 |
| `closures.json` | 各过程变体的传递读写集合、调用关系、独立用例与原始轨迹索引 |
| `closure-counterexample-*.json` | 全程一致但独立过程不一致时的首个反例 |
| `report.json` | 数值形参特化与常量循环简化的四种组合、验证结果和选中配置 |
| `counterexample-*.json` | 仅在不一致时写出，保存首个不同事件的期望值和实际值 |
| `project/` | 基线通过后生成的无过程探针工程，可直接用 Godot 打开 |

每个候选先通过完整轨迹，再逐个验证原始过程调用：从 TW IR 静态提取可能读写的角色坐标、变量和列表，合并被调用过程的依赖；从调用前轨迹恢复这些字段（其余字段恢复项目初始值），不执行绿旗脚本，直接调用转换后的 GDScript 过程。嵌套调用的边界和结果也逐事件比较。随机列表索引、可能为随机的动态索引及其他未建模副作用暂时拒绝。方向在此契约中不可修改，从项目初始状态取得。该机制不是对所有输入的形式化证明，也不独立提取可部署函数；探针及回放入口不会进入普通工程。

当前只对通过完整轨迹和独立用例的候选比较角色脚本大小，未测量性能。参数搜索范围与后续计划见[架构说明](docs/architecture.md)。

## 过程级验证与自动搜索（实验）

```sh
npm run entry-lab -- examples/demo.sb3 build/entry-search --budget=8
node src/cli.ts examples/demo.sb3 build/reproduce --entry-profile=build/entry-search/selected-entry-profile.json
```

入口级搜索保持可读的工程布局，以同一份 TW IR 为源。每个可选候选必须通过原版完整探针轨迹、独立过程回放和实际无探针输出的状态回放；未验证、结果不一致或预算耗尽的候选不会被选中。见[过程级搜索契约](docs/entry-lab.md)。现有同步确定性实验的边界尚未拓展到并发和任意外部副作用。

## 实际执行覆盖与复杂工程候选搜索

```sh
node src/cli.ts INPUT.sb3 build/coverage --coverage-probe
godot --headless --audio-driver Dummy --path build/coverage --import
godot --headless --audio-driver Dummy --path build/coverage --fixed-fps 30 --quit-after 61 -- --trace-behavior --trace-rng --coverage-frames=60
npm run entry-replay -- INPUT.sb3 scenarios.json build/auto --auto-proposals=12 --auto-candidates=2
```

实测时将 `--fixed-fps` 设置为源工程逻辑帧率。覆盖统计仅包含实际进入的生成入口与 IR 语句，不含 reporter、分支结果或所有输入路径。自动候选只能使用通过基线/原版对照的 tune 覆盖证据，最终 clean 工程不含计数器。当前普通优化基线已经包含部分旧算术候选时，搜索会按生成字节去重，不会为了产生候选而削弱优化。见[覆盖和原生算术实验](docs/coverage-probe.md)。

## 覆盖引导的输入语料搜索

```sh
npm run coverage-corpus -- INPUT.sb3 corpus.json build/corpus --budget=8
# 配置已有原版浏览器 oracle 后，对新增路径自动录制原版并对照
npm run coverage-corpus -- INPUT.sb3 corpus.json build/verified-corpus --budget=8 --oracle
```

由已验证的输入种子出发，变异逻辑帧长度、按键保持、键盘脉冲或显式鼠标点击。只把带来新增执行位置且插桩/clean 轨迹一致的路径加入探索队列；若原版确实不同则隔离反例。原版匹配路径和只有原生回归的路径分别统计，不能混为行为一致性。见[覆盖引导语料](docs/coverage-corpus.md)。

持续扩展语料时加 `--cache=build/evidence --resume=上轮/report.json`。旧报告只提供输入；缓存必须通过源码、运行时、引擎、场景和完整原始观察记录重新验证。
