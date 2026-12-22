---
id: TASK-33
title: 区分内部事件、raise 和对外 emit
status: To Do
assignee: []
created_date: '2026-12-22T07:34:41Z'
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
