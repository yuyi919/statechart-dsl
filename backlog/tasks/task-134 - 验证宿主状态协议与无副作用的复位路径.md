---
id: TASK-134
title: 验证宿主状态协议与无副作用的复位路径
status: In Progress
assignee:
  - '@codex'
created_date: '2027-01-01T19:14:01Z'
updated_date: '2027-01-01T21:09:05Z'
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
  - docs/discussions/handoffs/TASK-134/development.md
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

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 先以合成单机固定启动动作、复位写入、守卫改道、意外终止与正常决策，记录改动前结果。
2. 复用现有宿主契约和纯数据回放，按给定场景检查宿主提供的目标及效果约束，分开定位失败。
3. 校验前置拒绝与旧版本保留、真实宿主回调零调用、未启用时兼容。补公开契约和动态机器手册，明确静态、场景和未检路径的区别。
4. 执行定向测试、构建、类型和边界检查，在 docs/discussions/handoffs/TASK-134/development.md 记录证据并交接。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
改动前运行 pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/runtime/host-scenarios.test.ts。修正 Ready 的 entry 在复位时也执行这一测试预期后，静态基线 1 例通过，新增协议反例 4 例失败。启动或复位写入时轨迹仍为 Ready → Accepted → Ready，旧契约未报目标、终止或写入错误，Live 和 Store 共读取 4 次回调组。

第一轮开发完成，交 docs/discussions/handoffs/TASK-134/development.md 独立初审。HostContract.scenarios 在静态校验后按给定输入和离线绑定检查启动、事件与时间推进，分别定位目标、结束状态和额外效果。异常或未能完成回放均拒绝，失败时不读取真实回调组、不改旧版本。手册注明完整状态、名称白名单和未走路径的边界，不约束真实宿主的内部行为。
首轮定向 256/257，一项原有计时器用例触发 5000 毫秒超时。同文件原时限独立 5/5，后两轮定向 258/258、259/259。新增 14 例通过。双入口对照 48 条真实 Actor 轨迹，192 次判断一致，其中 96 次拒绝。构建 7/7、编译器类型检查、定向 vp check、audit:boundaries、test:packages、手册五段 TypeScript 与差异检查通过。保留 In Progress 和未勾选的 AC，整仓验收、独立初审和隔离终审待后续执行。
<!-- SECTION:NOTES:END -->
