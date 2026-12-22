---
id: TASK-24
title: 实现显式 emit-pkg 与可重复的包输出
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:38Z'
updated_date: '2026-12-22T08:08:12Z'
labels:
  - xstate-v6
  - phase-1
dependencies:
  - TASK-23
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
  - docs/ROADMAP.md
priority: medium
type: feature
ordinal: 40000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
采用 Phase 0 选定的策略，先支持最小模块制品。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 按 ADR 0002 生成独立包和公开入口，未绑定定义不可运行，必填实现由安装后的 DTS 约束
- [ ] #2 重复生成无漂移，不覆盖宿主实现，未启用时原 CLI 和 Web 路径保持可用
- [ ] #3 emit-pkg 仅从 TASK-23 的最小 IR 生成制品，测试证明不调用旧 v5 生成器
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 新增显式 emit-pkg，校验整个目录，只把 TASK-23 的 IR 传给最小 v6 配置工厂生成器，拒绝暂不支持的语义。
2. 生成 ADR 0002 包，声明严格绑定及运行时检查，预检所有输出路径和内容，保护宿主文件。
3. 验证重复生成、旧生成器隔离、独立安装后的 DTS 正负例和真实 Actor，运行 pnpm run verify 与漂移检查。
<!-- SECTION:PLAN:END -->
