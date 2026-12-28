---
id: TASK-111
title: 用静态注册表支持受限守卫 toBe（ADR 0021 一期 Step 2）
status: To Do
assignee: []
created_date: '2026-12-28T07:48:45Z'
labels:
  - dsl
  - language
dependencies:
  - TASK-110
references:
  - https://github.com/yuyi919/stateclause/issues/6
documentation:
  - docs/adr/0021-pure-predicates.md
priority: high
type: feature
ordinal: 113000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
避免单字段判等产生恒等包装。通过统一解析器注册限定名，不放宽守卫语法，不增加宿主职责。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 相对 Step 1 文法与 Langium 生成物零差异。核对 #7 链接机制与现有 SymbolLinks 分工。
- [ ] #2 仅守卫叶子接受字段路径与可赋值的细化字面量，拒绝嵌套、表达式、undefined、any、unknown、构造器与同名旧调用冲突，不向外收窄。
- [ ] #3 IR literalEq 在双入口短路、一次读取、严格判等，无额外函数或 slots，浏览器规则求值边界不变。
- [ ] #4 注册表驱动悬停、补全和内建着色，保护重命名，同步手册、提示词、Skill 和 changeset。
- [ ] #5 通过 build:packages、verify、check-generated、check:pack 及示例复验，记录两个提交组的差异。
<!-- AC:END -->
