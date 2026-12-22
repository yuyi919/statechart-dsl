---
id: TASK-25
title: 迁移既有状态结构与事件行为到 v6
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:38Z'
updated_date: '2026-12-22T08:16:41Z'
labels:
  - xstate-v6
  - phase-2
dependencies:
  - TASK-24
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
priority: medium
type: feature
ordinal: 41000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
先验证状态层级、并行、守卫、动作与时钟。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 五个 Web 样例中涉及的状态结构可生成并类型检查，守卫拒绝可继续冒泡
- [x] #2 对照旧轨迹验证退出、转移、进入顺序及 after 取消和并行区域重入
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 按 IR 递归生成状态、并行区域、上下文与钩子。同触发器按源码顺序判断，命中后才入队。
2. 对五个 Web 样例的结构做严格类型检查，暂未支持的 invoke 与规则显式拒绝。与 v5 对照真实 Actor 守卫冒泡、动作顺序、时钟取消和区域重入。
3. 更新显式包文档，回归 verify 和独立安装检查，保持 v5 默认。
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
显式包从 IR 递归生成层级、并行、终态、上下文、钩子和同触发器的有序分支。守卫命中后才入队，未命中允许父级处理。TrafficLight、CheckoutFlow 完整生成；其余三个 Web 样例只在测试中投影状态结构，五棵状态树使用隔离 beta.14 严格类型检查通过。完整 invoke 与规则留给 TASK-26。af5c3c2 与差分脚本 591904e 的独立安装实测通过，v5/v6 对照覆盖冒泡、退出→动作→进入、定时取消和并行区域重入。pnpm run verify 14/14、146 测试通过，默认仍为 v5。
<!-- SECTION:FINAL_SUMMARY:END -->
