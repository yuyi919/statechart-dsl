---
id: TASK-143
title: 评审字符串构造、记录替换和嵌套赋值的语言边界
status: To Do
assignee: []
created_date: '2027-01-01T19:15:02Z'
labels:
  - language
  - design
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/10
  - TASK-129.1
  - packages/statechart-compiler/src/language/statechart.langium
documentation:
  - docs/SEMANTICS.md
  - docs/DSL-SYNTAX.md
priority: low
type: spike
ordinal: 149000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
策略模型需要组合标签或更新单个嵌套字段。当前 + 只接受数字，assign 只写顶层字段。将表达力诉求与现有非法写法的诊断优化分开。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 分别以字符串拼接、记录整体替换和嵌套更新的最小模型比较可用写法与候选语义，逐项决定采纳、延后或拒绝。
- [ ] #2 评估类型推导、隐式转换、可选字段、别名共享、同一步多次写入及旧快照读取顺序，覆盖 AOT 与零 eval 的反例。
- [ ] #3 记录兼容性、验收边界和复审条件。语法采纳前不改变现有合法集合或算术语义。
<!-- AC:END -->
