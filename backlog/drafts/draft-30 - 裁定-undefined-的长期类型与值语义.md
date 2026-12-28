---
id: DRAFT-30
title: 裁定 undefined 的长期类型与值语义
status: Draft
assignee: []
created_date: '2026-12-28T07:48:50Z'
labels:
  - dsl
  - types
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
来源为 https://github.com/yuyi919/stateclause/issues/6#issuecomment-8142571141 和 ADR 0021。`undefined` 已出现在类型和运行时中，却没有值字面量。缺键、显式 undefined、空串、null 和 Option.None 各有不同语义。当前 `toBe` 只允许字面量且 `null` 严格判等。暂用 `predicate hasText(value: string | undefined) { value is string }` 检查字符串存在。

待比较两条路线。其一，在宿主输入边界归一化缺失，用户域逐步收敛到 null / Option。其二，引入明确的 undefined 值与模式。需要核对 `?`、联合、`Option.Some(undefined)`、记录模式、事件投影、事实导出、JSON 回放、穷尽性和严格 TS 的跨端语义及迁移成本。单独裁定，不在一期扩充语法。
<!-- SECTION:DESCRIPTION:END -->
