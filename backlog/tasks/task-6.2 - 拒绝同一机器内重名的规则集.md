---
id: TASK-6.2
title: 拒绝同一机器内重名的规则集
status: Done
assignee: []
created_date: '2026-12-22T02:38:49Z'
updated_date: '2026-12-22T03:49:32Z'
labels: []
dependencies: []
references:
  - packages/statechart-compiler/tests/live-rules-regression.test.ts
parent_task_id: TASK-6
priority: high
ordinal: 14000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
再声明同名 arousalDelta，后者将原值 40 覆盖为 999。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 诊断指出冲突名称并拒绝替换当前版本。
- [x] #2 不同机器允许规则集同名。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
基于已复现红灯增加上下文和跨入口对照，修改语法、校验或诊断归一化后检查编译器套件、生成文件与工作区静态检查。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
复现（仓库根目录，Node 26.15.0、pnpm 12.29.0）

```sh
pnpm install --frozen-lockfile
pnpm run build:packages
pnpm exec vp test run packages/statechart-compiler/tests/live-rules-regression.test.ts -t TASK-6.2
```

基于 e7f6732 实测：基线总值 40。在 initial 前插入同名规则集（兜底 999），apply 返回 ok=true，预期拒绝并保留原规则。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
原回归与 validation-boundaries 全部转绿。vp check 和 build 10/10 通过，CLI 实测坏输入只报 1 条（1:40）。工作区 58 通过，剩 TASK-6.3 和 6.4 两项预期红灯。
<!-- SECTION:FINAL_SUMMARY:END -->
