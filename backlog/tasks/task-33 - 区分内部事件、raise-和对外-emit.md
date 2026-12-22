---
id: TASK-33
title: 区分内部事件、raise 和对外 emit
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:41Z'
updated_date: '2026-12-22T10:05:39Z'
labels:
  - xstate-v6
  - phase-3
dependencies:
  - TASK-32
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
priority: medium
type: feature
ordinal: 49000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
隔离内部与公开事件类型，隐藏底层队列实现。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 外部发送内部事件被类型拒绝，内部事件处理顺序稳定
- [ ] #2 对外事件载荷可校验且不误触发内部转移，异常循环有测试预算
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
基于已实现的无目标转移，预备 internalEvents 和 emitted 两类声明及 raise、emit 动作。按语法与 IR、生成和事件类型、队列轨迹、工具与独立复审顺序验收。以受限子进程验证异常循环。
<!-- SECTION:PLAN:END -->
