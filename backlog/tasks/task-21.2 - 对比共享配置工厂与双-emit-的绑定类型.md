---
id: TASK-21.2
title: 对比共享配置工厂与双 emit 的绑定类型
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:35Z'
updated_date: '2026-12-22T07:50:21Z'
labels:
  - xstate-v6
  - phase-0
dependencies:
  - TASK-21.1
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
parent_task_id: TASK-21
priority: high
type: spike
ordinal: 34000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
同一 IR 分别产出两种实现，统一使用 implement 工厂和按别名组合的 children。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 缺 Action、Actor、子机及错误输入输出均有 TS 负例，同名动作独立且不接受混合运行时
- [ ] #2 记录具体泛型和 RequirementsFrom 是否保留服务，缺服务不能无依赖运行，拒绝以 any 或双断言掩盖问题
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 按已锁定 IR 生成共享配置工厂和双 emit 两套入口，绑定宿主 PaymentGateway。
2. 复用消费端对照类型正反例，验证输入输出、同名动作、别名、跨目标和 RequirementsFrom。
3. 本地编译声明并运行真实机器，交由 21.3、21.4 复核轨迹与安装包。
<!-- SECTION:PLAN:END -->
