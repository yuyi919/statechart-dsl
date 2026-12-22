---
id: TASK-30
title: 实现纯 choice 路由与容器完成行为
status: To Do
assignee: []
created_date: '2026-12-22T07:34:40Z'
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
<!-- AC:END -->
