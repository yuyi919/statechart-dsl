---
id: TASK-21.4
title: 隔离安装两种生成包并验证公开 DTS
status: To Do
assignee: []
created_date: '2026-12-22T07:34:36Z'
labels:
  - xstate-v6
  - phase-0
dependencies:
  - TASK-21.2
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
parent_task_id: TASK-21
priority: high
type: spike
ordinal: 36000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
在无工作区依赖提升的消费者中比较两种原型，按 ADR 0002 生成清单。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 根入口仅安装 XState 可运行，rules 无需 Effect，两者 JS 和 DTS 不含宿主服务或 Effect，外部无法使用占位机器
- [ ] #2 effect 子路径正例及缺服务、缺槽位负例通过已安装声明重跑，记录产物体积与调试差异
<!-- AC:END -->
