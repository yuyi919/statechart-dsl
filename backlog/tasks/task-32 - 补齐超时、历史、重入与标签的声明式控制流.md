---
id: TASK-32
title: 补齐超时、历史、重入与标签的声明式控制流
status: To Do
assignee: []
created_date: '2026-12-22T07:34:41Z'
updated_date: '2026-12-22T08:49:48Z'
labels:
  - xstate-v6
  - phase-3
dependencies:
  - TASK-31
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
priority: medium
type: feature
ordinal: 48000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
逐项确认语法并同步能力表及图示。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 时钟验证超时和取消，浅深历史恢复及并行区重入有对照
- [ ] #2 无目标转移与自转移行为可区分，标签可从快照查询
- [ ] #3 显式 reenter 重新进入参数化状态时必须提供完整输入，普通自转移无参保留输入
<!-- AC:END -->
