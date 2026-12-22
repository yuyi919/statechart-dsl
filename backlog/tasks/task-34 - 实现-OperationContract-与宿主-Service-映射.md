---
id: TASK-34
title: 实现 OperationContract 与宿主 Service 映射
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:42Z'
updated_date: '2026-12-22T10:24:55Z'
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
- [x] #1 Guard 和 Delay 同步纯计算，Action 不承载未处理业务失败，Promise rejection 按 unknown 处理
- [x] #2 缺映射只阻断 Effect 目标，宿主值身份复用且逻辑模型无 npm 路径
- [x] #3 类型拒绝未授权服务，允许而未使用的服务不进入宿主运行需求，独立别名保留实际依赖
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
先核验实验与适配器的类型、失败通道、服务身份和宿主映射，结合控制流支持的 Delay 确定最小语法，加入 IR 和纯入口兼容验证。与 TASK-35 的目标生成分开审查。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
交叉审查备忘：Effect 侧父机工厂须给每个 children 别名保留独立的子机泛型参数，以维持 RequirementsFrom 递归传播。不要直接沿用 src/v6/invoke.ts 中 childBindings 的 ReturnType<typeof implementChild>。

维护者确认顶层 services { PaymentGateway Audit }、Actor 可写 failure Declined requires PaymentGateway、Action 可声明 requires。已有 Actor 不声明 failure 时为 unknown。requires 是可使用的服务上限，未声明禁止额外服务。每个槽和每个 children 别名独立保留实际用到的依赖，未使用的服务不传给父机。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
OperationContract 从 IR 派生，不含宿主包路径。支持 failure、requires 与同步命名延迟，generate --impl 能生成完整骨架。服务上限及未用服务、独立别名、Promise 拒绝和纯计算约束已由安装包测试验证。全量 verify 16/16，465 项测试通过，check-generated、纯包与双目标包验收通过。独立复测十层调用边的类型传播及未授权服务。
<!-- SECTION:FINAL_SUMMARY:END -->
