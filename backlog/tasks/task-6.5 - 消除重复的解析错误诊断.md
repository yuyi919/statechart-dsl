---
id: TASK-6.5
title: 消除重复的解析错误诊断
status: To Do
assignee: []
created_date: '2026-12-22T02:38:51Z'
updated_date: '2026-12-22T03:45:52Z'
labels: []
dependencies: []
references:
  - packages/statechart-compiler/tests/live-rules-regression.test.ts
parent_task_id: TASK-6
priority: low
ordinal: 17000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
删除第一条规则的结果，让下一行的竖线触发单个语法错误。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 仅返回一次该语法错误，保留准确位置。
- [ ] #2 浏览器、CLI、MCP 和覆盖统计共用文档诊断，lexer、parser、EOF 单报，同位置的不同错误均保留。
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
复现（仓库根目录，Node 26.15.0、pnpm 12.29.0）

```sh
pnpm install --frozen-lockfile
pnpm run build:packages
pnpm exec vp test run packages/statechart-compiler/tests/live-rules-regression.test.ts -t TASK-6.5
```

基于 e7f6732 实测：删除 => 25 中的 25 后，第 6 行第 5 列返回两条错误，预期一条。
<!-- SECTION:NOTES:END -->
