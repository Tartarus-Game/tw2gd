# 入口级自动调优：第一版验证闭环

本实验沿用 trace-1 契约，暂不接受并发、计时、随机、Pen、音频、外部输入等未建模作用。
目标是把维护性基础中的 source-bound 过程级配置，实际接进可重复验证的编译流程。
它不会改变普通编译的默认配置，也不替代已有 `npm run lab`。

```sh
npm run entry-lab -- INPUT.sb3 NEW_DIR --budget=8
# 复用同一源的原版记录，或加入指定人工候选
npm run entry-lab -- INPUT.sb3 ANOTHER_DIR --trace=OLD/trace.json --candidate=reviewed.json --budget=8
node src/cli.ts INPUT.sb3 REPRODUCED_DIR --entry-profile=NEW_DIR/selected-entry-profile.json
```

## 选择和验证

1. 使用固定源哈希与固定 TW IR；所有入口的局部策略关闭，保持可读的项目布局，得到保守基线。
2. 基线必须同时通过原版带过程边界的完整事件轨迹、独立闭包回放（如果有记录实例）及真实无探针工程的逐 step 状态。
3. 依据观测调用次数及 IR 中存在的操作，逐入口尝试数值参数、常量 repeat、cast 消除、算术辅助方法。每次在当前已接受组合上增添一个开关，不假设独立通过的变换可以安全组合。
4. 对相同生成运行时字节去重，未改善维护性代理指标的自动候选不运行。人工候选可以指定，仍需完整验证。
5. 保持预算上限。只从已通过全部检查的候选中选择；无合格基线则不输出工程。
6. 输出实际被验证的 clean 工程与完整的局部配置（不是重新生成未验证的近似配置）。相同 CLI 输入可复现该工程。

指标按 `sMath` 调用次数、非空白非注释代码字符数、角色脚本字节数的字典序比较。它们是可解释的维护性代理，不是人类可读性证明、机器指令数或 FPS。
数值参数签名仍受静态证明控制；首版排除 `numericArguments=true`，因为现有探针为了保留原始实参会关闭它。角度折叠及三角函数目前没有 trace-1 的适用节点。
同一确定性轨迹不能代表全输入路径，当前没有独立留出对照轨迹，不能称为 99% 等价证明。

## 报告

- `report.json`: 各候选全局局部配置、代码指标、probe/closure/clean 各阶段结果、首次差异和未尝试原因。
- `counterexample-*.json`: 源哈希、候选配置、失败阶段、第一个不同事件；未执行最小化。
- `trace.json` / `closures.json`: 原版记录与共享依赖分析提取出的过程实例。
- `selected-entry-profile.json`: 完整源绑定局部覆盖，可直接输入 CLI；该选项会自动启用源绑定生成路径。
- `project/`: 通过独立 clean 回放的可编辑 Godot 工程。

## 多场景 clean 轨迹（复杂工程）

`npm run entry-replay -- INPUT.sb3 scenarios.json NEW_DIR --candidate=overlay.json` 与同步闭包实验分开：
它允许普通编译器支持的并发工程、确定性键鼠、虚拟时钟及 RNG，但只验证完整 clean 轨迹，不声称已提取并发闭包。

场景文件格式：

```json
{
  "format": "tw2gd/replay-scenarios-1",
  "source": "<SB3 SHA-256>",
  "scenarios": [
    {"id":"train","role":"tune","frames":240,"seed":123456789,"epochMs":1800000000000,"input":[[0,"key","down arrow",true],[30,"key","down arrow",false]],"reference":"train.jsonl"},
    {"id":"holdout","role":"holdout","frames":270,"seed":987654321,"epochMs":1800000000000,"input":[],"reference":"holdout.jsonl"}
  ]
}
```

- 至少一个 tune 和一个不同逻辑输入/种子/时钟的 holdout；只增加帧数不算独立场景。输入按逻辑帧排序，键鼠事件使用现有原版/Godot oracle 格式。
- 基线为**源绑定可读默认策略**（`entry-replay` 对 clean 和 probe 均显式启用源绑定路径，不改变普通 CLI 的优化默认）。所有场景须通过基线检查。人工候选仅对 tune 场景比较，选择代码指标最优的通过者后才执行 holdout。留出验证失败退回已验证的默认基线，不拿失败的留出轨迹重新调参。
- 原版参考可选，但没有参考的场景只报告 native-relative；不接受空、缺帧、重复或来源不匹配的原版记录。存在原版参考时逐帧状态按原有数值容差比较，RNG 顺序和值严格一致；候选与原生基线的观察序列严格相同。
- 每个候选是完整源绑定的局部配置；导出所实际检查的工程。任何未在 holdout 验证的候选标为 tune-match，不冒充最终选中结果。

原版参考由固定 renderer checkout 与 `scripts/build-browser-oracle.ts` 生成浏览器 bundle。
build 会检查 renderer commit 及工作区，保存 bundle 哈希；`scripts/browser-oracle.ts` 完成所有请求帧后才输出 `.meta.json`，包括源哈希、输入哈希、种子、时钟、帧率、参考输出哈希等。
这些字段用于防止误用旧轨迹，不是外部签名认证。使用本地二进制与可信 SB3；无原版 sidecar 的旧轨迹不能用作本模块的原版验证证据。

### 特征分支历史实测

- 同步 demo：21 个 step、62 个完整事件、20 个独立过程实例；预算 4 次实际验证，选中的局部组合使 `sMath` 调用由 4 降至 3，所有 probe、closure、clean 回放一致。人为破坏最终参考状态后，基线拒绝并输出反例。
- Dusttrust：固定原版 renderer/VM，通过真实软件 WebGL 录制两组不同键盘输入及不同随机种子（240 帧 tune、270 帧 holdout）。两组原版分别有 10,595 和 12,366 次 RNG 调用。默认 Godot 基线及一个人工选定的局部算术策略均与这两组原版状态一致（沿用数值容差），候选与 Godot 基线的完整观察序列精确相等。
- 选中的局部策略将整个案例的 `sMath` 调用点由 6,872 减至 6,871，静态代码字符数由 525,576 减至 525,568。仅为端到端选择流程的实测，不是显著性能提升；未记录该单个过程的实际调用覆盖，也不代表全战斗、像素或音频一致。

案例资产和原版轨迹留在本地测试区，不进入开发分支。
