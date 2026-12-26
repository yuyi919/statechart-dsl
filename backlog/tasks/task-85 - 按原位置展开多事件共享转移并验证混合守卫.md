---
id: TASK-85
title: 按原位置展开多事件共享转移并验证混合守卫
status: Done
assignee: []
created_date: '2026-12-26T06:57:48Z'
updated_date: '2026-12-26T14:56:35Z'
labels:
  - dsl
  - syntax
  - events
dependencies:
  - TASK-84
priority: medium
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
当几条转移只有触发事件不同，评估用 `on A | B -> ...` 共享守卫、目标和动作。按纯增量语法设计，保留现有单事件写法，不新增保留字。

[现有文法](../../packages/statechart-compiler/src/language/statechart.langium) 的 `EventTransition` 在 `on` 后只有一个 `event=[EventDecl:Identifier]` 交叉引用。候选写法只在事件名与转移体之间用 `|` 继续列举事件，该位置与类型联合和规则臂前缀不冲突。

立项前明确哪些载荷字段能按交集安全读取。若 `A`、`B` 都有 `id`，而只有 `A` 有 `memo`，需区分某事件根本没有此字段、共有字段本身可选、同名字段类型不同三种情况。分别裁定直接访问、经 `facts` 投影、按事件收窄后读取和传给必填槽位的边界。以展开成多条单事件转移时的匹配顺序、诊断与执行结果为对照。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 支持直接、无目标和事件 match 共享转移，保留父子优先级与实际事件，重复和缺失字段有定位诊断。
- [x] #2 按触发器检查事实与可选值，LSP 和结构工具看到全部引用，旧模型与文法兼容。
- [x] #3 四组写法在双入口真实 Actor、浏览器规则证据与 TS 严格检查下一致，示例、文档与提示词同步。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 沿用 ADR 0017，以逐条转移为参照，先做 6 / 3 / 2 / 1 组和字段正反例。
2. 每个事件独立解析、诊断、投影与降低到原事件边，覆盖 match、choice、内部事件、Mermaid、structure。
3. 逐个验证 LSP 导航、引用、重命名，更新 TextMate、语法材料、白天示例并跑工作区验证。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
### TASK-81 实测 · 没有可直接合并的事件分支

[PatrolBot](../../examples/models/patrol-bot/patrol-bot.sc) 中 `PROBE_A` 和 `PROBE_B` 共用 `[ruleset canProbe]` 与能量扣减，但分别传 `Scanning("A")` 与 `Scanning("B")`。回放核对了实际状态输入与 Actor 收到的目标。只合并事件名会丢失这个区别。当前保留两条转移、共用一个调用态。此例没有完全相同的转移体，暂不能为多事件简写或其载荷规则提供正例。

### TASK-82 实测 · 共享拒绝回执是正例

[主机](../../examples/models/werewolf/werewolf-game.sc)的 `Play` 内有 8 条完全相同的 `on … / emit CommandRejected` 兜底。它们均不读载荷，子状态未处理的命令才会上浮。若允许共享无目标转移体，可由 8 条收为 1 条。实测越阶段、过期日期和非授权枪手均被拒绝且事实序号不变。后续需保留子状态优先级、事件逐个导航及重名冲突诊断。

`PASS` 与 `TIMEOUT` 都会转交发言子机，但传入不同的 `kind`，公屏需区分主动过麦和超时跳过，不能合并。暂保留逐条显式转移。

先复现同一处旧值警告按触发器重复，修复后共享点仅保留一份相同诊断。字段缺失、嵌套可选、异型、事件判别、重复引用定位与共享字段拒绝不安全重命名均通过。四种写法分别在 Pure、Effect 各投递 12 次，共 96 次，回执、短路次数和规则证据相同。另对照内部 raise、子状态优先级、父态兜底、match 与 choice。pnpm run build:packages 与 pnpm run verify 通过，110 个文件 1128 项测试，34/34 步。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
共享转移在 IR 按源码原位展开，保留单事件结构和执行语义。同步 CLI、图、编辑器、文档、独立 Skill 与白天配置示例。
<!-- SECTION:FINAL_SUMMARY:END -->
