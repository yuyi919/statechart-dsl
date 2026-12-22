---
id: TASK-6.1
title: 拒绝不存在的事件字段
status: To Do
assignee: []
created_date: '2026-12-22T02:38:48Z'
updated_date: '2026-12-22T03:45:51Z'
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
- [ ] #1 诊断指向错误字段并保留上一版规则。
- [ ] #2 点后 type、事件参数并集、嵌套首层和整体引用可用，onError 的 error 和 onDone 的 output 只在对应上下文额外放行，验证规则、事实、动作与守卫。
<!-- AC:END -->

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
