---
id: TASK-138
title: 为 invoke 定义独立于状态计时器的超时分支
status: To Do
assignee: []
created_date: '2027-01-01T19:14:41Z'
labels:
  - language
  - xstate-v6
  - runtime
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/10
  - https://github.com/yuyi919/stateclause/issues/10#issuecomment-8288494299
  - TASK-128
  - TASK-32
  - packages/statechart-compiler/src/language/statechart.langium
  - packages/statechart-compiler/src/v6/invoke.ts
documentation:
  - docs/XSTATE-COVERAGE.md
priority: medium
type: feature
ordinal: 144000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
普通 state 的 timeout 已有 AOT 与 Live 支持。异步调用需要区分未按时返回、主动失败与整个状态超时。原生无目标超时分支不会自动停止调用。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 先记录语言决策，说明调用超时、失败与状态级 timeout 的区分，涵盖延迟合法性、缺失或重复分支以及无目标分支是否允许。
- [ ] #2 模拟时钟验证先完成、先拒绝、先超时、提前退出、迟到结果及两种计时器并存，逐项检查调用存活与清理次数。
- [ ] #3 AOT、Live 与可支持的回放入口共享语义，有差分测试、可运行示例及编辑器和手册更新。
<!-- AC:END -->
