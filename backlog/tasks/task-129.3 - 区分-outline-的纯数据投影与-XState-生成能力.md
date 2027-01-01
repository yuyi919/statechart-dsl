---
id: TASK-129.3
title: 区分 outline 的纯数据投影与 XState 生成能力
status: To Do
assignee: []
created_date: '2027-01-01T19:13:27Z'
labels:
  - dx
  - outline
  - docs
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/11
  - TASK-87
  - packages/statechart-compiler/src/runtime/agent-tools.ts
documentation:
  - docs/XSTATE-COVERAGE.md
parent_task_id: TASK-129
priority: medium
type: docs
ordinal: 133000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
负责 XSTATE-COVERAGE 中的能力说明和对应校验用例。宿主可能把 structure.dataOnly 为 false 误解成整个模型无法编译。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 同一份带 context 和守卫的模型可通过静态校验、生成并执行，同时能观察到 UNSUPPORTED_STRUCTURE 与空 definition。
- [ ] #2 用简单模型和不合法模型作对照，说明如何分别判断静态有效性、数据投影与代码生成，避免用 dataOnly 推断可执行性。
<!-- AC:END -->
