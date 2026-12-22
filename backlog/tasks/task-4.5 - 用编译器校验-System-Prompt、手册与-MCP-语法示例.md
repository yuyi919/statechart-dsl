---
id: TASK-4.5
title: 用编译器校验 System Prompt、手册与 MCP 语法示例
status: To Do
assignee: []
created_date: '2026-12-22T03:07:38Z'
labels:
  - docs
  - langium-ai
dependencies: []
references:
  - packages/statechart-compiler/prompts/statechart-system-prompt.md
  - docs/dsl-syntax.md
parent_task_id: TASK-4
priority: high
ordinal: 23000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Prompt 嵌套状态示例的 initial child 后有非法分号。对照 validator 澄清纯规则机器、普通机器、复合状态和 region 的 initial 条件。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 完整示例和补齐上下文的片段通过真实解析及校验，分号和漏写必要 initial 的反例失败
- [ ] #2 手册、Prompt 与 MCP 两种指南的规则一致，区分建议写法和语法硬约束，离线测试防止漂移
<!-- AC:END -->
