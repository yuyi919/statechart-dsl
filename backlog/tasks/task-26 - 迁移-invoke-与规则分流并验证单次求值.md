---
id: TASK-26
title: 迁移 invoke 与规则分流并验证单次求值
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:39Z'
updated_date: '2026-12-22T08:32:54Z'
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
- [x] #1 每次决策只求值一次，ADT 绑定、Trace、分支顺序与既有预期一致
- [x] #2 调用输入输出、拒绝和取消有真实轨迹，浏览器规则差分保持通过
- [x] #3 三端差分覆盖缺字段的必填结果和构造参数错误、显式 undefined 结果、守卫与兜底正常行为
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
在 v6 选择性输出中从 IR 生成纯规则、ADT、match 与 invoke。拆分规则类型、异步调用、结构整合三个工作树。先复现缺口与 OrderFlow 自转移，再用完整五例类型检查、规则差分、实际 Actor 和安装包复核。保持 v5 默认及普通自转移不重入。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
维护者裁定（缺少事件字段）：条件读取缺失字段仍按 undefined；已命中规则的必填结果或构造实参缺字段时，v5、v6 和浏览器统一报清晰求值错误。显式允许 undefined 的结果保留原值。另修复审核发现的 invoke(event.q) 输入声明丢失与定时器事件名兼容性。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
迁移 invoke、ADT、规则和 match，校验单次求值、取消及调用输入输出。统一三端必填值与显式 undefined 语义，补齐别名、整对象、钩子与构造参数回归。扩展验证 160 测试，14/14 工作区步骤、生成漂移、五例独立安装与真实 v5/v6 轨迹对比通过。普通自转移不重入，OrderFlow 暂不改变支付次数。
<!-- SECTION:FINAL_SUMMARY:END -->
