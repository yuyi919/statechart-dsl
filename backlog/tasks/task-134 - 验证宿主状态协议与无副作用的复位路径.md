---
id: TASK-134
title: 验证宿主状态协议与无副作用的复位路径
status: To Do
assignee: []
created_date: '2027-01-01T19:14:01Z'
labels:
  - runtime
  - host-contract
  - testing
dependencies:
  - TASK-132
references:
  - https://github.com/yuyi919/stateclause/issues/10
  - https://github.com/yuyi919/stateclause/issues/11
  - TASK-132
  - packages/statechart-compiler/src/runtime/contracts/host.ts
  - packages/statechart-compiler/src/runtime/machine/live.ts
documentation:
  - docs/LIVE-MACHINE.md
priority: high
type: feature
ordinal: 140000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
只验证状态名称不足以确认决策协议。实测 RESET 返回 Ready 却同时产生 write 效果。需要区分能静态检查的约束与仅对给定输入成立的场景结论。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 宿主可声明事件允许的目标、启动和复位的效果限制，分别诊断目标不符、意外终止及额外效果。
- [ ] #2 覆盖初态正确却附带动作、RESET 状态正确却调用 write、守卫绕路和正常决策。在不执行真实宿主副作用的条件下获得可定位结果。
- [ ] #3 说明场景覆盖范围和静态保证的区别。未覆盖或不支持的路径不宣称已证明，应用特有的裁决枚举由宿主提供。
<!-- AC:END -->
