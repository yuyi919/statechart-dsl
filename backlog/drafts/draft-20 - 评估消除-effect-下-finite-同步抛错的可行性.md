---
id: DRAFT-20
title: 评估消除 --effect 下 $finite 同步抛错的可行性
status: Draft
assignee: []
created_date: '2026-12-26T06:57:48Z'
updated_date: '2026-12-26T06:58:20Z'
labels:
  - effect
  - numeric
  - errors
dependencies: []
priority: low
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
以 [ADR 0014](../../docs/adr/0014-numeric-expressions.md) 的有限数契约为基准，低优先级评估 `--effect` 的错误传递方式。保留对除零、`NaN`、`±Infinity`、算术或聚合溢出的拒绝，以及可用的源位置与 `ruleId`。

先按同步转移、`ruleset` 求值、终态 `output`、Effect `actor` 四类路径盘点 `$finite` 及相关检查。逐项区分静态拦截、进入 Effect 前同步抛出、Effect 执行期间形成 Defect 和已有的类型化失败。核对异常发生位置、调用方可观察的结果、是否触发 `onError` 及其对公开签名的影响。

待裁定是否保留 Defect 语义，或仅在能承接失败的特定边界消除同步抛出、纳入类型化错误通道。需权衡 `fails` 声明、宿主迁移成本与 CLI、浏览器零 `eval`、Pure / Effect 的行为一致性。暂不预设所有异常都能被 Effect 捕获，也不预设新增错误类型。
<!-- SECTION:DESCRIPTION:END -->
