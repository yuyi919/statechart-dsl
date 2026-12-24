---
id: DRAFT-11
title: 语法演进第三阶段 · 暂缓数字分隔符，保留旧标识符边界
status: Draft
assignee: []
created_date: '2026-12-23T10:06:53Z'
updated_date: '2026-12-24T12:59:39Z'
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
源自 Issue #2、#4，原始基线 `8882298`，见 `docs/adr/0009-syntax-review-handoff.md`。条件计数已由 TASK-66、ADR 0013 实施。TASK-67 完成解析实验，维护者采纳 ADR 0014，带值规则臂、有限数契约和运行时算术转至 TASK-69。

## 唯一暂缓项

数字分隔符 `1_000` 暂不支持。直接并入数值词法可能把 `n: number = 1_000foo: number = 2` 的 `1` 和字段 `_000foo` 静默改成 `1000` 和字段 `foo`，也可能吞掉以 `_000` 开头的条件。TASK-67 已实测可用普通数字 `1000`，相邻字段写 `1 _000foo:`，下一条件写 `=> 1 | _000(1) == ctx.n`。如需重启，先裁定标识符边界与存量迁移诊断，确保不静默改义。

## 非目标（Non-Goal）

`always` 无事件转移明确不采纳，不另立项、不保留观察。即时分流使用有穷尽和防环校验的 `choice`，`after 0ms` 仍是定时器。见 TASK-68 与 ADR 0015。字符串拼接、三元表达式和用户泛型继续排除。
<!-- SECTION:DESCRIPTION:END -->
