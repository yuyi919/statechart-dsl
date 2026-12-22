---
id: TASK-6.5
title: 消除重复的解析错误诊断
status: Done
assignee: []
created_date: '2026-12-22T02:38:51Z'
updated_date: '2026-12-22T03:49:32Z'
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
- [x] #1 仅返回一次该语法错误，保留准确位置。
- [x] #2 浏览器、CLI、MCP 和覆盖统计共用文档诊断，lexer、parser、EOF 单报，同位置的不同错误均保留。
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
pnpm exec vp test run packages/statechart-compiler/tests/live-rules-regression.test.ts -t TASK-6.5
```

基于 e7f6732 实测：删除 => 25 中的 25 后，第 6 行第 5 列返回两条错误，预期一条。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
原回归与 validation-boundaries 全部转绿。vp check 和 build 10/10 通过，CLI 实测坏输入只报 1 条（1:40）。工作区 58 通过，剩 TASK-6.3 和 6.4 两项预期红灯。
<!-- SECTION:FINAL_SUMMARY:END -->
