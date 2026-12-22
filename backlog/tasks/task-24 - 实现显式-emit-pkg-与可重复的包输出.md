---
id: TASK-24
title: 实现显式 emit-pkg 与可重复的包输出
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:38Z'
updated_date: '2026-12-22T08:13:09Z'
labels:
  - xstate-v6
  - phase-1
dependencies:
  - TASK-23
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
  - docs/ROADMAP.md
  - docs/emit-pkg.md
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
- [x] #1 按 ADR 0002 生成独立包和公开入口，未绑定定义不可运行，必填实现由安装后的 DTS 约束
- [x] #2 重复生成无漂移，不覆盖宿主实现，未启用时原 CLI 和 Web 路径保持可用
- [x] #3 emit-pkg 仅从 TASK-23 的最小 IR 生成制品，测试证明不调用旧 v5 生成器
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 新增显式 emit-pkg，校验整个目录，只把 TASK-23 的 IR 传给最小 v6 配置工厂生成器，拒绝暂不支持的语义。
2. 生成 ADR 0002 包，声明严格绑定及运行时检查，预检所有输出路径和内容，保护宿主文件。
3. 验证重复生成、旧生成器隔离、独立安装后的 DTS 正负例和真实 Actor，运行 pnpm run verify 与漂移检查。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Linux，Node 26.15，pnpm 12.29。pnpm run verify 全部 14 项与 137 个测试通过，node scripts/check-generated.mjs 无漂移。独立脚本 scripts/smoke-emit-pkg.mjs 在临时包中构建、安装并验证 8 个严格 NodeNext 负例、公开工厂、两个 Actor 与重复生成。补测 dist/host.ts 跨两次构建保留且不进入 tarball。CLI 测试拦截 v5 生成器并对照序列化后的模块 IR。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
显式 emit-pkg 输出独立 v6 包，仅使用语义 IR，保留 v5 默认路径。以摘要和路径检查保护宿主文件，构建只占用 dist/index.mjs 与 dist/index.d.mts。支持扁平状态、类型别名、事件与定时转移、守卫及动作，其余语义显式拒绝，后续由 TASK-25、TASK-26 迁移。
<!-- SECTION:FINAL_SUMMARY:END -->
