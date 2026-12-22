---
id: TASK-36
title: 核验 v6 结构导出与工具链验证边界
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:43Z'
updated_date: '2026-12-22T10:19:44Z'
labels:
  - xstate-v6
  - phase-5
dependencies:
  - TASK-33
  - TASK-35
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
priority: low
type: spike
ordinal: 52000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
区分静态图分析和可信 AOT 轨迹，复用 TASK-15 的工具范围，避免重复创建 MCP 接口。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 可序列化和缺运行时来源的机器分别返回明确能力与诊断，零 eval 路径不执行代码
- [ ] #2 CLI 与工具报告标明验证层次，函数式转移由真实轨迹验收
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
沿用 CLI outline 与 MCP outline_sc 的静态工具入口，报告可序列化结构、缺失实现和验证层次，不执行用户代码。用官方数据 CLI 复查纯结构与 EVALUATOR_REQUIRED，另用真实生成 Actor 对照同一机器的转移。明确静态结果不保证行为。
<!-- SECTION:PLAN:END -->
