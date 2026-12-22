---
id: TASK-6.4
title: 区分物化后的唯一结论与证明路径
status: Done
assignee: []
created_date: '2026-12-22T02:38:50Z'
updated_date: '2026-12-22T03:53:34Z'
labels: []
dependencies:
  - TASK-10
references:
  - packages/reasoner/tests/materialization-regression.test.ts
  - docs/adr/0004-rule-results-and-evidence.md
parent_task_id: TASK-6
priority: medium
ordinal: 16000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
insult 推出 hurt 再推出 withdraw。执行两次 deriveOnce 后，同一对象出现三条解。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 拟议契约：按查询绑定返回唯一结论，保留不同对象及追溯能力。若采用显式去重模式，同步调整用例。
- [x] #2 充分搜索默认两条，none 四条，重复路径不挤占唯一解预算，解数、深度、步数和穷尽原因可辨
- [x] #3 三个物化路径回溯到同一基础证据，环与缺失显式标记，共享依赖不误报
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
pnpm exec vp test run packages/reasoner/tests/materialization-regression.test.ts -t TASK-6.4
```

基于 e7f6732 实测：加入 bob 的独立事实作为对照。物化前 2 条，物化后 4 条（alice 三条、bob 一条），预期仍为 2 条不同绑定。

采纳 ADR 0004，保留 alice、bob 原始断言。默认按 resolvedGoal 唯一结论计数，首条证明为主。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
4ca78bd 默认唯一结论，none 返回原始路径。query-policy 验证三条路径同源、环、撤回、共享支持和预算，原物化反例通过。
<!-- SECTION:FINAL_SUMMARY:END -->
