---
id: TASK-25
title: 迁移既有状态结构与事件行为到 v6
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:38Z'
updated_date: '2026-12-22T08:14:18Z'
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
- [ ] #1 五个 Web 样例中涉及的状态结构可生成并类型检查，守卫拒绝可继续冒泡
- [ ] #2 对照旧轨迹验证退出、转移、进入顺序及 after 取消和并行区域重入
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 按 IR 递归生成状态、并行区域、上下文与钩子。同触发器按源码顺序判断，命中后才入队。
2. 对五个 Web 样例的结构做严格类型检查，暂未支持的 invoke 与规则显式拒绝。与 v5 对照真实 Actor 守卫冒泡、动作顺序、时钟取消和区域重入。
3. 更新显式包文档，回归 verify 和独立安装检查，保持 v5 默认。
<!-- SECTION:PLAN:END -->
