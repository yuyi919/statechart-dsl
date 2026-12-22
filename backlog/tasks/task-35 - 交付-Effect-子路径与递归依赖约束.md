---
id: TASK-35
title: 交付 Effect 子路径与递归依赖约束
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:42Z'
updated_date: '2026-12-22T10:11:46Z'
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
- [ ] #1 已安装包保留父子需求联合，缺服务和混合目标被拒绝，超过实测推导深度只拦截 Effect
- [ ] #2 Scope 取消、清理、Defect 与业务失败轨迹通过，纯入口及规则入口的 JS 和 DTS 无依赖泄漏
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
在 TASK-34 定稿的契约上分工验证官方适配器类型和多入口打包。通过 emit-pkg --effect 显式启用扩展包。真实安装同一 tarball，在只安装 XState 及安装 Effect 与宿主两个环境检验入口隔离、别名依赖、深度边界、取消、清理和失败通道，随后独立审查。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
交叉审查备忘：扩展 write-package.ts 生成 ./effect 时，同步拆出 ./rules 子路径并更新 packedExports 校验。以隔离消费验证 ./rules 的 JS 和声明均无 XState 和 Effect 依赖。
<!-- SECTION:NOTES:END -->
