---
id: DRAFT-10
title: 语法演进第二阶段 · 评估宿主守卫组合与布尔规则守卫
status: Draft
assignee: []
created_date: '2026-12-23T10:06:35Z'
updated_date: '2026-12-23T11:07:24Z'
labels:
  - dsl
  - syntax
  - routing
  - guards
dependencies: []
documentation:
  - docs/adr/0011-guarded-routing.md
  - docs/adr/0012-guard-composition.md
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
源自 Issue #4、#2，见 `docs/adr/0009-syntax-review-handoff.md`、ADR 0005、0007 与 DRAFT-8。TASK-64 和 ADR 0011 已承接调用成功分流和分支条件。保留本草稿跟踪另外两项候选。以 ADR 0012 为实施前提案。

## 方括号中组合宿主守卫

候选 `[canRetry and not isLocked]`。先裁定是否采用 `not`、`and`、`or` 优先级，允许括号分组、按从左到右短路、每个实际访问的叶子调用一次，显式重复不去重。未采纳前在宿主绑定单个组合守卫。

## 布尔规则守卫

候选 `[ruleset needsReview]`。建议首版限单独使用的 `first -> boolean`，强制规则集自身有 `_`。待裁定是否允许作为组合叶子、是否允许证明穷尽后省略 `_`。同一转移尝试只求值一次，不把缺失的结果当 false。可用 `on REVIEW -> match needsReview { true => Manual false => Auto }` 实现事件分流，延时或完成分支仍需宿主守卫。

## 验收

使用计数守卫和会抛错的未达调用验证顺序、短路与重复执行。覆盖事件、延时、容器完成和调用分支。比较真实 Pure / Effect Actor、CLI 与浏览器零 eval 中各自可观察的行为，验证旧模型以及 LSP、TextMate、描述符、手册、系统提示词、示例与 Skill。
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
TASK-64 承接调用成功结果分流及三类分支 where，见 ADR 0011。组合守卫与布尔规则守卫保留在本草稿，见 ADR 0012。候选设计独立裁定，不改变当前方括号语法。

TASK-64 期间用生成的 Pure Actor 验证现有替代方案。组合守卫第一项为 false 时第二项调用计数为 0，RETRY 留在 Pending。REVIEW 经布尔规则 needsReview 的事件 match 进入 Manual。
<!-- SECTION:NOTES:END -->
