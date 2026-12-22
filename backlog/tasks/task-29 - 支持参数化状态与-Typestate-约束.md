---
id: TASK-29
title: 支持参数化状态与 Typestate 约束
status: To Do
assignee: []
created_date: '2026-12-22T07:34:40Z'
updated_date: '2026-12-22T07:44:33Z'
labels:
  - xstate-v6
  - phase-3
dependencies:
  - TASK-28
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
  - docs/ROADMAP.md
priority: medium
type: feature
ordinal: 45000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
区分机器输入、状态局部输入与共享上下文。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 转移缺参、错参及未满足进入约束均被拒绝，where 不隐式赋值
- [ ] #2 离开状态后局部输入不泄漏，已安装声明可按快照窄化
- [ ] #3 docs/GLOSSARY.md 区分 Machine Input、Context、State Input、Typestate 和 Output，README 与架构文档链接到对应说明并与 ADR 0005 一致
<!-- AC:END -->
