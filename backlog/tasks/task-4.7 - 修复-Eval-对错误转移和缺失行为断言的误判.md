---
id: TASK-4.7
title: 修复 Eval 对错误转移和缺失行为断言的误判
status: To Do
assignee: []
created_date: '2026-12-22T03:07:39Z'
labels:
  - eval
  - testing
dependencies: []
references:
  - packages/statechart-compiler/evals/utils.ts
  - packages/statechart-compiler/evals/statechart.eval.ts
parent_task_id: TASK-4
priority: high
ordinal: 25000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
DoorLock 将 after 30s 的目标从 locked 改为 unlocked 仍得 1 分。关键词子串和缺省行为满分会掩盖错误。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 错误目标、错误时长和注释伪造关键词均无法通过，五份参考答案保持通过
- [ ] #2 独立报告解析、链接、静态诊断、结构和行为结果，明确未评测项，缺少必需断言不得计为通过
- [ ] #3 用 AST 核对关键状态和转移，保留 ruleset 断言，离线输出可定位失败原因
<!-- AC:END -->
