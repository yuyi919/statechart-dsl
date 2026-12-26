---
id: TASK-35
title: 交付 Effect 子路径与递归依赖约束
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:42Z'
updated_date: '2026-12-26T18:36:31Z'
labels:
  - xstate-v6
  - phase-4
dependencies:
  - TASK-34
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
priority: medium
type: feature
ordinal: 51000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
使用官方适配器生成独立入口，复用实验期安装测试。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 已安装包保留父子需求联合，缺服务和混合目标被拒绝，超过实测推导深度只拦截 Effect
- [x] #2 Scope 取消、清理、Defect 与业务失败轨迹通过，纯入口及规则入口的 JS 和 DTS 无依赖泄漏
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
在 TASK-34 定稿的契约上分工验证官方适配器类型和多入口打包。通过 emit-pkg --effect 显式启用扩展包。真实安装同一 tarball，在只安装 XState 及安装 Effect 与宿主两个环境检验入口隔离、别名依赖、深度边界、取消、清理和失败通道，随后独立审查。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
交叉审查备忘：扩展 write-package.ts 生成 ./effect 时，同步拆出 ./rules 子路径并更新 packedExports 校验。以隔离消费验证 ./rules 的 JS 和声明均无 XState 和 Effect 依赖。

复核 3d2c164 时发现顶层启动器配错可被 onError 转成普通业务结果。DRAFT-23 保留 Lookup 与 Checkout 双入口对照及待裁定范围。原有父子机组合检查不覆盖顶层启动器。

DRAFT-23 已转 TASK-89。8380f02、839b208 与 ADR 0018 补齐已知的根机误接防线。实测 Lookup 和 Checkout 的错误启动进入 Actor 错误通道，正常 Effect 子机、恢复与取消保留。上游类型仍允许混用启动器。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
扩展包共享纯规则和名义类型，提供 ./effect 与 ./rules。隔离安装同一 tarball，纯消费者无宿主服务或 Effect 依赖。正反例验证独立别名、越权和未使用的服务、目标混用及十条边的推导上限。运行验收覆盖 Scope 取消、业务失败、Defect、计时器及内部事件。复审修复工厂与规则值遮蔽同名类型。pnpm run verify 16/16（466 测试）、check-generated、smoke-emit-pkg 及 smoke-effect-pkg --offline 通过。
<!-- SECTION:FINAL_SUMMARY:END -->
