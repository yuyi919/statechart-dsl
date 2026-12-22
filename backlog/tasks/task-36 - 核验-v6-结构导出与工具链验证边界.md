---
id: TASK-36
title: 核验 v6 结构导出与工具链验证边界
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:43Z'
updated_date: '2026-12-22T10:27:51Z'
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
- [x] #1 可序列化和缺运行时来源的机器分别返回明确能力与诊断，零 eval 路径不执行代码
- [x] #2 CLI 与工具报告标明验证层次，函数式转移由真实轨迹验收
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
沿用 CLI outline 与 MCP outline_sc 的静态工具入口，报告可序列化结构、缺失实现和验证层次，不执行用户代码。用官方数据 CLI 复查纯结构与 EVALUATOR_REQUIRED，另用真实生成 Actor 对照同一机器的转移。明确静态结果不保证行为。
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
CLI outline、浏览器和 MCP outline_sc 返回同一 structure 报告。实测简单机器输出纯数据定义，需动作时定位到 actions.save 并返回空定义。官方 CLI validate 和 simulate 对纯数据通过，对真实生成的函数式定义返回 EVALUATOR_REQUIRED，真实 Actor 轨迹另行核验。独立复审通过，28 项定向测试、构建、隔离工具验收与漂移检查通过。
<!-- SECTION:FINAL_SUMMARY:END -->
