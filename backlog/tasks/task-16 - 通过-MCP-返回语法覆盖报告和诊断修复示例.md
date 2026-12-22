---
id: TASK-16
title: 通过 MCP 返回语法覆盖报告和诊断修复示例
status: To Do
assignee: []
created_date: '2026-12-22T03:08:08Z'
updated_date: '2026-12-22T03:45:52Z'
labels:
  - mcp
dependencies:
  - TASK-4.6
references:
  - packages/statechart-compiler/src/mcp/server.ts
priority: low
ordinal: 30000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
为自建 MCP 增加 coverage_sc 和 explain_sc_diagnostic，沿用现有运行时特性统计和真实验证器，不将开发分析依赖打进生产服务。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 覆盖报告标明统计口径，错误样例不计入有效命中
- [ ] #2 对典型错误返回诊断位置、规则与可验证修复示例，未知诊断保留原文，stdio 测试覆盖正反例
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
依赖有效覆盖的统计契约，生产 MCP 保持无开发期分析依赖。
<!-- SECTION:NOTES:END -->
