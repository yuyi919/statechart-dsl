---
id: TASK-114
title: 为 ruleset 支持带类型参数、局部返回推断与统一 collect（ADR 0021 四期）
status: To Do
assignee: []
created_date: '2026-12-28T07:48:49Z'
labels:
  - dsl
  - language
dependencies:
  - TASK-113
references:
  - https://github.com/yuyi919/stateclause/issues/6
documentation:
  - docs/adr/0021-pure-predicates.md
priority: medium
type: feature
ordinal: 116000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
减少规则表的重复声明与输入样板，统一 collect 的类型含义及机外批量求值协议，保留可归因决策表边界。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 短 ADR 明确形参、显式调用点、局部返回推断与 fails 的标注要求，未定或异构结果有可操作诊断。
- [ ] #2 统一 collect 元素与结果数组、空结果、批量输入及迁移协议，保留 ruleId、matchedArms 与 facts。
- [ ] #3 CLI、浏览器、双入口、LSP、手册、提示词和 Skill 联合验收，不引入隐式嵌套求值。
<!-- AC:END -->
