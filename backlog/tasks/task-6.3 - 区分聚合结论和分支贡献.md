---
id: TASK-6.3
title: 区分聚合结论和分支贡献
status: To Do
assignee: []
created_date: '2026-12-22T02:38:50Z'
updated_date: '2026-12-22T03:07:01Z'
labels: []
dependencies:
  - TASK-10
references:
  - packages/statechart-compiler/tests/live-rules-regression.test.ts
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
- [ ] #1 拟议契约：原谓词仅表达总值 40，保留可按规则追踪的两条贡献，具体命名待定。
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
复现（仓库根目录，Node 26.15.0、pnpm 12.29.0）

```sh
pnpm install --frozen-lockfile
pnpm run build:packages
pnpm exec vp test run packages/statechart-compiler/tests/live-rules-regression.test.ts -t TASK-6.3
```

基于 e7f6732 实测：alice 的 arousalDelta 实际为 [25, 15]，预期为 [40]，分支贡献另行追溯。
<!-- SECTION:NOTES:END -->
