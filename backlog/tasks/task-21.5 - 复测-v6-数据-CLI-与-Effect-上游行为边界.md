---
id: TASK-21.5
title: 复测 v6 数据 CLI 与 Effect 上游行为边界
status: To Do
assignee: []
created_date: '2026-12-22T07:34:36Z'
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
ordinal: 37000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
固定 beta 的升级探针，保留最小复现和已知限制。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 纯数据定义可验证，含函数的 JSON 明确报告 EVALUATOR_REQUIRED；实测第 10、11 层需求传播
- [ ] #2 记录 #5890 自发事件计时、#5867 三级停止与 #5892 子机快照结果，区分未支持恢复与本轮必需的取消能力
<!-- AC:END -->
