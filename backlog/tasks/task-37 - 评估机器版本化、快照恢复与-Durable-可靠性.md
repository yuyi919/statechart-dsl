---
id: TASK-37
title: 评估机器版本化、快照恢复与 Durable 可靠性
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:43Z'
updated_date: '2026-12-22T10:30:18Z'
labels:
  - xstate-v6
  - phase-5
dependencies:
  - TASK-36
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
priority: low
type: spike
ordinal: 53000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
独立研究恢复保证，暂不承诺生产持久化。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 用父子完成竞态、挂起任务中断和版本不匹配重放验证恢复边界
- [x] #2 记录可支持范围、失败复现与复审条件，未通过时不公开可靠恢复保证
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
在实验工作区独立验证即时和稳定快照、挂起调用中断、重复副作用和版本不兼容重放，记录可支持的最小范围、复现命令与复审条件。沿用 TASK-36 的真实 Actor 验证层次，不开放生产持久化。
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
独立复审和实验全量 check 通过，含 9 个上游探针。#5892 裸快照丢失完成事件，完整 Durable 检查点在本对照中保留收件箱。中断恢复可能重复扣款。跨版本快照报 E36，原始重放可复用相同效果 ID 产生不同事件。仅验证同进程 JSON 往返，未开放生产持久化。文档列明复现与复审条件。全新 Linux 检出 verify 16/16，474 项测试、check-generated、纯包和 Effect 包隔离验收通过。
<!-- SECTION:FINAL_SUMMARY:END -->
