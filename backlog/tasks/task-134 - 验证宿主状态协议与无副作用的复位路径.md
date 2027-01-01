---
id: TASK-134
title: 验证宿主状态协议与无副作用的复位路径
status: Done
assignee:
  - '@codex'
created_date: '2027-01-01T19:14:01Z'
updated_date: '2027-01-01T21:46:29Z'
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
  - docs/discussions/handoffs/TASK-134/review.md
  - docs/discussions/handoffs/TASK-134/final.md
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
- [x] #1 宿主可声明事件允许的目标、启动和复位的效果限制，分别诊断目标不符、意外终止及额外效果。
- [x] #2 覆盖初态正确却附带动作、RESET 状态正确却调用 write、守卫绕路和正常决策。在不执行真实宿主副作用的条件下获得可定位结果。
- [x] #3 说明场景覆盖范围和静态保证的区别。未覆盖或不支持的路径不宣称已证明，应用特有的裁决枚举由宿主提供。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 先以合成单机固定启动动作、复位写入、守卫改道、意外终止与正常决策，记录改动前结果。
2. 复用现有宿主契约和纯数据回放，按给定场景检查宿主提供的目标及效果约束，分开定位失败。
3. 校验前置拒绝与旧版本保留、真实宿主回调零调用、未启用时兼容。补公开契约和动态机器手册，明确静态、场景和未检路径的区别。
4. 执行定向测试、构建、类型和边界检查，在 docs/discussions/handoffs/TASK-134/development.md 记录证据并交接。

5. 解决与 TASK-131 和 TASK-133 的五个合并冲突，联合核实只读分析、场景准入、真实 Live 观察与浏览器制品。保留第一轮交接并追加本轮结果。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
改动前运行 pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/runtime/host-scenarios.test.ts。修正 Ready 的 entry 在复位时也执行这一测试预期后，静态基线 1 例通过，新增协议反例 4 例失败。启动或复位写入时轨迹仍为 Ready → Accepted → Ready，旧契约未报目标、终止或写入错误，Live 和 Store 共读取 4 次回调组。

第一轮开发完成，交 docs/discussions/handoffs/TASK-134/development.md 独立初审。HostContract.scenarios 在静态校验后按给定输入和离线绑定检查启动、事件与时间推进，分别定位目标、结束状态和额外效果。异常或未能完成回放均拒绝，失败时不读取真实回调组、不改旧版本。手册注明完整状态、名称白名单和未走路径的边界，不约束真实宿主的内部行为。
首轮定向 256/257，一项原有计时器用例触发 5000 毫秒超时。同文件原时限独立 5/5，后两轮定向 258/258、259/259。新增 14 例通过。双入口对照 48 条真实 Actor 轨迹，192 次判断一致，其中 96 次拒绝。构建 7/7、编译器类型检查、定向 vp check、audit:boundaries、test:packages、手册五段 TypeScript 与差异检查通过。保留 In Progress 和未勾选的 AC，整仓验收、独立初审和隔离终审待后续执行。

第二轮开发已处理合并退回。保留 TASK-131 的 Live 规则观察与 TASK-133 的只读分析，双入口四项准入共用场景检查。复位写入的候选可静态分析，四入口均拒绝，旧版本仍可运行且只有真实操作产生观察。新增联合专项 2/2，定向回归 23 文件 283/283，构建 7/7。类型、边界、定向 vp check、隔离制品和七段手册示例通过。复核 48 条真实轨迹、192 次判断一致。合并范围、证据与复现见 docs/discussions/handoffs/TASK-134/development.md 第二轮。保持 In Progress 和三项未勾选。

独立终审 2691bbb 核准 AC 1–3。开发、初审和隔离终审各自的复现记录见 docs/discussions/handoffs/TASK-134/。4593455 整仓测试 1998/1998，类型、构建、独立打包、Web 与生成物校验通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
TASK-134 已按开发交接、独立初审、隔离终审三阶段核验。验收与边界见 docs/discussions/handoffs/TASK-134/final.md（2691bbb）。4593455 整仓测试 1998/1998，类型、构建、独立打包、Web 与生成物校验通过。
<!-- SECTION:FINAL_SUMMARY:END -->
