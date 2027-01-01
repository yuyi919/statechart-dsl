---
id: TASK-129.2
title: 为守卫内联比较提供可验证的谓词修复建议
status: To Do
assignee: []
created_date: '2027-01-01T19:13:26Z'
labels:
  - dx
  - lsp
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/11
  - packages/statechart-compiler/src/language/statechart-code-actions.ts
  - TASK-104
documentation:
  - docs/adr/0021-pure-predicates.md
parent_task_id: TASK-129
priority: medium
type: enhancement
ordinal: 132000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
负责 Code Action 与编辑器测试。已有 transition-guard-comparison 诊断可用，首个可修复场景为事件字段与上下文字段的直接比较。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 在类型、名称和作用域明确的示例中给出显式传参的 predicate 及守卫改写，应用后重新解析和校验通过。
- [ ] #2 无安全推断、重名冲突、残缺文档或存在求值顺序歧义时不生成不可靠的编辑。已有 guard、ruleset 与注释保持原样。
<!-- AC:END -->
