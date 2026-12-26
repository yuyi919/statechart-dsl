---
id: DRAFT-13
title: 评估规则守卫参与布尔组合与静态穷尽时省略兜底
status: Draft
assignee: []
created_date: '2026-12-23T12:30:55Z'
updated_date: '2026-12-26T14:44:55Z'
labels:
  - dsl
  - syntax
  - guards
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
### 当前仅保留静态穷尽证明

TASK-84 按 ADR 0017 采纳混合守卫。显式的 `ruleset name` 可与宿主调用组合、取反、分组。每个实际到达的引用独立求值，保留 ADR 0012 的生命周期输入边界。原动机见下方 Q15 盲测记录。

仍要求 `first -> boolean` 规则守卫写 `_` 兜底。即使 `event.ok => true` 和 `!event.ok => false` 覆盖布尔域，省略兜底仍报 Error。现可用 `event.ok => true | _ => false`。后续仅评估穷尽证明，需覆盖可选字段、多事件、生命周期输入、CLI、浏览器与双入口。
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
TASK-71 加测 Q15，588040f。10/10 份终稿都以一个额外状态和一个内部事件处理 risky 为真后再查 senior or override 的短路。另在同一状态中验证无目标转移 on APPLY [ruleset risky] / raise CHECK，在原状态处理 on CHECK [senior or override]，无需中转状态。32 组输入在浏览器规则求值和 Pure / Effect Actor 均通过，锁定、放行、改判的调用次序符合预期。若类似路径反复出现，优先评估混合守卫，省略 _ 单独论证。详见 docs/discussions/2026-12-24-syntax-blind-trial.md。
<!-- SECTION:NOTES:END -->
