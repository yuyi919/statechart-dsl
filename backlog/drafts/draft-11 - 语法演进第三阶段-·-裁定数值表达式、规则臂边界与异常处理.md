---
id: DRAFT-11
title: 语法演进第三阶段 · 裁定数值表达式、规则臂边界与异常处理
status: Draft
assignee: []
created_date: '2026-12-23T10:06:53Z'
updated_date: '2026-12-24T12:48:52Z'
labels:
  - dsl
  - syntax
  - rules
  - grammar
dependencies: []
documentation:
  - docs/adr/0014-numeric-expressions.md
  - docs/adr/0013-count-strategy.md
  - docs/adr/0015-single-target.md
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
源自 Issue #2、#4，原始基线 `8882298`，见 `docs/adr/0009-syntax-review-handoff.md` 和 ADR 0004、0008。计数已拆出，由 TASK-66、ADR 0013 在 `1f43dd2` 落地。雾港 `progress` 的 32 种组合与原 `sum` 每臂贡献 1 等价。不再需要裁定计数。

## 待裁定范围

TASK-67 只做隔离实验。见 `docs/adr/0014-numeric-expressions.md`（Draft）及 `node packages/statechart-compiler/experiments/numeric-syntax.mjs`。现行语法没有新增数值运算，临时可由宿主预先计算有限值并经事件传入。

1. 规则臂。旧 `ctx.n > 0 => ctx.n -1 == ctx.n => 2 _ => 0` 有三臂，`n` 为 1、-1、0 时返回 1、2、0。直接开放减法仍能分对，但 `ctx.n -1 -2 == ctx.n` 有双解。仅强制在负号前写 `|` 会把旧 `ctx.n(1) -1 == ctx.n` 的调用拆成字段和分组。建议带值规则从第二臂起在条件前统一要求 `|`，保留 `_` 前可省，或选更复杂的受限右值与旧式分组。先在旧版补 `| -1` 可保住调用，实测 6 组完整轨迹不变。
2. 数字词法。直接扩宽 INT 会截断小数。`1_000foo:` 可能静默改掉字段名和值，`1_000(1)` 可能吞掉下一臂的调用。建议先开放无符号小数和基础算术，保留带符号字面量，数字分隔符等边界保护和迁移诊断完备再开。已验证加空格写 `1 _000foo:` 或显式写 `1 | _000(1)` 保留原意。
3. 数值异常。现有 `ruleset twice strategy sum -> number { true => ctx.n true => ctx.n }` 传入 `n = 1e308` 时，零 eval 和 Pure / Effect 得 Infinity，CLI JSON 为 `ok: true` 及 `null`，事实导出失败。宿主直传 NaN 与非有限值也会传播。旧 `-0` 字面量仅零 eval 保留符号。暂以宿主检查 Number.isFinite，按计算式约束每项及中间值，零写 `0`。本双倍模型的限值为 `Math.abs(n) <= Number.MAX_VALUE / 2`，7 个合法输入跨端一致，5 个非法输入在宿主拒绝。该界不适用于任意聚合。待裁定是否先统一拒绝非有限数与除零、归一负零，再开放算术。

## 非目标（Non-Goal）

`always` 无事件转移明确不采纳，不另立项、不保留观察。进入时立即分流使用有穷尽和防环校验的 `choice`，`after 0ms` 仍是定时器。见 TASK-68 与 ADR 0015。字符串拼接、三元表达式和用户泛型继续排除。
<!-- SECTION:DESCRIPTION:END -->
