---
id: TASK-26
title: 迁移 invoke 与规则分流并验证单次求值
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:39Z'
updated_date: '2026-12-22T08:16:59Z'
labels:
  - xstate-v6
  - phase-2
dependencies:
  - TASK-25
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
priority: medium
type: feature
ordinal: 42000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
覆盖带绑定动作的 match 和调用完成、失败、取消。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 每次决策只求值一次，ADT 绑定、Trace、分支顺序与既有预期一致
- [ ] #2 调用输入输出、拒绝和取消有真实轨迹，浏览器规则差分保持通过
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
在 v6 选择性输出中从 IR 生成纯规则、ADT、match 与 invoke。拆分规则类型、异步调用、结构整合三个工作树。先复现缺口与 OrderFlow 自转移，再用完整五例类型检查、规则差分、实际 Actor 和安装包复核。保持 v5 默认及普通自转移不重入。
<!-- SECTION:PLAN:END -->
