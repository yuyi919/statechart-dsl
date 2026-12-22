---
id: TASK-30
title: 实现纯 choice 路由与容器完成行为
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:40Z'
updated_date: '2026-12-22T09:00:05Z'
labels:
  - xstate-v6
  - phase-3
dependencies:
  - TASK-29
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
priority: medium
type: feature
ordinal: 46000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
区分事件 match、瞬时路由与容器完成。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 choice 分支必须确定目标且禁止动作，已有事件 match 保留动作
- [ ] #2 复合态和并行区域按真实完成条件汇合，原子态无效完成声明有诊断，图示同步
- [ ] #3 choice 可传目标状态参数与原生 assign，禁止 / 动作，右值共享路由开始时的快照并满足目标 where；ruleset 和上下文路径各只求值一次
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
从直接状态图与反例开始。分别实现语法与 IR、路由和完成约束、真实 Actor 行为；再同步 Mermaid、能力表、指南与独立包验收，独立复审后验证。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
维护者确认 choice Route { match decide { ... } }、match ctx.amount，选择必须完备。允许目标实参与原生浅补丁，禁止排队动作。复合态与并行态支持 onDone，原子态禁止。
<!-- SECTION:NOTES:END -->
