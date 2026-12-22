---
id: TASK-21.2
title: 对比共享配置工厂与双 emit 的绑定类型
status: To Do
assignee: []
created_date: '2026-12-22T07:34:35Z'
labels:
  - xstate-v6
  - phase-0
dependencies:
  - TASK-21.1
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
parent_task_id: TASK-21
priority: high
type: spike
ordinal: 34000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
同一 IR 分别产出两种实现，统一使用 implement 工厂和按别名组合的 children。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 缺 Action、Actor、子机及错误输入输出均有 TS 负例，同名动作独立且不接受混合运行时
- [ ] #2 记录具体泛型和 RequirementsFrom 是否保留服务，缺服务不能无依赖运行，拒绝以 any 或双断言掩盖问题
<!-- AC:END -->
