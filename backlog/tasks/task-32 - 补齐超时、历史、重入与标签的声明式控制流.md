---
id: TASK-32
title: 补齐超时、历史、重入与标签的声明式控制流
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:41Z'
updated_date: '2026-12-22T10:11:23Z'
labels:
  - xstate-v6
  - phase-3
dependencies:
  - TASK-31
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
priority: medium
type: feature
ordinal: 48000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
逐项确认语法并同步能力表及图示。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 时钟验证超时和取消，浅深历史恢复及并行区重入有对照
- [x] #2 无目标转移与自转移行为可区分，标签可从快照查询
- [x] #3 显式 reenter 重新进入参数化状态时必须提供完整输入，普通自转移无参保留输入
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
先在锁定版复测 timer、history、无目标、自转移、显式重入、标签和参数保留，再按语义边界补测试、语法/IR/校验/生成及图示。验证真实时钟对照、包与独立复审。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
交叉审查备忘：接入 reenter 时复核 src/v6/emit.ts 中 retain 省略 target 的分支。beta.14 的绝对目标会重启并清空参数化复合态 input，当前子态指向参数化祖先会停留在原子态。明确普通转移和显式重入各自的活动子态、参数、entry/exit 与 invoke 生命周期并补回归。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
已实现 timeout、历史、标签、无目标及显式重入，生成器与静态校验、工具和手册同步。真实 v6 Actor 与模拟时钟验证取消、并行、浅深恢复及参数保留和重入。beta.14 无法恢复的参数化历史路径提前诊断。独立复审、Mermaid 渲染、pnpm run verify（16/16，393 测试）、check-generated 和隔离 smoke-emit-pkg 均通过。
<!-- SECTION:FINAL_SUMMARY:END -->
