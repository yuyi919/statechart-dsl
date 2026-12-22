---
id: TASK-17
title: 提供 MCP 示例检索工具 find_sc_examples
status: To Do
assignee: []
created_date: '2026-12-22T03:08:08Z'
labels:
  - mcp
dependencies:
  - TASK-14
references:
  - packages/statechart-compiler/src/mcp/server.ts
priority: low
ordinal: 31000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
给 Agent 提供本地示例查询，复用 AST 检索接口与受控样例集。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 按特性和数量查询时返回可追溯片段与依赖，无匹配返回空列表
- [ ] #2 隔离安装后仍能查询，拒绝任意文件路径，原工具调用保持兼容
<!-- AC:END -->
