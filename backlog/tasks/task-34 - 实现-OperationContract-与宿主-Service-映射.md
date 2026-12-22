---
id: TASK-34
title: 实现 OperationContract 与宿主 Service 映射
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:42Z'
updated_date: '2026-12-22T09:59:32Z'
labels:
  - xstate-v6
  - phase-4
dependencies:
  - TASK-31
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
priority: medium
type: feature
ordinal: 50000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
把业务成功、失败与需求映射到目标专用实现，表面语法另行评审。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Guard 和 Delay 同步纯计算，Action 不承载未处理业务失败，Promise rejection 按 unknown 处理
- [ ] #2 缺映射只阻断 Effect 目标，宿主值身份复用且逻辑模型无 npm 路径
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
先核验实验与适配器的类型、失败通道、服务身份和宿主映射，结合控制流支持的 Delay 确定最小语法，加入 IR 和纯入口兼容验证。与 TASK-35 的目标生成分开审查。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
交叉审查备忘：Effect 侧父机工厂须给每个 children 别名保留独立的子机泛型参数，以维持 RequirementsFrom 递归传播。不要直接沿用 src/v6/invoke.ts 中 childBindings 的 ReturnType<typeof implementChild>。
<!-- SECTION:NOTES:END -->
