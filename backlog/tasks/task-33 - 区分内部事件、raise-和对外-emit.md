---
id: TASK-33
title: 区分内部事件、raise 和对外 emit
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:41Z'
updated_date: '2026-12-22T10:17:39Z'
labels:
  - xstate-v6
  - phase-3
dependencies:
  - TASK-32
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
priority: medium
type: feature
ordinal: 49000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
隔离内部与公开事件类型，隐藏底层队列实现。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 外部发送内部事件被类型拒绝，内部事件处理顺序稳定
- [x] #2 对外事件载荷可校验且不误触发内部转移，异常循环有测试预算
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
基于已实现的无目标转移，预备 internalEvents 和 emitted 两类声明及 raise、emit 动作。按语法与 IR、生成和事件类型、队列轨迹、工具与独立复审顺序验收。以受限子进程验证异常循环。
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
通过独立审查并修复事件协议误读原型字段。内部事件的直接外发编译失败、运行期拒收、FIFO 顺序、emit 隔离、循环步数与进程超时均经真实 Actor 验证。12 个独立样例实测 95/95 语法与 69/69 特性。pnpm run verify 16/16，433 项测试、check-generated、隔离 smoke-emit-pkg 通过。
<!-- SECTION:FINAL_SUMMARY:END -->
