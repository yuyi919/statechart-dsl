---
id: TASK-6.1
title: 拒绝不存在的事件字段
status: Done
assignee: []
created_date: '2026-12-22T02:38:48Z'
updated_date: '2026-12-22T03:49:31Z'
labels: []
dependencies: []
references:
  - packages/statechart-compiler/tests/live-rules-regression.test.ts
parent_task_id: TASK-6
priority: high
ordinal: 13000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
将唯一事件的 intensity 引用拼成 intensitty，热更新仍能通过。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 诊断指向错误字段并保留上一版规则。
- [x] #2 点后 type、事件参数并集、嵌套首层和整体引用可用，onError 的 error 和 onDone 的 output 只在对应上下文额外放行，验证规则、事实、动作与守卫。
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
pnpm exec vp test run packages/statechart-compiler/tests/live-rules-regression.test.ts -t TASK-6.1
```

基于 e7f6732 实测：正确输入 insult、强度 80 时总值为 40。改错字段后 apply 返回 ok=true，预期拒绝并保留原规则。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
原回归与 validation-boundaries 全部转绿。vp check 和 build 10/10 通过，CLI 实测坏输入只报 1 条（1:40）。工作区 58 通过，剩 TASK-6.3 和 6.4 两项预期红灯。
<!-- SECTION:FINAL_SUMMARY:END -->
