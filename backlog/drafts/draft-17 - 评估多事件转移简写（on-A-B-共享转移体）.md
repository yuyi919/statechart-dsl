---
id: DRAFT-17
title: 评估多事件转移简写（on A | B 共享转移体）
status: Draft
assignee: []
created_date: '2026-12-26T06:57:48Z'
updated_date: '2026-12-26T06:58:19Z'
labels:
  - dsl
  - syntax
  - events
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
当几条转移只有触发事件不同，评估用 `on A | B -> ...` 共享守卫、目标和动作。按纯增量语法设计，保留现有单事件写法，不新增保留字。

[现有文法](../../packages/statechart-compiler/src/language/statechart.langium) 的 `EventTransition` 在 `on` 后只有一个 `event=[EventDecl:Identifier]` 交叉引用。候选写法只在事件名与转移体之间用 `|` 继续列举事件，该位置与类型联合和规则臂前缀不冲突。

立项前明确哪些载荷字段能按交集安全读取。若 `A`、`B` 都有 `id`，而只有 `A` 有 `memo`，需区分某事件根本没有此字段、共有字段本身可选、同名字段类型不同三种情况。分别裁定直接访问、经 `facts` 投影、按事件收窄后读取和传给必填槽位的边界。以展开成多条单事件转移时的匹配顺序、诊断与执行结果为对照。
<!-- SECTION:DESCRIPTION:END -->
