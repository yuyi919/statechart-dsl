---
id: TASK-15
title: 通过 MCP 暴露状态模拟和轨迹断言
status: To Do
assignee: []
created_date: '2026-12-22T03:08:08Z'
labels:
  - mcp
  - testing
dependencies:
  - TASK-12
references:
  - packages/statechart-compiler/src/mcp/server.ts
priority: medium
ordinal: 29000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
让 Agent 直接复用状态机行为测试，在原五个工具之外提供 simulate_sc 和 test_sc。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 stdio 工具发现和调用通过，返回逐步状态、动作、首个失败断言及可复现输入
- [ ] #2 错误 DSL、无效事件和超预算执行给出结构化错误，现有工具保持兼容
<!-- AC:END -->
