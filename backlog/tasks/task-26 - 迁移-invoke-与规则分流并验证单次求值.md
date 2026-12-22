---
id: TASK-26
title: 迁移 invoke 与规则分流并验证单次求值
status: To Do
assignee: []
created_date: '2026-12-22T07:34:39Z'
labels:
  - xstate-v6
  - phase-2
dependencies:
  - TASK-25
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
priority: medium
type: feature
ordinal: 42000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
覆盖带绑定动作的 match 和调用完成、失败、取消。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 每次决策只求值一次，ADT 绑定、Trace、分支顺序与既有预期一致
- [ ] #2 调用输入输出、拒绝和取消有真实轨迹，浏览器规则差分保持通过
<!-- AC:END -->
