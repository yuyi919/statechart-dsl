---
id: TASK-21
title: 验证 v6 与 Effect 的 Checkout 最小生成包并裁定生成策略
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T07:33:28Z'
updated_date: '2026-12-22T07:59:13Z'
labels:
  - xstate-v6
  - phase-0
dependencies: []
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
  - docs/adr/0006-checkout-generation.md
priority: high
type: spike
ordinal: 32000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
以手写 Module IR 隔离验证 Checkout 与 PaymentFlow。集成各子项证据，不引入正式语法或切换默认后端。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 公开 DTS、安装包、Pure 与 Effect 轨迹均通过同一组正负例，给出可重复命令与版本
- [x] #2 ADR 记录共享工厂和双 emit 的体积、调试与推导差异并选定满足契约的方案；两者均失败则保留 v5 并阻止后续切换
- [x] #3 现有 pnpm run verify 全绿且 v5 消费路径不变
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
分离工作树完成 21.1 基线、21.2 双方案、21.3 轨迹、21.4 安装和 21.5 上游探针。独立复审与修复后记录 ADR 证据，复跑隔离验证和 pnpm run verify，再决定是否进入模块实施。
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
隔离基线 e717287 与 ADR 0006 选定共享配置工厂。Linux 上独立 pnpm run check 通过 3 项 IR、22 条真实轨迹、6 个探针、两套 25 项类型负例及 4 个隔离安装消费者。独立复审移除负例标记验证错误真实存在。根 pnpm run verify 14/14，126 测试和生成检查通过。纯入口仍用 v5。已知限制包括服务深度 11、#5892 以及上游宿主选错的类型缺口；Windows 未实测。
<!-- SECTION:FINAL_SUMMARY:END -->
