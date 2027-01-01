---
id: DRAFT-40
title: 裁定并行区域在同一微步写入同一上下文字段的冲突处理
status: Draft
assignee: []
created_date: '2027-01-01T21:46:13Z'
labels:
  - language
  - xstate-v6
  - runtime
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
来源为 TASK-143 的[开发记录](../../docs/discussions/handoffs/TASK-143/development.md)与 [ADR 0028 草案](../../docs/adr/0028-construction-and-assignment.md)。开发提交 add7ddb，合并至 05078ba 后再次验证。TASK-28 定义同一补丁中重复写键报错。这里的两处赋值各属于一条独立转移，`packages/statechart-compiler/src/language/transition-values.ts` 中的 `checkEffect` 不跨区域合并写入集合。

复现时在仓库根执行 `pnpm run build:packages`，再执行 `pnpm exec vp test run packages/statechart-compiler/tests/runtime/assignment-boundaries.test.ts --maxWorkers=1`。查看 [Regions 模型](../../packages/statechart-compiler/tests/runtime/assignment-boundaries.test.ts)和[消费者](../../packages/statechart-compiler/tests/runtime/assignment-boundaries.mts.txt)末尾的 BOTH、COMMIT 对照。

初始 `row = {score: 2, cap: 9}`。两个并行区域同时处理 BOTH，分别写入 `{score: 7, cap: 9}` 和 `{score: 2, cap: 5}`。两处读取旧分数均为 2，最终只保留第二份记录，分数更新丢失。交换载荷后变为上限更新丢失。Pure、Effect、零 eval 在 XState 6.0.0-beta.14 上均复现。此处观测到的顺序尚无 StateClause 语言保证。

已验证绕法为保留一个写入者。在相同版本的输入上构造 `{score: 7, cap: 5}`，发送 COMMIT，由第一个区域写回完整记录，另一个区域仅读取该记录并写自己的其他字段。三条路径均保留两处更新。若宿主以过期数据构造完整记录仍可能覆盖新值，需由宿主协调版本。

待裁定保留上游行为并说明风险、对可能冲突的区域写入预警，或对可证明同时写同一根的转移报错。应比较误报、旧模型兼容性及多个执行器的一致性。TASK-143 只评估边界，未引入新诊断或更改写入顺序。
<!-- SECTION:DESCRIPTION:END -->
