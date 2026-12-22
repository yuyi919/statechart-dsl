---
id: TASK-23
title: 从已校验模型生成最小语义 IR
status: To Do
assignee: []
created_date: '2026-12-22T07:34:37Z'
labels:
  - xstate-v6
  - phase-1
dependencies:
  - TASK-22
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
priority: medium
type: feature
ordinal: 39000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
将原型转为真实编译路径，保留源位置与领域契约。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 共享类型、机器、转移、规则与按种类区分的实现槽位可追踪到源声明
- [ ] #2 IR 不保存 XState 或 Effect 运行时对象，现有样例与单文件诊断保持一致
<!-- AC:END -->
