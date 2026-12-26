---
id: DRAFT-19
title: 评估 newtype 精化类型（where self）、is 收窄与模式匹配扩展
status: Draft
assignee: []
created_date: '2026-12-26T06:57:48Z'
updated_date: '2026-12-26T10:07:48Z'
labels:
  - dsl
  - types
  - refinement
  - patterns
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
### 一期范围

仅给具名 `newtype` 增加局部 `where` 谓词，候选写法为 `newtype Score = number where self >= 0 and self <= 100`。沿用 `and` / `or` / `not`，`self` 仅在当前谓词内表示待校验的底层值。Struct 字段、ADT 载荷、`events` 和 `state` 参数统一引用具名 `newtype`，不增加内联匿名约束。跨字段不变量留到二期。

### 构造、拓宽与收窄

- 字面量在编译期检查，结合 DRAFT-2 的区间静态分析评估可证明的边界。对照 `0`、`100` 与区间外的值。
- 动态值优先提供显式的 `Score.option(x) -> Option<Score>`、`Score.parse(x) -> Result<Score, ...>` 以及 `is` 检查。对已包装的 `newtype`，`is` 识别类型并拆箱。对裸基础值，`is` 需要实际验证谓词。需裁定两条路径各自的匹配写法、成功后绑定的类型和失败行为。
- 读取与算术运算时自动拓宽到底层类型。算术结果不继承原约束，写回要求 `Score` 的字段时重新校验，例如 `100 + 1` 不能直接写回。

### 关联评估

评估具名 Struct / Union 别名的 `is` 守卫。宿主记录为开放结构，需说明必填键、可选键、额外键和联合成员重叠时可证明的范围。另评估单臂 Or-Pattern `| "CNY" | "USD" => ...`，区分臂内备选与下一规则臂的起点，并明确各备选的绑定一致性。

### 低优先级二期

再评估跨字段不变量、内建错误类型 `RefinementError`，以及 `--effect` 下对可能失败的精化操作强制显式声明 `fails RefinementError` 的适用边界，避免调用方在类型上看不见同步抛出的异常。
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
### TASK-81 实测 · 写入边界与分类

- [PatrolBot](../../examples/models/patrol-bot/patrol-bot.sc) 从 4 点能量开始，两处探测和一处返航都写 `ctx.energy - 1`。探测共用 `canProbe` 中唯一的 `energy > 1` 判定。只有 `Ready` 可返航，进入它时至少有 1 点。三处减法没有导致三处范围校验。
- 读数闭区间 [0, 100] 确实检查了三次。首次写入 A、B 各一次，区分有效复测与越界又一次。复测 101 时保留 A 原值 2。把检查移到前一臂统一排除坏值并不稳妥，宿主 getter 可以先返回 40、再返回 999。实测应校验并保存同一臂捕获的值。
- 当前用各臂的 `value is number and value >= 0 and value <= 100` 保证写入。具名精化的候选收益在于复用动态读数谓词并保留局部收窄。缺键、显式 `undefined` 和首次到达仍需各自处理。

### TASK-82 实测 · 数值域与跨字段约束分开

[共享类型](../../examples/models/werewolf/types.sc)已有 `Seat = 1 | … | 7`。发牌七席互异仍需 21 对比较，存活、自投、重投和当日授权都依赖其他字段。单值 `where self` 不能替代这些关系约束。发言的 1～280 个 UTF-16 码元只在 [SpeechPhase](../../examples/models/werewolf/speech-phase.sc) 校验一次，空白、非字符串、280 和 281 边界均有双入口回归。

更具体的候选是选麦的 `max` 结果。七个负值显式映射回合法 Seat，0 表示本日结束。后续可对照动态数值经校验恢复具名类型的成本，需同时证明整数性、有效域和失败路径。当前用枚举分支收窄并保留终止兜底。
<!-- SECTION:NOTES:END -->
