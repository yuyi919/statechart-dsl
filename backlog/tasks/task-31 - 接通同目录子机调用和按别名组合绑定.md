---
id: TASK-31
title: 接通同目录子机调用和按别名组合绑定
status: To Do
assignee: []
created_date: '2026-12-22T07:34:41Z'
labels:
  - xstate-v6
  - phase-3
dependencies:
  - TASK-30
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
priority: medium
type: feature
ordinal: 47000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
实现跨文件 invoke 引用、参数和输出传递。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 主备别名可使用不同实现，父子同名动作隔离，调用时创建独立实例
- [ ] #2 拒绝循环、别名冲突与错误输入输出，诊断包含来源；父机退出时子机取消
<!-- AC:END -->
