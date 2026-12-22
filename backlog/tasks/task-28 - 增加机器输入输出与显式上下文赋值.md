---
id: TASK-28
title: 增加机器输入输出与显式上下文赋值
status: To Do
assignee: []
created_date: '2026-12-22T07:34:39Z'
labels:
  - xstate-v6
  - phase-3
dependencies:
  - TASK-27
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
priority: medium
type: feature
ordinal: 44000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
先确定初始化、赋值顺序与终态结果，再落地语法和生成。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 输入初始化与终态输出经过类型和运行测试，错误字段或类型定位到源位置
- [ ] #2 支付成功写入 event.output 后可读取凭据，失败路径不会误用旧值
<!-- AC:END -->
