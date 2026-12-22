---
id: TASK-32
title: 补齐超时、历史、重入与标签的声明式控制流
status: To Do
assignee: []
created_date: '2026-12-22T07:34:41Z'
updated_date: '2026-12-22T09:36:08Z'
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

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
交叉审查备忘：接入 reenter 时复核 src/v6/emit.ts 中 retain 省略 target 的分支。beta.14 的绝对目标会重启并清空参数化复合态 input，当前子态指向参数化祖先会停留在原子态。明确普通转移和显式重入各自的活动子态、参数、entry/exit 与 invoke 生命周期并补回归。
<!-- SECTION:NOTES:END -->
