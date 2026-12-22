---
id: TASK-27
title: 验收 v6 全链路并切换默认生成目标
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:39Z'
updated_date: '2026-12-22T08:42:21Z'
labels:
  - xstate-v6
  - phase-2
dependencies:
  - TASK-26
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
  - docs/ROADMAP.md
priority: medium
type: feature
ordinal: 43000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
仅在现有语义和制品均通过后切换，保留回退说明。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 五个样例、DoorLock、CLI、Web、LSP、MCP、Mermaid 与独立包消费回归通过
- [x] #2 更新能力表与基线，四层验证可复现，pnpm run verify 和生成漂移检查通过
- [x] #3 切换默认目标时同步 README.md 和 docs/ARCHITECTURE.md，引用 ADR 0005 并说明已交付的模块与绑定边界
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
将 v6 默认切换分成独立提交，分别处理依赖和 Web、CLI 与生成 API、模拟和制品、文档。保留显式 v5 回退，验证已有宿主实现不被覆盖。用五例、真实模拟时钟、独立安装、CLI/LSP/MCP 与浏览器、四层检查和生成漂移验收，独立复审后再推送。
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
默认生成与 Web 使用精确 XState 6.0.0-beta.14，--target v5 显式回退，保留已有 .impl.ts。同步能力表、迁移说明与四层验收。独立复审修复构造器名冲突、定时转移可选字段及嵌套可选路径。Linux 全仓 14/14、169 测试、生成漂移、隔离 CLI/LSP/MCP、五示例 Chromium 与 Mermaid、单文件和已安装制品对照、独立 Phase 0 复验通过。Windows 由 CI 复核。
<!-- SECTION:FINAL_SUMMARY:END -->
