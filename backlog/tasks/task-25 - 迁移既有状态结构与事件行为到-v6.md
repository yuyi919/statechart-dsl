---
id: TASK-25
title: 迁移既有状态结构与事件行为到 v6
status: To Do
assignee: []
created_date: '2026-12-22T07:34:38Z'
labels:
  - xstate-v6
  - phase-2
dependencies:
  - TASK-24
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
priority: medium
type: feature
ordinal: 41000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
先验证状态层级、并行、守卫、动作与时钟。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 五个 Web 样例中涉及的状态结构可生成并类型检查，守卫拒绝可继续冒泡
- [ ] #2 对照旧轨迹验证退出、转移、进入顺序及 after 取消和并行区域重入
<!-- AC:END -->
