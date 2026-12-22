---
id: TASK-6.3
title: 区分聚合结论和分支贡献
status: Done
assignee: []
created_date: '2026-12-22T02:38:50Z'
updated_date: '2026-12-22T03:53:34Z'
labels: []
dependencies:
  - TASK-10
references:
  - packages/statechart-compiler/tests/live-rules-regression.test.ts
  - docs/adr/0004-rule-results-and-evidence.md
parent_task_id: TASK-6
priority: medium
ordinal: 15000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
sum 命中 25 和 15，求值为 40，toReasonerFacts 却只导出两条同名分值。关联 DRAFT-3。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 拟议契约：原谓词仅表达总值 40，保留可按规则追踪的两条贡献，具体命名待定。
- [x] #2 sum 零命中有无显式默认值均导出单条结果且无贡献，max 全负值取最大并保留所有命中贡献
- [x] #3 collect 重复元素分来源导出，first 与 ADT 正确展开，null 和嵌套载荷显式失败，拒绝保留谓词冲突
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
以 ADR 0004 为准，验证事实导出和物化路径反例、双端默认值、实际任务图与指南，再运行工作区 verify。TASK-4.5 本阶段仅同步兜底与相关示例。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
复现（仓库根目录，Node 26.15.0、pnpm 12.29.0）

```sh
pnpm install --frozen-lockfile
pnpm run build:packages
pnpm exec vp test run packages/statechart-compiler/tests/live-rules-regression.test.ts -t TASK-6.3
```

基于 e7f6732 实测：alice 的 arousalDelta 实际为 [25, 15]，预期为 [40]，分支贡献另行追溯。

采纳 ADR 0004，保留原始 25 + 15 断言，细化贡献谓词和来源。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
4ca78bd 导出规范结果与独立贡献，seed-export 和原回归覆盖空值、ADT、兜底与重复元素。Chromium 验证导出失败时保留轨迹。
<!-- SECTION:FINAL_SUMMARY:END -->
