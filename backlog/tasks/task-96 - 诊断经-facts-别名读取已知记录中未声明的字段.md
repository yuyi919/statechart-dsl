---
id: TASK-96
title: 诊断经 facts 别名读取已知记录中未声明的字段
status: To Do
assignee: []
created_date: '2026-12-26T20:59:20Z'
updated_date: '2026-12-26T21:01:35Z'
labels:
  - compiler
  - validation
  - lsp
dependencies: []
references:
  - DRAFT-29
  - DRAFT-12
  - packages/statechart-compiler/src/language/value-scope.ts
  - packages/statechart-compiler/src/language/value-types.ts
  - examples/models/werewolf/day-phase.sc
  - examples/models/werewolf/types.sc
documentation:
  - docs/adr/0016-optional-value-narrowing.md
  - docs/adr/0019-comparison-and-constants.md
priority: high
type: bug
ordinal: 98000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
DRAFT-29 第 2 项。在 `9c0ab0f`，`type Row = { price: number }` 的 `ctx.row.prcie` 会报未知字段，`facts { copy = ctx.row full = facts.copy.prcie > 0 }` 却能通过校验与严格 TS 编译。输入 `price: 10` 静默命中 `accept#1`，宿主多传拼错的键还能翻转结果。只处理已知记录和具有明确字段的单变体 ADT 转取，DRAFT-12 其余历史豁免另议。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 短 ADR 记录 Warning 与 Error 的兼容性取舍、存量模型检查及迁移方式，区分声明中没有此字段和运行时可能缺值。
- [ ] #2 对所有已知候选记录都未声明的字段，含嵌套路径和连续 facts 转取，CLI、LSP、浏览器均定位首个错误字段，诊断码稳定，无重复比较错误。
- [ ] #3 不误报开放或未知输入、可选字段及仅部分事件或联合成员具有的字段，保留原有必填检查、受保护读取与规则结果惰性求值。
- [ ] #4 将 Basket 正反例纳入回归。改回 `facts.copy.price` 后，`price: 10` 在 CLI、浏览器零 eval、Pure、Effect 和 `./rules` 均得 true 且命中 `accept#0`，生成物通过严格 TS 编译。
- [ ] #5 以 DayPhase 的单变体 `Voted.Seats` 作对照。原始 `facts.voted.s1` 仍能拒绝 1 号的重复票，仅将查重路径改为 `facts.voted.s8` 时须在 `s8` 上给出诊断。
<!-- AC:END -->
