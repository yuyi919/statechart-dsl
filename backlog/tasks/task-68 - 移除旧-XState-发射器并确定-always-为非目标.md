---
id: TASK-68
title: 移除旧 XState 发射器并确定 always 为非目标
status: Done
assignee:
  - '@codex'
created_date: '2026-12-24T12:48:17Z'
updated_date: '2026-12-24T12:59:15Z'
labels:
  - compiler
  - cleanup
  - xstate
dependencies: []
documentation:
  - docs/adr/0015-single-target.md
ordinal: 77000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
按维护者裁定，移除 XState v5 生成、依赖与过时测试，保留单一 IR 到 XState v6 管线、现有计时器事件约定与有效行为回归。将 DRAFT-11 中的 always 正式列为非目标。此项独立于数值表达式。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 生成和公开类型只接受 XState v6，删除旧发射器、特性预检、依赖及旧产物测试。
- [x] #2 保留子机写前预检、宿主文件保护、计时器事件名等现有行为和 v6 的独立包、规则与 Actor 测试。
- [x] #3 更新手册、CLI、提示词、语言 Skill 和架构记录，回写 DRAFT-11，always 不采纳也不再观察。
- [x] #4 独立复核后通过 build:packages、verify、check-generated 以及相关独立包验证，独立提交。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 在 89df97e 核对命令、公开类型、产物和运行时事件名。以 ADR 0015 记录只保留 v6 与 always 非目标。2. 主工作树删旧发射器、依赖及过期辅助逻辑，在独立工作树并行清理单测、隔离包对照与文档，保留显式 v6 兼容。3. 对照生成物、定时器及宿主回归，独立复审，通过包构建、全量和生成检查后独立推送。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
基线 89df97e。删除旧依赖后锁文件仅移除对应 8 行。CLI 用 basics、fog-harbor、expense-review 与 full-syntax-tour 生成的 24 份文件除计时器注释外逐一相同。v4、v5 和含子机的单机生成均在写入前失败。独立树 28 个专项文件 271 例通过。主树 pnpm run build:packages、编译器 tsc、pnpm run verify 全绿（87 个文件 874 例，隔离 CLI、MCP、LSP、类型与生产 Web 冒烟）。node scripts/smoke-emit-pkg.mjs 和 node scripts/smoke-effect-pkg.mjs --offline 均通过，包括独立预期、实际计时器事件、安装包和单机对照。审查树复核了 npm-example 所需的计时事件注释和摘要差异，已由主树构建刷新。

独立复核无其他阻塞。追加真实 Actor 回归，确认 always 可作状态名、拒绝无事件边，零延迟须推进时钟并保留事件名。包构建、verify 复跑 87 文件 875 例通过。修正测试类型中的 unbound-method 提醒后全量 pnpm exec vp check 零警告。干净提交上 node scripts/check-generated.mjs 通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
统一为校验后的 IR → XState v6，保留显式 v6、宿主保护及计时器契约。移除旧目标、依赖及过时说明，单机与隔离包按已知预期和相同轨迹比较。ADR 0015 与 DRAFT-11 明确不采纳 always。数值变更另行实施。
<!-- SECTION:FINAL_SUMMARY:END -->
