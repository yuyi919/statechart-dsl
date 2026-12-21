---
id: TASK-3.1
title: 编译器内核支持 facts 派生事实、ruleset 多命中策略与自动 Trace
status: Done
assignee: []
created_date: '2026-12-21T07:22:55Z'
updated_date: '2026-12-21T08:19:58Z'
labels:
  - compiler
  - langium
  - rule-engine
dependencies: []
references:
  - packages/statechart-compiler/src/language/statechart.langium
  - packages/statechart-compiler/src/language/statechart-validator.ts
  - packages/statechart-compiler/src/cli/generator.ts
parent_task_id: TASK-3
priority: high
ordinal: 4000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
在 packages/statechart-compiler 中扩展 Langium 4.5 语法、静态校验与 AOT 代码生成：新增 facts 派生事实块（严格限定为单轮、无环、分层特征计算，不引入跨轮状态或递归推导，避免与 @starter/reasoner 职能重叠，带依赖图环检测与拓扑排序），为 ruleset 增加 strategy（first/collect/sum/max），并生成带完整决策追踪的 WithTrace 伴随函数。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 statechart.langium 支持 facts 块与 ruleset strategy (first|collect|sum|max) 且 langium generate 零歧义
- [x] #2 Validator 能检出 facts 循环依赖并报错，同时保留原有穷尽性与不可达分支校验
- [x] #3 AOT 生成器输出强类型 XState v5 代码与 evalRule_<name>WithTrace 函数，并通过 tsc --strict 与单元测试
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Extended statechart.langium (FactsSection, RulesetDecl strategy, signed NumberLiteral, soft-keyword PathSegment), regenerated Langium 4.5 AST/TextMate, added facts cycle/duplicate/unknown-ref validation and strategy-aware wildcard checks, extracted browser-safe mermaid.ts, and added AOT computeFacts + evalRule_<name>WithTrace generation.
<!-- SECTION:NOTES:END -->
