---
id: DRAFT-13
title: 评估规则守卫参与布尔组合与静态穷尽时省略兜底
status: Draft
assignee: []
created_date: '2026-12-23T12:30:55Z'
updated_date: '2026-12-24T16:10:02Z'
labels:
  - dsl
  - syntax
  - guards
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
来源为 TASK-65 与 docs/adr/0012-guard-composition.md，维护者明确暂缓到下一轮。

1. 当前 [ruleset pass and ready] 在 and 处解析失败，规则守卫也不能取反。需求若为依次拦截、再判断，在同一事件上先用宿主守卫处理阻断分支，再用独立 [ruleset needsReview]。examples/models/features/expense-review.sc 的真实 Actor 已验证锁定时进入 Blocked，解锁重试后 500 进入 Approved、501 进入 Manual。此方式不涵盖所有嵌套布尔式。待裁定命名空间、取反与组合文法、短路和重复求值次数。
2. first 布尔规则即使写 event.ok => true 和 !event.ok => false，缺 _ 用作守卫时仍在引用处报 Error。对 GO(ok: boolean) 改为 event.ok => true 和 _ => false，已验证无诊断且 true/false 分别命中 pass#0 和 pass#1。保留显式 _，直至明确哪些穷尽证明能覆盖可选字段、多事件及生命周期输入，并共同约束 CLI、浏览器和双目标。
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
TASK-71 加测 Q15，588040f。10/10 份终稿都以一个额外状态和一个内部事件处理 risky 为真后再查 senior or override 的短路。另在同一状态中验证无目标转移 on APPLY [ruleset risky] / raise CHECK，在原状态处理 on CHECK [senior or override]，无需中转状态。32 组输入在浏览器规则求值和 Pure / Effect Actor 均通过，锁定、放行、改判的调用次序符合预期。若类似路径反复出现，优先评估混合守卫，省略 _ 单独论证。详见 docs/discussions/2026-12-24-syntax-blind-trial.md。
<!-- SECTION:NOTES:END -->
