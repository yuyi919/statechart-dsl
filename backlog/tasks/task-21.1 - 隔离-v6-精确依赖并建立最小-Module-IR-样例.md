---
id: TASK-21.1
title: 隔离 v6 精确依赖并建立最小 Module IR 样例
status: To Do
assignee: []
created_date: '2026-12-22T07:34:35Z'
labels:
  - xstate-v6
  - phase-0
dependencies: []
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
parent_task_id: TASK-21
priority: high
type: spike
ordinal: 33000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
以 c2e88da 为对照，提供离线可重复的 Checkout 模型。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 隔离锁定 xstate 6.0.0-beta.14、@xstate/effect 1.0.0-beta.6、effect 4.2.1，记录安装与执行命令，工作区 v5 不变
- [ ] #2 样例覆盖父子输入输出、共享 ADT、同名动作、支付契约、一个服务及带动作 match，不修改 Grammar
<!-- AC:END -->
