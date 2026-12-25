# 工程可维护性与共享 IR 分析

可维护性不是自动调优后的美化，而是过程级验证、原生代码选择和调优的前置依赖。
仍使用固定 TurboWarp IR，不增加另一套 SB3 翻译器。普通优化编译保留 `tw2gd/source-map-1`。`--source-bound`、`--entry-profile` 或 `--coverage-probe` 会选择原始 IR 的源绑定路径，输出 `entry-profiles.json`、`control-flow.json` 和 `effects.json`；开启 `sourceMap` 时另输出 `tw2gd/source-map-2`。关闭 `sourceMap` 不会删除这些源绑定清单。

## 源码追踪

源绑定路径的 `source-map.json` version 2 包含输入 SB3 SHA-256，以及每个角色脚本的生成文本 SHA-256。普通路径仍写 version 1；v1 不新增 `nativeTypedArithmetic` 元数据键，以保持既有输出兼容。
保留 v1 的函数、变量和语句记录，增加生成行范围（闭区间，1-based）、完整 IR site 清单和类型位掩码。
同一输入、固定 TW 版本下，site ID 为 `[target, owner, path]`，不依赖生成名称、排版或优化配置。此前 operator profile 的 ID 保持不变。

- **emitted**：实际生成的语句范围，可含嵌套语句及辅助代码。
- **enclosing**：reporter 继承最近已生成的祖先范围，不声称精确到表达式、列或原始 Scratch reporter ID。TurboWarp IR 本身没有为每个 reporter 保留 Block ID。
- **unmapped**：未获得生成位置，不伪造位置。

在 Godot 出现错误行时可反向定位最内层已生成 IR 节点：

```sh
node src/cli.ts examples/demo.sb3 build/readable --source-bound --ir
node scripts/locate-source.ts build/readable actors/actor_arrow/actor_arrow.gd 16
```

脚本被人工修改后哈希不匹配会显式拒绝定位；不会误报旧行号。辅助文件不进入 Godot 运行时。
原生候选的反例报告复用这些位置，即使运算折叠到复合赋值，也能找到所属语句。

## 共享依赖分析

`src/ir.ts` 是结构化 IR 的共享遍历器，区分语句、reporter 与常量数据。
类型分析、候选运算索引和闭包验证使用相同遍历规则，避免漏掉嵌套在表达式内的自定义过程调用。
`effects.json` 包含每个事件/过程的 direct read/write，以及通过过程调用图（包括递归和区分 Warp 变体）的传递 read/write。状态地址是 `[targetIndex, field, variableId]`，同名变量不会混淆。

当前仅建模 trace-1 的字段集合（变量、列表、角色坐标、方向）；`unresolved` 保留未建模操作、潜在随机索引、云状态、让出及未知调用。
因此空的 unresolved **不是通用程序纯度证明**，例如更广语境下移动角色还可能绘制 Pen。既有 lab 仍须先通过 trace-1 契约，不会因通用分析存在就允许并发或外部副作用进入闭包。
后续统一输入、副作用与控制流契约应在这一个模型中扩展，而非增加相互矛盾的分析表。

## 验证

- 固定上游 114 份工程静态对照：112 份生成成功，其中 111 份运行时文件与合并后的基线逐字节相同，另一份 `tw-procedure-return-simple.sb3` 因新发现的 reporter 调用参数类型证据改变生成代码，通过实际原版与 Godot 断言流对照；1 份未支持的语义与 1 份坏图保持明确诊断。
- 2,680 个上游 operator/function site ID 保持一致。
- Dusttrust case（资产不合并到 main）：14 个角色、44,018 个 IR site，6,744 个实际语句范围、37,274 个祖先范围，0 个未定位；6,053 个既有候选 ID 不变，377 个入口依赖摘要，39 个生成运行时文件逐字节一致。
- 新测试覆盖换行重映射、嵌套范围、失效哈希、表达式内的调用、常量数据隔离和递归副作用传递。真实图形输出和完整游戏行为不因这些元数据测试而获得新的等价证明。

## 按入口配置和结构化控制流

`entry-profiles.json` 记录每个事件/过程的已请求策略（不是已证明的优化结果），身份为 `[target, kind, owner]`。
可以用 `--entry-profile=overrides.json` 在不改变其他角色、事件、过程的情况下选择局部策略：

```json
{
  "format": "tw2gd/entry-profile-1",
  "source": "<entry-profiles.json 中的 SB3 SHA-256>",
  "entries": {
    "[\"Arrow\",\"event\",\"start\"]": { "literalRepeat": false },
    "[\"Arrow\",\"procedure\",\"Wadvance %s\"]": {
      "numericParameters": false,
      "numericArguments": false,
      "arithmeticHelpers": false
    }
  }
}
```

六种过程体选项可以局部配置：`literalRepeat`、`foldDegrees`、`collapseCasts`、`arithmeticHelpers`、`mathHelpers`、`nativeTypedArithmetic`（默认关闭）。
两种数值签名选项按**被调用过程**配置，所有调用点共享同一签名分析，开启仍需要静态证明。Probe 构建仍保留原始参数观测语义。
资产、调度、命名、统一格式及全局类型布局不会被某个局部选项隐式改变。拒绝旧 SB3、未知目标和不支持的局部开关。入口级搜索与 coverage replay 使用该接口，仍须独立差分验证选择的组合。源绑定路径不能与 `--lift` 或 `--csharp-hotspots` 合用；coverage 还必须与闭包、运算和 managed 探针隔离。

`control-flow.json` 输出每个入口的语句级结构化控制流图：分支、循环回边、返回、条件性的克隆删除、等待和事件轮询边界。
节点 ID 与源码映射一致。图中的 structurallyReachable 只描述已建模局部边，不是死代码删除许可。
Reporters 的求值顺序、跨过程调用/返回、调度器取消和动态副作用仍需要扩大验证模型；未建模边界在 unresolved 中列明。

普通默认路径保留既有优化、过程特化和 v1 元数据；只有显式源绑定路径才禁用会移动语句的变换。合并后另对 3 个 fixture 的 10 组普通选项共 30 份输出与合并前 `HEAD` 比较，文本换行归一化后全部一致。
混合局部配置由真实 Godot 回放验证；控制流测试比较源码 site ID、分支/回边、提前返回与克隆条件出口。
