---
id: TASK-21.5
title: 复测 v6 数据 CLI 与 Effect 上游行为边界
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:36Z'
updated_date: '2026-12-22T07:53:12Z'
labels:
  - xstate-v6
  - phase-0
dependencies:
  - TASK-21.1
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
parent_task_id: TASK-21
priority: high
type: spike
ordinal: 37000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
固定 beta 的升级探针，保留最小复现和已知限制。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 纯数据定义可验证，含函数的 JSON 明确报告 EVALUATOR_REQUIRED；实测第 10、11 层需求传播
- [x] #2 记录 #5890 自发事件计时、#5867 三级停止与 #5892 子机快照结果，区分未支持恢复与本轮必需的取消能力
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 在隔离目录用真实 CLI 验证与模拟纯数据及带函数的导出，用 TypeScript 和服务调用复测第 10、11 层。
2. 用有限自发事件、受阻的 durable startActor 和 JSON 快照恢复复测 #5890、#5867、#5892，对照未中断与稳定后恢复路径。
3. 冻结安装并运行类型及限时行为测试，记录版本、复现步骤和阻止切换的边界。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Node 26.15.0 与 pnpm 12.29.0 离线冻结安装、tsc --noEmit -p probes、6 项 Node 测试和定向 lint 通过。根 verify 在 TASK-21.1 的 experiments/xstate-v6/package.json 格式检查停止，交由 TASK-21 集成统一格式化及复跑。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
experiments/xstate-v6/probes/README.md 记录复现步骤和证据。数据定义通过，函数转移在 validate 和 simulate 均报 EVALUATOR_REQUIRED。第 10 条调用边仍要求 Gateway，第 11 条丢失静态约束，两者运行时均调用服务。#5890 计时和 #5867 阻塞下三级停止通过，#5892 立即恢复丢回复仍可复现，暂不承诺跨重启恢复。
<!-- SECTION:FINAL_SUMMARY:END -->
