---
id: TASK-21.3
title: 验证 Checkout 双目标轨迹和取消清理
status: To Do
assignee: []
created_date: '2026-12-22T07:34:35Z'
labels:
  - xstate-v6
  - phase-0
dependencies:
  - TASK-21.2
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
parent_task_id: TASK-21
priority: high
type: spike
ordinal: 35000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
在真实 Actor 上检验相同输入和异常路径。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 成功和拒绝分流符合手写预期，规则每次决策仅求值一次，子机输出正确且后台 Action 不阻塞
- [ ] #2 业务失败保留 Cause，Defect 与中断不冒充业务失败，父取消后资源释放一次且无迟到完成
<!-- AC:END -->
