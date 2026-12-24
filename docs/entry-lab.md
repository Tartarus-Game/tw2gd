# 入口级自动调优：第一版验证闭环

本实验沿用 trace-1 契约，暂不接受并发、计时、随机、Pen、音频、外部输入等未建模作用。
目标是把维护性基础中的 source-bound 过程级配置，实际接进可重复验证的编译流程。
它不会改变普通编译的默认配置，也不替代已有 `npm run lab`。

```sh
npm run entry-lab -- INPUT.sb3 NEW_DIR --budget=8
# 复用同一源的原版记录，或加入指定人工候选
npm run entry-lab -- INPUT.sb3 ANOTHER_DIR --trace=OLD/trace.json --candidate=reviewed.json --budget=8
node src/cli.js INPUT.sb3 REPRODUCED_DIR --entry-profile=NEW_DIR/selected-entry-profile.json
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
- `selected-entry-profile.json`: 完整源绑定局部覆盖，可直接输入普通 CLI。
- `project/`: 通过独立 clean 回放的可编辑 Godot 工程。
